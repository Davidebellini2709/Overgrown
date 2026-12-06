// CANOPY — headtrack.js
// Optional: the webcam reads the movements of the viewer's head and turns the view with them, like looking
// around inside the forest. Press C to switch it on (the position of your head at that moment becomes the
// centre) and C again to switch it off. Meant for an installation with one viewer in front of the screen.
//
//   up to 35° left / right and 25° up / down, with a dead zone in the middle and heavy smoothing.
//   It only turns the view: the walk and the music reactions go on as before.
//   Needs camera.js (the shared webcam and MediaPipe).

const HeadTrack = {
  on: false, busy: false, lm: null, last: 0, lost: 0,
  raw: { x: 0, y: 0 }, zero: null, samples: [],
  range: { yaw: 35 * Math.PI / 180, pitch: 25 * Math.PI / 180 }, dead: 0.04, gain: { x: 2.4, y: 4 },
  MODEL: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',

  async toggle() {
    if (this.on) { this.on = false; Cam.close('head'); Cam.say(''); return; }
    if (this.busy) return;
    this.on = true; this.busy = true; this.zero = null; this.samples = [];
    try {
      if (!this.lm) { Cam.say('loading face tracking…'); this.lm = await Cam.tracker('FaceLandmarker', this.MODEL, { numFaces: 1 }); }
      Cam.say('starting the camera…');
      await Cam.open('head');
      if (!this.on) { Cam.close('head'); return; }               // C pressed again while it was loading
      Cam.say('look at the screen: calibrating…');
    } catch (e) {
      console.warn('Canopy head tracking:', e);
      Cam.say((this.lm ? 'camera not available' : 'face tracking could not load') + ' (' + (e.name || 'error') + ')', 5000);
      this.on = false; Cam.close('head');
    } finally { this.busy = false; }
  },

  // called every frame by the engine: how far the view should turn
  update(dt) {
    const out = Canopy.head || (Canopy.head = { yaw: 0, pitch: 0 });
    let ty = 0, tp = 0;
    if (this.on && this.lm && Cam.ready()) {
      const now = performance.now();
      if (now - this.last > 55) {                                // about 18 readings a second is plenty
        this.last = now;
        let f = null;
        try { const r = this.lm.detectForVideo(Cam.video, now); f = r.faceLandmarks && r.faceLandmarks[0]; } catch (e) { }
        if (f) {
          const nose = f[1], le = f[33], re = f[263], top = f[10], chin = f[152];
          const eyeW = Math.hypot(re.x - le.x, re.y - le.y) || 0.1, faceH = Math.hypot(chin.x - top.x, chin.y - top.y) || 0.2;
          this.raw.x = (nose.x - (le.x + re.x) / 2) / eyeW;        // nose against the eyes: turning
          this.raw.y = (nose.y - (le.y + re.y) / 2) / faceH;       // nose against the eyes: nodding
          this.lost = 0;
          if (!this.zero) {                                      // the first second of readings is the centre
            this.samples.push({ ...this.raw });
            if (this.samples.length >= 18) {
              const avg = k => this.samples.reduce((s, p) => s + p[k], 0) / this.samples.length;
              this.zero = { x: avg('x'), y: avg('y') };
              Cam.say('head tracking on', 2500);
            }
          }
        } else this.lost++;
      }
      if (this.zero && this.lost < 20) {
        const dz = v => Math.sign(v) * Math.max(0, Math.abs(v) - this.dead);   // small movements are ignored
        ty = U.clamp(-dz(this.raw.x - this.zero.x) * this.gain.x, -1, 1) * this.range.yaw;
        tp = U.clamp(-dz(this.raw.y - this.zero.y) * this.gain.y, -1, 1) * this.range.pitch;
      }
    }
    out.yaw = U.lerp(out.yaw, ty, 0.06 * dt);                     // heavy smoothing; without a face it drifts back to centre
    out.pitch = U.lerp(out.pitch, tp, 0.06 * dt);
  },

  badge(ctx, x, y) {                                             // a small dot: amber while it sees a face
    ctx.fillStyle = this.zero && this.lost < 20 ? 'rgba(255,196,120,0.75)' : 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, U.TAU); ctx.fill();
  }
};
window.HeadTrack = HeadTrack;
