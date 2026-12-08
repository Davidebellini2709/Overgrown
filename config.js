// ==================================================================================================
// OVERGROWN — config.js
// ==================================================================================================
// EN: The settings of the whole piece, in one place. Everything that can be changed without touching the
//     engine lives here: the songs, which parts of the scene are drawn, the cycle of the day, how big the
//     world is, how often roads and animals appear, how fast the camera walks, and the colours of every
//     moment of the day. Nothing is switched by hand while it runs: everything changes by itself, and the
//     music sets the intensity.
//
// IT: Le impostazioni di tutta l'opera, in un solo posto. Qui c'è tutto quello che si può cambiare senza
//     toccare il motore: le canzoni, quali parti della scena vengono disegnate, il ciclo del giorno, quanto
//     è grande il mondo, quanto spesso compaiono strade e animali, quanto veloce cammina la camera e i
//     colori di ogni momento del giorno. Niente si cambia a mano mentre gira: tutto cambia da solo, e la
//     musica decide l'intensità.
// ==================================================================================================

// ---- CONFIG: THE SETTINGS OBJECT — CONFIG: L'OGGETTO DELLE IMPOSTAZIONI ----
// EN: CONFIG is one object made of smaller objects and arrays. tracks is an array of songs, each an
//     object with a file and a title. scene is an array of names: it decides which modules are drawn
//     and in which order, so removing a name removes that part of the scene (this is what makes the
//     piece modular). cycle is the order of the moments of the day, which loop every 300 seconds
//     starting from dawn. world sets the size of the world and how many trees, ferns and logs there
//     are. road, creatures and camera set how often things appear and how fast the camera moves; the
//     numbers in creatures are weights, so a deer (3) is more likely than a wreck (1.4).
//
// IT: CONFIG è un oggetto fatto di oggetti e array più piccoli. tracks è un array di canzoni, ognuna
//     un oggetto con un file e un titolo. scene è un array di nomi: decide quali moduli vengono
//     disegnati e in che ordine, quindi togliere un nome toglie quella parte della scena (è questo che
//     rende l'opera modulare). cycle è l'ordine dei momenti del giorno, che si ripetono ogni 300
//     secondi partendo dall'alba. world imposta la grandezza del mondo e quanti alberi, felci e
//     tronchi ci sono. road, creatures e camera decidono quanto spesso compaiono le cose e quanto
//     veloce si muove la camera; i numeri in creatures sono pesi, quindi un cervo (3) è più probabile
//     di un'auto abbandonata (1.4).
const CONFIG = {
  // the songs of the installation: mp3 files in the same folder as index.html. PLAY starts the first one;
  // with hand tracking on (key G), a thumb up or a slow clap moves to the next song.
  // Add or remove lines freely.
  tracks: [
    {
      file: "liverpool-street-in-the-rain.mp3",
      title: "Track 1",
    },
    { file: "track-2.mp3", title: "Track 2" },
    { file: "track-3.mp3", title: "Track 3" },
  ],
  render: { maxWidth: 1440 }, // internal resolution; the canvas is stretched to fit the page

  // layers, in drawing order
  scene: [
    "sky",
    "ground",
    "forest",
    "road",
    "creatures",
    "fogdrift",
    "light",
    "dust",
    "rain",
    "film",
  ],

  // the day: a loop through these moments (defined in PHASES below), each blending into the next.
  // It always starts at startAt, when PLAY is pressed.
  cycle: ["predawn", "dawn", "day", "sunset", "night"],
  cycleSeconds: 300,
  startAt: "dawn",

  world: { depth: 64, width: 90, trees: 300, ferns: 1100, logs: 30 },

  // every so often the forest opens onto a two-lane road with one building beside it
  road: {
    first: 15,
    every: [25, 40],
    buildings: ["diner", "bodyshop", "store"],
  },

  // apparitions in the forest and how often each is picked
  creatures: { deer: 3, bear: 2, crows: 2, wreck: 1.4 },

  // camera speed in metres per frame (60 fps): walk when the track is quiet, run when it is intense
  camera: {
    walk: 0.03,
    run: 0.075,
    kickPush: 0.05,
    surge: 0.08,
    wander: 0.45,
    look: 0.12,
  },
};

// ---- PHASES: THE MOMENTS OF THE DAY — PHASES: I MOMENTI DEL GIORNO ----
// EN: PHASES is an object with one entry for each state of the day: predawn, dawn, day, sunset and
//     night. Each one holds colours as arrays of three numbers [red, green, blue]: the sky (top and
//     horizon), the fog, the ground, the light that filters through the trees, and amb, how lit the
//     forest is. sun says where the sun is, how strong it is and how much the clouds hide it. These
//     colours were chosen from my photographs of the Pacific Northwest: the low amber sun of dawn, the
//     soft grey of an overcast day, the warm haze of sunset, the blue green of night. core.js blends
//     smoothly from one phase to the next.
//
// IT: PHASES è un oggetto con una voce per ogni stato del giorno: predawn, dawn, day, sunset e night.
//     Ognuna contiene colori come array di tre numeri [rosso, verde, blu]: il cielo (in alto e
//     all'orizzonte), la nebbia, il suolo, la luce che filtra tra gli alberi e amb, quanto è
//     illuminata la foresta. sun dice dov'è il sole, quanto è forte e quanto lo nascondono le nuvole.
//     Questi colori sono stati scelti dalle mie fotografie del Pacific Northwest: il sole basso e
//     ambra dell'alba, il grigio morbido di una giornata coperta, la foschia calda del tramonto, il
//     blu verde della notte. core.js sfuma in modo morbido da una fase all'altra.
// ---------------------------------------------------------------------------------------------
// MOMENTS OF THE DAY — colours and sun. Add one here and put its name in CONFIG.cycle.
//   sky      [top, horizon]          fog     fog colour            ground  forest floor colour
//   amb      multiplier on every painted object (how lit the forest is)
//   light    colour of the light that filters through the trees (rims, rays, motes)
//   sun      az: left/right of the way the camera walks (radians), el: height above the horizon,
//            power: how strong, cloudy: how much the clouds hide it (0..1)
// ---------------------------------------------------------------------------------------------
const PHASES = {
  predawn: {
    // blue hour: cold, still, almost no light
    sky: [
      [16, 22, 34],
      [58, 70, 86],
    ],
    fog: [52, 64, 78],
    ground: [12, 15, 18],
    amb: [0.36, 0.42, 0.52],
    light: [150, 172, 210],
    sun: { az: -0.5, el: -0.03, power: 0.15, cloudy: 0.6 },
  },
  dawn: {
    // low amber sun cutting through the trunks, pink-grey mist
    sky: [
      [46, 52, 66],
      [214, 168, 128],
    ],
    fog: [150, 138, 128],
    ground: [30, 26, 22],
    amb: [0.78, 0.7, 0.64],
    light: [246, 188, 128],
    sun: { az: -0.3, el: 0.05, power: 1, cloudy: 0.25 },
  },
  day: {
    // overcast Pacific Northwest day: soft grey, light breaks now and then
    sky: [
      [104, 114, 118],
      [186, 192, 188],
    ],
    fog: [150, 158, 156],
    ground: [34, 38, 32],
    amb: [0.86, 0.9, 0.88],
    light: [240, 222, 180],
    sun: { az: 0.12, el: 0.5, power: 0.6, cloudy: 0.8 },
  },
  sunset: {
    // amber light low on the horizon, long rays, warm haze
    sky: [
      [48, 46, 56],
      [226, 150, 76],
    ],
    fog: [144, 116, 92],
    ground: [28, 22, 18],
    amb: [0.74, 0.62, 0.52],
    light: [246, 172, 96],
    sun: { az: 0.32, el: 0.04, power: 1, cloudy: 0.25 },
  },
  night: {
    // dark blue-green; the moon is faint, neon signs take over
    sky: [
      [6, 11, 16],
      [26, 38, 44],
    ],
    fog: [32, 44, 50],
    ground: [7, 9, 10],
    amb: [0.24, 0.3, 0.36],
    light: [140, 170, 200],
    sun: { az: -0.15, el: 0.35, power: 0.25, cloudy: 0.5 },
  },
};
