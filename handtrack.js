// CANOPY — handtrack.js
// Optional: hand gestures. Press G to switch it on, G again to switch it off.
//
//   HOLD TIME — close your hand. The more it closes, the more everything slows down: the walk, the fog, the
//   light, the animals, and the music, which drops in pitch like a record slowed by hand, gets muffled and
//   fades. With a closed fist everything stands still, for as long as you keep it closed. Open the hand, or
//   take it out of the picture, and everything starts again from where it was.
//   Head tracking (key C) keeps working while time is held: you can look around the frozen forest.
//
//   NEXT SONG — thumb up, held for about half a second (lower it before the next one),
//               or a slow clap: both hands apart in front of the camera, then palms together.
//
//   How closed the hand is: for each finger, the distance from the wrist to the fingertip compared with
//   the distance from the wrist to the knuckle (about 1.9 with an open hand, about 1 with a fist).
//   The thumb up is recognised by MediaPipe's gesture model (Google), which also tells it apart from a fist.
//   Needs camera.js (the shared webcam and MediaPipe). Key H shows what the camera sees.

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
