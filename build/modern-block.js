// Baut renderer/modern.css – das Design "Modern" (Settings → System → Design).
// 1. Größen-System (build/modern/*.css, Datei 0-…): EINE feste Liste für Schrift, Höhen, Ecken, Abstände.
// 2. Raster: jede Regel aus style.css, die Schrift/Ecken/Abstände setzt, wird unter html.modern auf die
//    nächste erlaubte Größe gerundet – so passt auch jede Ecke, die nicht von Hand überarbeitet wurde.
// 3. Handarbeit je Etappe (build/modern/1-…, 2-…, 3-…): Leiste, Settings, Rest.
// Aufruf: node build/modern-block.js   (liest renderer/style.css, schreibt renderer/modern.css)
const fs = require('fs');
const path = require('path');
const WURZEL = path.join(__dirname, '..');
const quelle = fs.readFileSync(path.join(WURZEL, 'renderer/style.css'), 'utf8');

// ---- Das Größen-System (gleiche Werte wie in 0-system.css) ----
const SCHRIFT = [11, 13, 15, 20, 28];
const ECKEN = [8, 12, 16];
const ABSTAND = [0, 2, 4, 8, 12, 16, 24, 32];
const naechster = (liste, v) => liste.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const schrift = (v) => (v < 12 ? 11 : v < 14 ? 13 : v < 17.5 ? 15 : v < 24 ? 20 : 28);
const ecke = (v) => (v === 0 ? 0 : v <= 3 ? 999 : v >= 100 ? 999 : naechster(ECKEN, v));
const abstand = (v) => Math.sign(v) * naechster(ABSTAND, Math.abs(v));
const px = (wert, f) => wert.replace(/(-?\d*\.?\d+)px/g, (_, z) => f(parseFloat(z)) + 'px');

// Code-Stellen behalten Monospace, alles andere wird Inter
const CODE = /code|pre\b|log|befehl|kommando|cmd|xterm|\.term\b|pfad|n-notizen|textarea|quelle|diff/i;

const EIGENSCHAFTEN = {
  'font-size': (w) => px(w, schrift),
  'border-radius': (w) => px(w, ecke),
  'border-top-left-radius': (w) => px(w, ecke), 'border-top-right-radius': (w) => px(w, ecke),
  'border-bottom-left-radius': (w) => px(w, ecke), 'border-bottom-right-radius': (w) => px(w, ecke),
  gap: (w) => px(w, abstand), 'row-gap': (w) => px(w, abstand), 'column-gap': (w) => px(w, abstand),
  padding: (w) => px(w, abstand), 'padding-top': (w) => px(w, abstand), 'padding-bottom': (w) => px(w, abstand),
  'padding-left': (w) => px(w, abstand), 'padding-right': (w) => px(w, abstand),
  'padding-inline': (w) => px(w, abstand), 'padding-block': (w) => px(w, abstand),
};

// Kommentare raus, dann Regeln lesen (eine Ebene @media/@supports, @keyframes überspringen)
function regeln(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const aus = [];
  let i = 0;
  const lies = (bis, rahmen) => {
    while (i < bis) {
      const auf = css.indexOf('{', i);
      if (auf < 0 || auf >= bis) return;
      const kopf = css.slice(i, auf).trim();
      let tiefe = 1, j = auf + 1;
      while (j < css.length && tiefe) { if (css[j] === '{') tiefe++; else if (css[j] === '}') tiefe--; j++; }
      const innen = css.slice(auf + 1, j - 1);
      if (/^@(media|supports)/.test(kopf)) { const alt = i; i = auf + 1; lies(j - 1, kopf); i = j; void alt; continue; }
      if (!kopf.startsWith('@')) aus.push({ rahmen, sel: kopf, decl: innen });
      i = j;
    }
  };
  lies(css.length, null);
  return aus;
}
const teile = (s, trenner) => {
  const r = []; let t = 0, start = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '(') t++; else if (c === ')') t--;
    else if (c === trenner && !t) { r.push(s.slice(start, k)); start = k + 1; }
  }
  r.push(s.slice(start));
  return r.map((x) => x.trim()).filter(Boolean);
};
const vorne = (sel) => {
  if (/^:root\b/.test(sel)) return sel.replace(/^:root/, 'html.modern');
  if (/^html\b/.test(sel)) return sel.replace(/^html/, 'html.modern');
  return 'html.modern ' + sel;
};

let raster = '';
let n = 0;
for (const r of regeln(quelle)) {
  const neu = [];
  for (const d of teile(r.decl, ';')) {
    const k = d.indexOf(':');
    if (k < 0) continue;
    const name = d.slice(0, k).trim().toLowerCase();
    let wert = d.slice(k + 1).trim();
    if (name.startsWith('--')) continue;
    if (EIGENSCHAFTEN[name]) { neu.push(`${name}: ${EIGENSCHAFTEN[name](wert)}`); continue; }
    if (name === 'font') {
      // Kurzform "600 12px var(--mono)": Größe runden, Mono nur an Code-Stellen
      wert = wert.replace(/(-?\d*\.?\d+)px/, (_, z) => schrift(parseFloat(z)) + 'px');
      if (!CODE.test(r.sel)) wert = wert.replace('var(--mono)', 'var(--sans)');
      neu.push(`font: ${wert}`);
      continue;
    }
    if (name === 'text-transform' && /uppercase/.test(wert)) { neu.push('text-transform: none', 'letter-spacing: 0'); continue; } // Modern: Sätze statt GROSSBUCHSTABEN
    if (name === 'font-family' && /var\(--mono\)/.test(wert) && !CODE.test(r.sel)) neu.push('font-family: var(--sans)');
  }
  if (!neu.length) continue;
  const sel = teile(r.sel, ',').map(vorne).join(', ');
  const regel = `${sel} { ${neu.join('; ')}; }`;
  raster += r.rahmen ? `${r.rahmen} { ${regel} }\n` : regel + '\n';
  n++;
}

// ---- Bedienelemente: gleiche Listen wie build/bedien-block.js (EIN Design pro Art), hier in Modern-Maßen ----
const bq = fs.readFileSync(path.join(__dirname, 'bedien-block.js'), 'utf8');
const L = {};
for (const m of bq.matchAll(/const (TEXT|SYMBOL|HAUPT|SEG|CHIPS|SELECTS|FELDER|MENUES|FENSTER|KARTEN|ZEILEN) = (\[[\s\S]*?\]);/g)) L[m[1]] = eval(m[2]);
const is = (liste) => `:is(${liste.join(', ')})`;
const M = (sel) => `html.modern ${sel}`;
const ALLE = is([...L.TEXT, ...L.SYMBOL, '.ag-wahl button.ja']);
const bedien = `
/* 1 Klick-Knopf: Pille 36, weich gefüllt · Hauptaktion creme · Gefahr rot getönt */
${M(ALLE)} { height: var(--h-m); min-height: var(--h-m); padding: 0 var(--a-4); border: 1px solid transparent; border-radius: var(--r-pille); background: var(--bg3); color: var(--text); font: 500 var(--s-2)/1 var(--sans); }
${M(ALLE)}:hover:not(:disabled) { background: var(--f-4); border-color: transparent; color: var(--weiss); }
${M(ALLE)}.an { background: #333; border-color: transparent; color: var(--weiss); }
${M(ALLE)}${is(L.HAUPT)} { background: var(--creme); border-color: var(--creme); color: var(--auf-creme); font-weight: 600; }
${M(ALLE)}${is(L.HAUPT)}:hover:not(:disabled) { background: #fff; border-color: #fff; color: var(--auf-creme); }
${M(ALLE)}.sicher, ${M(ALLE)}.app-weg:hover:not(:disabled) { color: var(--rot); background: color-mix(in srgb, var(--rot) 10%, transparent); border-color: transparent; }
${M(ALLE)}.sicher:hover:not(:disabled) { background: color-mix(in srgb, var(--rot) 18%, transparent); }
${M(ALLE)}[data-zustand="frage"] { color: var(--gelb); background: color-mix(in srgb, var(--gelb) 12%, transparent); border-color: transparent; }
/* 2 Symbol-Knopf: Kreis 36, ohne Fläche bis zum Drüberfahren */
${M(ALLE)}${is(L.SYMBOL)} { width: var(--h-m); min-width: var(--h-m); padding: 0; background: transparent; color: var(--leise); font-size: var(--s-3); }
${M(ALLE)}${is(L.SYMBOL)}:hover:not(:disabled) { background: var(--bg3); color: var(--weiss); }
/* 3 Umschalter: Pille, der Zeiger ist eine creme Pille */
${M(is(L.SEG))} { gap: var(--a-1); padding: var(--a-1); min-height: var(--h-m); background: var(--bg3); border: 0; border-radius: var(--r-pille); }
${M(is(L.SEG))}::before { background: var(--creme); border: 0; border-radius: var(--r-pille); }
${M(is(L.SEG))} > button { height: var(--h-s); padding: 0 var(--a-3); border-radius: var(--r-pille); color: var(--leise); font: 500 var(--s-2)/1 var(--sans); transition: color .25s, transform .12s var(--k-feder); }
${M(is(L.SEG))} > button.an { color: var(--auf-creme); }
${M(is(L.SEG))}:not(.seg-bereit) > button.an { background: var(--creme); }
/* 4 Auswahl-Chip: Pille 28 */
${M(is(L.CHIPS))} { height: var(--h-s); padding: 0 var(--a-3); border: 1px solid transparent; background: var(--bg3); color: var(--leise); font: 500 var(--s-2)/1 var(--sans); }
${M(is(L.CHIPS))}:hover { border-color: transparent; background: var(--f-4); color: var(--text); }
${M(is(L.CHIPS))}.an { background: var(--creme); border-color: var(--creme); color: var(--auf-creme); }
/* 5 Drop-down: Pille 36, Liste als runde Karte */
${M(is(L.SELECTS))} { height: var(--h-m); padding: 0 var(--a-3) 0 var(--a-4); border: 1px solid transparent; border-radius: var(--r-pille); background: var(--bg3); font: 500 var(--s-2) var(--sans); }
${M(is(L.SELECTS))}:hover { border-color: transparent; background: var(--f-4); }
${M(is(L.SELECTS))}:open { border-color: #3a3a3a; }
${M(is(L.SELECTS))}::picker(select) { padding: var(--a-1); border-radius: var(--r-l); background: #1b1b1b; border-color: var(--linie); }
${M(is(L.SELECTS))} option { padding: var(--a-2) var(--a-3); border-radius: var(--r-m); font-size: var(--s-2); }
${M(is(L.FELDER))} { height: var(--h-m); padding: 0 var(--a-3); border-radius: var(--r-m); background: var(--bg2); border-color: var(--linie); font: var(--s-2) var(--sans); }
/* Menüs, Fenster, Karten, Listenzeilen */
${M(is(L.MENUES))} { border-radius: var(--r-l); background: #1b1b1b; border-color: var(--linie); }
${M(is(L.FENSTER))} { border-radius: var(--r-l); }
${M(is(L.KARTEN))} { border-radius: var(--r-l); }
${M(is(L.ZEILEN))} { border-radius: var(--r-m); border-color: transparent; }
${M(is(L.ZEILEN))}:hover { background: var(--bg3); border-color: transparent; }
${M(is(L.ZEILEN))}.an { background: var(--bg3); border-color: transparent; }
/* 8 Häkchen: rundes Kästchen 16, creme wenn an */
html.modern input[type=checkbox]:not(.schalter > input) { border-radius: 4px; /* Ausnahme: 8 waere bei 16 px ein Kreis */  border-color: #4a4a4a; }
html.modern input[type=checkbox]:not(.schalter > input):checked { background-color: var(--creme); border-color: var(--creme); }
/* 7 Schalter: creme wenn an */
html.modern .schalter span { background: var(--f-4); border-color: transparent; }
html.modern .schalter input:checked + span { background: var(--creme); border-color: var(--creme); }
/* 9 Regler: dicke Pillen-Spur 28, creme gefüllt bis zur Knopfmitte, Knopf sitzt IN der Spur */
@property --wf { syntax: '<number>'; inherits: false; initial-value: 0; }
html.modern input[type=range] { height: var(--h-s); border-radius: var(--r-pille); transition: --wert .15s ease-out, --wf .15s ease-out;
  --mitte: calc(var(--wert) + var(--kh) * (1 - 2 * var(--wf))); /* Mitte des Knopfs */
  /* Fuellung = Pille mit runder Kappe hinter dem Knopf (wie im Mockup), nicht in der Knopfmitte abgeschnitten */
  background: radial-gradient(circle var(--kh) at var(--mitte) 50%, var(--fuell, var(--creme)) calc(var(--kh) - .5px), transparent var(--kh)),
    linear-gradient(to right, var(--fuell, var(--creme)) var(--mitte), var(--f-4) 0); }
html.modern input[type=range]::-webkit-slider-thumb { width: var(--h-s); height: var(--h-s); border: 3px solid transparent; background: #fff padding-box; box-shadow: inset 0 0 0 1px #0000002e; transition: transform .2s var(--k-feder); }
html.modern input[type=range]:hover::-webkit-slider-thumb { transform: scale(1.08); box-shadow: inset 0 0 0 1px #0000002e; }
html.modern input[type=range]:active::-webkit-slider-thumb { transform: scale(1.16); box-shadow: inset 0 0 0 1px #0000002e; }
html.modern input[type=range]:focus-visible::-webkit-slider-thumb { box-shadow: inset 0 0 0 1px #0000002e, 0 0 0 3px #ffffff40; }
html.modern .stufen-regler { height: var(--h-s); }
html.modern .stufen-regler input[type=range] { height: var(--h-s); }
html.modern .stufen-regler input[type=range]::-webkit-slider-thumb { width: var(--h-s); height: var(--h-s); }
html.modern .stufen-regler i { background: #3a3a3a; }
html.modern .stufen-regler i.an { background: #0e0e0e40; }
html.modern .stufen-regler.amb input[type=range] { --fuell: #fff; /* die Classic-Regel (Bernstein) ist spezifischer -> Hintergrund hier neu setzen */
  background: radial-gradient(circle var(--kh) at var(--mitte) 50%, var(--fuell, var(--creme)) calc(var(--kh) - .5px), transparent var(--kh)),
    linear-gradient(to right, var(--fuell, var(--creme)) var(--mitte), var(--f-4) 0); }
html.modern .stufen-regler.amb i.an { background: #0e0e0e40; }
`;

// ---- Icons der Settings-Seitenleiste (16 px, Linien) ----
const ICONS = {
  allgemein: 'M4 7h10M18 7h2M14 5v4M4 17h2M10 17h10M6 15v4',
  agenten: 'M7 9h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM12 5v4M9.5 14h.01M14.5 14h.01',
  clis: 'M5 7l4 4-4 4M12 17h7',
  apps: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  system: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 20h6M12 16v4',
  meine: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  laden: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  downloads: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  cowork: 'M6 5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8l-4 4V7a2 2 0 0 1 2-2z',
  konten: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5',
  stats: 'M5 20V11M12 20V4M19 20v-7',
};
const svgUrl = (d) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;
const icons = Object.entries(ICONS).map(([t, d]) => `html.modern .bib-tabs button[data-tab="${t}"] { --ico: ${svgUrl(d)}; }`).join('\n');

const hand = (muster) => fs.readdirSync(path.join(__dirname, 'modern')).filter((d) => muster.test(d)).sort()
  .map((d) => `/* ---------- ${d} ---------- */\n` + fs.readFileSync(path.join(__dirname, 'modern', d), 'utf8').trim() + '\n').join('\n');

const aus = `/* ========== Design "Modern" ==========
   Erzeugt von build/modern-block.js – NICHT von Hand ändern.
   Hand-Teile: build/modern/*.css · Raster: ${n} Regeln aus style.css auf das Größen-System gerundet.
   Schrift ${SCHRIFT.join('/')} · Ecken ${ECKEN.join('/')}/Pille · Abstände ${ABSTAND.filter(Boolean).join('/')} */

${hand(/^0-/)}
/* ---------- Raster aus style.css ---------- */
${raster}
/* ---------- Bedienelemente (aus den Listen in bedien-block.js) ---------- */${bedien}
${hand(/^[1-9]-/)}
/* ---------- Icons Settings ---------- */
${icons}
`;
fs.writeFileSync(path.join(WURZEL, 'renderer/modern.css'), aus);
console.log(`modern.css: ${n} Raster-Regeln, ${aus.length} Zeichen`);
