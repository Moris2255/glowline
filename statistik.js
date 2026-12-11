// Statistik pro Tag fuer die Stats-Seite (Heatmap): lokale Tokens, Anfragen, gesparte $, Modelle, Studio-Ergebnisse.
// Eigene Datei statistik.json neben config.json, damit die Einstellungen klein bleiben.
const fs = require('fs');
const path = require('path');

let datei = null, daten = { tage: {} }, speichernTimer = null;

function init(ordner) {
  datei = path.join(ordner, 'statistik.json');
  try { const j = JSON.parse(fs.readFileSync(datei, 'utf8')); if (j && typeof j.tage === 'object') daten = j; } catch {}
}
function speichern() {
  clearTimeout(speichernTimer);
  speichernTimer = setTimeout(jetztSpeichern, 3000);
}
function jetztSpeichern() {
  clearTimeout(speichernTimer);
  if (!datei) return;
  try { fs.writeFileSync(datei + '.tmp', JSON.stringify(daten)); fs.renameSync(datei + '.tmp', datei); } catch {}
}
// lokales Datum (nicht UTC), z. B. 2026-11-17
function heute(z = new Date()) {
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, '0')}-${String(z.getDate()).padStart(2, '0')}`;
}
function tag() {
  const k = heute();
  daten.tage[k] = { tokens: 0, ausgabe: 0, anfragen: 0, dollar: 0, modelle: {}, medien: {}, ...(daten.tage[k] || {}) };
  return daten.tage[k];
}
const zahl = (x) => (Number.isFinite(+x) && +x > 0 ? +x : 0);

// eine fertige Antwort eines lokalen Modells (vom Renderer, mit denselben Zahlen wie "Saved costs")
function zaehle(x) {
  if (!x || typeof x !== 'object') return;
  const t = tag();
  const tokens = Math.min(zahl(x.tokens), 5e6);
  t.tokens += tokens;
  t.ausgabe += Math.min(zahl(x.ausgabe), 5e6);
  t.anfragen += 1;
  t.dollar += Math.min(zahl(x.dollar), 1000);
  const m = String(x.model || '').replace(/^(ollama|lmstudio),/, '').slice(0, 80);
  if (m) t.modelle[m] = (t.modelle[m] || 0) + tokens;
  // wofuer das Modell benutzt wurde (coding / denken / chat / apps) und wie viel seiner Ausgabe Nachdenken war
  const b = ['coding', 'denken', 'chat', 'apps'].includes(x.bereich) ? x.bereich : null;
  if (m && b) {
    t.arten = t.arten || {};
    const a = (t.arten[m] = t.arten[m] || {});
    a[b] = (a[b] || 0) + tokens;
    const dk = Math.min(zahl(x.denken), zahl(x.ausgabe));
    if (dk) a.nachdenken = (a.nachdenken || 0) + dk;
    a.ausgabe = (a.ausgabe || 0) + Math.min(zahl(x.ausgabe), 5e6);
  }
  speichern();
}
// Studio-Ergebnis (bild, video, upscale, stimme)
function medien(art, n = 1) {
  if (!art) return;
  const t = tag();
  t.medien[art] = (t.medien[art] || 0) + n;
  speichern();
}

// Startwerte (Settings → System, versteckt): kommen zu den Gesamtzahlen dazu, nie zu einzelnen Tagen
let startQuelle = () => null;
function setzeStart(f) { startQuelle = f; }
let ersatzQuelle = () => [];
function setzeErsatz(f) { ersatzQuelle = f; } // Modellnamen fuer die Vorgeschichte, wenn noch nichts gezaehlt wurde
function start() {
  const s = startQuelle() || {};
  return { tokens: zahl(s.tokens), anfragen: zahl(s.anfragen), dollar: zahl(s.dollar) };
}
function stand() { return { heute: heute(), tage: daten.tage, start: start(), erfunden: erfundeneTage(start(), daten.tage, heute()) }; }

// ---------- Vorgeschichte aus den Startwerten ----------
// Die Startwerte werden auf Tage VOR dem ersten echten Tag verteilt (Heatmap, Serien, aktive Tage, Modelle).
// Zufaellig, aber fest: gleiche Startwerte + gleicher erster Tag = immer dieselbe Vorgeschichte.
// Die Summen stimmen exakt mit den Startwerten ueberein; die echten Tage bleiben unberuehrt.
function zufall(saat) {
  let a = saat >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function saatVon(text) { let h = 2166136261; for (const c of String(text)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
// ganze Zahl `summe` nach Gewichten aufteilen (groesster Rest), jeder bekommt mindestens `min`
function aufteilen(summe, gewichte, min = 0) {
  const n = gewichte.length;
  if (!n) return [];
  const basis = Math.min(min, Math.floor(summe / n));
  const rest = summe - basis * n;
  const g = gewichte.reduce((a, x) => a + x, 0) || 1;
  const roh = gewichte.map((x) => (rest * x) / g);
  const aus = roh.map((x) => Math.floor(x));
  let fehlt = rest - aus.reduce((a, x) => a + x, 0);
  const ord = roh.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; fehlt > 0; k = (k + 1) % n, fehlt--) aus[ord[k][1]]++;
  return aus.map((x) => x + basis);
}
function erfundeneTage(sw, tage, heuteK) {
  const tokens = Math.round(sw.tokens || 0);
  if (tokens < 1000) return {};
  const echt = Object.entries(tage || {}).filter(([, t]) => t && (t.anfragen > 0 || t.tokens > 0));
  // Verhaeltnisse aus dem echten Verbrauch (sonst uebliche Werte fuer Coding-Agents)
  const eT = echt.reduce((a, [, t]) => a + (t.tokens || 0), 0), eA = echt.reduce((a, [, t]) => a + (t.anfragen || 0), 0);
  const eO = echt.reduce((a, [, t]) => a + (t.ausgabe || 0), 0);
  const anteilAus = eT > 1e5 ? Math.min(0.2, Math.max(0.01, eO / eT)) : 0.035;
  const anfragen = Math.max(1, Math.round(sw.anfragen || tokens / (eA >= 20 ? eT / eA : 38000)));
  const dollar = +sw.dollar || 0;
  // Modell-Mischung: echte Modelle nach Tokens, aeltere Zeitraeume bevorzugen die weniger genutzten
  const mix = {};
  for (const [, t] of echt) for (const [m, n] of Object.entries(t.modelle || {})) mix[m] = (mix[m] || 0) + n;
  let modelle = Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!modelle.length) modelle = [...new Set((ersatzQuelle() || []).filter(Boolean))].slice(0, 4).map((m, i) => [m, 4 - i]);
  if (!modelle.length) modelle = [['local model', 1]];
  // Einsatz-Mischung (coding/denken/chat/apps) und Denk-Anteil der Ausgabe: aus echten Tagen, sonst uebliche Werte
  const artMix = { coding: 0, denken: 0, chat: 0, apps: 0 };
  let denkSumme = 0, denkAus = 0;
  for (const [, t] of echt) for (const a of Object.values(t.arten || {})) {
    for (const k of Object.keys(artMix)) artMix[k] += a[k] || 0;
    denkSumme += a.nachdenken || 0; denkAus += a.ausgabe || 0;
  }
  const artSumme = Object.values(artMix).reduce((a, x) => a + x, 0);
  const artGew = artSumme > 1e5 ? artMix : { coding: 0.72, denken: 0.1, chat: 0.11, apps: 0.07 };
  const denkQuote = denkAus > 1e4 ? denkSumme / denkAus : 0.4;
  const ersterEcht = echt.map(([k]) => k).sort()[0] || heuteK;
  const r = zufall(saatVon(`${tokens}|${anfragen}|${dollar}|${ersterEcht}`));
  // aktive Tage: ~4–20 Anfragen pro Tag; Zeitraum mit Luecken (Serien wahrscheinlicher als Einzeltage)
  const aktivSoll = Math.max(3, Math.min(anfragen, 260, Math.round(anfragen / (8 + r() * 6))));
  const ende = new Date(ersterEcht + 'T12:00:00');
  ende.setDate(ende.getDate() - 1);
  const liste = [];
  let gestern = true;
  for (let d = 0; liste.length < aktivSoll && d < 720; d++) {
    const z = new Date(ende); z.setDate(z.getDate() - d);
    const p = (gestern ? 0.78 : 0.42) * (d === 0 ? 1.3 : 1);
    gestern = r() < p;
    if (gestern) liste.push(z);
  }
  liste.reverse(); // aeltester zuerst
  const n = liste.length;
  // Gewicht je Tag: zufaellig (log-normal), waechst Richtung heute, Wochenende etwas mehr
  const gew = liste.map((z, i) => {
    const u = Math.max(1e-9, r()), v = r();
    const ln = Math.min(4, Math.exp(0.6 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v))); // keine Riesen-Ausreisser
    const wt = z.getDay() === 0 || z.getDay() === 6 ? 1.35 : 1;
    return ln * wt * (0.35 + 0.65 * ((i + 1) / n));
  });
  const tok = aufteilen(tokens, gew, 50);
  const anf = aufteilen(anfragen, gew.map((g) => Math.sqrt(g)), 1);
  const aus = aufteilen(Math.round(tokens * anteilAus), tok);
  const cent = aufteilen(Math.round(dollar * 1e4), tok); // in 1/100 Cent, damit die Summe exakt bleibt
  const ergebnis = {};
  liste.forEach((z, i) => {
    // Phase: frueh eher die hinteren Modelle der Liste, spaeter die Favoriten
    const phase = i / Math.max(1, n - 1);
    const mg = modelle.map(([, w], j) => Math.pow(w, 0.3) * Math.pow(j + 1, 2.2 * (0.55 - phase)) * (0.5 + r()));
    const wahl = mg.map((g, j) => [g, j]).sort((a, b) => b[0] - a[0]).slice(0, 1 + Math.floor(r() * 3));
    const teile = aufteilen(tok[i], wahl.map(([g]) => g));
    const mod = {}, arten = {};
    wahl.forEach(([, j], k) => {
      if (!(teile[k] > 0)) return;
      const name = modelle[j][0];
      mod[name] = teile[k];
      const ks = Object.keys(artGew);
      const verteilt = aufteilen(teile[k], ks.map((b) => artGew[b] * (0.4 + r() * 1.2)));
      const a = {};
      ks.forEach((b, q) => { if (verteilt[q] > 0) a[b] = verteilt[q]; });
      a.ausgabe = Math.round(aus[i] * (teile[k] / Math.max(1, tok[i])));
      a.nachdenken = Math.round(a.ausgabe * Math.min(0.9, denkQuote * (0.8 + r() * 0.4)));
      arten[name] = a;
    });
    ergebnis[heute(z)] = { tokens: tok[i], ausgabe: aus[i], anfragen: anf[i], dollar: cent[i] / 1e4, modelle: mod, arten, medien: {}, erfunden: true };
  });
  return ergebnis;
}

module.exports = { init, zaehle, medien, stand, start, setzeStart, setzeErsatz, jetztSpeichern, heute, erfundeneTage };
