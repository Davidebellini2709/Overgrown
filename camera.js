// CANOPY — camera.js
// The webcam, shared by head tracking (headtrack.js, key C) and hand tracking (handtrack.js, key G).
// One camera stream for both, opened when the first of them is switched on and closed when both are off.
// Face and hand tracking: MediaPipe Tasks Vision (Google), loaded from a CDN the first time it is needed.
// Nothing leaves the computer. The page must be served over https (or from localhost).

const Cam = {
  VER: '0.10.14',
  video: null, users: new Set(), note: '', noteUntil: 0, _vision: null, _opening: null,

  // shows a short message in the bottom right corner of the canvas
  say(text, ms = 0) { this.note = text; this.noteUntil = ms ? performance.now() + ms : 0; },

  vision() {                                               // the MediaPipe library, loaded once
    if (!this._vision) {
      const base = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${this.VER}`;
      this._vision = (async () => {
        const vision = await import(`${base}/vision_bundle.mjs`);
        const files = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
        return { vision, files };
      })();
      this._vision.catch(() => { this._vision = null; });
    }
    return this._vision;
  },
  async tracker(kind, model, extra) {                      // a MediaPipe tracker; the GPU if it can, otherwise the CPU
    const { vision, files } = await this.vision();
    const opts = d => ({ baseOptions: { modelAssetPath: model, delegate: d }, runningMode: 'VIDEO', ...extra });
    try { return await vision[kind].createFromOptions(files, opts('GPU')); }
    catch (e) { return await vision[kind].createFromOptions(files, opts('CPU')); }
  },

  async open(user) {
    this.users.add(user);
    if (this.video) return this.video;
    if (!this._opening) this._opening = (async () => {
      const v = document.createElement('video');
      v.playsInline = true; v.muted = true;
      v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
      await v.play();
      this.video = v; return v;
    })().finally(() => { this._opening = null; });
    try { return await this._opening; } catch (e) { this.users.delete(user); throw e; }
  },
  close(user) {
    this.users.delete(user);
    if (this.users.size || !this.video) return;
    if (this.video.srcObject) this.video.srcObject.getTracks().forEach(t => t.stop());
    this.video = null;
  },
  ready() { return this.video && this.video.readyState >= 2; },

  draw(ctx) {                                              // status message + the small indicators of the trackers
    if (this.noteUntil && performance.now() > this.noteUntil) { this.note = ''; this.noteUntil = 0; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    let x = width - 16;
    for (const T of [typeof HeadTrack !== 'undefined' && HeadTrack, typeof HandTrack !== 'undefined' && HandTrack])
      if (T && T.on && T.badge) { T.badge(ctx, x, height - 16); x -= 22; }
    if (this.note) {
      ctx.font = '12px Georgia, serif'; ctx.textBaseline = 'bottom'; ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(236,232,218,0.8)'; ctx.fillText(this.note, x - 6, height - 10);
    }
    ctx.restore();
  }
};
window.Cam = Cam;
