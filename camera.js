// ==================================================================================================
// OVERGROWN — camera.js
// ==================================================================================================
// EN: The webcam, shared by the head control (C) and the hand control (G). There is only one camera
//     stream for both: it opens when the first one is switched on and closes when both are off. It also
//     loads MediaPipe (Google's library for face and hand tracking) the first time it is needed. All the
//     tracking happens in the browser and no image leaves the computer. Written with Claude (Anthropic).
//
// IT: La webcam, condivisa dal controllo con la testa (C) e da quello con la mano (G). C'è un solo flusso
//     della camera per entrambi: si apre quando si accende il primo e si chiude quando sono spenti tutti e
//     due. Carica anche MediaPipe (la libreria di Google per seguire viso e mani) la prima volta che serve.
//     Tutto il riconoscimento avviene nel browser e nessuna immagine lascia il computer. Scritto con Claude
//     (Anthropic).
// ==================================================================================================

// ---- THE CAM OBJECT — L'OGGETTO CAM ----
// EN: One object that manages the camera. users is a Set (a list without duplicates) of who is using
//     it: 'head', 'hand' or both. note is a short message shown in the corner, say() sets it for a few
//     seconds.
//
// IT: Un oggetto che gestisce la camera. users è un Set (una lista senza doppioni) di chi la sta
//     usando: 'head', 'hand' o entrambi. note è un breve messaggio mostrato nell'angolo, say() lo
//     imposta per qualche secondo.
const Cam = {
  VER: "0.10.14",
  video: null,
  users: new Set(),
  note: "",
  noteUntil: 0,
  _vision: null,
  _opening: null,

  // shows a short message in the bottom right corner of the canvas
  say(text, ms = 0) {
    this.note = text;
    this.noteUntil = ms ? performance.now() + ms : 0;
  },

  // ---- LOADING MEDIAPIPE — CARICARE MEDIAPIPE ----
  // EN: vision() downloads the MediaPipe library only once and keeps the promise, so head and hand
  //     share it. tracker() creates a face or hand tracker: it tries the graphics card (GPU) first
  //     and, if that fails, uses the processor (CPU), so it works on more computers.
  //
  // IT: vision() scarica la libreria MediaPipe una sola volta e tiene la promise, così testa e mano la
  //     condividono. tracker() crea un riconoscitore di viso o di mano: prova prima con la scheda
  //     grafica (GPU) e, se non riesce, usa il processore (CPU), così funziona su più computer.
  vision() {
    // the MediaPipe library, loaded once
    if (!this._vision) {
      const base = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${this.VER}`;
      this._vision = (async () => {
        const vision = await import(`${base}/vision_bundle.mjs`);
        const files = await vision.FilesetResolver.forVisionTasks(
          `${base}/wasm`,
        );
        return { vision, files };
      })();
      this._vision.catch(() => {
        this._vision = null;
      });
    }
    return this._vision;
  },
  async tracker(kind, model, extra) {
    // a MediaPipe tracker; the GPU if it can, otherwise the CPU
    const { vision, files } = await this.vision();
    const opts = (d) => ({
      baseOptions: { modelAssetPath: model, delegate: d },
      runningMode: "VIDEO",
      ...extra,
    });
    try {
      return await vision[kind].createFromOptions(files, opts("GPU"));
    } catch (e) {
      return await vision[kind].createFromOptions(files, opts("CPU"));
    }
  },

  // ---- OPENING AND CLOSING THE CAMERA — APRIRE E CHIUDERE LA CAMERA ----
  // EN: open() adds the user to the Set and, if the camera is not open yet, asks the browser for
  //     permission (getUserMedia) and plays it in a hidden video element. If both head and hand ask at
  //     the same moment, they wait for the same opening. close() removes the user and switches the
  //     camera off only when nobody is using it anymore. ready() says if there is a frame to read.
  //
  // IT: open() aggiunge l'utente al Set e, se la camera non è ancora aperta, chiede il permesso al
  //     browser (getUserMedia) e la riproduce in un elemento video nascosto. Se testa e mano la
  //     chiedono nello stesso momento, aspettano la stessa apertura. close() toglie l'utente e spegne
  //     la camera solo quando non la usa più nessuno. ready() dice se c'è un fotogramma da leggere.
  async open(user) {
    this.users.add(user);
    if (this.video) return this.video;
    if (!this._opening)
      this._opening = (async () => {
        const v = document.createElement("video");
        v.playsInline = true;
        v.muted = true;
        v.srcObject = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: "user" },
          audio: false,
        });
        await v.play();
        this.video = v;
        return v;
      })().finally(() => {
        this._opening = null;
      });
    try {
      return await this._opening;
    } catch (e) {
      this.users.delete(user);
      throw e;
    }
  },
  close(user) {
    this.users.delete(user);
    if (this.users.size || !this.video) return;
    if (this.video.srcObject)
      this.video.srcObject.getTracks().forEach((t) => t.stop());
    this.video = null;
  },
  ready() {
    return this.video && this.video.readyState >= 2;
  },

  // ---- MESSAGES AND ICONS — MESSAGGI E ICONE ----
  // EN: draw() runs every frame from core.js. It removes the message when its time is over, then a
  //     for...of loop draws the small icon of each tracker that is on (the head dot, the hand ring) in
  //     the bottom right corner, and writes the message next to them.
  //
  // IT: draw() gira a ogni fotogramma da core.js. Toglie il messaggio quando il suo tempo è finito,
  //     poi un ciclo for...of disegna la piccola icona di ogni riconoscitore acceso (il puntino della
  //     testa, l'anello della mano) nell'angolo in basso a destra, e scrive il messaggio accanto.
  draw(ctx) {
    // status message + the small indicators of the trackers
    if (this.noteUntil && performance.now() > this.noteUntil) {
      this.note = "";
      this.noteUntil = 0;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    let x = width - 16;
    for (const T of [
      typeof HeadTrack !== "undefined" && HeadTrack,
      typeof HandTrack !== "undefined" && HandTrack,
    ])
      if (T && T.on && T.badge) {
        T.badge(ctx, x, height - 16);
        x -= 22;
      }
    if (this.note) {
      ctx.font = "12px Georgia, serif";
      ctx.textBaseline = "bottom";
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(236,232,218,0.8)";
      ctx.fillText(this.note, x - 6, height - 10);
    }
    ctx.restore();
  },
};
window.Cam = Cam;
