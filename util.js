// ==================================================================================================
// OVERGROWN — util.js
// ==================================================================================================
// EN: Small tools shared by every other file: maths, colours, noise, offscreen canvases, and the system that
//     turns every painted tree, animal or building into a "sprite" made of glowing particles. This file is
//     loaded first, because all the others use it. Written with Claude (Anthropic).
//
// IT: Piccoli strumenti condivisi da tutti gli altri file: matematica, colori, rumore, canvas fuori schermo
//     e il sistema che trasforma ogni albero, animale o edificio dipinto in uno "sprite" fatto di particelle
//     luminose. Questo file viene caricato per primo, perché tutti gli altri lo usano. Scritto con Claude
//     (Anthropic).
// ==================================================================================================

// ---- THE U OBJECT: MATHS AND COLOUR — L'OGGETTO U: MATEMATICA E COLORE ----
// EN: U is an object full of small functions used everywhere. rand and pick give random numbers or a
//     random item of an array. lerp moves a value toward another (used for all the smooth movements),
//     clamp keeps a value inside limits, sstep is a smooth curve from 0 to 1. Colours are arrays [r,
//     g, b]: mix blends two, mul makes one darker or brighter, rgba turns it into text for the canvas.
//     wrap and mod make the world repeat. weighted picks a key at random according to its weight, with
//     a for...of loop (used for tree species and creatures).
//
// IT: U è un oggetto pieno di piccole funzioni usate ovunque. rand e pick danno numeri casuali o un
//     elemento casuale di un array. lerp sposta un valore verso un altro (usato per tutti i movimenti
//     morbidi), clamp tiene un valore dentro dei limiti, sstep è una curva morbida da 0 a 1. I colori
//     sono array [r, g, b]: mix ne mescola due, mul ne rende uno più scuro o più chiaro, rgba lo
//     trasforma in testo per il canvas. wrap e mod fanno ripetere il mondo. weighted sceglie una
//     chiave a caso secondo il suo peso, con un ciclo for...of (usato per le specie degli alberi e per
//     le creature).
const U = {
  TAU: Math.PI * 2,
  rand(a = 1, b) {
    return b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  },
  pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  },
  gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  }, // soft bell, -1..1
  lerp(a, b, t) {
    return a + (b - a) * t;
  },
  clamp(v, a = 0, b = 1) {
    return v < a ? a : v > b ? b : v;
  },
  smooth(v) {
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    return v * v * (3 - 2 * v);
  },
  sstep(e0, e1, x) {
    return U.smooth((x - e0) / (e1 - e0));
  },
  mix(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  },
  mul(c, k) {
    return [c[0] * k, c[1] * k, c[2] * k];
  },
  rgba(c, a = 1) {
    return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a < 0 ? 0 : a > 1 ? 1 : a.toFixed(3)})`;
  },
  wrap(v, p) {
    return ((((v + p / 2) % p) + p) % p) - p / 2;
  }, // into -p/2 .. p/2
  mod(v, p) {
    return ((v % p) + p) % p;
  }, // into 0 .. p
  canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  },
  weighted(obj) {
    // pick a key of {name: weight}
    const keys = Object.keys(obj).filter((k) => obj[k] > 0);
    let r = Math.random() * keys.reduce((s, k) => s + obj[k], 0);
    for (const k of keys) {
      r -= obj[k];
      if (r <= 0) return k;
    }
    return keys[0];
  },
};

// ---- NOISE — RUMORE ----
// EN: The heart of everything procedural. U.noise gives smooth random values: close points give close
//     values, so shapes and movements look natural instead of jittery (like p5's noise(), but written
//     here so it works the same with every p5 version). It uses typed arrays filled with for loops: a
//     shuffled table and random values. U.fbm adds several layers of noise at smaller and smaller
//     scales (fractal noise), which gives the natural detail of moss, clouds, fog and bark.
//
// IT: Il cuore di tutto ciò che è procedurale. U.noise dà valori casuali morbidi: punti vicini danno
//     valori vicini, così forme e movimenti sembrano naturali invece che tremolanti (come noise() di
//     p5, ma scritto qui così funziona uguale con ogni versione di p5). Usa array tipizzati riempiti
//     con cicli for: una tabella mescolata e valori casuali. U.fbm somma più strati di rumore a scale
//     sempre più piccole (rumore frattale), che dà il dettaglio naturale di muschio, nuvole, nebbia e
//     corteccia.
// ---------- value noise (no dependency on p5, so it behaves the same with p5 1.x and 2.x) ----------
(() => {
  const P = new Uint16Array(512),
    G = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    P[i] = i;
    G[i] = Math.random();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [P[i], P[j]] = [P[j], P[i]];
  }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const f = (t) => t * t * (3 - 2 * t);
  U.noise = (x, y = 0) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      u = f(x - xi),
      v = f(y - yi),
      X = xi & 255,
      Y = yi & 255;
    const a = G[P[P[X] + Y]],
      b = G[P[P[X + 1] + Y]],
      c = G[P[P[X] + Y + 1]],
      d = G[P[P[X + 1] + Y + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  U.fbm = (x, y = 0, oct = 4) => {
    let s = 0,
      a = 0.5,
      n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * U.noise(x, y);
      n += a;
      x *= 2.03;
      y *= 2.03;
      a *= 0.5;
    }
    return s / n;
  };
})();

// ---- THE BATCH CLASS — LA CLASSE BATCH ----
// EN: A class that makes painting fast. A tree is made of tens of thousands of small strokes: drawing
//     them one by one would be very slow. Batch groups them by colour in a Map (key = colour, value =
//     one Path2D with all the strokes of that colour). flush() then draws each group at once with a
//     for...of loop, so a whole tree costs a few dozen drawing calls. ckey rounds colours so similar
//     colours share the same group.
//
// IT: Una classe che rende veloce la pittura. Un albero è fatto di decine di migliaia di piccoli
//     tratti: disegnarli uno per uno sarebbe lentissimo. Batch li raggruppa per colore in una Map
//     (chiave = colore, valore = un Path2D con tutti i tratti di quel colore). flush() poi disegna
//     ogni gruppo in una volta sola con un ciclo for...of, così un intero albero costa poche decine di
//     chiamate di disegno. ckey arrotonda i colori così colori simili finiscono nello stesso gruppo.
// ---------- batched strokes: thousands of small marks drawn with a handful of fills ----------
// Used by the painters: marks of similar colour go into the same Path2D, so painting a tree costs
// a few dozen canvas calls instead of tens of thousands.
class Batch {
  constructor() {
    this.b = new Map();
  }
  line(key, x0, y0, x1, y1) {
    this.get(key).moveTo(x0, y0);
    this.get(key).lineTo(x1, y1);
  }
  dot(key, x, y, r) {
    const p = this.get(key);
    p.moveTo(x + r, y);
    p.arc(x, y, r, 0, U.TAU);
  }
  get(key) {
    let p = this.b.get(key);
    if (!p) {
      p = new Path2D();
      this.b.set(key, p);
    }
    return p;
  }
  // key format: 'S|r,g,b|alpha|width' for strokes, 'F|r,g,b|alpha' for fills
  flush(ctx) {
    for (const [key, p] of this.b) {
      const [mode, col, a, w] = key.split("|");
      if (mode === "S") {
        ctx.strokeStyle = `rgba(${col},${a})`;
        ctx.lineWidth = +w;
        ctx.lineCap = "round";
        ctx.stroke(p);
      } else {
        ctx.fillStyle = `rgba(${col},${a})`;
        ctx.fill(p);
      }
    }
    this.b.clear();
  }
}
const ckey = (c, steps = 10) =>
  c.map((v) => Math.round(U.clamp(v, 0, 255) / steps) * steps).join(","); // quantised colour

// ---- SPRITES: FROM PAINTING TO PARTICLES — SPRITE: DALLA PITTURA ALLE PARTICELLE ----
// EN: A sprite is a picture painted once at the start, measured in metres, with its own colours, a
//     light mask (the parts that catch the sun from behind) and sometimes a glowing layer. create()
//     makes an empty one. soften() blurs it a little for soft, painterly edges. particlize() is where
//     the TouchDesigner / Treehugger look comes from: two nested for loops go through every pixel,
//     keep only a sparse stipple of points over a faint ghost of the shape, dissolve the base into the
//     ground mist, and save a point cloud that is drawn up close, like a LiDAR scan. tint() and
//     update() re-colour all the sprites with the light of the moment of the day, a couple per frame
//     so it never slows down. draw() places a sprite on screen with its size, mirror and sway.
//
// IT: Uno sprite è un'immagine dipinta una volta all'inizio, misurata in metri, con i suoi colori, una
//     maschera di luce (le parti che prendono il sole da dietro) e a volte uno strato luminoso.
//     create() ne crea uno vuoto. soften() lo sfoca un po' per bordi morbidi e pittorici. particlize()
//     è da dove viene l'estetica TouchDesigner / Treehugger: due cicli for annidati scorrono ogni
//     pixel, tengono solo una puntinatura rada di punti sopra un fantasma leggero della forma,
//     sciolgono la base nella foschia a terra e salvano una nuvola di punti che viene disegnata da
//     vicino, come una scansione LiDAR. tint() e update() ricolorano tutti gli sprite con la luce del
//     momento del giorno, un paio per fotogramma così non rallenta mai. draw() posiziona uno sprite
//     sullo schermo con la sua grandezza, specchiatura e oscillazione.
// ---------- sprites ----------
// A sprite is a picture painted once at start-up, in metres (k pixels per metre), standing on a ground anchor.
//   a  albedo (its own colours, kept as pixel data)
//   b  the albedo multiplied by the current ambient light (re-made slowly as the day changes)
//   l  light mask: the parts that catch light from behind (rims, needle tips, moss). Re-coloured with the light colour.
//   e  optional emissive layer (neon, lit windows): never tinted
const Sprites = {
  all: [],
  key: "",
  amb: [1, 1, 1],
  lit: [255, 255, 255],
  cursor: 0,
  create(wm, hm, k, axm, aym = 0.3) {
    const w = Math.max(2, Math.ceil(wm * k)),
      h = Math.max(2, Math.ceil(hm * k));
    const sp = {
      w,
      h,
      k,
      ax: axm * k,
      ay: h - aym * k,
      a: U.canvas(w, h),
      l: U.canvas(w, h),
    };
    sp.A = sp.a.getContext("2d");
    sp.L = sp.l.getContext("2d");
    sp.X = (xm) => sp.ax + xm * k;
    sp.Y = (ym) => sp.ay - ym * k;
    return sp;
  },
  soften(cv, amount) {
    // a cheap blur laid back over itself: soft, painterly edges
    if (amount <= 0) return;
    const t = U.canvas(cv.width / 3, cv.height / 3),
      x = t.getContext("2d"),
      c = cv.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(cv, 0, 0, t.width, t.height);
    c.save();
    c.globalAlpha = amount;
    c.imageSmoothingQuality = "high";
    c.drawImage(t, 0, 0, cv.width, cv.height);
    c.restore();
  },
  // turns a painted sprite into particles: a sparse stipple of points over a faint ghost of the shape,
  // bases dissolving into the ground mist, and a point cloud kept for drawing up close (like a LiDAR scan)
  particlize(sp, o) {
    const { w, h, k } = sp,
      ad = sp.A.getImageData(0, 0, w, h),
      d = ad.data,
      ld = sp.L.getImageData(0, 0, w, h),
      l = ld.data;
    let n = 0;
    for (let q = 3; q < d.length; q += 4) if (d[q] > 90) n++;
    const sample = Math.min(1, (o.points || 2200) / Math.max(1, n)),
      pts = [];
    for (let j = 0; j < h; j++) {
      const ym = (sp.ay - j) / k,
        base = o.base ? U.lerp(0.15, 1, U.sstep(-0.1, o.base, ym)) : 1;
      for (let i = 0; i < w; i++) {
        const q = 4 * (j * w + i),
          a = d[q + 3];
        if (!a && !l[q + 3]) continue;
        const keep = Math.random() < o.keep;
        if (a > 90 && Math.random() < sample)
          pts.push([(i - sp.ax) / k, ym, l[q + 3] > 50 ? 1 : 0]);
        d[q + 3] = a * (keep ? U.rand(0.75, 1) : o.ghost) * base;
        if (keep) {
          d[q] *= 1.15;
          d[q + 1] *= 1.15;
          d[q + 2] *= 1.15;
        }
        l[q + 3] =
          l[q + 3] * (Math.random() < o.keep * 1.4 ? 1.25 : 0.12) * base;
      }
    }
    sp.A.putImageData(ad, 0, 0);
    sp.L.putImageData(ld, 0, 0);
    sp.pts = pts;
  },
  finish(
    sp,
    soft = 0.35,
    part = { keep: 0.45, ghost: 0.5, base: 1.2, points: 4200 },
  ) {
    this.soften(sp.a, soft);
    this.soften(sp.l, soft * 1.4);
    if (part) this.particlize(sp, part);
    sp.ad = sp.A.getImageData(0, 0, sp.w, sp.h); // albedo pixels, kept for re-tinting
    sp.b = U.canvas(sp.w, sp.h);
    sp.tk = "";
    delete sp.A;
    delete sp.L;
    sp.a = null;
    this.all.push(sp);
    this.tint(sp);
    return sp;
  },
  tint(sp) {
    const src = sp.ad.data,
      out = new ImageData(sp.w, sp.h),
      d = out.data,
      [r, g, b] = this.amb;
    for (let i = 0; i < src.length; i += 4) {
      d[i] = src[i] * r;
      d[i + 1] = src[i + 1] * g;
      d[i + 2] = src[i + 2] * b;
      d[i + 3] = src[i + 3];
    }
    sp.b.getContext("2d").putImageData(out, 0, 0);
    const x = sp.l.getContext("2d");
    x.globalCompositeOperation = "source-in";
    x.fillStyle = U.rgba(this.lit);
    x.fillRect(0, 0, sp.w, sp.h);
    x.globalCompositeOperation = "source-over";
    sp.tk = this.key;
  },
  // called every frame: re-tints at most `budget` sprites whose colours are out of date
  update(amb, lit, budget = 2) {
    const q = (v) => Math.round(v * 40) / 40,
      ql = (v) => Math.round(v / 8) * 8;
    this.amb = amb.map(q);
    this.lit = lit.map(ql);
    this.key = this.amb.join() + "/" + this.lit.join();
    for (let n = 0, i = 0; n < budget && i < this.all.length; i++) {
      const sp = this.all[(this.cursor = (this.cursor + 1) % this.all.length)];
      if (sp.tk !== this.key) {
        this.tint(sp);
        n++;
      }
    }
  },
  // draw one layer of a sprite standing on (sx, gy), sc = screen pixels per sprite pixel, shear = sway
  draw(ctx, img, sp, sx, gy, sc, flip = 1, shear = 0) {
    ctx.setTransform(
      sc * flip,
      0,
      -shear * sc,
      sc,
      sx - flip * sp.ax * sc + shear * sp.ay * sc,
      gy - sp.ay * sc,
    );
    ctx.drawImage(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  },
};
