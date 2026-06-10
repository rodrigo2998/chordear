/* ===========================================================
   ChordEar — Detector de acordes de guitarra en tiempo real
   Pipeline: micrófono → FFT → saliencia por nota → cromagrama
   → comparación con plantillas de acordes → suavizado temporal
   =========================================================== */

"use strict";

/* ---------- Teoría musical ---------- */

const NOTE_NAMES_EN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_NAMES_ES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];

// Nombre de la función armónica de cada intervalo (semitonos desde la fundamental)
const INTERVAL_LABEL = {
  0: "Fundamental",
  1: "9ª menor",
  2: "9ª / 2ª",
  3: "3ª menor",
  4: "3ª mayor",
  5: "4ª justa",
  6: "5ª disminuida",
  7: "5ª justa",
  8: "5ª aumentada",
  9: "6ª / 13ª",
  10: "7ª menor",
  11: "7ª mayor",
};

// Calidades de acorde: símbolo, intervalos (semitonos desde la fundamental),
// lectura en español y pesos por nota para la comparación.
const CHORD_QUALITIES = [
  { symbol: "",      name: "mayor",                     intervals: [0, 4, 7] },
  { symbol: "m",     name: "menor",                     intervals: [0, 3, 7] },
  { symbol: "dim",   name: "disminuido",                intervals: [0, 3, 6] },
  { symbol: "aug",   name: "aumentado",                 intervals: [0, 4, 8] },
  { symbol: "sus2",  name: "suspendido 2ª",             intervals: [0, 2, 7] },
  { symbol: "sus4",  name: "suspendido 4ª",             intervals: [0, 5, 7] },
  { symbol: "5",     name: "quinta (power chord)",      intervals: [0, 7] },
  { symbol: "7",     name: "séptima (dominante)",       intervals: [0, 4, 7, 10] },
  { symbol: "maj7",  name: "mayor séptima",             intervals: [0, 4, 7, 11] },
  { symbol: "m7",    name: "menor séptima",             intervals: [0, 3, 7, 10] },
  { symbol: "m7b5",  name: "semidisminuido",            intervals: [0, 3, 6, 10] },
  { symbol: "dim7",  name: "disminuido séptima",        intervals: [0, 3, 6, 9] },
  { symbol: "mMaj7", name: "menor con séptima mayor",   intervals: [0, 3, 7, 11] },
  { symbol: "6",     name: "sexta",                     intervals: [0, 4, 7, 9] },
  { symbol: "m6",    name: "menor sexta",               intervals: [0, 3, 7, 9] },
  { symbol: "add9",  name: "mayor con novena añadida",  intervals: [0, 2, 4, 7] },
];

// Peso de cada intervalo dentro de la plantilla: la 3ª y la 7ª definen la
// calidad del acorde, la 5ª es la nota más prescindible.
function intervalWeight(semitones) {
  if (semitones === 0) return 1.0;                 // fundamental
  if (semitones === 3 || semitones === 4) return 1.0;  // tercera
  if (semitones === 10 || semitones === 11) return 0.95; // séptima
  if (semitones === 7) return 0.75;                // quinta justa
  return 0.9;
}

// Pre-construye las 12 × N plantillas (vector de 12 dimensiones, normalizado)
const TEMPLATES = [];
for (let root = 0; root < 12; root++) {
  for (const q of CHORD_QUALITIES) {
    const vec = new Float32Array(12);
    for (const iv of q.intervals) {
      vec[(root + iv) % 12] = intervalWeight(iv);
    }
    let norm = 0;
    for (let i = 0; i < 12; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    for (let i = 0; i < 12; i++) vec[i] /= norm;
    TEMPLATES.push({ root, quality: q, vec, size: q.intervals.length });
  }
}

function chordReading(root, quality) {
  return `${NOTE_NAMES_ES[root]} ${quality.name}`;
}

/* ---------- Parámetros de análisis ---------- */

const FFT_SIZE = 16384;          // ~2.9 Hz de resolución a 48 kHz
const MIDI_LOW = 40;             // E2 (6ª cuerda al aire)
const MIDI_HIGH = 76;            // E5 (1ª cuerda, traste 12)
const HARMONICS = 4;             // armónicos sumados en la saliencia
const HARMONIC_DECAY = 0.8;
const ANALYSIS_INTERVAL_MS = 90;
const RMS_GATE = 0.006;          // umbral de silencio
const CHROMA_SMOOTH = 0.65;      // suavizado exponencial del cromagrama
const ACTIVE_NOTE_THRESHOLD = 0.32; // bin activo respecto al máximo
const MIN_SCORE = 0.62;          // confianza mínima para mostrar acorde
const STABILITY_FRAMES = 7;      // ventana de votación
const STABILITY_NEEDED = 4;      // frames iguales requeridos
const SILENCE_HOLD_MS = 1500;    // cuánto se mantiene el acorde tras el silencio

/* ---------- Estado ---------- */

let audioCtx = null;
let analyser = null;
let mediaStream = null;
let timer = null;
let running = false;

let freqData = null;
let timeData = null;
let smoothedChroma = new Float32Array(12);
let recentDetections = [];   // últimos N resultados para votación
let lastSoundTime = 0;
let displayedChordKey = null;
let noiseGate = RMS_GATE;   // se recalibra al iniciar según el ruido ambiente
let calibrating = false;

/* ---------- Referencias UI ---------- */

const $ = (id) => document.getElementById(id);
const btnStart = $("btnStart");
const levelBar = $("levelBar");
const confidenceBar = $("confidenceBar");
const chordSymbolEl = $("chordSymbol");
const chordReadingEl = $("chordReading");
const chordQualityEl = $("chordQuality");
const notesRowEl = $("notesRow");
const chromaBarsEl = $("chromaBars");

// Construye las 12 barras del cromagrama
const chromaBarFills = [];
for (let i = 0; i < 12; i++) {
  const col = document.createElement("div");
  col.className = "chroma-col";
  const barWrap = document.createElement("div");
  barWrap.className = "chroma-bar-wrap";
  const fill = document.createElement("div");
  fill.className = "chroma-bar-fill";
  barWrap.appendChild(fill);
  const label = document.createElement("div");
  label.className = "chroma-label";
  label.textContent = NOTE_NAMES_EN[i];
  col.appendChild(barWrap);
  col.appendChild(label);
  chromaBarsEl.appendChild(col);
  chromaBarFills.push(fill);
}

/* ---------- Captura de audio ---------- */

btnStart.addEventListener("click", () => (running ? stop() : start()));

async function start() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
  } catch (err) {
    chordReadingEl.textContent =
      "No se pudo acceder al micrófono. Revisa los permisos del navegador.";
    return;
  }

  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const source = audioCtx.createMediaStreamSource(mediaStream);

  // Filtro contra ruido: pasa-altos quita retumbe grave (ventiladores, golpes
  // de mesa) y pasa-bajos quita el siseo agudo. La guitarra vive entre
  // ~82 Hz (E2) y ~2.6 kHz (armónicos útiles), así que nada musical se pierde.
  const highpass = audioCtx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 70;
  highpass.Q.value = 0.7;

  const lowpass = audioCtx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 4000;
  lowpass.Q.value = 0.7;

  analyser = audioCtx.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  analyser.smoothingTimeConstant = 0.5;
  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(analyser);

  freqData = new Float32Array(analyser.frequencyBinCount);
  timeData = new Float32Array(analyser.fftSize);
  smoothedChroma.fill(0);
  recentDetections = [];
  displayedChordKey = null;

  running = true;
  btnStart.textContent = "⏹ Detener";
  btnStart.classList.add("active");

  // Calibración: mide el ruido ambiente ~1 s y ajusta el umbral de silencio,
  // para que ventiladores o murmullo de fondo no disparen detecciones falsas.
  calibrating = true;
  chordReadingEl.textContent = "Calibrando ruido ambiente… no toques aún";
  const ambientSamples = [];
  const calibTimer = setInterval(() => {
    if (!analyser) return clearInterval(calibTimer);
    analyser.getFloatTimeDomainData(timeData);
    let rms = 0;
    for (let i = 0; i < timeData.length; i++) rms += timeData[i] * timeData[i];
    ambientSamples.push(Math.sqrt(rms / timeData.length));
    if (ambientSamples.length >= 10) {
      clearInterval(calibTimer);
      ambientSamples.sort((a, b) => a - b);
      const ambient = ambientSamples[Math.floor(ambientSamples.length / 2)];
      noiseGate = Math.max(RMS_GATE, ambient * 2.2);
      calibrating = false;
      chordReadingEl.textContent = "Escuchando… toca un acorde";
    }
  }, 100);

  timer = setInterval(analyzeFrame, ANALYSIS_INTERVAL_MS);
}

function stop() {
  running = false;
  clearInterval(timer);
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  if (audioCtx) audioCtx.close();
  audioCtx = analyser = mediaStream = null;
  btnStart.textContent = "🎤 Comenzar a escuchar";
  btnStart.classList.remove("active");
  levelBar.style.width = "0%";
}

/* ---------- Análisis por frame ---------- */

function analyzeFrame() {
  if (!running || !analyser || calibrating) return;

  analyser.getFloatTimeDomainData(timeData);
  let rms = 0;
  for (let i = 0; i < timeData.length; i++) rms += timeData[i] * timeData[i];
  rms = Math.sqrt(rms / timeData.length);
  levelBar.style.width = Math.min(100, rms * 600) + "%";

  const now = performance.now();
  if (rms < noiseGate) {
    if (now - lastSoundTime > SILENCE_HOLD_MS) clearDisplay();
    return;
  }
  lastSoundTime = now;

  analyser.getFloatFrequencyData(freqData);
  const chroma = computeChroma();

  // Suavizado temporal del cromagrama
  for (let i = 0; i < 12; i++) {
    smoothedChroma[i] =
      CHROMA_SMOOTH * smoothedChroma[i] + (1 - CHROMA_SMOOTH) * chroma.vector[i];
  }
  drawChroma(smoothedChroma);

  const detection = matchChord(smoothedChroma, chroma.bassPc);
  recentDetections.push(detection ? detection.key : null);
  if (recentDetections.length > STABILITY_FRAMES) recentDetections.shift();

  if (!detection) return;

  // Votación: el acorde debe repetirse en la ventana reciente
  const votes = recentDetections.filter((k) => k === detection.key).length;
  if (votes >= STABILITY_NEEDED && detection.key !== displayedChordKey) {
    displayedChordKey = detection.key;
    showChord(detection);
  } else if (detection.key === displayedChordKey) {
    confidenceBar.style.width = Math.round(detection.score * 100) + "%";
  }
}

/* Saliencia por nota: suma la energía del fundamental y sus armónicos,
   de modo que las notas realmente pulsadas destaquen sobre los armónicos
   sueltos de otras notas. */
function computeChroma() {
  const sampleRate = audioCtx.sampleRate;
  const binHz = sampleRate / FFT_SIZE;
  const nyquistBins = freqData.length;
  const qTone = Math.pow(2, 1 / 24); // ± cuarto de tono

  // dB → magnitud lineal comprimida (reduce el rango dinámico)
  const magAt = (freq) => {
    const lo = Math.max(1, Math.floor((freq / qTone) / binHz));
    const hi = Math.min(nyquistBins - 1, Math.ceil((freq * qTone) / binHz));
    let best = -Infinity;
    for (let b = lo; b <= hi; b++) if (freqData[b] > best) best = freqData[b];
    if (best === -Infinity || best < -100) return 0;
    return Math.pow(10, best / 20);
  };

  const vector = new Float32Array(12);
  let bassPc = -1;
  let maxSalience = 0;
  const saliences = [];

  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) {
    const f0 = 440 * Math.pow(2, (m - 69) / 12);
    let s = 0;
    for (let h = 1; h <= HARMONICS; h++) {
      const f = f0 * h;
      if (f > sampleRate / 2) break;
      s += magAt(f) * Math.pow(HARMONIC_DECAY, h - 1);
    }
    s = Math.pow(s, 0.6); // compresión: que las notas suaves cuenten
    saliences.push({ midi: m, salience: s });
    vector[m % 12] += s;
    if (s > maxSalience) maxSalience = s;
  }

  // Nota más grave con saliencia significativa → candidata a bajo
  for (const { midi, salience } of saliences) {
    if (salience > 0.45 * maxSalience) {
      bassPc = midi % 12;
      break;
    }
  }

  // Normaliza el vector al máximo
  let max = 0;
  for (let i = 0; i < 12; i++) if (vector[i] > max) max = vector[i];
  if (max > 0) for (let i = 0; i < 12; i++) vector[i] /= max;

  return { vector, bassPc };
}

/* Compara el cromagrama con todas las plantillas (similitud coseno)
   y aplica un bono si el bajo coincide con la fundamental. */
function matchChord(chroma, bassPc) {
  let norm = 0;
  for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return null;

  const activeCount = countActive(chroma);
  if (activeCount < 2) {
    // Una sola nota: no es un acorde, muestra la nota
    return singleNoteDetection(chroma);
  }

  let best = null;
  for (const t of TEMPLATES) {
    // No proponer acordes de 4 notas si apenas suenan 2, ni power chords
    // cuando claramente suenan 4 notas distintas.
    if (t.size > activeCount + 1) continue;

    let dot = 0;
    for (let i = 0; i < 12; i++) dot += chroma[i] * t.vec[i];
    let score = dot / norm;

    if (bassPc >= 0) {
      if (bassPc === t.root) score += 0.06;
      else if (t.vec[bassPc] > 0) score += 0.02; // inversión
      else score -= 0.03;
    }

    if (!best || score > best.score) best = { template: t, score };
  }

  if (!best || best.score < MIN_SCORE) return null;

  const t = best.template;
  return {
    key: NOTE_NAMES_EN[t.root] + t.quality.symbol,
    root: t.root,
    quality: t.quality,
    score: Math.min(1, best.score),
    isChord: true,
  };
}

function countActive(chroma) {
  let n = 0;
  for (let i = 0; i < 12; i++) if (chroma[i] >= ACTIVE_NOTE_THRESHOLD) n++;
  return n;
}

function singleNoteDetection(chroma) {
  let pc = 0;
  for (let i = 1; i < 12; i++) if (chroma[i] > chroma[pc]) pc = i;
  return {
    key: "note:" + NOTE_NAMES_EN[pc],
    root: pc,
    quality: null,
    score: chroma[pc],
    isChord: false,
  };
}

/* ---------- Presentación ---------- */

function showChord(det) {
  confidenceBar.style.width = Math.round(det.score * 100) + "%";
  notesRowEl.innerHTML = "";

  if (!det.isChord) {
    chordSymbolEl.textContent = NOTE_NAMES_EN[det.root];
    chordReadingEl.textContent = `Nota: ${NOTE_NAMES_ES[det.root]}`;
    chordQualityEl.textContent = "nota individual";
    addNoteChip(det.root, "Nota");
    return;
  }

  const symbol = NOTE_NAMES_EN[det.root] + det.quality.symbol;
  chordSymbolEl.textContent = symbol;
  chordReadingEl.textContent = chordReading(det.root, det.quality);
  chordQualityEl.textContent = `Calidad: ${det.quality.name}`;

  for (const iv of det.quality.intervals) {
    addNoteChip((det.root + iv) % 12, INTERVAL_LABEL[iv]);
  }
}

function addNoteChip(pc, label) {
  const chip = document.createElement("div");
  chip.className = "note-chip";
  chip.innerHTML =
    `<span class="note-name">${NOTE_NAMES_EN[pc]} · ${NOTE_NAMES_ES[pc]}</span>` +
    `<span class="note-role">${label}</span>`;
  notesRowEl.appendChild(chip);
}

function clearDisplay() {
  if (displayedChordKey === null) return;
  displayedChordKey = null;
  recentDetections = [];
  smoothedChroma.fill(0);
  chordSymbolEl.textContent = "—";
  chordReadingEl.textContent = "Escuchando… toca un acorde";
  chordQualityEl.textContent = "";
  notesRowEl.innerHTML = "";
  confidenceBar.style.width = "0%";
  drawChroma(smoothedChroma);
}

function drawChroma(chroma) {
  for (let i = 0; i < 12; i++) {
    const pct = Math.round(chroma[i] * 100);
    chromaBarFills[i].style.height = pct + "%";
    chromaBarFills[i].classList.toggle("hot", chroma[i] >= ACTIVE_NOTE_THRESHOLD);
  }
}
