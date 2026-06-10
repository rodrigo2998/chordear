/* Prueba de la lógica de detección sin navegador: carga app.js con un DOM
   simulado y verifica matchChord() con cromagramas sintéticos.
   (Sin "use strict": el eval directo necesita filtrar las funciones de app.js
   a este ámbito.) */
const fs = require("fs");
const path = require("path");

// --- DOM mínimo simulado ---
function fakeEl() {
  return {
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    appendChild() {},
    prepend() {},
    set innerHTML(v) {},
    set textContent(v) {},
    children: [],
  };
}
global.document = { getElementById: fakeEl, createElement: fakeEl };
global.window = {};
Object.defineProperty(global, "navigator", {
  value: { mediaDevices: {} },
  configurable: true,
});
global.performance = { now: () => 0 };

const code = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
eval(code.replace('"use strict";', ""));

// --- Casos de prueba ---
const PC = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };

function chromaOf(notes, leakage = 0.08) {
  const v = new Float32Array(12).fill(leakage);
  for (const [pc, amp] of notes) v[pc] = amp;
  return v;
}

const cases = [
  ["C",     chromaOf([[PC.C, 1], [PC.E, 0.85], [PC.G, 0.8]]), PC.C],
  ["Cm",    chromaOf([[PC.C, 1], [PC.Ds, 0.85], [PC.G, 0.8]]), PC.C],
  ["Cmaj7", chromaOf([[PC.C, 1], [PC.E, 0.8], [PC.G, 0.7], [PC.B, 0.75]]), PC.C],
  ["Cm7",   chromaOf([[PC.C, 1], [PC.Ds, 0.8], [PC.G, 0.7], [PC.As, 0.75]]), PC.C],
  ["C7",    chromaOf([[PC.C, 1], [PC.E, 0.8], [PC.G, 0.7], [PC.As, 0.75]]), PC.C],
  ["Cdim",  chromaOf([[PC.C, 1], [PC.Ds, 0.85], [PC.Fs, 0.8]]), PC.C],
  ["Caug",  chromaOf([[PC.C, 1], [PC.E, 0.85], [PC.Gs, 0.8]]), PC.C],
  ["Cm7b5", chromaOf([[PC.C, 1], [PC.Ds, 0.8], [PC.Fs, 0.75], [PC.As, 0.75]]), PC.C],
  ["Cdim7", chromaOf([[PC.C, 1], [PC.Ds, 0.8], [PC.Fs, 0.75], [PC.A, 0.75]]), PC.C],
  ["Csus4", chromaOf([[PC.C, 1], [PC.F, 0.85], [PC.G, 0.8]]), PC.C],
  ["Csus2", chromaOf([[PC.C, 1], [PC.D, 0.85], [PC.G, 0.8]]), PC.C],
  // C6 y Am7 tienen las mismas notas: el bajo decide
  ["C6",    chromaOf([[PC.C, 1], [PC.E, 0.8], [PC.G, 0.7], [PC.A, 0.75]]), PC.C],
  ["Am7",   chromaOf([[PC.A, 1], [PC.C, 0.8], [PC.E, 0.7], [PC.G, 0.75]]), PC.A],
  // Acorde de guitarra realista: E mayor con duplicaciones y fuga armónica
  ["E",     chromaOf([[PC.E, 1], [PC.Gs, 0.7], [PC.B, 0.9], [PC.Fs, 0.15]]), PC.E],
  ["G",     chromaOf([[PC.G, 1], [PC.B, 0.75], [PC.D, 0.85], [PC.A, 0.12]]), PC.G],
];

let pass = 0, fail = 0;
for (const [expected, chroma, bass] of cases) {
  const det = matchChord(chroma, bass);
  const got = det ? det.key : "(nada)";
  const ok = got === expected;
  ok ? pass++ : fail++;
  console.log(`${ok ? "✅" : "❌"} esperado ${expected.padEnd(6)} → detectado ${got}` +
    (det ? ` (score ${det.score.toFixed(3)})` : ""));
}

// Nota individual
const single = matchChord(chromaOf([[PC.E, 1]], 0.05), PC.E);
const okSingle = single && !single.isChord && single.root === PC.E;
okSingle ? pass++ : fail++;
console.log(`${okSingle ? "✅" : "❌"} nota individual E → ${single ? single.key : "(nada)"}`);

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
