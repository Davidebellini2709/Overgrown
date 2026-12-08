// ==================================================================================================
// OVERGROWN — audio.js
// ==================================================================================================
// EN: Plays the songs and listens to them with the browser's Web Audio API. Every frame it turns the
//     sound into a few numbers from 0 to 1 that the rest of the piece uses: the energy of the bass, mids
//     and highs, the kick, how intense the song is, when a drop lands, and the tempo (BPM). It also handles
//     the three songs on one shared timeline and the "tape stop" when the hand closes. All three songs
//     were composed by me in Ableton Live. Code written with Claude (Anthropic).
//
// IT: Suona le canzoni e le ascolta con la Web Audio API del browser. A ogni fotogramma trasforma il suono
//     in pochi numeri da 0 a 1 che il resto dell'opera usa: l'energia di bassi, medi e alti, il kick,
//     quanto è intensa la canzone, quando arriva un drop e il tempo (BPM). Gestisce anche le tre canzoni su
//     una sola linea temporale e il "tape stop" quando la mano si chiude. Le tre canzoni sono composte da
//     me in Ableton Live. Codice scritto con Claude (Anthropic).
// ==================================================================================================

// ---- THE AUD OBJECT — L'OGGETTO AUD ----
// EN: One object holds the whole sound state. The public readings (low, mid, high, intensity, kick,
//     power, drop, bpm, beat) are read by the other files. The ones starting with _ are internal
//     memory. spec is a typed array (Float32Array) of 64 values, a small picture of the spectrum.
//     bytes and decoded remember the songs already downloaded, so they are not loaded twice.
//
// IT: Un oggetto contiene tutto lo stato del suono. Le letture pubbliche (low, mid, high, intensity,
//     kick, power, drop, bpm, beat) vengono lette dagli altri file. Quelle che iniziano con _ sono
//     memoria interna. spec è un array tipizzato (Float32Array) di 64 valori, una piccola immagine
//     dello spettro. bytes e decoded ricordano le canzoni già scaricate, così non vengono caricate due
//     volte.
const AUD = {
  mode: "none",
  ac: null,
  an: null,
  freq: null,
  prev: null,
  sens: 1,
  showHUD: false,
  low: 0,
  mid: 0,
  high: 0,
  intensity: 0,
  kick: 0,
  hit: false,
  drive: 0,
  power: 0,
  drop: false,
  lift: 0,
  spec: new Float32Array(64),
  time: 0,
  R: {},
  _raw: 0,
  _kp: 0,
  _fluxAvg: 0.02,
  _lastHit: -1,
  _calm: 0,
  hold: 0,
  _hold: -1,
  _learnUntil: 8,
  cur: 0,
  voice: null,
  busy: false,
  bytes: {},
  decoded: new Map(),
  line: 0,
  _ctxT: 0,
  _rate: 1, // the shared time line of the songs (seconds)
  bpm: 120,
  tempo: 0.44,
  beat: 0,
  _on: [],
  _bpmT: 0,
  _bpmVotes: [],

  // ---- THE AUDIO CHAIN — LA CATENA AUDIO ----
  // EN: Built once, inside the PLAY click (browsers need a click). The sound goes song -> low-pass
  //     filter -> volume -> speakers and analyser. The analyser (FFT) splits the sound into
  //     frequencies; the filter and volume are used when the hand holds time.
  //
  // IT: Costruita una volta, dentro il clic su PLAY (i browser vogliono un clic). Il suono va canzone
  //     -> filtro passa-basso -> volume -> casse e analizzatore. L'analizzatore (FFT) divide il suono
  //     in frequenze; filtro e volume servono quando la mano ferma il tempo.
  ensureCtx() {
    // created inside the PLAY click (browsers require a gesture)
    if (!this.ac) {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.an = this.ac.createAnalyser();
      this.an.fftSize = 2048;
      this.an.smoothingTimeConstant = 0.45;
      this.freq = new Uint8Array(this.an.frequencyBinCount);
      this.prev = new Uint8Array(this.an.frequencyBinCount);
      // songs → filter and volume (used by the hold) → speakers and analyser
      this.lp = this.ac.createBiquadFilter();
      this.lp.type = "lowpass";
      this.lp.frequency.value = 22000;
      this.lp.Q.value = 0.8;
      this.vol = this.ac.createGain();
      this.lp.connect(this.vol);
      this.vol.connect(this.an);
      this.vol.connect(this.ac.destination);
    }
    if (this.ac.state === "suspended") this.ac.resume();
  },

  // ---- THE SONGS — LE CANZONI ----
  // EN: load() downloads a song in pieces with a for loop, to show the percentage, and keeps it.
  //     decode() turns it into playable sound and keeps only the last two in memory (a Map).
  //     voiceFor() creates one playing song with its own volume. start() plays the first song and
  //     downloads the others in the background with forEach. stop() fades out. change() is async: it
  //     waits for the next song, then the old one slows down and fades out while the new one fades in
  //     at the same point of the shared timeline, so the songs feel like layers of the same walk.
  //
  // IT: load() scarica una canzone a pezzi con un ciclo for, per mostrare la percentuale, e la
  //     conserva. decode() la trasforma in suono riproducibile e tiene in memoria solo le ultime due
  //     (una Map). voiceFor() crea una canzone in riproduzione con il suo volume. start() fa partire
  //     la prima canzone e scarica le altre in sottofondo con forEach. stop() la fa sfumare. change()
  //     è async: aspetta la canzone successiva, poi la vecchia rallenta e sfuma mentre la nuova entra
  //     nello stesso punto della linea temporale condivisa, così le canzoni sembrano strati della
  //     stessa camminata.
  // ---------- the songs ----------
  track(i) {
    const L = CONFIG.tracks;
    return L[U.mod(i, L.length)];
  },
  load(i, progress) {
    // the bytes of a song, downloaded once
    const file = this.track(i).file;
    if (!this.bytes[file]) {
      this.bytes[file] = fetch(file).then(async (r) => {
        if (!r.ok)
          throw new Error(r.status === 404 ? "missing" : "http " + r.status);
        const total = +r.headers.get("content-length") || 0;
        if (!r.body || !total || !progress) return r.arrayBuffer();
        const rd = r.body.getReader(),
          parts = [];
        let got = 0; // read in pieces to show the progress
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          parts.push(value);
          got += value.length;
          progress(got / total);
        }
        const all = new Uint8Array(got);
        let o = 0;
        for (const p of parts) {
          all.set(p, o);
          o += p.length;
        }
        return all.buffer;
      });
      this.bytes[file].catch(() => {
        delete this.bytes[file];
      });
    }
    return this.bytes[file];
  },
  async decode(i, progress) {
    // the playable sound; only the last two are kept in memory
    const file = this.track(i).file;
    if (this.decoded.has(file)) return this.decoded.get(file);
    const b = await this.load(i, progress);
    const buf = await this.ac.decodeAudioData(b.slice(0)); // a copy: decoding consumes the bytes
    this.decoded.set(file, buf);
    while (this.decoded.size > 2)
      this.decoded.delete(this.decoded.keys().next().value);
    return buf;
  },
  voiceFor(buf) {
    // one playing song: source → its own volume → filter
    const src = this.ac.createBufferSource(),
      g = this.ac.createGain();
    src.buffer = buf;
    src.loop = true;
    src.connect(g);
    g.connect(this.lp);
    src.playbackRate.value = Math.max(0, 1 - this.hold);
    return { src, g };
  },
  async start(progress) {
    // PLAY: the first song
    this.ensureCtx();
    const buf = await this.decode(0, progress);
    this.voice = this.voiceFor(buf);
    this.voice.src.start();
    this.cur = 0;
    this.mode = "file";
    this._hold = -1;
    this.line = 0;
    this._ctxT = this.ac.currentTime;
    this.resetTempo();
    CONFIG.tracks.forEach((t, i) => {
      if (i) this.load(i).catch(() => {});
    }); // the others download in the background
  },
  stop() {
    // back to the PLAY screen: the song fades out in a moment
    const v = this.voice;
    this.voice = null;
    this.mode = "none";
    this.line = 0;
    if (v) {
      const now = this.ac.currentTime;
      v.g.gain.setTargetAtTime(0, now, 0.12);
      v.src.stop(now + 0.6);
    }
  },
  async change(dir) {
    // +1 next song, -1 previous one; returns the new song or throws
    if (this.mode !== "file" || this.busy || CONFIG.tracks.length < 2)
      return null;
    this.busy = true;
    try {
      const i = U.mod(this.cur + dir, CONFIG.tracks.length);
      const buf = await this.decode(i);
      const now = this.ac.currentTime,
        old = this.voice,
        nv = this.voiceFor(buf);
      if (old) {
        // the old song winds down and fades out
        old.src.playbackRate.setTargetAtTime(0.25, now, 0.25);
        old.g.gain.setTargetAtTime(0, now, 0.18);
        old.src.stop(now + 1.2);
      }
      nv.g.gain.setValueAtTime(0, now);
      nv.g.gain.setTargetAtTime(1, now + 0.15, 0.35); // the new one fades in
      nv.src.start(
        now + 0.1,
        U.mod(this.line + 0.1 * this._rate, buf.duration),
      ); // same point of the line
      this.voice = nv;
      this.cur = i;
      this._hold = -1;
      this._learnUntil = this.time + 6; // the levels learn the new song quickly
      this.resetTempo();
      return this.track(i);
    } finally {
      this.busy = false;
    }
  },

  // ---- HOLD: THE TAPE STOP — HOLD: IL TAPE STOP ----
  // EN: h goes from 0 (normal) to 1 (fist closed). The shared timeline moves at the speed of the song,
  //     so it stops too. As the hand closes, the song slows down and drops in pitch like a record
  //     stopped by hand, the filter makes it more muffled and the volume fades.
  //
  // IT: h va da 0 (normale) a 1 (pugno chiuso). La linea temporale condivisa si muove alla velocità
  //     della canzone, quindi si ferma anche lei. Mentre la mano si chiude, la canzone rallenta e
  //     scende di tono come un disco frenato con la mano, il filtro la rende più ovattata e il volume
  //     sfuma.
  // 0 = playing normally, 1 = standing still (hand closed in a fist)
  setHold(h) {
    this.hold = h;
    if (this.voice) {
      // the time line moves at the speed the song is playing
      const now = this.ac.currentTime;
      this.line += Math.max(0, now - this._ctxT) * this._rate;
      this._ctxT = now;
      this._rate = Math.max(0, 1 - h);
    }
    if (!this.voice || Math.abs(h - this._hold) < 0.004) return;
    this._hold = h;
    const now = this.ac.currentTime;
    this.lp.frequency.setTargetAtTime(22000 * Math.pow(0.012, h), now, 0.04); // 22 kHz → about 260 Hz
    this.vol.gain.setTargetAtTime(1 - U.sstep(0.7, 1, h), now, 0.05);
    this.voice.src.playbackRate.setTargetAtTime(Math.max(0, 1 - h), now, 0.03); // a true tape stop
  },

  // ---- ADAPTIVE LEVELS — LIVELLI ADATTIVI ----
  // EN: Every reading is compared with the recent lowest and highest values of that song, so quiet
  //     parts read low and loud parts read high, whatever the volume. In the first seconds of a song
  //     it learns fast, then slowly, remembering about two minutes.
  //
  // IT: Ogni lettura viene confrontata con i valori più bassi e più alti recenti di quella canzone,
  //     così le parti tranquille leggono basso e quelle forti alto, qualunque sia il volume. Nei primi
  //     secondi di una canzone impara in fretta, poi lentamente, ricordando circa due minuti.
  // map a dB-like value into 0..1 against its own adaptive range
  adapt(name, v, dt) {
    const r = this.R[name] || (this.R[name] = { lo: v, hi: v + 0.05 });
    const learn = this.time < this._learnUntil; // the first seconds of a song: learn its range quickly
    const slow = (learn ? 0.002 : 0.00015) * dt,
      fast = (learn ? 0.05 : 0.006) * dt; // then it remembers the last couple of minutes
    r.hi = v > r.hi ? U.lerp(r.hi, v, fast) : U.lerp(r.hi, v, slow);
    r.lo = v < r.lo ? U.lerp(r.lo, v, fast) : U.lerp(r.lo, v, slow);
    return U.clamp(((v - r.lo) / Math.max(0.2, r.hi - r.lo)) * this.sens);
  },

  // ---- FINDING THE TEMPO — TROVARE IL TEMPO ----
  // EN: The moments when the sound "hits" (onsets) of the last 8 seconds are stored in an array. Every
  //     half second findTempo() compares this rhythm with itself shifted by different delays
  //     (autocorrelation): the delay that matches best is the time between two beats, which gives the
  //     BPM. A for loop tries every tempo from 68 to 182
  //     BPM, slightly preferring usual dance tempos. The last five results vote (median) so one wrong
  //     reading does not change the tempo. beat counts from 0 to 1 inside each beat and is pulled onto
  //     the kicks: the footsteps of the camera follow it.
  //
  // IT: I momenti in cui il suono "colpisce" (onset) degli ultimi 8 secondi vengono salvati in un
  //     array. Ogni mezzo secondo findTempo() confronta questo ritmo con se stesso spostato di ritardi
  //     diversi (autocorrelazione): il ritardo che combacia meglio è il tempo tra due battiti, che dà
  //     i BPM. Un ciclo for prova ogni tempo da 68 a 182 BPM, preferendo un po' i tempi tipici della
  //     musica dance. Gli ultimi cinque risultati votano (mediana) così una lettura sbagliata non
  //     cambia il tempo. beat conta da 0 a 1 dentro ogni battito e viene allineato ai kick: i passi
  //     della camera lo seguono.
  // ---------- tempo: autocorrelation of the onsets of the last 8 seconds ----------
  resetTempo() {
    this._on = [];
    this._bpmVotes = [];
    this._bpmFresh = true;
  },
  listenTempo(v) {
    if (!this.voice || this.hold > 0.05) return; // while the hand holds the song the tempo is not real
    const t = this.line,
      O = this._on;
    O.push(t, v);
    while (O.length > 2 && t - O[0] > 8) O.splice(0, 2);
    // the beat runs on its own and is pulled toward the kicks
    if (this._lastLine !== undefined)
      this.beat = U.mod(this.beat + ((t - this._lastLine) * this.bpm) / 60, 1);
    this._lastLine = t;
    if (t - this._bpmT > 0.5 && t - O[0] > 5) {
      this._bpmT = t;
      this.findTempo();
    }
  },
  findTempo() {
    const O = this._on,
      R = 100,
      t0 = O[O.length - 2] - 6,
      n = 6 * R,
      g = new Float32Array(n);
    let j = 0; // resample the onsets on a regular 100 Hz grid
    for (let i = 0; i < n; i++) {
      const t = t0 + i / R;
      while (j < O.length - 4 && O[j + 2] < t) j += 2;
      g[i] = O[j + 1];
    }
    let m = 0;
    for (let i = 0; i < n; i++) m += g[i];
    m /= n;
    for (let i = 0; i < n; i++) g[i] = Math.max(0, g[i] - m);
    const ac = (L) => {
      let s = 0;
      for (let i = L; i < n; i++) s += g[i] * g[i - L];
      return s / (n - L);
    };
    let best = 0,
      bestL = 0,
      sum = 0,
      cnt = 0;
    const sc = {};
    for (let L = 33; L <= 88; L++) {
      // 182 .. 68 BPM
      const bpm = (60 * R) / L,
        w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 122) / 0.6, 2)); // prefers usual dance tempi
      const v = (ac(L) + 0.5 * ac(2 * L)) * w;
      sc[L] = v;
      sum += v;
      cnt++;
      if (v > best) {
        best = v;
        bestL = L;
      }
    }
    if (!bestL || best < (1.6 * sum) / cnt) return; // not sure enough (a breakdown, no rhythm)
    const a = sc[bestL - 1] || best,
      c = sc[bestL + 1] || best,
      d = a - 2 * best + c;
    const L = bestL + (d < 0 ? (0.5 * (a - c)) / d : 0),
      est = (60 * R) / L;
    const V = this._bpmVotes;
    V.push(est);
    if (V.length > 5) V.shift();
    const med = [...V].sort((x, y) => x - y)[V.length >> 1];
    if (this._bpmFresh) {
      if (V.length >= 2) {
        this.bpm = med;
        this._bpmFresh = false;
      }
    } else this.bpm = U.lerp(this.bpm, med, 0.35);
    this.tempo = U.clamp((this.bpm - 85) / 80);
  },

  // ---- LISTENING: FREQUENCY BANDS AND KICK — ASCOLTO: BANDE DI FREQUENZA E KICK ----
  // EN: getByteFrequencyData fills an array with the energy of each frequency. band() sums a range
  //     with a for loop: bass (35 to 150 Hz), mids, highs. The kick is found with spectral flux: how
  //     much the bass jumped since the last frame, compared with its usual jump.
  //
  // IT: getByteFrequencyData riempie un array con l'energia di ogni frequenza. band() somma un
  //     intervallo con un ciclo for: bassi (da 35 a 150 Hz), medi, alti. Il kick si trova con lo
  //     spectral flux: quanto sono saliti i bassi dall'ultimo fotogramma, rispetto al loro salto
  //     abituale.
  analyse(dt) {
    if (!this.an) return { low: 0, mid: 0, high: 0, full: 0, hit: false }; // before PLAY: silence
    this.an.getByteFrequencyData(this.freq);
    const fr = this.freq,
      hz = this.ac.sampleRate / this.an.fftSize;
    const band = (f0, f1) => {
      const i0 = Math.max(1, Math.floor(f0 / hz)),
        i1 = Math.min(fr.length - 1, Math.ceil(f1 / hz));
      let s = 0;
      for (let i = i0; i <= i1; i++) s += fr[i];
      return s / (i1 - i0 + 1) / 255;
    };
    // kick: spectral flux (how much the low bins jumped since the last frame), against its own running average
    const k0 = Math.max(1, Math.floor(35 / hz)),
      k1 = Math.ceil(150 / hz);
    let flux = 0;
    for (let i = k0; i <= k1; i++) flux += Math.max(0, fr[i] - this.prev[i]);
    flux /= (k1 - k0 + 1) * 255;
    // onsets over the whole rhythm range (kick, snare, hats), for the tempo
    let on = 0;
    const o1 = Math.ceil(6000 / hz);
    for (let i = k0; i <= o1; i++)
      on += Math.max(0, fr[i] - this.prev[i]) * (i <= k1 ? 3 : 1);
    this.prev.set(fr);
    this.listenTempo(on / ((o1 - k0 + 1) * 255));
    this._fluxAvg = U.lerp(this._fluxAvg, flux, 0.04 * dt);
    const hit =
      flux > this._fluxAvg * 1.7 + 0.012 && this.time - this._lastHit > 0.2;
    for (let i = 0; i < 64; i++)
      this.spec[i] = U.clamp(
        ((fr[Math.floor(Math.pow(i / 64, 1.8) * 300) + 2] || 0) / 255) * 1.3,
      );
    return {
      low: band(35, 150),
      mid: band(250, 2500),
      high: band(4000, 14000),
      full: band(30, 16000),
      hit,
    };
  },

  // ---- FROM SOUND TO FEELINGS — DAL SUONO ALLE SENSAZIONI ----
  // EN: update() turns the raw readings into smooth values with ease (fast to rise, slow to fall).
  //     kick jumps to 1 and fades. drive measures how steadily kicks keep coming. intensity mixes
  //     bass, loudness, highs and drive. power is high only when the song is intense AND driven by the
  //     kick, so the strong light pulses only happen in the strongest moments. drop is a small state
  //     machine: after at least 4 quiet seconds, full power coming back is a drop.
  //
  // IT: update() trasforma le letture grezze in valori morbidi con ease (veloci a salire, lenti a
  //     scendere). kick salta a 1 e svanisce. drive misura quanto regolarmente arrivano i kick.
  //     intensity mescola bassi, volume, alti e drive. power è alto solo quando la canzone è intensa E
  //     guidata dal kick, così gli impulsi forti di luce arrivano solo nei momenti più forti. drop è
  //     una piccola macchina a stati: dopo almeno 4 secondi tranquilli, il ritorno della piena potenza
  //     è un drop.
  update(dt) {
    this.time += dt / 60;
    const raw = this.analyse(dt);
    const lo = this.adapt("low", raw.low, dt),
      md = this.adapt("mid", raw.mid, dt),
      hi = this.adapt("high", raw.high, dt),
      fu = this.adapt("full", raw.full, dt);
    const ease = (cur, v, up, down) =>
      U.lerp(cur, v, (v > cur ? up : down) * dt);
    this.low = ease(this.low, lo, 0.25, 0.06);
    this.mid = ease(this.mid, md, 0.25, 0.05);
    this.high = ease(this.high, hi, 0.5, 0.12);

    // kicks (none while the hand holds everything still)
    this.hit = raw.hit && lo > 0.3 && this.hold < 0.5;
    if (this.hit) {
      this._lastHit = this.time;
      const e = this.beat > 0.5 ? this.beat - 1 : this.beat; // a kick close to the beat pulls the beat onto it
      if (Math.abs(e) < 0.3) this.beat = U.mod(this.beat - e * 0.35, 1);
    }
    this.kick = Math.max(this.kick * Math.pow(0.86, dt), this.hit ? 1 : 0);
    this._kp = Math.min(
      1.3,
      this._kp * Math.pow(0.988, dt) + (this.hit ? 0.38 : 0),
    );
    this.drive = ease(this.drive, U.sstep(0.3, 0.85, this._kp), 0.05, 0.02);

    // intensity: low end and overall loudness, rising fast and falling slowly
    this._raw = ease(
      this._raw,
      0.38 * lo + 0.3 * fu + 0.14 * hi + 0.18 * this.drive,
      0.04,
      0.012,
    );
    this.intensity = U.clamp(this._raw * 1.08);
    this.power =
      U.sstep(0.55, 0.85, this.intensity) * U.sstep(0.35, 0.75, this.drive);

    // drop: full power comes back after at least four seconds without it (a breakdown, a pause before the drop)
    this.drop = false;
    if (this.power < 0.3) this._calm += dt / 60;
    else if (this.power > 0.75) {
      if (this._calm > 4) {
        this.drop = true;
        this.lift = 1;
      }
      this._calm = 0;
    }
    this.lift *= Math.pow(0.985, dt);
  },

  // ---- THE SOUND PANEL (H) — IL PANNELLO DEL SUONO (H) ----
  // EN: Draws the readings as text bars, built from an array of lines and drawn with forEach.
  //
  // IT: Disegna le letture come barre di testo, costruite da un array di righe e disegnate con
  //     forEach.
  hud(ctx, lines) {
    // the sound readings, key H
    if (!this.showHUD) return;
    const bar = (v) => "█".repeat(Math.round(U.clamp(v) * 14)).padEnd(14, "·");
    const song =
      this.mode === "file"
        ? `song ${this.cur + 1}/${CONFIG.tracks.length}  ${this.line.toFixed(0)} s  ${this.bpm.toFixed(0)} BPM${this._bpmFresh ? "?" : ""}`
        : "no music yet";
    const rows = [
      `CANOPY  ${song}  fps:${Math.round(frameRate())}`,
      `LOW       ${bar(this.low)}`,
      `MID       ${bar(this.mid)}`,
      `HIGH      ${bar(this.high)}`,
      `KICK      ${bar(this.kick)}`,
      `DRIVE     ${bar(this.drive)}`,
      `INTENSITY ${bar(this.intensity)}`,
      `POWER     ${bar(this.power)}`,
      `LIFT      ${bar(this.lift)}`,
      `HOLD      ${bar(this.hold)}`,
      ...lines,
    ];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = "11px monospace";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(4,10,8,0.62)";
    ctx.fillRect(8, 8, 360, 16 + rows.length * 14);
    ctx.fillStyle = "rgba(255,196,120,0.95)";
    rows.forEach((r, i) => ctx.fillText(r, 16, 16 + i * 14));
    ctx.restore();
  },
};
