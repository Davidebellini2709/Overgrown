// ==================================================================================================
// OVERGROWN — guide.js
// ==================================================================================================
// EN: The instructions inside the piece. After PLAY, one instruction at a time appears small in the
//     centre of the image, in the same style as the PLAY button: the command, and what it does. When
//     you use it, the instruction fades away, and 2.5 seconds later the next one appears, until the
//     list is over. It starts again every time PLAY is pressed. Written with Claude (Anthropic).
//
// IT: Le istruzioni dentro l'opera. Dopo PLAY, un'istruzione alla volta compare piccola al centro
//     dell'immagine, nello stesso stile del pulsante PLAY: il comando e cosa fa. Quando lo usi,
//     l'istruzione svanisce e 2,5 secondi dopo compare la successiva, fino alla fine della lista.
//     Riparte ogni volta che si preme PLAY. Scritto con Claude (Anthropic).
// ==================================================================================================

// ---- THE STEPS — I PASSAGGI ----
// EN: An array of steps. Each one has the command (key), what it does (text) and a done() function
//     that says when it has been used. A step can read the state at its start (s0) to notice a
//     change, for example fullscreen switched on. skip() jumps a step that makes no sense now: the
//     gestures need the hand control on. H has two steps, one to show the sound readings and one to
//     hide them again. P is not here: it would end the piece, so it is written on the site instead.
//
// IT: Un array di passaggi. Ognuno ha il comando (key), cosa fa (text) e una funzione done() che
//     dice quando è stato usato. Un passaggio può leggere lo stato all'inizio (s0) per accorgersi di
//     un cambiamento, per esempio lo schermo intero acceso. skip() salta un passaggio che ora non ha
//     senso: i gesti hanno bisogno del controllo con la mano acceso. H ha due passaggi, uno per
//     mostrare le letture del suono e uno per nasconderle di nuovo. P non c'è: chiuderebbe l'opera,
//     quindi è scritto sul sito.
const GUIDE_STEPS = [
  {
    key: "C",
    text: "head control · hold still for a second, then turn your head to look around",
    note: "keys work with the pointer over the image",
    done: () => HeadTrack.on,
  },
  {
    key: "G",
    text: "hand control · show your hand to the camera",
    done: () => HandTrack.on,
  },
  {
    key: "FIST",
    text: "close your hand slowly to slow down time · a closed fist stops image and sound",
    skip: () => !HandTrack.on,
    done: () => HandTrack.target > 0.95,
  },
  {
    key: "THUMB UP",
    text: "hold a thumb up for a second · the next song comes in",
    skip: () => !HandTrack.on,
    start: () => AUD.cur,
    done: (s0) => AUD.cur !== s0,
  },
  {
    key: "F",
    text: "fullscreen",
    start: () => !!document.fullscreenElement,
    done: (s0) => !!document.fullscreenElement !== s0,
  },
  {
    key: "H",
    text: "show the sound readings",
    done: () => AUD.showHUD,
  },
  {
    key: "H",
    text: "press H again to hide the sound readings",
    gap: 1200,
    skip: () => !AUD.showHUD,
    done: () => !AUD.showHUD,
  },
];

// ---- THE GUIDE OBJECT — L'OGGETTO GUIDE ----
// EN: A small state machine with four states: WAIT (pause before a step), IN (the step is shown and
//     waits to be used), OUT (it fades away) and END. It runs on its own clock (performance.now), so
//     it keeps going even while a fist holds time. The text is a small HTML layer over the canvas,
//     with CSS transitions for the fades and a soft dark veil behind the words, so they read on any
//     sky; pointer-events:none lets clicks pass through it.
//
// IT: Una piccola macchina a stati con quattro stati: ATTESA (pausa prima di un passaggio), DENTRO
//     (il passaggio è visibile e aspetta di essere usato), FUORI (svanisce) e FINE. Va con un orologio
//     suo (performance.now), così continua anche mentre un pugno ferma il tempo. Il testo è un piccolo
//     livello HTML sopra il canvas, con transizioni CSS per le dissolvenze e un velo scuro morbido
//     dietro le parole, così si leggono su qualsiasi cielo; pointer-events:none lascia passare i clic.
const Guide = {
  el: null,
  i: 0,
  state: "end",
  t0: 0,
  s0: null,
  armed: true,
  first: 4000, // ms after PLAY before the first instruction (the dawn comes in first)
  gap: 2500, // ms between one instruction and the next
  fade: 700, // ms of each fade

  // PLAY pressed: build the layer and start from the first step
  start() {
    this.stop();
    this.armed = false; // started for this PLAY: the watcher below will not start it again
    const d = document.createElement("div");
    // a soft dark veil in the centre, like a patch of shade in the fog, keeps the words readable
    // even on the bright sky of dawn, without a hard box around them
    d.style.cssText =
      "position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;pointer-events:none;opacity:0;transition:opacity " +
      this.fade +
      'ms ease;color:#ece8da;font-family:Georgia,"Times New Roman",serif;text-align:center;text-shadow:0 1px 2px rgba(0,0,0,.9),0 0 14px rgba(0,0,0,.8);background:radial-gradient(ellipse 42% 30% at 50% 50%,rgba(4,8,8,.72),rgba(4,8,8,.45) 45%,rgba(4,8,8,0) 100%)';
    d.innerHTML =
      '<div id="guKey" style="letter-spacing:.3em;font-size:15px;padding:12px 30px;border:1px solid rgba(255,190,110,.85);background:rgba(4,8,8,.6);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)"></div>' +
      '<div id="guText" style="font-size:13px;max-width:80%;line-height:1.6"></div>' +
      '<div id="guNote" style="font-size:11px;font-style:italic;opacity:.75"></div>';
    holderEl().appendChild(d);
    this.el = d;
    this.i = 0;
    this.state = "wait";
    this.t0 = performance.now() + this.first - this.gap;
    this.loop();
  },
  // key P or a new PLAY: remove the layer
  stop() {
    if (this.el) this.el.remove();
    this.el = null;
    this.state = "end";
  },

  // ---- THE LOOP — IL CICLO ----
  // EN: About ten times a second, requestAnimationFrame calls tick(). In WAIT it skips the steps
  //     already done (C pressed before its turn) or that make no sense, then shows the next one.
  //     In IN it checks done() and starts the fade. In OUT it waits for the fade, then goes back
  //     to WAIT for the next step.
  //
  // IT: Circa dieci volte al secondo, requestAnimationFrame chiama tick(). In ATTESA salta i
  //     passaggi già fatti (C premuto prima del suo turno) o senza senso, poi mostra il successivo.
  //     In DENTRO controlla done() e fa partire la dissolvenza. In FUORI aspetta la dissolvenza,
  //     poi torna in ATTESA per il passaggio successivo.
  loop() {
    let last = 0;
    const run = (now) => {
      if (this.state === "end" || !this.el) return;
      if (now - last > 100) {
        last = now;
        this.tick(now);
      }
      requestAnimationFrame(run);
    };
    requestAnimationFrame(run);
  },
  tick(now) {
    const st = GUIDE_STEPS[this.i];
    if (this.state === "wait") {
      if (now - this.t0 < ((st && st.gap) || this.gap)) return;
      if (!st) return this.stop(); // the list is over
      const s0 = st.start ? st.start() : null;
      if ((st.skip && st.skip()) || (st.done && st.done(s0))) {
        this.i++; // already done or not possible now: go straight to the next one
        return;
      }
      this.s0 = s0;
      this.show(st);
      this.state = "in";
      this.t0 = now;
    } else if (this.state === "in") {
      const used = st.done ? st.done(this.s0) : false;
      const over = st.showFor && now - this.t0 > st.showFor;
      const gone = st.skip && st.skip(); // e.g. the hand control switched off during a gesture
      if (used || over || gone) {
        this.el.style.opacity = 0;
        this.state = "out";
        this.t0 = now;
      }
    } else if (this.state === "out") {
      if (now - this.t0 < this.fade) return;
      this.i++;
      this.state = "wait";
      this.t0 = now;
    }
  },
  // write the step into the layer and fade it in
  show(st) {
    this.el.querySelector("#guKey").textContent = st.key;
    this.el.querySelector("#guText").textContent = st.text;
    this.el.querySelector("#guNote").textContent = st.note || "";
    this.el.style.opacity = 1;
  },
};

// ---- THE WATCHER — IL GUARDIANO ----
// EN: Four times a second, setInterval looks at the PLAY screen (Canopy.gate). When it disappears,
//     the piece has started, so the guide starts; when it comes back (key P), the guide stops and
//     waits for the next PLAY. This way guide.js works on its own, even without the two lines in
//     core.js (if core.js calls start() too, nothing is doubled).
//
// IT: Quattro volte al secondo, setInterval guarda la schermata PLAY (Canopy.gate). Quando sparisce,
//     l'opera è partita e la guida parte; quando ritorna (tasto P), la guida si ferma e aspetta il
//     PLAY successivo. Così guide.js funziona da solo, anche senza le due righe in core.js (se anche
//     core.js chiama start(), niente viene ripetuto due volte).
setInterval(() => {
  if (typeof Canopy === "undefined" || !Canopy.gate) return; // the page is still loading
  const onMenu = Canopy.gate.isConnected;
  if (onMenu) {
    if (Guide.state !== "end") Guide.stop();
    Guide.armed = true;
  } else if (Guide.armed) Guide.start();
}, 250);
