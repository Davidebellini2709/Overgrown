// ==================================================================================================
// OVERGROWN — handtrack.js
// ==================================================================================================
// EN: Optional hand control, switched on and off with G. The webcam watches your hands with MediaPipe's
//     Gesture Recognizer (Google), which finds 21 points on each hand and recognises gestures like a thumb
//     up. Closing the hand slowly holds time: everything slows down, the music drops in pitch like a record
//     stopped by hand, and a closed fist freezes it all. Open the hand or take it away and everything
//     continues. A thumb up or a slow clap moves to the next song. Written with Claude (Anthropic).
//
// IT: Controllo opzionale con la mano, acceso e spento con G. La webcam osserva le mani con il Gesture
//     Recognizer di MediaPipe (Google), che trova 21 punti su ogni mano e riconosce gesti come il pollice
//     in su. Chiudere piano la mano ferma il tempo: tutto rallenta, la musica scende di tono come un disco
//     frenato con la mano, e un pugno chiuso blocca tutto. Aprendo la mano o togliendola, tutto riparte.
//     Un pollice in su o un battito di mani lento passa alla canzone successiva. Scritto con Claude
//     (Anthropic).
// ==================================================================================================

// ---- THE HANDTRACK OBJECT — L'OGGETTO HANDTRACK ----
// EN: One object that holds the state of the hand control: on or off, the last reading, how closed the
//     hand is, the thumb timer and the clap state. open and fist are the reference values for an open
//     hand and a fist, thumb and clap are small settings objects (how long, how sure, how far).
//
// IT: Un oggetto che contiene lo stato del controllo con la mano: acceso o spento, l'ultima lettura,
//     quanto è chiusa la mano, il timer del pollice e lo stato del battito di mani. open e fist sono i
//     valori di riferimento per mano aperta e pugno, thumb e clap sono piccoli oggetti di impostazioni
//     (quanto a lungo, quanto sicuro, quanto lontano).
const HandTrack = {
  on: false,
  busy: false,
  lm: null,
  last: 0,
  lost: 99,
  closed: 0,
  target: 0,
  open: 1.8,
  fist: 1.1, // finger ratios for an open hand and a fist
  thumb: { hold: 500, score: 0.6, pause: 1500 }, // thumb up: how long (ms), how sure, wait after one
  gesture: "",
  score: 0,
  thumbSince: 0,
  armed: true,
  nextSong: 0,
  clap: { apart: 2.0, together: 1.0, within: 1500 }, // distances in hand sizes; ms from apart to together
  apartAt: 0,
  lastTwoAt: 0,
  lastGap: 9,
  mid: null,
  gap: 0,
  noHoldUntil: 0,
  MODEL:
    "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",

  // ---- SWITCHING ON AND OFF — ACCENDERE E SPEGNERE ----
  // EN: toggle() is a small state machine: OFF, LOADING (download the model and open the camera) and
  //     ON. It is async because loading takes time, and await waits for each step. busy stops a second
  //     press while it is still loading. try / catch / finally handles errors: if the camera is not
  //     allowed, it shows a message and goes back to OFF.
  //
  // IT: toggle() è una piccola macchina a stati: SPENTO, CARICAMENTO (scarica il modello e apre la
  //     camera) e ACCESO. È async perché il caricamento richiede tempo, e await aspetta ogni
  //     passaggio. busy blocca una seconda pressione mentre sta ancora caricando. try / catch /
  //     finally gestisce gli errori: se la camera non è permessa, mostra un messaggio e torna a
  //     SPENTO.
  async toggle() {
    if (this.on) {
      this.on = false;
      Cam.close("hand");
      Cam.say("hand off", 1500);
      return;
    }
    if (this.busy) return;
    this.on = true;
    this.busy = true;
    try {
      if (!this.lm) {
        Cam.say("loading hand tracking…");
        this.lm = await Cam.tracker("GestureRecognizer", this.MODEL, {
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
      Cam.say("starting the camera…");
      await Cam.open("hand");
      if (!this.on) {
        Cam.close("hand");
        return;
      }
      Cam.say(
        "hand on: close it to hold time, thumb up for the next song",
        4000,
      );
    } catch (e) {
      console.warn("Canopy hand tracking:", e);
      Cam.say(
        (this.lm ? "camera not available" : "hand tracking could not load") +
          " (" +
          (e.name || "error") +
          ")",
        5000,
      );
      this.on = false;
      Cam.close("hand");
    } finally {
      this.busy = false;
    }
  },

  // ---- HOW CLOSED IS THE HAND — QUANTO È CHIUSA LA MANO ----
  // EN: For each of the four fingers, a for...of loop compares the distance wrist to fingertip with
  //     the distance wrist to knuckle (the numbers are MediaPipe's point numbers). An open hand gives
  //     about 1.9, a fist about 1. The average becomes a value from 0 (open) to 1 (closed).
  //
  // IT: Per ognuna delle quattro dita, un ciclo for...of confronta la distanza polso-punta con la
  //     distanza polso-nocca (i numeri sono i numeri dei punti di MediaPipe). Una mano aperta dà circa
  //     1,9, un pugno circa 1. La media diventa un valore da 0 (aperta) a 1 (chiusa).
  // how closed one hand is, 0 (open) .. 1 (fist)
  closure(L) {
    const d = (a, b) =>
      Math.hypot((a.x - b.x) * 1.33, a.y - b.y, (a.z - b.z) * 1.33); // 4:3 camera
    let s = 0;
    for (const [k, tip] of [
      [5, 8],
      [9, 12],
      [13, 16],
      [17, 20],
    ])
      s += d(L[0], L[tip]) / (d(L[0], L[k]) || 1);
    return U.clamp((this.open - s / 4) / (this.open - this.fist));
  },

  // ---- EVERY FRAME — A OGNI FOTOGRAMMA ----
  // EN: About 20 times a second it asks MediaPipe what the camera sees. forEach goes through the hands
  //     found: a thumb up does not count as a closed hand, otherwise it keeps the most closed one.
  //     Then it checks the clap and the thumb. Finally it sets Canopy.hold: a relaxed hand does
  //     nothing, then the hold follows how closed the hand is, with lerp so it changes smoothly. If no
  //     hand is seen, hold goes back to 0 and everything starts again.
  //
  // IT: Circa 20 volte al secondo chiede a MediaPipe cosa vede la camera. forEach scorre le mani
  //     trovate: un pollice in su non conta come mano chiusa, altrimenti tiene la più chiusa. Poi
  //     controlla il battito di mani e il pollice. Infine imposta Canopy.hold: una mano rilassata non
  //     fa niente, poi il blocco segue quanto è chiusa la mano, con lerp così cambia in modo morbido.
  //     Se non vede nessuna mano, hold torna a 0 e tutto riparte.
  // called every frame by the engine (with the real frame time, not the held one): sets Canopy.hold
  update(dt) {
    const now = performance.now();
    if (this.on && this.lm && Cam.ready()) {
      if (now - this.last > 50) {
        // about 20 readings a second
        this.last = now;
        let r = null;
        try {
          r = this.lm.recognizeForVideo(Cam.video, now);
        } catch (e) {}
        if (r && r.landmarks && r.landmarks.length) {
          let closed = 0,
            thumbUp = false;
          this.gesture = "";
          this.score = 0;
          r.landmarks.forEach((L, i) => {
            const g = (r.gestures[i] && r.gestures[i][0]) || {
              categoryName: "None",
              score: 0,
            };
            if (g.score > this.score) {
              this.gesture = g.categoryName;
              this.score = g.score;
            }
            if (g.categoryName === "Thumb_Up" && g.score > this.thumb.score)
              thumbUp = true; // not a fist: doesn't hold time
            else closed = Math.max(closed, this.closure(L));
          });
          this.watchClap(r.landmarks, now);
          this.closed = now < this.noHoldUntil ? 0 : closed;
          this.lost = 0; // hands meeting for a clap don't hold time
          this.watchThumb(thumbUp, now);
        } else {
          this.lost++;
          this.gesture = "";
          this.watchThumb(false, now);
        }
      }
    } else this.lost = 99;
    // a relaxed, half-open hand does nothing; from there the hold follows how closed it is
    this.target = this.lost < 4 ? U.sstep(0.25, 0.85, this.closed) : 0;
    const h = Canopy.hold;
    Canopy.hold = U.lerp(h, this.target, (this.target > h ? 0.12 : 0.08) * dt);
    if (Canopy.hold < 0.002) Canopy.hold = 0;
  },

  // ---- THUMB UP AND CLAP — POLLICE IN SU E BATTITO DI MANI ----
  // EN: watchThumb() is a state machine: the thumb must stay up for half a second to change song, then
  //     it is "disarmed" until the thumb comes down, so holding it does not skip many songs.
  //     watchClap() measures the distance between the centres of the two hands, in hand sizes: if the
  //     hands go from apart (more than 2) to together (less than 1) within 1.5 seconds, it is a clap.
  //     It also works when the two hands merge into one for the camera. clapped() changes song and
  //     waits before allowing another one.
  //
  // IT: watchThumb() è una macchina a stati: il pollice deve restare su per mezzo secondo per cambiare
  //     canzone, poi viene "disarmato" finché il pollice non si abbassa, così tenerlo alzato non salta
  //     tante canzoni. watchClap() misura la distanza tra i centri delle due mani, in grandezze di
  //     mano: se le mani passano da lontane (più di 2) a unite (meno di 1) entro 1,5 secondi, è un
  //     battito. Funziona anche quando per la camera le due mani si fondono in una. clapped() cambia
  //     canzone e aspetta prima di permetterne un altro.
  // thumb up held for half a second → next song; then the thumb has to come down before the next one
  watchThumb(up, now) {
    if (!up) {
      this.thumbSince = 0;
      if (!this.armed && now > this.nextSong) this.armed = true;
      return;
    }
    if (!this.thumbSince) this.thumbSince = now;
    if (
      this.armed &&
      now - this.thumbSince > this.thumb.hold &&
      now > this.nextSong
    ) {
      this.armed = false;
      this.nextSong = now + this.thumb.pause;
      Canopy.changeSong(1);
    }
  },
  // a slow clap: two hands seen apart, then together (or merging into one as the palms meet) → next song
  watchClap(hands, now) {
    const P = (L) => {
      const c = { x: 0, y: 0 };
      for (const k of [0, 5, 9, 13, 17]) {
        c.x += (L[k].x * 1.33) / 5;
        c.y += L[k].y / 5;
      }
      return c;
    };
    const size = (L) =>
      Math.hypot((L[0].x - L[9].x) * 1.33, L[0].y - L[9].y) || 0.1;
    if (hands.length >= 2) {
      const a = P(hands[0]),
        b = P(hands[1]),
        s = (size(hands[0]) + size(hands[1])) / 2;
      const gap = Math.hypot(a.x - b.x, a.y - b.y) / s;
      this.gap = gap;
      if (gap > this.clap.apart) this.apartAt = now;
      if (gap < 2.6) this.noHoldUntil = now + 400;
      if (
        gap < this.clap.together &&
        this.apartAt &&
        now - this.apartAt < this.clap.within
      )
        this.clapped(now);
      this.lastTwoAt = now;
      this.lastGap = gap;
      this.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, s };
    } else if (
      hands.length === 1 &&
      this.mid &&
      now - this.lastTwoAt < 300 &&
      this.lastGap < 1.8 &&
      this.apartAt &&
      now - this.apartAt < this.clap.within
    ) {
      const c = P(hands[0]); // the two hands became one where they were meeting
      if (Math.hypot(c.x - this.mid.x, c.y - this.mid.y) / this.mid.s < 1.2)
        this.clapped(now);
    }
  },
  clapped(now) {
    this.apartAt = 0;
    this.noHoldUntil = now + 600; // hands have to open again before the next clap
    if (now < this.nextSong) return;
    this.nextSong = now + this.thumb.pause;
    Canopy.changeSong(1);
  },

  // ---- READINGS AND ICON — LETTURE E ICONA ----
  // EN: info() writes a line for the H panel (gesture, how closed, thumb timer, distance between
  //     hands). badge() draws the small ring in the corner: it fills as the hand closes, and an outer
  //     ring fills while the thumb is up.
  //
  // IT: info() scrive una riga per il pannello H (gesto, quanto è chiusa, timer del pollice, distanza
  //     tra le mani). badge() disegna il piccolo anello nell'angolo: si riempie mentre la mano si
  //     chiude, e un anello esterno si riempie mentre il pollice è su.
  info() {
    // a line for the readings (key H)
    if (!this.on) return "hand  off (G)";
    if (this.lost >= 4) return "hand  not seen";
    const held = this.thumbSince
      ? Math.min(1, (performance.now() - this.thumbSince) / this.thumb.hold)
      : 0;
    return `hand  ${this.gesture || "—"} ${this.score.toFixed(2)}  closed ${this.closed.toFixed(2)}  thumb ${held.toFixed(2)}${this.armed ? "" : " (lower it)"}  hands apart ${this.gap.toFixed(1)}`;
  },

  badge(ctx, x, y) {
    // a small ring that fills as the hand closes
    const seen = this.lost < 4;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = seen
      ? "rgba(255,196,120,0.45)"
      : "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, U.TAU);
    ctx.stroke();
    if (Canopy.hold > 0.01) {
      ctx.fillStyle = "rgba(255,196,120,0.8)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, 6, -Math.PI / 2, -Math.PI / 2 + U.TAU * Canopy.hold);
      ctx.closePath();
      ctx.fill();
    }
    if (this.thumbSince && this.armed) {
      // the thumb up filling toward the next song
      const k = Math.min(
        1,
        (performance.now() - this.thumbSince) / this.thumb.hold,
      );
      ctx.strokeStyle = "rgba(255,196,120,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 9, -Math.PI / 2, -Math.PI / 2 + U.TAU * k);
      ctx.stroke();
    }
  },
};
window.HandTrack = HandTrack;
