// ==================================================================================================
// OVERGROWN — headtrack.js
// ==================================================================================================
// EN: Optional head control, switched on and off with C. The webcam follows your face with MediaPipe's
//     Face Landmarker (Google), which finds hundreds of points on the face. Turning or tilting your head
//     turns the view, like looking around inside the forest: up to 35 degrees left and right and 25 up and
//     down. It only moves the view, the walk and the music go on as before. Written with Claude (Anthropic).
//
// IT: Controllo opzionale con la testa, acceso e spento con C. La webcam segue il viso con il Face
//     Landmarker di MediaPipe (Google), che trova centinaia di punti sul volto. Girare o inclinare la
//     testa gira la vista, come guardarsi intorno dentro la foresta: fino a 35 gradi a destra e sinistra e
//     25 in alto e in basso. Muove solo la vista, la camminata e la musica continuano come prima. Scritto
//     con Claude (Anthropic).
// ==================================================================================================

// ---- THE HEADTRACK OBJECT — L'OGGETTO HEADTRACK ----
// EN: One object with the state of the head control: on or off, the latest reading (raw), the centre
//     found during calibration (zero) and the samples array used to find it. range is the maximum
//     angle, dead is a small zone in the middle where tiny movements are ignored, gain is how
//     sensitive it is.
//
// IT: Un oggetto con lo stato del controllo con la testa: acceso o spento, l'ultima lettura (raw), il
//     centro trovato durante la calibrazione (zero) e l'array samples usato per trovarlo. range è
//     l'angolo massimo, dead è una piccola zona al centro dove i movimenti minimi vengono ignorati,
//     gain è quanto è sensibile.
const HeadTrack = {
  on: false,
  busy: false,
  lm: null,
  last: 0,
  lost: 0,
  raw: { x: 0, y: 0 },
  zero: null,
  samples: [],
  range: { yaw: (35 * Math.PI) / 180, pitch: (25 * Math.PI) / 180 },
  dead: 0.04,
  gain: { x: 2.4, y: 4 },
  MODEL:
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",

  // ---- SWITCHING ON AND OFF — ACCENDERE E SPEGNERE ----
  // EN: toggle() is a small state machine: OFF, LOADING (download the face model, open the camera),
  //     CALIBRATING and ON. It uses async / await because loading takes time, and try / catch to show
  //     a message if the camera is not available.
  //
  // IT: toggle() è una piccola macchina a stati: SPENTO, CARICAMENTO (scarica il modello del viso,
  //     apre la camera), CALIBRAZIONE e ACCESO. Usa async / await perché il caricamento richiede
  //     tempo, e try / catch per mostrare un messaggio se la camera non è disponibile.
  async toggle() {
    if (this.on) {
      this.on = false;
      Cam.close("head");
      Cam.say("");
      return;
    }
    if (this.busy) return;
    this.on = true;
    this.busy = true;
    this.zero = null;
    this.samples = [];
    try {
      if (!this.lm) {
        Cam.say("loading face tracking…");
        this.lm = await Cam.tracker("FaceLandmarker", this.MODEL, {
          numFaces: 1,
        });
      }
      Cam.say("starting the camera…");
      await Cam.open("head");
      if (!this.on) {
        Cam.close("head");
        return;
      } // C pressed again while it was loading
      Cam.say("look at the screen: calibrating…");
    } catch (e) {
      console.warn("Canopy head tracking:", e);
      Cam.say(
        (this.lm ? "camera not available" : "face tracking could not load") +
          " (" +
          (e.name || "error") +
          ")",
        5000,
      );
      this.on = false;
      Cam.close("head");
    } finally {
      this.busy = false;
    }
  },

  // ---- READING THE HEAD — LEGGERE LA TESTA ----
  // EN: About 18 times a second it asks MediaPipe for the face. It compares the nose with the middle
  //     of the eyes: when you turn, the nose moves sideways; when you nod, it moves up or down.
  //     Dividing by the size of the face makes it work at any distance from the screen. CALIBRATION:
  //     the first 18 readings go into the samples array, and their average (reduce) becomes the
  //     centre, so the position you have when you press C is "straight ahead". Then the difference
  //     from the centre, minus the dead zone, becomes an angle. lerp moves the view slowly toward it,
  //     and if the face is lost the view drifts back to the centre.
  //
  // IT: Circa 18 volte al secondo chiede a MediaPipe il viso. Confronta il naso con il punto in mezzo
  //     agli occhi: quando giri la testa il naso si sposta di lato, quando annuisci si sposta su o
  //     giù. Dividere per la grandezza del viso lo fa funzionare a qualsiasi distanza dallo schermo.
  //     CALIBRAZIONE: le prime 18 letture vanno nell'array samples, e la loro media (reduce) diventa
  //     il centro, così la posizione che hai quando premi C è "dritto davanti". Poi la differenza dal
  //     centro, meno la zona morta, diventa un angolo. lerp sposta la vista piano verso di esso, e se
  //     il viso si perde la vista torna lentamente al centro.
  // called every frame by the engine: how far the view should turn
  update(dt) {
    const out = Canopy.head || (Canopy.head = { yaw: 0, pitch: 0 });
    let ty = 0,
      tp = 0;
    if (this.on && this.lm && Cam.ready()) {
      const now = performance.now();
      if (now - this.last > 55) {
        // about 18 readings a second is plenty
        this.last = now;
        let f = null;
        try {
          const r = this.lm.detectForVideo(Cam.video, now);
          f = r.faceLandmarks && r.faceLandmarks[0];
        } catch (e) {}
        if (f) {
          const nose = f[1],
            le = f[33],
            re = f[263],
            top = f[10],
            chin = f[152];
          const eyeW = Math.hypot(re.x - le.x, re.y - le.y) || 0.1,
            faceH = Math.hypot(chin.x - top.x, chin.y - top.y) || 0.2;
          this.raw.x = (nose.x - (le.x + re.x) / 2) / eyeW; // nose against the eyes: turning
          this.raw.y = (nose.y - (le.y + re.y) / 2) / faceH; // nose against the eyes: nodding
          this.lost = 0;
          if (!this.zero) {
            // the first second of readings is the centre
            this.samples.push({ ...this.raw });
            if (this.samples.length >= 18) {
              const avg = (k) =>
                this.samples.reduce((s, p) => s + p[k], 0) /
                this.samples.length;
              this.zero = { x: avg("x"), y: avg("y") };
              Cam.say("head tracking on", 2500);
            }
          }
        } else this.lost++;
      }
      if (this.zero && this.lost < 20) {
        const dz = (v) => Math.sign(v) * Math.max(0, Math.abs(v) - this.dead); // small movements are ignored
        ty =
          U.clamp(-dz(this.raw.x - this.zero.x) * this.gain.x, -1, 1) *
          this.range.yaw;
        tp =
          U.clamp(-dz(this.raw.y - this.zero.y) * this.gain.y, -1, 1) *
          this.range.pitch;
      }
    }
    out.yaw = U.lerp(out.yaw, ty, 0.06 * dt); // heavy smoothing; without a face it drifts back to centre
    out.pitch = U.lerp(out.pitch, tp, 0.06 * dt);
  },

  // ---- THE ICON — L'ICONA ----
  // EN: A small dot in the corner, amber while it sees a face.
  //
  // IT: Un puntino nell'angolo, ambra quando vede un viso.
  badge(ctx, x, y) {
    // a small dot: amber while it sees a face
    ctx.fillStyle =
      this.zero && this.lost < 20
        ? "rgba(255,196,120,0.75)"
        : "rgba(255,255,255,0.3)";
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, U.TAU);
    ctx.fill();
  },
};
window.HeadTrack = HeadTrack;
