// Glowline im Terminal: Cowork mit "gl" oder "glowline".
// Laeuft mit Glowlines eigenem Programm (ELECTRON_RUN_AS_NODE) und spricht mit der laufenden App ueber 127.0.0.1
// (terminal.js). Die App macht die Arbeit (Modelle, Studio, Grafikkarte) – hier ist nur Ein- und Ausgabe.
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const tty = require('tty');
const os = require('os');
const { spawn } = require('child_process');
const A = require('./agent.js'); // Werkzeuge des Coding-Agenten
const F = require('./farben.js'); // Syntax-Farben

// ---------- Argumente ----------
const argv = process.argv.slice(2);
let apiDatei = path.join(process.env.APPDATA || os.homedir(), 'Glowline', 'terminal.json');
let appExe = null;
const freieArgs = [];
let nurAusgabe = false;
let EINGEBETTET = false; // laeuft als Tab im Glowline-Fenster: die Werte-Leiste und Updates zeigt das Fenster selbst
let START_MODUS = ''; // ⚙ Settings → CLIs → Start mode (auto / plan)
let START_MODELL = ''; // im Fenster gewaehltes Modell (z. B. Cloud chain) – bleibt ueber Neustarts des Tabs
let START_FORTSETZEN = ''; // Seitenleiste "History": diese gespeicherte Sitzung gleich weiterfuehren
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--api') apiDatei = argv[++i];
  else if (a === '--app') appExe = argv[++i];
  else if (a === '-p' || a === '--print') nurAusgabe = true;
  else if (a === '--eingebettet') EINGEBETTET = true;
  else if (a === '--modus') START_MODUS = argv[++i] || '';
  else if (a === '--modell') START_MODELL = argv[++i] || '';
  else if (a === '--fortsetzen') START_FORTSETZEN = argv[++i] || '';
  else if (a === '-h' || a === '--help' || a === '/?') { hilfeText(); process.exit(0); }
  else if (a === '-v' || a === '--version') { const k = liesApi(); console.log('Glowline Code' + (k && k.version ? ' ' + k.version : '')); process.exit(0); }
  else freieArgs.push(a);
}
function hilfeText() {
  console.log(`Glowline Code – Cowork in your terminal

  gl                    start a chat
  gl "question"         start a chat with this message
  gl -p "question"      answer once and exit (good for scripts)

In the chat: type / for commands, drag an image in to attach it,
hold Space to talk instead of typing, Esc stops an answer,
Ctrl+O opens the last result, Ctrl+C twice exits.`);
}
function liesApi() { try { return JSON.parse(fs.readFileSync(apiDatei, 'utf8')); } catch { return null; } }

const IST_TTY = !!process.stdout.isTTY && !nurAusgabe;
if (!IST_TTY) nurAusgabe = true;
const FARBE = !process.env.NO_COLOR && !!process.stdout.isTTY;
const out = (s) => process.stdout.write(s);

// ---------- Farben ----------
const rgb = (r, g, b) => (FARBE ? `\x1b[38;2;${r};${g};${b}m` : '');
const bgRgb = (r, g, b) => (FARBE ? `\x1b[48;2;${r};${g};${b}m` : '');
const C = {
  hell: rgb(235, 232, 227), text: rgb(214, 211, 206), leise: rgb(150, 147, 142), dunkel: rgb(96, 94, 90),
  rot: rgb(240, 113, 103), gruen: rgb(126, 204, 145), gelb: rgb(230, 190, 105), code: rgb(173, 204, 240),
  fett: FARBE ? '\x1b[1m' : '', kursiv: FARBE ? '\x1b[3m' : '', inv: FARBE ? '\x1b[7m' : '', aus: FARBE ? '\x1b[0m' : '',
  nutzerBg: bgRgb(42, 42, 46),
};
const f = (farbe, s) => farbe + s + C.aus;
// Syntax-Farben (Diffs, live geschriebene Dateien, Codebloecke)
const SYN = {
  kw: rgb(198, 160, 246), lit: rgb(232, 171, 115), num: rgb(232, 171, 115), str: rgb(158, 203, 128), kom: rgb(118, 116, 110),
  fn: rgb(128, 176, 255), typ: rgb(230, 200, 128), tag: rgb(238, 124, 124), attr: rgb(232, 171, 115), key: rgb(132, 196, 236),
  var: rgb(238, 124, 124), text: C.text, code: C.code,
};
const DIFF = { plus: bgRgb(22, 52, 32), plusStark: bgRgb(40, 96, 56), minus: bgRgb(62, 24, 28), minusStark: bgRgb(118, 40, 46) };
// Designs (⚙ Settings → CLIs oder /theme): ueberschreiben C, SYN und DIFF – alles liest die Farben erst beim Zeichnen
const D = require('./designs.js');
let designId = 'glowline', LICHT = false;
// Graustufe fuer Puls, Glanz und Stats: auf hellem Hintergrund umgedreht
const grau = (v, b = v) => (LICHT ? rgb(255 - v, 255 - v, 255 - b) : rgb(v, v, b));
function wendeDesign(id) {
  const d = D.glDesign(id);
  designId = D.GL[id] ? id : 'glowline';
  LICHT = !!d.licht;
  for (const [k, v] of Object.entries(d.ui)) C[k] = k === 'nutzerBg' ? bgRgb(...v) : rgb(...v);
  for (const [k, v] of Object.entries(d.syn)) SYN[k] = rgb(...v);
  SYN.text = C.text; SYN.code = C.code;
  for (const [k, v] of Object.entries(d.diff)) DIFF[k] = bgRgb(...v);
}
const muster = (d) => (FARBE ? [d.syn.kw, d.syn.str, d.syn.fn, d.syn.num, d.ui.rot, d.ui.gruen].map((a) => rgb(...a) + '■').join('') + C.aus : '');
// eingefaerbte Stuecke auf Breite w malen; von/bis = Bereich mit kraeftigerem Hintergrund (geaenderte Woerter im Diff)
function malTeile(teile, w, bg = '', stark = '', von = -1, bis = -1) {
  let r = '', b = 0, pos = 0, voll = false;
  for (const x of teile) {
    const farbe = SYN[x.art] || C.text;
    let seg = '', segStark = null;
    const raus = () => { if (seg) r += (segStark ? stark : bg) + farbe + seg; seg = ''; };
    for (const ch of x.t) {
      const cb = zb(ch.codePointAt(0));
      if (b + cb > w) { voll = true; break; }
      const st = pos >= von && pos < bis;
      if (st !== segStark) { raus(); segStark = st; }
      seg += ch; b += cb; pos += ch.length;
    }
    raus();
    if (voll) break;
  }
  return { s: r, b, voll, pos };
}
function teileAb(teile, n) { const r = []; for (const x of teile) { if (n >= x.t.length) { n -= x.t.length; continue; } r.push(n ? { t: x.t.slice(n), art: x.art } : x); n = 0; } return r; }
// eigene Nachricht: grauer Hintergrund auch hinter farbigen Stuecken (jedes C.aus setzt ihn sonst auf schwarz zurueck)
const mitHintergrund = (s) => (FARBE ? s.split(C.aus).join(C.aus + C.nutzerBg) : s);

// ---------- Breite von Text im Terminal ----------
function zb(cp) {
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6)
    || (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f680 && cp <= 0x1f6ff) || (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g;
function breite(s) { let b = 0; for (const ch of String(s).replace(ANSI, '')) b += zb(ch.codePointAt(0)); return b; }
// auf Breite kuerzen (mit …)
function kuerze(s, w) {
  if (breite(s) <= w) return s;
  let b = 0, r = '';
  for (const ch of String(s).replace(ANSI, '')) { const z = zb(ch.codePointAt(0)); if (b + z > w - 1) break; r += ch; b += z; }
  return r + '…';
}
// Fenstergroesse: Electron liest sie beim Start manchmal zu frueh (dann immer 120x30, ohne Aenderungen) –
// deshalb fragt Glowline das Terminal selbst (Cursor nach ganz rechts unten, Position melden lassen)
const fenster = { spalten: 0, zeilen: 0, offen: 0 };
const breiteFenster = () => fenster.spalten || process.stdout.columns || 100;
const hoeheFenster = () => fenster.zeilen || process.stdout.rows || 30;
const spalten = () => Math.max(30, breiteFenster());
const zeilenHoch = () => Math.max(12, hoeheFenster());
const link = (url, text) => (FARBE ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : text);
const dateiUrl = (p) => 'file:///' + p.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
const kurzPfad = (p) => { const h = os.homedir(); return p.toLowerCase().startsWith(h.toLowerCase()) ? '~' + p.slice(h.length) : p; };

// ---------- Markdown -> Zeilen ----------
// Inline: `code`, **fett**, *kursiv*, [Text](Link) -> Stuecke { t, s }
const INLINE = /(`+)([^`]+?)\1|\*\*([^*]+?)\*\*|__([^_]+?)__|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;
function inline(text, basis) {
  const teile = [];
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > i) teile.push({ t: text.slice(i, m.index), s: basis });
    if (m[2] != null) teile.push({ t: m[2], s: C.code });
    else if (m[3] != null || m[4] != null) teile.push({ t: m[3] ?? m[4], s: basis + C.fett });
    else if (m[5] != null) teile.push({ t: m[5], s: C.code, url: m[6] });
    else if (m[7] != null) teile.push({ t: m[7], s: basis + C.kursiv });
    i = m.index + m[0].length;
  }
  if (i < text.length) teile.push({ t: text.slice(i), s: basis });
  return teile;
}
// Stuecke auf Breite umbrechen (an Wortgrenzen), erste Zeile mit vor1, weitere mit vor2
function umbrechen(teile, w, vor1 = '', vor2 = '') {
  const zeilen = [];
  let z = vor1, b = breite(vor1), leer = true;
  const neu = () => { zeilen.push(z); z = vor2; b = breite(vor2); leer = true; };
  for (const st of teile) {
    for (const wort of st.t.split(/(\s+)/)) {
      if (!wort) continue;
      const wb = breite(wort);
      if (/^\s+$/.test(wort)) { if (leer) continue; if (b + wb > w) { neu(); continue; } z += wort; b += wb; continue; }
      if (b + wb > w && !leer) neu();
      if (wb > w - breite(vor2)) {
        // zu langes Wort (Link, Pfad): hart teilen
        for (const ch of wort) { const cb = zb(ch.codePointAt(0)); if (b + cb > w) neu(); z += st.s + ch + C.aus; b += cb; leer = false; }
        continue;
      }
      z += st.s + (st.url ? link(st.url, wort) : wort) + C.aus;
      b += wb;
      leer = false;
    }
  }
  if (!leer || !zeilen.length) zeilen.push(z);
  return zeilen;
}
// eine Markdown-Zeile -> Bildschirmzeilen; st = { code, sprache } wird fuer Codebloecke mitgefuehrt
function mdZeile(zeile, st, w) {
  const E = '  ';
  const zaun = /^\s*(```|~~~)\s*([\w+#.-]*)/.exec(zeile);
  if (zaun) {
    st.code = !st.code;
    if (st.code) { st.spr = F.sprache(zaun[2]); st.hz = null; }
    return [st.code ? f(C.dunkel, E + '╭─ ' + (zaun[2] || 'code')) : f(C.dunkel, E + '╰─')];
  }
  if (st.code) {
    const roh = zeile.replace(/\t/g, '  ');
    let teile;
    if (st.spr) { const x = F.faerbe(roh, st.spr, st.hz); st.hz = x.zustand; teile = x.teile; } else teile = [{ t: roh, art: 'code' }];
    const r = [];
    let rest = teile;
    do { const m = malTeile(rest, w - 6); r.push(f(C.dunkel, E + '│ ') + m.s + C.aus); rest = m.voll ? teileAb(rest, m.pos) : []; } while (rest.length);
    return r;
  }
  if (!zeile.trim()) return [''];
  let m;
  if ((m = /^(#{1,6})\s+(.*)$/.exec(zeile))) return umbrechen(inline(m[2], C.hell + C.fett), w, E, E);
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(zeile)) return [f(C.dunkel, E + '─'.repeat(Math.min(40, w - 4)))];
  if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(zeile))) {
    const tief = Math.min(6, Math.floor(m[1].replace(/\t/g, '  ').length / 2) * 2);
    const zeichen = /\d/.test(m[2]) ? m[2] : '•';
    const vor = E + ' '.repeat(tief);
    return umbrechen(inline(m[3], C.text), w, vor + f(C.leise, zeichen) + ' ', vor + ' '.repeat(breite(zeichen) + 1));
  }
  if ((m = /^>\s?(.*)$/.exec(zeile))) return umbrechen(inline(m[1], C.leise), w, E + f(C.dunkel, '│ '), E + f(C.dunkel, '│ '));
  if (/^\s*\|.*\|\s*$/.test(zeile)) {
    // Tabelle: Spalten so breit wie bisher noetig, Kopfzeile fett, Trennlinie aus ─ und ┼
    const zellen = zeile.trim().slice(1, -1).split('|').map((z) => z.trim());
    const tb = st.tabelle || (st.tabelle = { breiten: [], zeilen: 0 });
    if (zellen.every((z) => /^:?-+:?$/.test(z))) {
      const n = Math.max(zellen.length, tb.breiten.length);
      const b = Array.from({ length: n }, (_, i) => tb.breiten[i] || 3);
      return [kuerze(f(C.dunkel, E + b.map((x, i) => '─'.repeat(x + (i === 0 || i === n - 1 ? 1 : 2))).join('┼')), w)];
    }
    const kopfZeile = tb.zeilen++ === 0;
    const teile = zellen.map((z) => inline(z, kopfZeile ? C.hell + C.fett : C.text));
    teile.forEach((t, i) => { tb.breiten[i] = Math.max(tb.breiten[i] || 0, t.reduce((s, x) => s + breite(x.t), 0)); });
    const z = teile.map((t, i) => t.map((x) => x.s + x.t + C.aus).join('') + ' '.repeat(Math.max(0, tb.breiten[i] - t.reduce((s, x) => s + breite(x.t), 0)))).join(f(C.dunkel, ' │ '));
    return [breite(z) + 2 > w ? schneideFarbig(E + z, w) : E + z];
  }
  st.tabelle = null;
  return umbrechen(inline(zeile, C.text), w, E, E);
}
function kuerzeHart(s, w) {
  let b = 0, r = '';
  for (const ch of s) { const z = zb(ch.codePointAt(0)); if (b + z > w) break; r += ch; b += z; }
  return r || [...s][0] || '';
}

// ---------- Verbindung zur App ----------
let verb = null; // { port, schluessel }
function anfrage(methode, pfad, daten, { strom } = {}) {
  return new Promise((ok, fehl) => {
    if (!verb) return fehl(new Error('not connected'));
    const body = daten ? Buffer.from(JSON.stringify(daten)) : null;
    const req = http.request({
      host: '127.0.0.1', port: verb.port, path: pfad, method: methode,
      headers: { 'x-glowline': verb.schluessel, ...(body ? { 'content-type': 'application/json', 'content-length': body.length } : {}) },
    }, (res) => {
      if (strom) return ok({ res, req });
      const teile = [];
      res.on('data', (x) => teile.push(x));
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(Buffer.concat(teile).toString('utf8')); } catch {}
        if (res.statusCode >= 400) fehl(new Error((j && j.fehler) || 'HTTP ' + res.statusCode)); else ok(j);
      });
    });
    req.on('error', fehl);
    req.setTimeout(strom ? 0 : 15000, () => req.destroy(new Error('timeout')));
    if (body) req.write(body);
    req.end();
  });
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let info = null;
let kaltstart = false; // gl musste die App erst starten
async function verbinden(melde) {
  const versuch = async () => { const k = liesApi(); if (!k) return false; verb = k; try { info = await anfrage('GET', '/info'); if (info.design) wendeDesign(info.design); return true; } catch { return false; } };
  if (await versuch()) return;
  if (!appExe || !fs.existsSync(appExe)) throw new Error('Glowline is not running – start the Glowline app first.');
  // App unsichtbar im Infobereich starten (wie beim Windows-Start)
  melde('Starting Glowline…');
  kaltstart = true;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(appExe, ['--tray'], { detached: true, stdio: 'ignore', env }).unref();
  for (let i = 0; i < 160; i++) {
    await warte(250);
    if (await versuch()) return;
  }
  throw new Error('Glowline did not answer. If it is open, update it to the newest version (terminal support came in 5.3.0).');
}

// ---------- Zustand ----------
const S = {
  verlauf: [], // { role, content, medien, datei, anhang, lokal, fehler, rolle, bild }
  fest: START_MODELL, immerDenken: false, immerSchnell: false, ziel: '',
  sitzung: { start: Date.now(), nachrichten: 0, tokens: 0 },
  laeuft: null, // { req, antwort, start }
  wartend: null,
  eingabe: '', cursor: 0, // cursor = Index in [...eingabe]
  historie: [], hPos: -1, hEntwurf: '',
  wahl: 0, // Auswahl in der Befehlsliste
  zuletztModell: '', tps: null, gpu: null,
  ctrlC: 0, hinweis: '', hinweisBis: 0,
  letztes: null, // { art: 'medium'|'datei', pfad }
  // Coding-Agent: Verlauf im OpenAI-Format (mit Werkzeug-Aufrufen), Modus, Aufgabenliste, Zwischenstaende fuer /undo
  av: [], modus: ['auto', 'plan'].includes(START_MODUS) ? START_MODUS : 'ask', todo: [], staende: new A.Zwischenstaende(), erlaubt: new Set(), frage: null,
  sid: Date.now().toString(36), titel: '',
};
const MODI = ['ask', 'auto', 'plan'];
const MODUS_NAME = { ask: 'ask before changes', auto: 'auto: changes without asking', plan: 'plan mode', lesen: 'read-only' };
const MAX_SCHRITTE = 150; // Sicherung gegen Endlosschleifen – danach Pause (vorher 60: brach echte Aufgaben mittendrin ab)
// Kurze Aussetzer (Netz, Limit, Ollama haengt, Server ueberlastet): automatisch nochmal statt "continue" tippen zu muessen
const NOCHMAL = [3, 10, 30, 60]; // Sekunden bis zum 1./2./3./4. neuen Versuch
// jeder Fehler wird nochmal versucht – ausser denen, die sich nicht von selbst erledigen (falsches Modell, Kette aus, gestoppt …)
const DAUERHAFT = /^stopped$|No model selected|No model installed|needs a local or OpenAI-compatible|works only inside|cloud chain is off|invalid model|unknown tool|not found.*(model|pull)|model .*not found|does not exist/i;
const voruebergehend = (f) => !!f && !DAUERHAFT.test(String(f));
// Kontext zu voll (Modell lehnt die Anfrage ab): erst zusammenfassen, dann nochmal
const ZU_VOLL = /context.{0,20}(length|window|limit|size)|maximum context|too many tokens|too long|token limit|prompt is too|request too large|reduce the length|exceeds? the (max|context)|num_ctx/i;
const fehlerMerken = (f) => { if (f && f !== 'stopped') { (S.fehlerLog = S.fehlerLog || []).push({ zeit: new Date().toISOString(), modell: S.zuletztModell || S.fest || '', fehler: String(f).slice(0, 500) }); S.fehlerLog = S.fehlerLog.slice(-20); } };
async function mitNochmal(L, r, f, K = null) {
  let kompakt = false;
  for (let i = 0; i < NOCHMAL.length && r && r.fehler && !(L && L.gestoppt) && voruebergehend(r.fehler); i++) {
    fehlerMerken(r.fehler);
    if (L) textAbschliessen(L);
    if (K && L && !kompakt && ZU_VOLL.test(String(r.fehler))) {
      kompakt = true;
      hinweisZeile('The conversation is too long for the model – compacting and trying again');
      if (await kompaktieren(L, K)) { i--; r = await f(); continue; }
    }
    hinweisZeile(`${String(r.fehler).replace(/\s+/g, ' ').slice(0, 90)} – trying again in ${NOCHMAL[i]} s (${i + 1}/${NOCHMAL.length})`);
    for (let t = 0; t < NOCHMAL[i] * 10 && !(L && L.gestoppt); t++) await warte(100);
    if (L && L.gestoppt) return { fehler: 'stopped' };
    r = await f();
  }
  if (r && r.fehler) fehlerMerken(r.fehler);
  return r;
}
const histDatei = () => path.join(path.dirname(apiDatei), 'terminal-eingaben.json');
try { S.historie = JSON.parse(fs.readFileSync(histDatei(), 'utf8')).slice(-300); } catch {}
function historieMerken(t) {
  if (!t.trim() || S.historie[S.historie.length - 1] === t) return;
  S.historie.push(t);
  S.historie = S.historie.slice(-300);
  try { fs.writeFileSync(histDatei(), JSON.stringify(S.historie)); } catch {}
}

// im Fenster-Tab ueberfluessig: Updates und Autostart regelt das Fenster
const NUR_DRAUSSEN = ['update', 'autostart'];
const BEFEHLE = [
  { n: 'help', info: 'show all commands and keys' },
  { n: 'clear', alias: ['new'], info: 'start a new chat' },
  { n: 'retry', info: 'ask your last message again' },
  { n: 'copy', info: 'copy the last answer' },
  { n: 'open', info: 'open the last image, video or file (Ctrl+O)' },
  { n: 'think', arg: 'question', info: 'answer with the reasoning model' },
  { n: 'code', arg: 'question', info: 'answer with the coder model' },
  { n: 'fast', arg: 'question', info: 'answer with the fast model' },
  { n: 'thinking', arg: 'on | off', info: 'always use the reasoning model' },
  { n: 'image', arg: 'description', info: 'create an image' },
  { n: 'video', arg: 'description', info: 'create a video' },
  { n: 'voice', arg: 'text', info: 'read a text aloud' },
  { n: 'mic', info: 'talk instead of typing: hold Space (sets up voice input once)' },
  { n: 'upscale', arg: 'path', info: 'upscale an image / video (drag it in) or the last one' },
  { n: 'file', arg: 'what', info: 'create a file in this folder' },
  { n: 'mode', arg: 'ask | auto | plan | read-only', info: 'how freely Glowline Code changes files (Shift+Tab cycles)' },
  { n: 'plan', arg: 'task', info: 'plan first – build after you approve the plan' },
  { n: 'agents', arg: '2-4 task', info: 'split a coding task between subagents (each owns its files)' },
  { n: 'undo', info: 'undo the file changes of the last message' },
  { n: 'redo', info: 'bring back what /undo took away' },
  { n: 'todo', info: 'show the task list' },
  { n: 'compact', info: 'summarize the chat so far to free up memory' },
  { n: 'resume', arg: 'number', info: 'continue an earlier session (no number: list)' },
  { n: 'init', info: 'write AGENTS.md with notes about this project' },
  { n: 'diff', info: 'all file changes of this session as a diff' },
  { n: 'review', arg: 'focus', info: 'review the changes for bugs (only looks, changes nothing)' },
  { n: 'status', info: 'model, mode, folder, rules, context and changes at a glance' },
  { n: 'theme', arg: 'name', info: 'change the colours of Glowline Code (no name: list)' },
  { n: 'goal', arg: 'text | off', info: 'keep working until a goal is reached' },
  { n: 'model', arg: 'name', info: 'use one model for everything (no name: list)' },
  { n: 'auto', info: 'let Cowork pick the model again' },
  { n: 'effort', arg: 'low | medium | high', info: 'fast model, Auto or always the reasoning model' },
  { n: 'usage', info: 'tokens and saved costs: this chat, today, all time' },
  { n: 'stats', info: 'your last weeks: activity, favourite model, Studio results' },
  { n: 'autostart', arg: 'on | off', info: 'start Glowline with Windows, so gl is ready at once' },
  { n: 'update', info: 'install the newest Glowline version (download, install, restart)' },
  { n: 'exit', alias: ['quit'], info: 'leave (or Ctrl+C twice)' },
];
const befehlFinden = (w) => BEFEHLE.find((b) => b.n === w || (b.alias || []).includes(w));
function befehlTreffer() {
  const m = /^\/([a-z]*)$/i.exec(S.eingabe);
  if (!m) return [];
  const w = m[1].toLowerCase();
  return BEFEHLE.filter((b) => !(EINGEBETTET && NUR_DRAUSSEN.includes(b.n)) && (b.n.startsWith(w) || (b.alias || []).some((a) => a.startsWith(w))));
}

const ROLLE = { schnell: 'fast', denker: 'thinking', coder: 'coder', sehen: 'vision' };
const modellName = (id) => { if (!id) return ''; if (id === 'kette,auto') return 'Cloud chain'; const m = info && info.modelle.find((x) => x.id === id); return (m && m.name) || String(id).split(',').pop(); };

// ---------- Bildschirm: Ausgabe waechst von oben, die Eingabe klebt immer ganz unten ----------
// live.zeile = so viele Bildschirmzeilen sind oben mit Ausgabe belegt; darunter Luecke, dann Fortschritt + Eingabe
const live = { gezeichnet: false, zeile: 0 };
const hoehe = () => Math.max(6, hoeheFenster());
const geheZu = (z, s = 1) => `\x1b[${z};${s}H`;
function liveLeeren() {
  if (!live.gezeichnet) return '';
  live.gezeichnet = false;
  return geheZu(Math.min(live.zeile, hoehe() - 1) + 1) + '\x1b[J';
}
// n Zeilen hochschieben – die obersten wandern in den Verlauf des Terminals (Mausrad)
function schiebe(n) {
  if (n <= 0) return '';
  live.zeile = Math.max(0, live.zeile - n);
  if (live.kopf != null && (live.kopf -= n) < 1) live.kopf = null;
  return geheZu(hoehe()) + '\n'.repeat(n);
}
// leerer Bildschirm, alte Ausgabe bleibt im Verlauf
function neueSeite() { const s = liveLeeren() + schiebe(live.zeile); live.zeile = 0; bisher.length = 0; kopfIndex = null; return s; }
// die letzten Zeilen merken, um sie nach einer Groessenaenderung neu zu zeigen
const bisher = [];
let kopfIndex = null; // wo Glims erste Bildzeile in bisher steht (damit er nach dem Neuaufbau weiter lebt)
let kopfMitGlim = true; // im sehr schmalen Fenster kommt der Kopf ohne Glim
const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
// leuchtender Punkt (pulsiert) und ein Glanz, der ueber das Status-Wort laeuft
function glimmen() {
  const t = (Math.sin(Date.now() / 260) + 1) / 2;
  const v = Math.round(110 + 145 * t);
  return f(grau(v, Math.min(255, v + 6)), '●');
}
function glanz(text) {
  if (!FARBE) return text;
  const z = [...text];
  const pos = ((Date.now() / 70) % (z.length + 12)) - 6;
  return z.map((ch, i) => { const n = Math.max(0, 1 - Math.abs(i - pos) / 4); const v = Math.round(150 + 105 * n); return grau(v) + ch; }).join('') + C.aus;
}
function sekunden(t) { const s = Math.floor((Date.now() - t) / 1000); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's'; }
function balken(p, n = 14) { const v = Math.round((Math.max(0, Math.min(100, p)) / 100) * n); return f(C.hell, '▰'.repeat(v)) + f(C.dunkel, '▱'.repeat(n - v)); }
function liveZeilen() {
  const w = spalten() - 1;
  const z = [];
  let cur = { zeile: 0, spalte: 0 };
  const L = S.laeuft;
  if (L) {
    const a = L.antwort;
    // angefangene Zeile der Antwort
    if (a.teil) for (const r of a.teil) z.push(r);
    const sp = glimmen();
    let was;
    if (a.medien && !a.medien.dateien) {
      const art = { image: 'Creating image', video: 'Creating video', voice: 'Recording voice', upscale: 'Upscaling' }[a.medien.art] || 'Studio';
      was = `${sp} ${glanz(art + '…')}${a.medien.modell ? f(C.leise, ' · ' + a.medien.modell) : ''} ${f(C.leise, '· ' + (a.medien.status || 'Starting…'))}` + (a.medien.prozent != null ? ' ' + balken(a.medien.prozent) + f(C.leise, ' ' + Math.floor(a.medien.prozent) + '%') : '');
    } else if (a.datei && a.datei.status) was = `${sp} ${glanz('Writing file…')} ${f(C.leise, '· ' + a.datei.status)}`;
    else if (S.frage) was = `${f(C.gelb, '?')} ${f(C.leise, 'Waiting for you')}`;
    else if (a.werkzeug) was = `${sp} ${glanz(a.werkzeug + '…')}${a.werkzeugZeile ? f(C.dunkel, ' · ' + a.werkzeugZeile) : ''}`;
    else if (!a.text) was = `${sp} ${glanz(a.denken ? 'Thinking…' : 'Working…')}`;
    else was = `${sp} ${glanz('Writing…')}`;
    if (L.strom && L.strom.vorschau && a.werkzeug && !S.frage) {
      z.push('');
      for (const v of L.strom.vorschau) { const t = v.replace(/\t/g, '  '); z.push(f(C.dunkel, '    ┊ ') + malTeile(L.strom.spr ? F.faerbe(t, L.strom.spr).teile : [{ t, art: 'text' }], w - 8).s + C.aus); }
    }
    z.push('', kuerze(was + f(C.dunkel, ` ${sekunden(L.start)} · Esc to stop`), w));
    // Aufgabenliste unter dem Status (wie bei Claude Code), solange sie nicht gerade darueber steht
    const td = L.aktTodo || S.todo;
    if (td && td.length && td.some((t) => t.status !== 'done') && L.todoGedruckt !== druckZaehler && !S.frage) {
      const l = todoAnzeige(td).slice(0, 6);
      if (td.length > 6) l.push(f(C.dunkel, `    … ${td.length - 6} more`));
      z.push(...l.map((y) => kuerze(y, w)));
    }
  }
  if (S.frage) z.push(...frageZeilen(w));
  if (S.wartend) z.push(kuerze(f(C.leise, '  ⏵ next: ') + f(C.text, S.wartend.replace(/\n/g, ' ')), w));
  const oben = z.splice(0);
  // Eingabe im Rahmen
  const innen = w - 4;
  z.push(f(C.dunkel, '╭' + '─'.repeat(w - 2) + '╮'));
  const zeichen = [...S.eingabe];
  const rows = [[]];
  let rb = 0, curRow = 0, curCol = 0;
  const vorW = 2;
  zeichen.forEach((ch, i) => {
    if (i === S.cursor) { curRow = rows.length - 1; curCol = rb; }
    if (ch === '\n') { rows.push([]); rb = 0; return; }
    const cb = zb(ch.codePointAt(0));
    if (rb + cb > innen - vorW) { rows.push([]); rb = 0; }
    rows[rows.length - 1].push(ch);
    rb += cb;
  });
  if (S.cursor >= zeichen.length) { if (rb >= innen - vorW) { rows.push([]); rb = 0; } curRow = rows.length - 1; curCol = rb; }
  // hoechstens 8 Zeilen zeigen, rund um den Cursor
  const max = 8;
  const von = Math.max(0, Math.min(curRow - max + 1, rows.length - max));
  const leer = !S.eingabe;
  rows.slice(von, von + max).forEach((r, i) => {
    const vor = von + i === 0 ? f(C.hell, '› ') : '  ';
    let t = r.join('');
    if (leer && i === 0) t = f(C.dunkel, kuerze(S.laeuft ? 'Type your next message…' : 'Ask anything – or “create an image of …”  ·  / for commands  ·  hold Space to talk', innen - vorW));
    const tb = breite(t);
    if (von + i === curRow) cur = { zeile: z.length, spalte: 2 + vorW + curCol };
    z.push(f(C.dunkel, '│ ') + vor + C.text + t + C.aus + ' '.repeat(Math.max(0, innen - vorW - tb)) + f(C.dunkel, ' │'));
  });
  z.push(f(C.dunkel, '╰' + '─'.repeat(w - 2) + '╯'));
  // Befehlsliste oder Fusszeile
  const tr = befehlTreffer();
  const dt = dateiTreffer();
  if (dt.length) {
    S.wahl = Math.min(S.wahl, dt.length - 1);
    dt.forEach((p, i) => { const an = i === S.wahl; z.push(kuerze((an ? f(C.hell, '  › ') : '    ') + f(an ? C.hell : C.leise, '@' + p), w)); });
  } else if (tr.length) {
    S.wahl = Math.min(S.wahl, tr.length - 1);
    const von2 = Math.max(0, S.wahl - 7);
    tr.slice(von2, von2 + 8).forEach((b, i) => {
      const an = von2 + i === S.wahl;
      const name = ('/' + b.n + (b.arg ? ' ' + b.arg : '')).padEnd(24);
      z.push(kuerze((an ? f(C.hell, '  › ' + name) : f(C.leise, '    ' + name)) + f(an ? C.text : C.dunkel, b.info), w));
    });
  } else if (EINGEBETTET) z.push(fusszeile(w, false)); // im Fenster: Werte stehen schon in dessen Leiste darunter
  else if (hoehe() >= 18) z.push(fusszeile(w, false), ...leiste(w));
  else z.push(fusszeile(w, true));
  return { oben, unten: z, cur };
}
// ---------- Leiste unter der Eingabe: dieselben Werte wie unten im Glowline-Fenster ----------
const strich = (anteil, n, farbe = C.hell) => { const voll = Math.round(Math.max(0, Math.min(1, anteil || 0)) * n); return f(farbe, '━'.repeat(voll)) + f(C.dunkel, '━'.repeat(n - voll)); };
const schoeneSkala = (v) => { for (const x of [50, 100, 150, 200, 300, 400, 500, 1000]) if (v <= x) return x; return Math.ceil(v / 500) * 500; };
const minSek = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function leiste(w) {
  const id = (S.laeuft && S.laeuft.antwort.modell) || S.fest || S.zuletztModell || '';
  const m = id && info ? info.modelle.find((x) => x.id === id) : null;
  const name = modellName(id), g = S.gpu;
  const backend = { ollama: 'Ollama', lmstudio: 'LM Studio' }[String(id).split(',')[0]] || '';
  const da = (S.geladen || []).find((x) => x.name === name);
  const gpuTxt = g && g.name && (backend || !id) ? ' · ' + gpuKurz(g) : '';
  const kopf = id
    ? f(C.hell + C.fett, name + [m && m.params, m && m.quant].filter(Boolean).map((x) => ', ' + x).join('')) + f(C.leise, (backend ? ' on ' + backend : '') + gpuTxt + (backend && !da ? ' · not loaded' : ''))
    : f(C.hell + C.fett, 'Auto') + f(C.leise, ' · picks the model for every message' + gpuTxt);
  // Spalten: [Wichtigkeit, Ueberschrift, Wert] – wird es zu eng, fallen die unwichtigsten weg
  const L = S.laeuft, wartet = L && S.ttft == null;
  const skala = schoeneSkala(Math.max(50, (S.spitze || 0) * 1.15, S.tps || 0));
  const ctx = (da && da.ctx) || (m && m.ctx) || 0;
  const sp = [
    [10, 'tok/s', f(C.hell + C.fett, wartet ? '…' : S.tps ? S.tps.toFixed(1) : '–') + ' ' + strich((S.tps || 0) / skala, 12) + f(C.dunkel, ' ' + skala)],
    [5, 'First token', f(C.hell, S.ttft != null ? S.ttft.toFixed(1) + 's' : wartet ? minSek(Date.now() - L.start) : '–')],
    [2, 'Prefill', f(C.hell, S.prefill ? Math.round(S.prefill) + ' tok/s' : S.kontext && S.prefill === 0 ? 'cached' : '–')],
    [6, 'Context', S.kontext ? f(C.hell, kurzZahl(S.kontext) + (ctx ? ' / ' + kurzZahl(ctx) : '')) + (ctx ? ' ' + strich(S.kontext / ctx, 6, S.kontext / ctx > 0.85 ? C.rot : C.hell) : '') : f(C.hell, '–')],
    [7, 'Output', f(C.hell, S.ausgabe ? kurzZahl(S.ausgabe) + ' tok' : '–')],
    [3, 'Turn', f(C.hell, L ? minSek(Date.now() - L.start) : S.turnDauer ? minSek(S.turnDauer) : '–')],
    [4, 'GPU power', f(C.hell, g && g.power ? Math.round(g.power) + ' W' : '–')],
    [8, 'VRAM', g && g.total ? f(C.hell, `${(g.used / 1024).toFixed(1)} / ${(g.total / 1024).toFixed(1)} GB`) + ' ' + strich(g.used / g.total, 6) : f(C.hell, '–')],
    [9, 'Saved costs', f(C.hell, (S.gespart || 0).toFixed(2) + ' $')],
  ];
  const breiteVon = (s) => Math.max(breite(s[1]), breite(s[2]));
  const gesamt = () => 2 + sp.reduce((a, s) => a + breiteVon(s), 0) + 3 * (sp.length - 1);
  while (sp.length > 1 && gesamt() > w) { let k = 0; for (let i = 1; i < sp.length; i++) if (sp[i][0] < sp[k][0]) k = i; sp.splice(k, 1); }
  const zeile = (i, farbe) => '  ' + sp.map((s) => { const t = i === 1 ? f(farbe, s[1]) : s[2]; return t + ' '.repeat(breiteVon(s) - breite(t)); }).join('   ');
  return [f(C.dunkel, '─'.repeat(w)), kuerze('  ' + kopf, w), zeile(1, C.dunkel), zeile(2)];
}
function bekannterKontext(id) {
  if (!id) return 0;
  const name = modellName(id);
  const da = (S.geladen || []).find((x) => x.name === name);
  const m = info && info.modelle.find((x) => x.id === id);
  return (da && da.ctx) || (m && m.ctx) || 0;
}
function fusszeile(w, mitWerten) {
  const sprechen = sprechZeile(w);
  if (sprechen) return sprechen;
  if (S.hinweis && Date.now() < S.hinweisBis) return kuerze('  ' + f(C.gelb, S.hinweis), w);
  const modus = S.fest ? modellName(S.fest) + ' (fixed)' : S.immerDenken ? 'Auto · always thinking' : S.immerSchnell ? 'Auto · fast' : 'Auto' + (S.zuletztModell ? ' · ' + modellName(S.zuletztModell) : '');
  // wie die Leiste im Fenster: [Wichtigkeit, Text] – wird es zu eng, fallen die unwichtigsten zuerst weg
  const g = S.gpu, wert = (zahlTxt, rest) => f(C.hell, zahlTxt) + f(C.leise, rest);
  const teile = [[9, f(C.hell, '⏵ ') + f(C.leise, modus)]];
  if (S.modus !== 'ask') teile.push([10, f(S.modus === 'auto' ? C.gelb : C.code, S.modus === 'auto' ? '⏵⏵ auto' : S.modus === 'plan' ? '⏸ plan mode' : '◉ read-only') + f(C.dunkel, ' (shift+tab)')]);
  const kctx = bekannterKontext(S.fest || S.zuletztModell);
  if (S.kontext && kctx && S.av.length) { const p = Math.min(100, Math.round((S.kontext / kctx) * 100)); teile.push([6, f(C.leise, 'context ') + f(p > 85 ? C.rot : p > 60 ? C.gelb : C.hell, p + '%')]); }
  const offen = S.todo.filter((t) => t.status !== 'done').length;
  if (S.todo.length && offen) teile.push([7, f(C.leise, '☐ ') + f(C.hell, S.todo.length - offen + '/' + S.todo.length) + f(C.leise, ' tasks')]);
  if (mitWerten && S.tps) teile.push([8, wert(Math.round(S.tps) + '', ' tok/s')]);
  if (mitWerten && S.ttft != null) teile.push([4, f(C.leise, 'first ') + wert(S.ttft.toFixed(1) + 's', '')]);
  if (mitWerten && S.ausgabe) teile.push([3, wert(kurzZahl(S.ausgabe), ' tok')]);
  if (mitWerten && S.kontext) teile.push([5, f(C.leise, 'ctx ') + wert(kurzZahl(S.kontext), '')]);
  if (mitWerten && g && g.total) teile.push([7, f(C.leise, 'GPU ') + wert(g.util + '%', '')], [6, wert((g.used / 1024).toFixed(1), `/${Math.round(g.total / 1024)} GB`)]);
  if (mitWerten && S.gespart >= 0.01) teile.push([2, f(C.leise, 'saved ') + wert(S.gespart.toFixed(2) + ' $', ' today')]);
  if (S.ziel) teile.push([1, f(C.leise, 'goal: ' + kuerze(S.ziel, 24))]);
  // neue Version da (wie bei OpenCode): rechts unten zeigen, /update installiert sie
  const rechts = S.laeuft ? f(C.dunkel, 'Esc stop') : S.updateNeu && !EINGEBETTET ? f(C.gelb, '✦ New update available: ' + S.updateNeu) + f(C.dunkel, ' · ') + f(C.hell, '/update')
    : f(C.dunkel, S.letztes ? 'Ctrl+O open · / commands' : '/ commands');
  const baue = () => '  ' + teile.map((t) => t[1]).join(f(C.dunkel, ' · '));
  let links = baue();
  while (teile.length > 1 && breite(links) + breite(rechts) + 2 > w) {
    let k = 1; for (let i = 2; i < teile.length; i++) if (teile[i][0] < teile[k][0]) k = i;
    teile.splice(k, 1); links = baue();
  }
  const platz = w - breite(links) - breite(rechts);
  return platz > 1 ? links + ' '.repeat(platz) + rechts : kuerze(links, w);
}
function liveZeichnen() {
  const H = hoehe();
  let { oben, unten, cur } = liveZeilen();
  if (unten.length > H) unten = unten.slice(0, H);
  // Fortschritt direkt unter der Ausgabe, Eingabe ganz unten – reicht der Platz nicht, rutscht die Ausgabe hoch
  oben = oben.slice(Math.max(0, oben.length - (H - unten.length)));
  let s = schiebe(live.zeile + oben.length + unten.length - H);
  if (oben.length) s += geheZu(live.zeile + 1) + oben.join('\r\n');
  const u = H - unten.length + 1;
  s += geheZu(u) + unten.join('\r\n');
  // Cursor zurueck in die Eingabe
  s += geheZu(u + cur.zeile, cur.spalte + 1);
  live.gezeichnet = true;
  return s;
}
let malenGeplant = false;
function malen() {
  if (nurAusgabe) return;
  malenGeplant = false;
  out('\x1b[?2026h\x1b[?25l' + liveLeeren() + liveZeichnen() + '\x1b[?25h\x1b[?2026l');
}
function bald() { if (!malenGeplant && !nurAusgabe) { malenGeplant = true; setImmediate(malen); } }
// dauerhafte Ausgabe ueber dem Eingabebereich
let druckZaehler = 0;
function drucke(zeilen) {
  if (!Array.isArray(zeilen)) zeilen = [zeilen];
  druckZaehler++;
  if (nurAusgabe) { out(zeilen.map((z) => (FARBE ? z : z.replace(ANSI, ''))).join('\n') + '\n'); return; }
  out('\x1b[?2026h\x1b[?25l' + liveLeeren() + zeilenSchreiben(zeilen) + liveZeichnen() + '\x1b[?25h\x1b[?2026l');
  bisher.push(...zeilen);
  if (bisher.length > 400) { const weg = bisher.length - 400; bisher.splice(0, weg); if (kopfIndex != null && (kopfIndex -= weg) < 0) kopfIndex = null; }
}
function zeilenSchreiben(zeilen) {
  const H = hoehe(), W = breiteFenster();
  let s = '';
  for (const z of zeilen) {
    const n = Math.min(H, Math.max(1, Math.ceil(breite(z) / W)));
    s += schiebe(live.zeile + n - H) + geheZu(live.zeile + 1) + '\x1b[2K' + z + C.aus;
    live.zeile += n;
  }
  return s;
}
// Fenstergroesse geaendert: Bildschirm neu aufbauen (die letzten Zeilen, passend gekuerzt)
let groesseUhr = null;
// auf Breite schneiden, Farben bleiben erhalten
function schneideFarbig(s, w) {
  let b = 0, r = '', i = 0;
  const re = new RegExp(ANSI.source, 'y');
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (m) { r += m[0]; i += m[0].length; continue; }
    const ch = String.fromCodePoint(s.codePointAt(i));
    const z = zb(ch.codePointAt(0));
    if (b + z > w) break;
    r += ch; b += z; i += ch.length;
  }
  return r + C.aus;
}
function neuAufbauen() {
  const H = hoehe(), w = spalten() - 1;
  log('neuAufbauen', breiteFenster(), hoeheFenster());
  // Kopf passend zur neuen Breite neu bauen (mit oder ohne Glim)
  if (FARBE && kopfIndex != null && kopfIndex >= 1) bisher.splice(kopfIndex - 1, 7, ...kopf());
  const platz = Math.max(0, H - 6);
  const ab = Math.max(0, bisher.length - platz);
  const zeilen = bisher.slice(ab).map((z) => (breite(z) > w + 1 ? schneideFarbig(z, w) : z));
  live.gezeichnet = false;
  live.zeile = 0;
  live.kopf = null;
  // Glim mitnehmen, wenn er noch zu sehen ist
  const k = FARBE && kopfMitGlim && kopfIndex != null && kopfIndex >= ab ? kopfIndex - ab : -1;
  let s = zeilenSchreiben(k < 0 ? zeilen : zeilen.slice(0, k));
  if (k >= 0) { live.kopf = live.zeile + 1; s += zeilenSchreiben(zeilen.slice(k)); }
  out('\x1b[?2026h\x1b[?25l' + geheZu(1) + '\x1b[J' + s + liveZeichnen() + '\x1b[?25h\x1b[?2026l');
}
function hinweis(t, ms = 3500) { S.hinweis = t; S.hinweisBis = Date.now() + ms; bald(); setTimeout(bald, ms + 50); }

// ---------- Kopf ----------
// Glim – das Glowline-Maskottchen: ein Gluehwuermchen. Wenn es fliegt, zieht es eine Leuchtlinie hinter sich her (Glow-line).
const GLIM = [
  '...w........w...',
  '....w......w....',
  '...WWWWWWWWWW...',
  'gg.WWTEWWTEWW.gg',
  'ggg.WWWWWWWW.ggg',
  '.gg..wwwwww..gg.',
  '....hyYYYYyh....',
  '...hYYYTTYYYh...',
  '....hyYYYYyh....',
  'LLLLLLLLLLLLLLLL',
];
const GLIM_FARBEN = { T: [255, 255, 255], W: [236, 238, 243], w: [196, 200, 208], E: [24, 25, 30], g: [128, 132, 142], Y: [255, 236, 160], y: [232, 200, 112], h: [70, 62, 40] };
// leuchtender Bauch: pulsiert langsam (t = 0..1)
function glimFarben(t) {
  const mix = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return { ...GLIM_FARBEN, Y: mix([240, 214, 138], [255, 244, 184]), y: mix([200, 168, 90], [244, 212, 126]), h: mix([44, 39, 26], [92, 80, 48]) };
}
// Pixel -> Halbblock-Zeichen (ein Zeichen = zwei Pixel uebereinander)
function pixelZeilen(raster, pal = GLIM_FARBEN) {
  const farbe = (zeile, x) => {
    const c = (raster[zeile] || '')[x];
    if (c === 'L') { const t = x / Math.max(1, raster[zeile].length - 1); const v = Math.round(150 + 105 * t); return [v, v, Math.min(255, v + 4)]; }
    return pal[c] || null;
  };
  const r = [];
  for (let y = 0; y < raster.length; y += 2) {
    let z = '';
    for (let x = 0; x < raster[y].length; x++) {
      const o = farbe(y, x), u = farbe(y + 1, x);
      if (!o && !u) z += C.aus + ' ';
      else if (o && u) z += `\x1b[38;2;${o.join(';')}m\x1b[48;2;${u.join(';')}m▀`;
      else if (o) z += `\x1b[49m\x1b[38;2;${o.join(';')}m▀`;
      else z += `\x1b[49m\x1b[38;2;${u.join(';')}m▄`;
    }
    r.push(z + C.aus);
  }
  return r;
}
// Kopf drucken und merken, wo Glim steht (zum Blinzeln)
function zeigeKopf() {
  drucke(kopf());
  live.kopf = FARBE && kopfMitGlim ? live.zeile - 5 : null;
  kopfIndex = bisher.length - 6;
}
// Glim lebt, solange er oben zu sehen ist: der Bauch leuchtet auf und ab, ab und zu blinzelt er
const GLIM_ZU = GLIM.map((z, i) => (i === 3 ? z.replace(/TE/g, 'ww') : z));
const glimTier = { zu: false, naechstesBlinzeln: Date.now() + 3000 };
function blinzeln() {
  setInterval(() => {
    if (live.kopf == null || !live.gezeichnet || !kopfMitGlim) return;
    const jetzt = Date.now();
    if (!glimTier.zu && jetzt > glimTier.naechstesBlinzeln) { glimTier.zu = true; glimTier.auf = jetzt + 160; }
    if (glimTier.zu && jetzt > glimTier.auf) { glimTier.zu = false; glimTier.naechstesBlinzeln = jetzt + 3500 + Math.random() * 4500; }
    const z = pixelZeilen(glimTier.zu ? GLIM_ZU : GLIM, glimFarben((Math.sin(jetzt / 650) + 1) / 2));
    // Augen (Zeile 2) und Bauch (Zeilen 4–5) neu malen, Cursor bleibt in der Eingabe
    let s = '\x1b[?2026h\x1b7';
    for (const i of [1, 3, 4]) if (live.kopf + i >= 1) s += geheZu(live.kopf + i, 3) + z[i];
    out(s + '\x1b8\x1b[?2026l');
  }, 120).unref();
}
function kopf() {
  const v = info && info.version ? info.version : '';
  const g = (info && info.gpu) || S.gpu;
  const gpuName = g && g.name ? String(g.name).replace(/^NVIDIA\s+(GeForce\s+)?/i, '') : '';
  const vram = g && g.total ? `${(g.used / 1024).toFixed(1)} / ${Math.round(g.total / 1024)} GB VRAM` : '';
  const ordner = kurzPfad(process.cwd());
  const w = spalten() - 1;
  const textBreite = Math.max(10, w - 26); // Rahmen + Glim + Abstaende
  const roh = [
    f(C.hell + C.fett, 'Glowline Code') + f(C.leise, ' ' + v),
    f(C.text, 'Cowork') + f(C.leise, [gpuName, vram].filter(Boolean).map((t) => ' · ' + t).join('')),
    f(C.leise, ordner),
    kopfInfo(),
    f(C.dunkel, '/help · @ mentions a file · Shift+Tab mode · Esc stops'),
  ];
  const text = roh.map((t) => (breite(t) > textBreite ? schneideFarbig(t, textBreite - 1) + f(C.dunkel, '…') : t));
  if (!FARBE) return ['', '  Glowline Code ' + v + ' · Cowork', '  ' + ordner, '  /help for all commands', ''];
  // sehr schmales Fenster: ohne Glim und Rahmen (passt sonst nicht und bricht um) – gleich viele Zeilen
  kopfMitGlim = w >= 44;
  if (!kopfMitGlim) return ['', ...roh.map((t) => '  ' + (breite(t) > w - 2 ? schneideFarbig(t, w - 3) + f(C.dunkel, '…') : t)), ''];
  // Glim und die Infos in einem schmalen Rahmen (so breit wie der Inhalt)
  const bild = pixelZeilen(GLIM);
  const innen = 1 + 16 + 3 + Math.max(...text.map(breite)) + 2;
  const rand = (t) => f(C.dunkel, t);
  return [
    rand('╭' + '─'.repeat(innen) + '╮'),
    ...bild.map((b, i) => rand('│') + ' ' + b + '   ' + text[i] + ' '.repeat(innen - 20 - breite(text[i])) + rand('│')),
    rand('╰' + '─'.repeat(innen) + '╯'),
  ];
}

function kopfInfo() {
  const t = [];
  try { const r = A.projektRegeln(process.cwd()); if (r.length) t.push(r.map((x) => path.basename(x.pfad)).join(' + ')); } catch {}
  const b = gitZweig(process.cwd());
  if (b) t.push('⎇ ' + b);
  return t.length ? f(C.dunkel, t.join(' · ')) : '';
}
function gitZweig(cwd) {
  let o = path.resolve(cwd);
  for (let i = 0; i < 12; i++) {
    try { const h = fs.readFileSync(path.join(o, '.git', 'HEAD'), 'utf8').trim(); const m = /^ref: refs\/heads\/(.+)$/.exec(h); return m ? m[1] : h.slice(0, 7); } catch {}
    const u = path.dirname(o);
    if (u === o) break;
    o = u;
  }
  return '';
}

// ---------- @datei: Dateien im Projekt erwaehnen ----------
const DATEI_CACHE = { cwd: '', zeit: 0, liste: [] };
const NICHT_DURCHSUCHEN = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '__pycache__', '.venv', 'venv', 'target', '.cache', 'coverage', '.idea', '.vs', 'bin', 'obj', 'dist-link']);
function projektDateien() {
  const cwd = process.cwd();
  if (DATEI_CACHE.cwd === cwd && Date.now() - DATEI_CACHE.zeit < 15000) return DATEI_CACHE.liste;
  const r = [];
  const lauf = (o, tiefe) => {
    if (r.length > 4000 || tiefe > 8) return;
    let e;
    try { e = fs.readdirSync(o, { withFileTypes: true }); } catch { return; }
    for (const x of e) {
      if (x.isDirectory()) { if (!NICHT_DURCHSUCHEN.has(x.name) && !(x.name.startsWith('.') && x.name !== '.github')) lauf(path.join(o, x.name), tiefe + 1); }
      else r.push(path.relative(cwd, path.join(o, x.name)).replace(/\\/g, '/'));
    }
  };
  // im Home-Ordner oder auf einem ganzen Laufwerk nicht alles durchsuchen
  if (cwd.toLowerCase() !== os.homedir().toLowerCase() && path.parse(cwd).root !== cwd) lauf(cwd, 0);
  Object.assign(DATEI_CACHE, { cwd, zeit: Date.now(), liste: r });
  return r;
}
function dateiTreffer() {
  const m = /(?:^|\s)@([^\s@]*)$/.exec([...S.eingabe].slice(0, S.cursor).join(''));
  if (!m) return [];
  const q = m[1].toLowerCase();
  const wert = (p) => {
    const k = p.toLowerCase(), b = k.slice(k.lastIndexOf('/') + 1);
    if (!q) return 1;
    if (b.startsWith(q)) return 4;
    if (b.includes(q)) return 3;
    if (k.includes(q)) return 2;
    let i = 0;
    for (const ch of k) if (ch === q[i]) i++;
    return i === q.length ? 1 : 0;
  };
  return projektDateien().map((p) => [wert(p), p]).filter((x) => x[0]).sort((a, b) => b[0] - a[0] || a[1].length - b[1].length).slice(0, 8).map((x) => x[1]);
}
function dateiEinsetzen(p) {
  const z = [...S.eingabe];
  const vor = z.slice(0, S.cursor).join('');
  const m = /@([^\s@]*)$/.exec(vor);
  if (!m) return;
  const neu = vor.slice(0, m.index) + '@' + p + ' ';
  S.eingabe = neu + z.slice(S.cursor).join('');
  S.cursor = [...neu].length;
  S.wahl = 0;
}
// erwaehnte Dateien gleich mitschicken (kleine ganz, grosse nur als Hinweis)
function erwaehnt(text) {
  const r = [];
  for (const m of text.matchAll(/(?:^|\s)@([^\s@]+)/g)) {
    const p = path.resolve(process.cwd(), m[1]);
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      r.push(st.size <= 12000 ? `\n\n[${m[1]}]\n\`\`\`\n${fs.readFileSync(p, 'utf8')}\n\`\`\`` : `\n\n[${m[1]} is large – read the parts you need with the read tool]`);
    } catch {}
  }
  return r.join('');
}

// ---------- Senden ----------
const MEDIUM = /\.(png|jpe?g|webp|mp4|webm)$/i;
// gezogene oder getippte Pfade zu Bildern/Videos finden (auch "foto.jpg" im aktuellen Ordner)
function findeMedium(text) {
  const kandidaten = [];
  for (const m of text.matchAll(/"([^"\n]+)"|'([^'\n]+)'|(\S+)/g)) kandidaten.push({ roh: m[0], p: m[1] || m[2] || m[3] });
  for (const k of kandidaten) {
    if (!MEDIUM.test(k.p)) continue;
    const p = path.resolve(process.cwd(), k.p.replace(/^file:\/\/\/?/i, ''));
    try { if (fs.statSync(p).isFile()) return { pfad: p, roh: k.roh }; } catch {}
  }
  return null;
}
const fuerModell = (n) => ({
  role: n.role,
  content: n.medien && n.medien.dateien
    ? `[Created ${n.medien.art === 'voice' ? 'a voice recording of the text' : n.medien.art === 'upscale' ? 'a 4× upscale' : 'an ' + n.medien.art + ' with the prompt'}: ${n.medien.prompt || ''}]`
    : n.datei && n.datei.dateien
      ? `[${n.datei.geaendert ? 'Updated' : 'Saved'} ${n.datei.dateien.map((x) => x.name).join(', ')} in ${n.datei.ordner} on the user's computer] ${n.content || ''}`
      : n.content + (n.anhang ? ' [attached an image]' : ''),
});
function letztesMedium() {
  const v = S.verlauf;
  for (let i = v.length - 1; i >= 0; i--) {
    const n = v[i];
    if (n.role === 'user' && n.anhang) return { art: 'image', bild: n.anhang, prompt: '' };
    if (n.medien && n.medien.dateien && n.medien.dateien.length) {
      const d = n.medien.dateien[0];
      return { art: n.medien.art, prompt: n.medien.prompt || '', bild: /\.(png|jpe?g|webp)$/i.test(d) ? d : null, video: /\.(mp4|webm)$/i.test(d) ? d : null };
    }
    if (n.role === 'assistant' && !n.fehler) return null;
  }
  return null;
}
function letzteDatei() {
  let antworten = 0;
  for (let i = S.verlauf.length - 1; i >= 0 && antworten < 4; i--) {
    const n = S.verlauf[i];
    if (n.role !== 'assistant' || n.lokal) continue;
    antworten++;
    if (n.datei && n.datei.dateien && n.datei.dateien.length) return (n.datei.dateien.find((x) => /\.html?$/i.test(x.pfad)) || n.datei.dateien[0]).pfad;
  }
  return null;
}
function bildImGespraech(v) {
  const a = [...v].reverse().find((n) => n.role === 'assistant');
  const u = [...v].reverse().find((n) => n.role === 'user');
  if (a && a.rolle === 'sehen' && a.bild) return a.bild;
  if (u && u.anhang && !(a && a.medien)) return u.anhang;
  return null;
}
function nutzerZeilen(text, anhang) {
  const w = spalten() - 1;
  const r = [];
  const zeilen = text.split('\n');
  zeilen.forEach((z, i) => {
    for (const teil of umbrechen([{ t: z || ' ', s: C.hell }], w - 2, i === 0 ? f(C.leise, '› ') : '  ', '  ')) r.push(C.nutzerBg + mitHintergrund(teil) + C.nutzerBg + ' '.repeat(Math.max(0, w - breite(teil))) + C.aus);
  });
  if (anhang) r.push(C.nutzerBg + mitHintergrund(kuerze('  ' + f(C.leise, '📎 ' + path.basename(anhang)) + C.nutzerBg, w)) + ' '.repeat(Math.max(0, w - 4 - breite(path.basename(anhang)))) + C.aus);
  return r;
}

function senden(text, vorgabe = {}) {
  if (S.laeuft) { S.wartend = text; bald(); return; }
  let anhang = vorgabe.anhang || null;
  let erzwinge = vorgabe.erzwinge || null;
  if (!vorgabe.ohneMedium) {
    const m = findeMedium(text);
    if (m) {
      anhang = m.pfad;
      text = text.replace(m.roh, '').replace(/\s{2,}/g, ' ').trim();
      if (/\.(mp4|webm)$/i.test(m.pfad)) erzwinge = { art: 'upscale', quelle: m.pfad }; // Videos kann das Studio nur hochskalieren
      if (!text) text = /\.(mp4|webm)$/i.test(m.pfad) ? 'Upscale this' : 'What is in this image?';
    }
  }
  if (erzwinge && erzwinge.art === 'upscale' && anhang && !erzwinge.quelle) erzwinge.quelle = anhang;
  const istAuto = !S.fest;
  const model = S.fest || (info && info.chatModel) || '';
  const v = S.verlauf;
  const mitStudio = !vorgabe.ohneStudio;
  const vorher = mitStudio ? letztesMedium() : null;
  const voriges = istAuto ? [...v].reverse().find((n) => n.role === 'assistant' && !n.fehler && !n.lokal) : null;
  drucke(['', ...nutzerZeilen(vorgabe.anzeige || text, anhang)]);
  v.push({ role: 'user', content: text, anhang });
  // Coding-Agent: alles ausser "/file" (das macht Cowork wie bisher)
  const agentAn = !vorgabe.datei;
  if (agentAn) {
    S.av.push({ role: 'user', content: text + erwaehnt(text) + (anhang ? `\n[attached: ${anhang}]` : '') });
    if (!S.titel) S.titel = text.replace(/\s+/g, ' ').slice(0, 70);
    S.staende.beginne(text.slice(0, 60));
  }
  const antwort = { role: 'assistant', content: '', text: '', denken: '', fertigZeilen: 0, st: { code: false }, teil: null, teilGedruckt: 0, kopf: false };
  const args = {
    model, system: [(info && info.chatSystem) || '', S.ziel ? `The user's goal for this conversation: ${S.ziel}\nKeep your answers focused on this goal.` : ''].filter(Boolean).join('\n\n'),
    nachrichten: v.filter((n) => !n.fehler && !n.lokal).map(fuerModell),
    medien: mitStudio, anhang, letztesMedium: vorher, erzwinge, letzteDatei: letzteDatei(), datei: !!vorgabe.datei,
    auto: istAuto, vorigeRolle: voriges && voriges.rolle, rolle: vorgabe.rolle || (S.immerDenken ? 'denker' : S.immerSchnell ? 'schnell' : undefined),
    bildFrage: istAuto ? bildImGespraech(v.slice(0, -1)) : null, ordner: process.cwd(), gehirn: true,
    agenten: vorgabe.agenten || undefined,
  };
  v.push(antwort);
  const L = { antwort, start: Date.now(), req: null, gestoppt: false, ac: new AbortController(), agent: agentAn, modusStart: S.modus, nurLesen: !!vorgabe.nurLesen };
  if (agentAn) args.agent = agentArgs(L, HAUPT());
  S.laeuft = L;
  S.tps = null; S.ttft = null; S.ausgabe = 0; S.prefill = null;
  const tick = setInterval(bald, 90);
  return new Promise((fertig) => {
    let ende = false;
    const schluss = (fehler) => {
      if (ende) return;
      ende = true;
      clearInterval(tick);
      if (!fehler) S.sitzung.nachrichten++;
      S.turnDauer = Date.now() - L.start;
      if (!fehler && S.tps && (L.tokens || 0) > 20) S.spitze = Math.max(S.spitze || 0, S.tps);
      S.sitzung.tokens += L.tokens || 0;
      if (agentAn) { S.staende.schliesse(); sitzungSichern(); }
      abschliessen(L, fehler).then(() => {
        S.laeuft = null;
        bald();
        fertig();
        if (L.planFragen && !fehler && S.modus === 'plan') planFragen();
        if (S.wartend) { const t = S.wartend; S.wartend = null; befehlOderSenden(t); }
      });
    };
    L.stopp = () => {
      L.gestoppt = true;
      try { L.req && L.req.destroy(); } catch {}
      try { L.ac.abort(); } catch {}
      if (S.frage && S.frage.lauf === L) S.frage.ok('stopp');
      schluss('stopped');
    };
    (async () => {
      let r = await mitNochmal(L, await schritt(L, args), () => schritt(L, args), agentAn ? HAUPT() : null);
      if (agentAn && !L.gestoppt) r = await agentWeiter(L, args, r, HAUPT(), text);
      schluss(r.fehler || null);
    })().catch((e) => schluss(String((e && e.message) || e)));
  });
}
// ein Aufruf an die App: streamt in L.antwort (leise: nur das Ergebnis, nichts zeigen)
function schritt(L, args, leise = false) {
  return new Promise((fertig) => {
    let ende = false, letztes = null;
    const aus = (r) => { if (!ende) { ende = true; fertig(r); } };
    if (L && !leise) { L.strom = null; L.textZu = false; }
    anfrage('POST', '/chat', process.env.GLOWLINE_TAB ? { ...args, tab: process.env.GLOWLINE_TAB } : args, { strom: true }).then(({ res, req }) => {
      if (L) L.req = req;
      let puffer = '';
      res.setEncoding('utf8');
      res.on('data', (x) => {
        puffer += x;
        let i;
        while ((i = puffer.indexOf('\n')) >= 0) {
          const z = puffer.slice(0, i);
          puffer = puffer.slice(i + 1);
          let o;
          try { o = JSON.parse(z); } catch { continue; }
          if (o.chat) {
            letztes = o.chat;
            if (!leise && L) empfange(L, o.chat);
            if (o.chat.fertig) aus({ p: o.chat, fehler: o.chat.fehler || null });
          } else if (leise || !L) continue;
          else if (o.studio && L.antwort.medien) { if (o.studio.prozent != null) L.antwort.medien.prozent = o.studio.prozent; if (o.studio.text) L.antwort.medien.status = o.studio.text; }
          else if (o.stat) {
            if (o.stat.tps) S.tps = o.stat.tps;
            if (o.stat.tokens) { L.tokens = (L.tokensVorher || 0) + o.stat.tokens; S.ausgabe = o.stat.tokens; }
            if (o.stat.ttft != null) S.ttft = o.stat.ttft;
            if (o.stat.kontext) S.kontext = o.stat.kontext;
            if (o.stat.prefill != null) S.prefill = o.stat.prefill;
          }
        }
      });
      res.on('end', () => aus(letztes && letztes.fertig ? { p: letztes } : { fehler: L && L.gestoppt ? 'stopped' : 'Glowline closed the connection' }));
      res.on('error', () => aus({ fehler: L && L.gestoppt ? 'stopped' : 'Connection lost' }));
    }).catch((e) => aus({ fehler: 'Glowline is not reachable: ' + e.message }));
  });
}

// ---------- Coding-Agent ----------
const HAUPT = () => ({ av: S.av, todo: S.todo });
const WNAME = { read: 'Read', edit: 'Edit', write: 'Write', list: 'List', grep: 'Search', bash: 'Run', todo: 'Update todos' };
function agentArgs(L, K) {
  const basis = { cwd: process.cwd(), modus: S.modus, regeln: A.projektRegeln(process.cwd()), todo: K.todo, zusatz: [S.ziel ? `The user's goal for this session: ${S.ziel}\n${ZIEL_REGEL}` : '', K.zusatz].filter(Boolean).join('\n') };
  const ohne = A.systemPrompt({ ...basis, ohneWerkzeuge: true });
  const nurLesen = S.modus === 'plan' || S.modus === 'lesen' || !!(L && L.nurLesen);
  return L && L.ohneWerkzeuge ? { system: ohne, systemOhne: ohne, werkzeuge: [], nachrichten: K.av }
    : { system: A.systemPrompt(basis), systemOhne: ohne, werkzeuge: A.schemas(nurLesen), nachrichten: K.av };
}
// Text des letzten Schritts fertig drucken, der naechste Schritt beginnt einen neuen Absatz
function textAbschliessen(L) {
  const a = L.antwort;
  if (a.text) zeilenRaus(L, true);
  if (a.st.code) drucke(f(C.dunkel, '  ╰─'));
  if (a.text) a.gesamt = (a.gesamt ? a.gesamt + '\n\n' : '') + a.text;
  a.text = ''; a.fertigZeilen = 0; a.teil = null; a.teilGedruckt = 0; a.st = { code: false }; a.erster = false; a.kopf = false; a.denken = '';
  L.roh = '';
  L.textZu = false;
  L.tokensVorher = L.tokens || 0;
}
// /goal: der Agent arbeitet weiter, bis das Ziel erreicht ist (wie /goal in Claude Code) – mit Obergrenzen gegen Endlosschleifen
const ZIEL_RUNDEN = 20;
const ZIEL_REGEL = 'Keep working with your tools until this goal is fully reached and checked. Only when it is, start your final reply with "GOAL DONE" and a short summary.';
const zielPruefen = (z) => `Goal check – the goal is: ${z}\nIs it fully reached and checked (files done, checks and tests run and passing)? If yes, reply with "GOAL DONE" and a short summary. If not, keep working on it now with your tools – don't ask me anything.`;
const LEER_WEITER = 'Your last reply was empty. Continue with the task: use your tools for the next step, or if everything is finished, give the final summary.';
const zielErreicht = (t) => /^\W*GOAL (DONE|REACHED)\b/i.test(String(t || '').trim());
async function agentWeiter(L, args, r, K, aufgabe) {
  let schritte = 0, leer = 0, zielRunden = 0;
  const mitZiel = () => !!S.ziel && K.av === S.av && S.modus !== 'plan' && S.modus !== 'lesen';
  const naechster = async (inhalt, zeile) => {
    textAbschliessen(L);
    if (zeile) hinweisZeile(zeile);
    K.av.push({ role: 'user', content: inhalt });
    await kompaktierenWennNoetig(L, K);
    return weiterSchritt();
  };
  // agentArgs erst beim Aufruf bauen: nach dem Kompaktieren geht die kurze Fassung raus
  const einSchritt = () => schritt(L, { ...args, agenten: undefined, agent: { ...agentArgs(L, K), weiter: true, modell: L.modell } });
  const weiterSchritt = async () => mitNochmal(L, await einSchritt(), einSchritt, K);
  while (!r.fehler && !L.gestoppt) {
    const p = r.p || {};
    if (p.subagenten) return codeSubagenten(L, args, p, aufgabe);
    if (!p.agent) {
      // Cowork hat geantwortet (Bild, Video, Bild anschauen …): als Text fuer den Agenten merken
      K.av.push({ role: 'assistant', content: fuerModell({ ...L.antwort, content: L.antwort.text || '' }).content || '(done)' });
      return r;
    }
    if (p.modell) L.modell = p.modell;
    if (p.ohneWerkzeuge) L.ohneWerkzeuge = true;
    let calls = (p.werkzeuge || []).map((x) => ({ id: x.id, name: x.name, args: A.argsLesen(x.args) }));
    let txt = L.roh != null && L.roh !== '' ? L.roh : String(p.text || '');
    if (!calls.length) { const t = A.ausText(txt); if (t.calls.length) { calls = t.calls; txt = t.text; } }
    L.antwort.text = txt.replace(/<tool_call>[\s\S]*$/, '').trim() ? L.antwort.text : '';
    // leere Antwort (lokale und Gratis-Cloud-Modelle hoeren manchmal mitten in der Arbeit einfach auf): nicht als "fertig" werten, dreimal anstossen
    if (!calls.length && !txt.trim() && leer < 3) {
      leer++;
      r = await naechster(LEER_WEITER, 'The model sent an empty answer – asking it to go on');
      continue;
    }
    K.av.push({ role: 'assistant', content: txt, ...(calls.length ? { tool_calls: calls.map((x) => ({ id: x.id, type: 'function', function: { name: x.name, arguments: JSON.stringify(x.args) } })) } : {}) });
    if (!calls.length) {
      // Planmodus: fertiger Plan -> fragen, ob gebaut werden soll
      if (S.modus === 'plan' && K.av === S.av && txt.trim()) L.planFragen = true;
      if (mitZiel()) {
        if (zielErreicht(txt)) { textAbschliessen(L); hinweisZeile('✓ Goal reached: ' + S.ziel); S.ziel = ''; return r; }
        if (zielRunden < ZIEL_RUNDEN) { zielRunden++; leer = 0; r = await naechster(zielPruefen(S.ziel), `Goal not confirmed yet – checking and working on (${zielRunden}/${ZIEL_RUNDEN})`); continue; }
        hinweisZeile(`Stopped after ${ZIEL_RUNDEN} goal checks – type “continue” to go on`);
      }
      return r;
    }
    leer = 0;
    textAbschliessen(L);
    L.werkzeuge = (L.werkzeuge || 0) + calls.length;
    for (const [k, x] of calls.entries()) {
      if (L.gestoppt) { K.av.push({ role: 'tool', tool_call_id: x.id, content: 'Stopped by the user.' }); continue; }
      const erg = await werkzeugLauf(L, x, K, k);
      K.av.push({ role: 'tool', tool_call_id: x.id, content: erg });
    }
    if (L.gestoppt) return { fehler: 'stopped' };
    // mit /goal laeuft er laenger am Stueck (man ist ja oft weg), sonst Pause nach MAX_SCHRITTE
    const grenze = mitZiel() ? MAX_SCHRITTE * 5 : MAX_SCHRITTE;
    if (++schritte >= grenze) { hinweisZeile(`Paused after ${grenze} steps – type “continue” to go on`); return { p: { fertig: true } }; }
    await kompaktierenWennNoetig(L, K);
    r = await weiterSchritt();
  }
  return r;
}
function hinweisZeile(t) { drucke(f(C.dunkel, '  ⎿ ') + f(C.gelb, t)); }
// Nachfragen (Freigabe, Plan bauen?): Kasten ueber der Eingabe, Tasten oder ↑↓ + Enter
// im Glowline-Tab erscheint die Frage auch in der Bubble oben am Bildschirm (Antwort kommt als Taste zurueck)
// /model oder /auto im Tab: das Fenster merkt sich die Wahl (Knopf unten rechts, naechster Start des Tabs)
const meldeModell = () => { if (process.env.GLOWLINE_TAB) anfrage('POST', '/modell', { tab: process.env.GLOWLINE_TAB, model: S.fest || '' }).catch(() => {}); };
const meldeFrage = (fr) => { if (process.env.GLOWLINE_TAB) anfrage('POST', '/frage', { tab: process.env.GLOWLINE_TAB, frage: fr }).catch(() => {}); };
function frage(titel, optionen, lauf = null, mehr = {}) {
  return new Promise((ok) => {
    S.frage = { titel, optionen, wahl: 0, lauf, info: mehr.info || '', warn: !!mehr.warn, ok: (t) => { if (S.frage && S.frage.ok) { S.frage = null; meldeFrage(null); bald(); ok(t); } } };
    meldeFrage({ titel, info: mehr.info || '', optionen: optionen.map((o) => ({ text: o.text, taste: o.taste })) });
    bald();
  });
}
function frageZeilen(w) {
  const fr = S.frage;
  const bw = Math.max(30, Math.min(w, 100));
  const rc = fr.warn ? C.gelb : C.leise;
  const innen = bw - 4;
  const passe = (x) => (breite(x) > innen ? schneideFarbig(x, innen - 1) + f(C.dunkel, '…') : x);
  const zeile = (x) => { x = passe(x); return f(rc, '│ ') + x + ' '.repeat(Math.max(0, innen - breite(x))) + f(rc, ' │'); };
  const r = ['', f(rc, '╭' + '─'.repeat(bw - 2) + '╮'), zeile(f(C.hell + C.fett, fr.titel))];
  if (fr.info) r.push(zeile(f(fr.warn ? C.gelb : C.leise, fr.info)));
  r.push(zeile(''));
  fr.optionen.forEach((o, i) => {
    const an = i === fr.wahl;
    r.push(zeile((an ? f(C.hell, '› ') : '  ') + f(an ? C.hell : C.leise, `${i + 1}. ${o.text}`) + f(C.dunkel, '  ' + o.taste)));
  });
  r.push(f(rc, '╰' + '─'.repeat(bw - 2) + '╯'));
  r.push(f(C.dunkel, '  ↑↓ + Enter or ' + fr.optionen.map((o) => o.taste).join(' / ') + ' · Esc stops'));
  return r;
}
const PUNKT = { schreiben: 'gruen', befehl: 'code', lesen: 'leise', intern: 'leise' };
function werkzeugKopf(name, arg, farbe) {
  const x = f(farbe || C[PUNKT[A.ART[name]]] || C.hell, '● ') + f(C.hell + C.fett, WNAME[name] || name) + (arg ? ' ' + f(C.leise, String(arg).replace(/\s+/g, ' ')) : '');
  const w = spalten() - 1;
  return breite(x) > w ? schneideFarbig(x, w - 1) + f(C.dunkel, '…') : x;
}
// eine Zeile einer neuen Datei: Nummer, gruener Strich, eingefaerbter Code
function neueDateiZeile(nr, text, spr, st, w) {
  const roh = String(text).replace(/\t/g, '  ');
  const x = spr ? F.faerbe(roh, spr, st.hz) : { teile: [{ t: roh, art: 'text' }], zustand: null };
  st.hz = x.zustand;
  const m = malTeile(x.teile, w - 9);
  return f(C.dunkel, String(nr).padStart(6) + ' ') + f(C.gruen, '│ ') + m.s + C.aus + (m.voll ? f(C.dunkel, '…') : '');
}
// geaenderte Zeile alt/neu: nur den Teil markieren, der sich wirklich unterscheidet
function markiere(a, b) {
  const x = a.text, y = b.text;
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  let q = 0;
  while (q < x.length - p && q < y.length - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
  if (!p && !q) return;
  if (x.length - p - q > x.length * 0.7 && y.length - p - q > y.length * 0.7) return;
  a.von = p; a.bis = x.length - q; b.von = p; b.bis = y.length - q;
}
function diffAnzeige(d, pfad, max = 60) {
  const w = spalten() - 1;
  const spr = F.sprache(pfad);
  if (d.zeilen.length && d.zeilen.every((z) => z.art === '+')) {
    const st = { hz: null };
    const r = d.zeilen.slice(0, max).map((z, i) => neueDateiZeile(z.neu || i + 1, z.text, spr, st, w));
    if (d.zeilen.length > max) r.push(f(C.dunkel, `         … ${d.zeilen.length - max} more lines`));
    return r;
  }
  const z = d.zeilen.slice(0, max).map((x) => ({ ...x, text: String(x.text).replace(/\t/g, '  ') }));
  // in jedem Aenderungsblock erst die alten (−), dann die neuen (+) Zeilen
  for (let i = 0; i < z.length;) {
    if (z[i].art !== '+' && z[i].art !== '-') { i++; continue; }
    let e = i;
    while (e < z.length && (z[e].art === '+' || z[e].art === '-')) e++;
    const block = z.slice(i, e);
    z.splice(i, e - i, ...block.filter((x) => x.art === '-'), ...block.filter((x) => x.art === '+'));
    i = e;
  }
  for (let i = 0; i < z.length;) {
    if (z[i].art !== '-') { i++; continue; }
    let a = i;
    while (a < z.length && z[a].art === '-') a++;
    let b = a;
    while (b < z.length && z[b].art === '+') b++;
    if (b - a === a - i) for (let k = 0; k < a - i; k++) markiere(z[i + k], z[a + k]);
    i = Math.max(b, i + 1);
  }
  const stAlt = { hz: null }, stNeu = { hz: null };
  const r = [];
  for (const x of z) {
    if (x.art === '…') { r.push(f(C.dunkel, '      ⋮')); stAlt.hz = stNeu.hz = null; continue; }
    const st = x.art === '-' ? stAlt : stNeu;
    const y = spr ? F.faerbe(x.text, spr, st.hz) : { teile: [{ t: x.text, art: 'text' }], zustand: null };
    st.hz = y.zustand;
    if (x.art === ' ') stAlt.hz = stNeu.hz;
    const bg = x.art === '+' ? DIFF.plus : x.art === '-' ? DIFF.minus : '';
    const stark = x.art === '+' ? DIFF.plusStark : x.art === '-' ? DIFF.minusStark : '';
    const nr = String((x.art === '-' ? x.alt : x.neu) ?? '').padStart(6);
    const vorn = bg + (x.art === ' ' ? C.dunkel : x.art === '+' ? C.gruen : C.rot) + nr + ' ' + (x.art === ' ' ? ' ' : x.art) + ' ';
    const m = malTeile(y.teile, w - 9, bg, stark, x.von ?? -1, x.bis ?? -1);
    r.push(vorn + m.s + (bg ? bg + ' '.repeat(Math.max(0, w - 9 - m.b)) : '') + C.aus);
  }
  if (d.zeilen.length > max) r.push(f(C.dunkel, `         … ${d.zeilen.length - max} more lines`));
  return r;
}
function todoAnzeige(liste) {
  if (!liste.length) return [f(C.dunkel, '    (no tasks)')];
  return liste.map((t) => (t.status === 'done' ? f(C.dunkel, '    ☒ ' + (FARBE ? '\x1b[9m' : '') + t.text) : t.status === 'in_progress' ? f(C.hell, '    ◼ ' + t.text) : f(C.leise, '    ☐ ' + t.text)));
}
// Lesen, Suchen, Auflisten: wie bei Codex in einer Gruppe "Explored" sammeln
const LESEN = new Set(['read', 'list', 'grep']);
function erkundet(L, zeile) {
  const weiter = L.gruppe != null && L.gruppe === druckZaehler;
  drucke(weiter ? '    ' + zeile : ['', f(C.leise, '● ') + f(C.hell + C.fett, 'Explored'), f(C.dunkel, '  ⎿ ') + zeile]);
  L.gruppe = druckZaehler;
}
function erkundArg(x, cwd) {
  const a = x.args || {};
  if (x.name === 'read') return A.rel(cwd, String(a.path || a.file || a.file_path || '.')) + (a.offset ? ` (from line ${a.offset})` : '');
  if (x.name === 'list') return (a.pattern || 'all files') + (a.path ? ' in ' + A.rel(cwd, String(a.path)) : '');
  return '"' + String(a.pattern || a.query || '') + '"' + (a.glob ? ' in ' + a.glob : a.path ? ' in ' + A.rel(cwd, String(a.path)) : '');
}
// ---------- Code laeuft beim Schreiben durch (wie bei OpenCode) ----------
// Werte aus noch unfertigem JSON lesen: {"path":"a.js","content":"zeile 1\nzei…
function teilWert(json, ...namen) {
  for (const n of namen) {
    const m = new RegExp('"' + n + '"\\s*:\\s*"').exec(json);
    if (!m) continue;
    let i = m.index + m[0].length, r = '';
    while (i < json.length) {
      const ch = json[i];
      if (ch === '"') return { wert: r, fertig: true };
      if (ch === '\\') {
        const e = json[i + 1];
        if (e === undefined) break;
        if (e === 'u') { if (i + 6 > json.length) break; r += String.fromCharCode(parseInt(json.slice(i + 2, i + 6), 16)); i += 6; continue; }
        r += { n: '\n', t: '\t', r: '', b: '', f: '' }[e] ?? e;
        i += 2;
        continue;
      }
      r += ch;
      i++;
    }
    return { wert: r, fertig: false };
  }
  return null;
}
function stromZeilen(st, zeilen) {
  if (!zeilen.length) return;
  const w = spalten() - 1;
  drucke(zeilen.map((z) => neueDateiZeile(++st.gedruckt, z, st.spr, st, w)));
}
function stroemen(L, wt) {
  const a = L.antwort;
  if (!L.strom || L.strom.i !== wt.i) {
    L.strom = { i: wt.i, name: wt.name, gedruckt: 0, hz: null, pfad: null };
    // Text davor fertig drucken – ab jetzt kommt das Werkzeug
    if (a.text && !L.textZu) { zeilenRaus(L, true); a.teil = null; if (a.st.code) { drucke(f(C.dunkel, '  ╰─')); a.st.code = false; } }
    L.textZu = true;
  }
  const st = L.strom;
  const nurLesen = S.modus === 'plan' || S.modus === 'lesen' || L.nurLesen;
  if ((wt.name !== 'write' && wt.name !== 'edit') || nurLesen) { a.werkzeug = 'Preparing ' + (WNAME[wt.name] || wt.name).toLowerCase(); bald(); return; }
  const p = teilWert(wt.args, 'path', 'file_path', 'file');
  if (!p || !p.fertig) { a.werkzeug = wt.name === 'write' ? 'Writing a file' : 'Editing a file'; bald(); return; }
  if (st.pfad == null) {
    st.pfad = p.wert;
    st.neu = wt.name === 'write' && !fs.existsSync(path.resolve(process.cwd(), p.wert));
    st.spr = F.sprache(p.wert);
  }
  const inhalt = wt.name === 'write' ? teilWert(wt.args, 'content', 'text') : teilWert(wt.args, 'new', 'new_string');
  if (!inhalt) { a.werkzeug = (wt.name === 'write' ? 'Writing ' : 'Editing ') + st.pfad; bald(); return; }
  const zeilen = inhalt.wert.split('\n');
  if (st.neu) {
    if (!st.kopf) { drucke(['', werkzeugKopf('write', A.rel(process.cwd(), path.resolve(process.cwd(), st.pfad)) + '  (new file)')]); st.kopf = true; }
    stromZeilen(st, zeilen.slice(st.gedruckt, zeilen.length - 1));
    a.werkzeug = 'Writing ' + st.pfad + ' · ' + st.gedruckt + (st.gedruckt === 1 ? ' line' : ' lines');
  } else {
    st.vorschau = zeilen.slice(-6);
    a.werkzeug = (wt.name === 'write' ? 'Rewriting ' : 'Editing ') + st.pfad;
  }
  bald();
}
async function werkzeugLauf(L, x, K, k) {
  const cwd = process.cwd();
  L.aktTodo = K.todo;
  if (L.strom) L.strom.vorschau = null;
  const ctx = {
    cwd, staende: S.staende, todo: K.todo, nurDateien: K.nurDateien, signal: L.ac.signal,
    beiAusgabe: (t) => { const l = t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd().split(/\r?\n/).pop() || ''; L.antwort.werkzeugZeile = l.slice(0, 200); },
  };
  const pl = A.plane(x.name, x.args, ctx);
  const lesen = LESEN.has(x.name);
  const arg = x.name === 'bash' ? String(x.args.command || x.args.cmd || '') : lesen ? erkundArg(x, cwd) : pl.titel || A.rel(cwd, String(x.args.path || ''));
  if (pl.fehler) {
    if (lesen) erkundet(L, f(C.text, WNAME[x.name]) + ' ' + f(C.leise, arg) + f(C.rot, ' · ' + kuerze(pl.fehler, 140)));
    else drucke(['', werkzeugKopf(x.name, arg, C.rot), f(C.dunkel, '  ⎿ ') + f(C.rot, kuerze(pl.fehler, spalten() - 8))]);
    return 'Error: ' + pl.fehler;
  }
  const nurLesen = S.modus === 'plan' || S.modus === 'lesen' || L.nurLesen;
  const aendert = pl.art === 'schreiben' || pl.art === 'befehl';
  if (aendert && nurLesen) {
    const wo = L.nurLesen ? 'a review' : MODUS_NAME[S.modus];
    drucke(['', werkzeugKopf(x.name, arg, C.gelb), f(C.dunkel, '  ⎿ ') + f(C.gelb, `not in ${wo} – only looking`)]);
    return `Not allowed in ${wo}: you can only read now. Describe the change instead.`;
  }
  // neue Datei lief schon beim Schreiben durch: nur noch den Rest zeigen
  const st = L.strom && L.strom.kopf && L.strom.i === k && L.strom.name === x.name && pl.pfad && path.resolve(cwd, L.strom.pfad).toLowerCase() === String(pl.pfad).toLowerCase() ? L.strom : null;
  if (st) {
    const zeilen = String(x.args.content ?? x.args.text ?? '').replace(/\r/g, '').split('\n');
    if (zeilen.length > 1 && zeilen[zeilen.length - 1] === '') zeilen.pop();
    stromZeilen(st, zeilen.slice(st.gedruckt));
  } else if (!lesen) {
    const kopf = ['', werkzeugKopf(x.name, pl.neu ? arg + '  (new file)' : arg)];
    if (pl.diff) kopf.push(...diffAnzeige(pl.diff, pl.pfad || arg));
    drucke(kopf);
  }
  const fragen = aendert && ((S.modus === 'ask' && !S.erlaubt.has(pl.art)) || pl.ausserhalb || pl.gefaehrlich);
  if (fragen) {
    const titel = pl.art === 'befehl' ? 'Run this command?' : pl.neu ? `Create ${pl.titel}?` : `Apply this change to ${pl.titel}?`;
    const info = pl.gefaehrlich ? '⚠ This command can delete or overwrite things.' : pl.ausserhalb ? 'This is outside the project folder.' : '';
    const opt = [{ taste: 'y', text: 'Yes' }];
    if (!pl.ausserhalb && !pl.gefaehrlich) opt.push({ taste: 'a', text: pl.art === 'befehl' ? 'Yes, and don\'t ask again for commands this session' : 'Yes, and don\'t ask again for file changes this session' });
    opt.push({ taste: 'n', text: 'No – tell Glowline Code what to do instead' });
    const antwort = await frage(titel, opt, L, { info, warn: pl.gefaehrlich || pl.ausserhalb });
    if (antwort === 'stopp') return 'Stopped by the user.';
    if (antwort === 'n') {
      drucke(f(C.dunkel, '  ⎿ ') + f(C.gelb, 'Declined'));
      return 'The user declined this. Don\'t try the same again – ask the user what to do instead, or take a different approach.';
    }
    if (antwort === 'a') S.erlaubt.add(pl.art);
  }
  L.antwort.werkzeug = x.name === 'bash' ? 'Running ' + arg.slice(0, 60) : lesen ? (WNAME[x.name] === 'Search' ? 'Searching ' : WNAME[x.name] + 'ing ') + arg.slice(0, 60) : (WNAME[x.name] || x.name) + (arg ? ' ' + arg.slice(0, 60) : '');
  L.antwort.werkzeugZeile = '';
  bald();
  let erg;
  try { erg = await pl.anwenden(); } catch (e) { erg = { ausgabe: 'Error: ' + e.message, fehler: true }; }
  L.antwort.werkzeug = null;
  if (lesen) {
    erkundet(L, f(C.text, WNAME[x.name]) + ' ' + f(C.leise, arg) + f(erg.fehler ? C.rot : C.dunkel, ' · ' + kuerze(String(erg.fehler ? erg.ausgabe : erg.anzeige || 'done'), 100)));
    return erg.ausgabe;
  }
  const r = [];
  if (erg.fehler) r.push(f(C.dunkel, '  ⎿ ') + f(C.rot, kuerze(erg.ausgabe, spalten() - 8)));
  else if (x.name === 'edit' || x.name === 'write') {
    const t = [pl.neu ? `Created · ${pl.diff.plus} ${pl.diff.plus === 1 ? 'line' : 'lines'}` : `+${pl.diff.plus} −${pl.diff.minus}`];
    if (erg.format) t.push('formatted with ' + erg.format);
    r.push(f(C.dunkel, '  ⎿ ') + f(C.leise, t.join(' · ')) + (erg.probleme ? f(C.gelb, ' · problems found – fixing') : ''));
    if (erg.probleme) for (const z of erg.probleme.split('\n').slice(0, 3)) r.push(f(C.dunkel, '    ') + f(C.gelb, kuerze(z, spalten() - 6)));
    const d = (L.dateien = L.dateien || new Map()).get(pl.pfad) || { plus: 0, minus: 0 };
    d.plus += pl.diff.plus; d.minus += pl.diff.minus;
    L.dateien.set(pl.pfad, d);
  } else if (x.name === 'bash') {
    r.push(f(C.dunkel, '  ⎿ ') + f(erg.code === 0 ? C.leise : C.gelb, erg.anzeige || ''));
    const z = String(erg.text || '').split('\n').filter((y) => y.trim());
    for (const y of z.slice(-4)) r.push(f(C.dunkel, '    ' + kuerze(y, spalten() - 6)));
  } else if (x.name === 'todo') r.push(...todoAnzeige(K.todo));
  else r.push(f(C.dunkel, '  ⎿ ') + f(C.leise, erg.anzeige || 'done'));
  drucke(r);
  if (x.name === 'todo') L.todoGedruckt = druckZaehler;
  return erg.ausgabe;
}
// ---------- Kontext: alte Ergebnisse kuerzen, bei ~70 % zusammenfassen ----------
function modellKontext(id) {
  const m = id && info && info.modelle.find((y) => y.id === id);
  if (m && m.ctx) return m.ctx;
  const k = /(\d{2,3})k\b/i.exec(String(id || ''));
  return k ? +k[1] * 1000 : 32768;
}
async function kompaktierenWennNoetig(L, K) {
  A.altesKuerzen(K.av);
  const jetzt = A.schaetzeTokens(K.av, agentArgs(L, K).system);
  if (jetzt < modellKontext(L.modell) * 0.7) return;
  await kompaktieren(L, K);
}
async function kompaktieren(L, K) {
  drucke(f(C.dunkel, '  ✻ Compacting the conversation to free up memory…'));
  // was gerade laeuft (letzter Schritt + Ergebnisse) bleibt ganz, der Rest wird zusammengefasst
  let ab = K.av.length;
  for (let i = K.av.length - 1; i >= 0; i--) if (K.av[i].role === 'assistant') { ab = i; break; }
  const alt = K.av.slice(0, ab), rest = K.av.slice(ab);
  if (alt.length < 2) return false;
  const zf = () => schritt(null, { model: L.modell || S.fest || '', auto: false, nachrichten: [], agent: { weiter: true, modell: L.modell || S.fest || '', werkzeuge: [], system: 'You summarize coding sessions.', nachrichten: [...alt.map((m) => (m.role === 'tool' ? { role: 'user', content: '[tool result] ' + String(m.content).slice(0, 1500) } : { role: m.role, content: String(m.content || '') + (m.tool_calls ? ' [called tools: ' + m.tool_calls.map((t) => t.function.name + ' ' + t.function.arguments.slice(0, 120)).join(', ') + ']' : '') })), { role: 'user', content: A.ZUSAMMENFASSEN }] } }, true);
  let r = await zf();
  if (r.fehler && r.fehler !== 'stopped' && !L.gestoppt) { await warte(3000); r = await zf(); }
  const text = r.p && !r.fehler ? String(r.p.text || '').trim() : '';
  if (!text) { drucke(f(C.dunkel, '  ⎿ ') + f(C.gelb, 'Could not compact – ' + (r.fehler || 'empty summary'))); return false; }
  K.av.splice(0, K.av.length, { role: 'user', content: 'Summary of our work so far (older messages were compacted):\n' + text }, { role: 'assistant', content: 'Got it – I continue from there.' }, ...rest);
  drucke(f(C.dunkel, '  ⎿ ') + f(C.leise, `Compacted ${alt.length} messages into a summary`));
  return true;
}
// ---------- Subagents fuer Code: Leiter teilt nach Dateien auf, jeder baut seinen Teil ----------
async function codeSubagenten(L, args, p, aufgabe) {
  const n = Math.max(2, Math.min(4, +p.subagenten || 2));
  const cwd = process.cwd();
  drucke(f(C.hell, '● ') + f(C.hell + C.fett, `Splitting the task between ${n} subagents`) + f(C.leise, ' · ' + modellName(p.leiter)));
  const dateien = (await A.plane('list', {}, { cwd, todo: [] }).anwenden()).ausgabe.split('\n').slice(0, 150).join('\n');
  L.antwort.werkzeug = 'Planning the parts';
  const r = await schritt(L, { ...args, agenten: undefined, agent: { weiter: true, modell: p.leiter, werkzeuge: [], system: A.LEITER(n), nachrichten: [...S.av.slice(0, -1).filter((m) => m.role !== 'tool' && !m.tool_calls).slice(-6), { role: 'user', content: `Task: ${aufgabe}\n\nProject folder: ${cwd}\nFiles now:\n${dateien || '(empty folder)'}` }] } }, true);
  L.antwort.werkzeug = null;
  if (L.gestoppt) return { fehler: 'stopped' };
  const teile = r.p && A.codePlanLesen(r.p.text, n, cwd);
  L.modell = p.arbeiter;
  if (!teile) {
    hinweisZeile('Could not split the task – working on it alone');
    const r2 = await schritt(L, { ...args, agenten: undefined, agent: { ...agentArgs(L, HAUPT()), weiter: true, modell: p.arbeiter } });
    return agentWeiter(L, args, r2, HAUPT(), aufgabe);
  }
  drucke(teile.map((t, i) => f(C.dunkel, `  ${i === 0 ? '⎿' : ' '} `) + f(C.leise, `${i + 1}. ${t.titel}  `) + f(C.dunkel, t.dateien.map((d) => A.rel(cwd, d)).join(', '))));
  const ergebnisse = [];
  for (const [i, t] of teile.entries()) {
    if (L.gestoppt) break;
    drucke(['', f(C.gelb, '◆ ') + f(C.hell + C.fett, `Subagent ${i + 1}/${teile.length} · ${t.titel}`) + f(C.leise, ' · ' + modellName(p.arbeiter))]);
    const andere = teile.filter((y) => y !== t).map((y) => `- ${y.titel}: ${y.dateien.map((d) => A.rel(cwd, d)).join(', ')}`).join('\n');
    const K = {
      av: [{ role: 'user', content: `You are subagent ${i + 1} of ${teile.length} in a team. The whole task: ${aufgabe}\n\nYOUR PART: ${t.aufgabe}\nYour files (only change these): ${t.dateien.map((d) => A.rel(cwd, d)).join(', ')}\nThe other parts (others build them – don't touch their files):\n${andere}\n${ergebnisse.length ? '\nAlready done by others:\n' + ergebnisse.map((e) => `- ${e.titel}: ${e.text}`).join('\n') + '\n' : ''}\nBuild your part now. When done, reply with 1-3 sentences: what you built and the names the others need.` }],
      todo: [], nurDateien: new Set(t.dateien.map((d) => d.toLowerCase())),
    };
    const subSchritt = () => schritt(L, { ...args, agenten: undefined, agent: { ...agentArgs(L, K), weiter: true, modell: p.arbeiter } });
    let r3 = await mitNochmal(L, await subSchritt(), subSchritt, K);
    r3 = await agentWeiter(L, args, r3, K, aufgabe);
    const text = (L.antwort.text || '').trim();
    textAbschliessen(L);
    if (r3.fehler && r3.fehler !== 'stopped') hinweisZeile('Subagent failed: ' + r3.fehler);
    ergebnisse.push({ titel: t.titel, text: text.slice(0, 600) || (r3.fehler ? 'failed' : 'done') });
  }
  if (L.gestoppt) return { fehler: 'stopped' };
  const zusammen = 'Subagents finished:\n' + ergebnisse.map((e, i) => `${i + 1}. **${e.titel}** – ${e.text}`).join('\n');
  S.av.push({ role: 'assistant', content: zusammen });
  L.antwort.text = zusammen;
  if (S.modus === 'plan' || S.modus === 'lesen') return { p: { fertig: true } };
  // danach steckt der Leiter die Teile zusammen und prueft das Ganze (vorher blieben die Teile unverbunden liegen);
  // mit /goal arbeitet er danach weiter, bis das Ziel erreicht ist
  textAbschliessen(L);
  hinweisZeile(S.ziel ? 'Subagents done – connecting the parts and checking the goal' : 'Subagents done – connecting the parts and checking that it all works');
  S.av.push({ role: 'user', content: S.ziel ? A.ZUSAMMENSTECKEN(aufgabe) + '\n\n' + zielPruefen(S.ziel) : A.ZUSAMMENSTECKEN(aufgabe) });
  const leiterSchritt = () => schritt(L, { ...args, agenten: undefined, agent: { ...agentArgs(L, HAUPT()), weiter: true, modell: p.arbeiter } });
  const r4 = await mitNochmal(L, await leiterSchritt(), leiterSchritt, HAUPT());
  return agentWeiter(L, args, r4, HAUPT(), aufgabe);
}
// Plan fertig: bauen lassen?
async function planFragen() {
  const a = await frage('Build this plan?', [
    { taste: 'y', text: 'Yes – ask before each change' },
    { taste: 'a', text: 'Yes – build it automatically' },
    { taste: 'n', text: 'No – keep planning' },
  ]);
  if (a !== 'y' && a !== 'a') return;
  S.modus = a === 'a' ? 'auto' : 'ask';
  hinweis('Mode: ' + MODUS_NAME[S.modus]);
  senden('Go ahead and implement the plan.');
}
function sitzungSichern() {
  if (!S.av.length) return;
  A.sitzungSpeichern(path.dirname(apiDatei), {
    id: S.sid, titel: S.titel || 'Session', cwd: process.cwd(), zeit: Date.now(), verlauf: S.av, fehler: S.fehlerLog || [],
    anzeige: S.verlauf.filter((n) => !n.lokal && !n.fehler).map((n) => ({ role: n.role, content: String(n.content || n.text || '').slice(0, 4000) })),
  });
}

// Antwort-Teile verarbeiten (die App schickt immer den ganzen Text bis jetzt)
function empfange(L, p) {
  const a = L.antwort;
  if (p.denken != null) a.denken = p.denken;
  if (p.rolle) a.rolle = p.rolle;
  if (p.bild) a.bild = p.bild;
  if (p.notizen) a.notizen = p.notizen;
  if (p.modell) { a.modell = p.modell; S.zuletztModell = p.modell; }
  if (p.medien) a.medien = { ...(a.medien || {}), ...p.medien };
  if ('datei' in p) a.datei = p.datei ? { ...(a.datei || {}), ...p.datei } : null;
  if (p.werkzeugTeil && L.agent) stroemen(L, p.werkzeugTeil);
  if (p.text != null && L.agent && L.textZu) { L.roh = p.text; p = { ...p, text: null }; }
  if (p.text != null && L.agent) { L.roh = p.text; p = { ...p, text: p.text.replace(/<tool_call>[\s\S]*$|```(?:json)?\s*\{\s*"(?:name|tool)"[\s\S]*$/, '') }; }
  if (p.text != null && !p.fertig) { a.text = p.text; zeilenRaus(L, false); }
  if (p.text != null && p.fertig) a.text = p.text;
  bald();
}
function antwortKopf(L) {
  const a = L.antwort;
  if (a.kopf) return [];
  a.kopf = true;
  const r = [''];
  if (a.denken) r.push(f(C.dunkel, `  ✻ Thought for ${sekunden(L.start)}`));
  return r;
}
// fertige Zeilen dauerhaft drucken, angefangene Zeile im unteren Bereich zeigen
function zeilenRaus(L, alles) {
  const a = L.antwort;
  const w = spalten() - 1;
  const zeilen = a.text.split('\n');
  const bis = alles ? zeilen.length : zeilen.length - 1;
  const neu = [];
  for (let i = a.fertigZeilen; i < bis; i++) {
    let r = mdZeile(zeilen[i], a.st, w);
    if (i === a.fertigZeilen && a.teilGedruckt) { r = r.slice(a.teilGedruckt); a.teilGedruckt = 0; }
    neu.push(...r);
  }
  if (bis > a.fertigZeilen) a.fertigZeilen = bis;
  // erste Zeile bekommt den Punkt
  if (neu.length || (!alles && zeilen[zeilen.length - 1])) {
    const k = antwortKopf(L);
    if (k.length) neu.unshift(...k);
  }
  if (!a.erster && neu.some((z) => z.replace(ANSI, '').trim())) {
    const i = neu.findIndex((z) => z.replace(ANSI, '').trim());
    neu[i] = neu[i].replace(/^ {2}/, f(C.hell, '● '));
    a.erster = true;
  }
  if (!alles) {
    const letzte = zeilen[zeilen.length - 1];
    let teil = letzte ? mdZeile(letzte, { ...a.st, tabelle: a.st.tabelle && { breiten: [...a.st.tabelle.breiten], zeilen: a.st.tabelle.zeilen } }, w).slice(a.teilGedruckt) : null;
    // sehr lange Absaetze: was nicht mehr umbricht, schon nach oben schieben
    const max = Math.max(3, zeilenHoch() - 14);
    if (teil && teil.length > max) {
      const weg = teil.length - max;
      neu.push(...teil.slice(0, weg));
      a.teilGedruckt += weg;
      teil = teil.slice(weg);
    }
    if (teil && !a.erster && teil[0].replace(ANSI, '').trim()) teil = [teil[0].replace(/^ {2}/, f(C.hell, '● ')), ...teil.slice(1)];
    a.teil = teil;
  } else a.teil = null;
  if (neu.length) drucke(neu);
}
function dateienText(L) {
  if (!L.dateien || !L.dateien.size) return '';
  let p = 0, m = 0;
  for (const d of L.dateien.values()) { p += d.plus; m += d.minus; }
  return `${L.dateien.size} ${L.dateien.size === 1 ? 'file' : 'files'} +${p} −${m}`;
}
async function abschliessen(L, fehler) {
  const a = L.antwort;
  if (a.text) zeilenRaus(L, true);
  a.teil = null;
  if (a.st.code) { drucke(f(C.dunkel, '  ╰─')); a.st.code = false; }
  a.content = a.gesamt ? a.gesamt + (a.text ? '\n\n' + a.text : '') : a.text;
  const w = spalten() - 1;
  if (fehler) {
    if (fehler === 'stopped') { drucke([...antwortKopf(L), f(C.dunkel, '  ⎿ Stopped')]); if (!a.text) a.fehler = 'Stopped.'; }
    else { drucke([...antwortKopf(L), ...umbrechen([{ t: String(fehler), s: C.rot }], w, f(C.rot, '  ✗ '), '    ')]); a.fehler = fehler; }
  }
  // Ergebnis aus dem Studio
  if (a.medien && a.medien.dateien && a.medien.dateien.length) {
    const art = { image: 'Image', video: 'Video', voice: 'Voice', upscale: 'Upscale' }[a.medien.art] || 'Result';
    const r = [...antwortKopf(L), `${f(C.hell + C.fett, '  ✓ ')}${f(C.hell, art + ' ready')}${f(C.leise, (a.medien.modell ? ' · ' + a.medien.modell : '') + ' · ' + sekunden(L.start))}`];
    if (a.medien.prompt && a.medien.art !== 'upscale') r.push(...umbrechen([{ t: a.medien.prompt, s: C.dunkel }], Math.min(w, 100), '    ', '    ').slice(0, 3));
    drucke(r);
    for (const d of a.medien.dateien) {
      if (/\.(png|jpe?g|webp|mp4|webm)$/i.test(d)) await vorschauDrucken(d);
      drucke('    ' + f(C.code, link(dateiUrl(d), kurzPfad(d))));
      S.letztes = { pfad: d };
    }
    drucke(f(C.dunkel, '    Ctrl+O opens it · ask for changes, e.g. “make it darker”'));
  } else if (a.medien && a.medien.fehlt) {
    // Studio fehlt etwas: Text kommt als normale Antwort
  }
  // gespeicherte Dateien
  if (a.datei && a.datei.dateien && a.datei.dateien.length) {
    const r = [`${f(C.hell + C.fett, '  ✓ ')}${f(C.hell, (a.datei.geaendert ? 'Updated ' : 'Saved ') + a.datei.dateien.map((x) => x.name).join(', '))}${f(C.leise, ' in ' + a.datei.ordner)}`];
    for (const d of a.datei.dateien) r.push('    ' + f(C.code, link(dateiUrl(d.pfad), kurzPfad(d.pfad))));
    S.letztes = { pfad: (a.datei.dateien.find((x) => /\.html?$/i.test(x.pfad)) || a.datei.dateien[0]).pfad };
    r.push(f(C.dunkel, '    Ctrl+O opens it'));
    drucke(r);
  }
  // kurze Statistik
  if (!fehler && (a.text || L.werkzeuge) && !(a.medien && a.medien.dateien)) {
    const t = [modellName(a.modell || L.modell || S.fest), a.rolle && ROLLE[a.rolle], L.werkzeuge ? L.werkzeuge + (L.werkzeuge === 1 ? ' tool' : ' tools') : '', dateienText(L), sekunden(L.start), S.tps && a.text ? Math.round(S.tps) + ' tok/s' : ''].filter(Boolean);
    drucke(f(C.dunkel, '  ⎿ ' + t.join(' · ')));
    // mitgeschickte Notizen aus dem Obsidian-Vault
    if (a.notizen && a.notizen.length) drucke(f(C.dunkel, '  ◆ from your notes: ') + f(C.leise, a.notizen.map((x) => x.titel).join(', ')));
  }
}

// Halbblock-Vorschau: jedes Zeichen zeigt zwei Pixel uebereinander
async function vorschauDrucken(d) {
  if (nurAusgabe || !FARBE) return;
  const b = Math.min(spalten() - 8, 64);
  const h = Math.min(32, (zeilenHoch() - 12) * 2);
  let v;
  try { v = await anfrage('GET', `/vorschau?f=${encodeURIComponent(d)}&b=${b}&h=${h}`); } catch { return; }
  if (!v || !v.px) return;
  const px = Buffer.from(v.px, 'base64');
  const p = (x, y) => { const i = (y * v.b + x) * 3; return [px[i], px[i + 1], px[i + 2]]; };
  const r = [];
  for (let y = 0; y < v.h; y += 2) {
    let z = '    ';
    for (let x = 0; x < v.b; x++) {
      const o = p(x, y);
      z += `\x1b[38;2;${o[0]};${o[1]};${o[2]}m` + (y + 1 < v.h ? `\x1b[48;2;${p(x, y + 1).join(';')}m` : '\x1b[49m') + '▀';
    }
    r.push(z + C.aus);
  }
  drucke(r);
}

// ---------- Befehle ----------
function lokal(zeilen) { drucke(['', ...zeilen, '']); }

// ---------- /usage und /stats (Zahlen von der Stats-Seite der App) ----------
const kurzZahl = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n || 0)));
const datumKey = (z) => `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, '0')}-${String(z.getDate()).padStart(2, '0')}`;
const gpuKurz = (g) => (g && g.name ? String(g.name).replace(/^NVIDIA\s+(GeForce\s+)?/i, '') : '');
const passend = (r) => { const w = spalten() - 1; return r.map((z) => (breite(z) > w ? schneideFarbig(z, w - 1) + f(C.dunkel, '…') : z)); };
function usageZeilen(st) {
  const tage = st.tage || {}, h = tage[st.heute] || {};
  const alle = { tokens: 0, anfragen: 0, dollar: 0 };
  for (const t of Object.values(tage)) for (const k in alle) alle[k] += t[k] || 0;
  for (const k in alle) alle[k] += (st.start && +st.start[k]) || 0; // Startwerte aus Settings → System
  const min = Math.max(1, Math.round((Date.now() - S.sitzung.start) / 60000));
  const n = S.sitzung.nachrichten, g = st.gpu;
  const zeile = (k, v) => '  ' + f(C.text, k.padEnd(12)) + v;
  const r = [f(C.hell + C.fett, '  Usage')];
  r.push(zeile('This chat', f(C.hell, n + (n === 1 ? ' answer' : ' answers')) + f(C.leise, ` · ${kurzZahl(S.sitzung.tokens)} tokens written · ${min} min`)));
  r.push(zeile('Today', f(C.hell, kurzZahl(h.tokens) + ' tokens') + f(C.leise, ` · ${h.anfragen || 0} requests · saved `) + f(C.hell, (h.dollar || 0).toFixed(2) + ' $')));
  r.push(zeile('All time', f(C.hell, kurzZahl(alle.tokens) + ' tokens') + f(C.leise, ` · ${alle.anfragen} requests · saved `) + f(C.hell, alle.dollar.toFixed(2) + ' $')));
  if (g && g.total) r.push(zeile('GPU now', f(C.leise, [gpuKurz(g), g.util + '%', `${(g.used / 1024).toFixed(1)} / ${Math.round(g.total / 1024)} GB VRAM`].filter(Boolean).join(' · '))));
  r.push('', f(C.dunkel, '  Everything runs on your PC, so there is no limit. “Saved” is what the same tokens would cost in the cloud.'));
  return passend(r);
}
function statsZeilen(st) {
  const tage = st.tage || {};
  const WOCHEN = Math.max(4, Math.min(20, Math.floor((spalten() - 10) / 2)));
  // Heatmap wie auf der Stats-Seite: Spalten = Wochen, Zeilen = Montag bis Sonntag
  const heute = new Date(); heute.setHours(12, 0, 0, 0);
  const montag = new Date(heute); montag.setDate(heute.getDate() - ((heute.getDay() + 6) % 7) - 7 * (WOCHEN - 1));
  const werte = Object.values(tage).map((t) => t.tokens || 0).filter(Boolean).sort((a, b) => a - b);
  const grenze = (q) => werte[Math.floor((werte.length - 1) * q)];
  const stufe = (v) => (!v ? 0 : v <= grenze(0.25) ? 1 : v <= grenze(0.5) ? 2 : v <= grenze(0.75) ? 3 : 4);
  const FARBEN = [C.dunkel, grau(105, 99), grau(155, 147), grau(205, 197), grau(255, 248)];
  const r = [f(C.hell + C.fett, '  Stats') + f(C.leise, `  – last ${WOCHEN} weeks`), ''];
  ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((name, tg) => {
    let z = '  ' + f(C.dunkel, name.padEnd(4));
    for (let wo = 0; wo < WOCHEN; wo++) {
      const d = new Date(montag); d.setDate(montag.getDate() + wo * 7 + tg);
      if (d > heute) break;
      const s = stufe((tage[datumKey(d)] || {}).tokens);
      z += FARBEN[s] + (s ? '■' : '·') + C.aus + ' ';
    }
    r.push(z);
  });
  // Zahlen fuer denselben Zeitraum
  const ab = datumKey(montag);
  const zeitraum = Object.entries(tage).filter(([k]) => k >= ab).map(([, t]) => t);
  const summe = (k) => zeitraum.reduce((a, t) => a + (t[k] || 0), 0);
  const aktiv = zeitraum.filter((t) => t.anfragen || t.tokens).length;
  const tageGesamt = Math.round((heute - montag) / 864e5) + 1;
  let serie = 0;
  for (const d = new Date(heute); ; d.setDate(d.getDate() - 1)) {
    const t = tage[datumKey(d)];
    if (t && (t.anfragen || t.tokens)) serie++;
    else if (datumKey(d) === st.heute) continue; // heute noch nichts: ab gestern zaehlen
    else break;
  }
  r.push('');
  r.push('  ' + f(C.hell, kurzZahl(summe('tokens')) + ' tokens') + f(C.leise, ' · ') + f(C.hell, summe('anfragen') + ' requests') + f(C.leise, ' · saved ') + f(C.hell, summe('dollar').toFixed(2) + ' $'));
  r.push('  ' + f(C.leise, 'Active days ') + f(C.hell, aktiv + ' of ' + tageGesamt) + f(C.leise, ' · streak ') + f(C.hell, serie + (serie === 1 ? ' day' : ' days')));
  const mod = {};
  for (const t of zeitraum) for (const [n, v] of Object.entries(t.modelle || {})) mod[n] = (mod[n] || 0) + v;
  const ges = Object.values(mod).reduce((a, b) => a + b, 0) || 1;
  const top = Object.entries(mod).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (top.length) r.push('  ' + f(C.leise, 'Favourite models ') + top.map(([n, v]) => f(C.hell, n) + f(C.leise, ' ' + Math.round((v / ges) * 100) + '%')).join(f(C.leise, ' · ')));
  const med = {};
  for (const t of zeitraum) for (const [n, v] of Object.entries(t.medien || {})) med[n] = (med[n] || 0) + v;
  const mt = [['bild', 'image', 'images'], ['video', 'video', 'videos'], ['upscale', 'upscale', 'upscales'], ['stimme', 'voice clip', 'voice clips']]
    .filter(([k]) => med[k]).map(([k, e, m]) => f(C.hell, String(med[k])) + f(C.leise, ' ' + (med[k] === 1 ? e : m)));
  if (mt.length) r.push('  ' + f(C.leise, 'Studio ') + mt.join(f(C.leise, ' · ')));
  if (!zeitraum.length) r.push(f(C.leise, '  Nothing counted yet – ask something and come back.'));
  r.push('', f(C.dunkel, '  More charts in the Glowline app under Stats.'));
  return passend(r);
}
async function befehlOderSenden(text) {
  const t = text.trim();
  if (!t) return;
  historieMerken(text);
  const m = /^\/([a-z]+)\s*([\s\S]*)$/i.exec(t);
  if (!m) return senden(text);
  const b = befehlFinden(m[1].toLowerCase());
  if (!b) { hinweis('Unknown command – type /help'); return; }
  const rest = m[2].trim();
  const w = spalten() - 1;
  switch (b.n) {
    case 'help': {
      const r = [f(C.hell + C.fett, '  Commands')];
      for (const x of BEFEHLE) r.push(kuerze('  ' + f(C.hell, ('/' + x.n + (x.arg ? ' ' + x.arg : '')).padEnd(24)) + f(C.leise, x.info), w));
      r.push('', f(C.hell + C.fett, '  Keys'));
      for (const [k, i] of [['Enter', 'send'], ['Shift+Tab', 'mode: ask → auto → plan'], ['@', 'mention a file (Tab or Enter picks it)'], ['y / a / n', 'answer a question (allow / always / no)'], ['Ctrl+J or \\ + Enter', 'new line'], ['Esc', 'stop the answer'], ['↑ ↓', 'earlier messages'], ['Tab', 'complete a command'], ['Ctrl+O', 'open the last image, video or file'], ['Hold Space', 'talk – release it and the text is typed in'], ['Ctrl+L', 'clear the screen'], ['Ctrl+C', 'stop / clear / exit']]) r.push('  ' + f(C.hell, k.padEnd(24)) + f(C.leise, i));
      r.push('', f(C.leise, '  Drag an image or video into the window to attach it (e.g. “upscale” or “what is in it?”).'), f(C.leise, '  Files you ask for are saved in this folder: ' + kurzPfad(process.cwd())));
      lokal(r);
      break;
    }
    case 'clear':
      if (S.laeuft) S.laeuft.stopp();
      S.verlauf = []; S.ziel = ''; S.immerDenken = false; S.immerSchnell = false; S.letztes = null;
      S.av = []; S.todo.length = 0; S.erlaubt.clear(); S.sid = Date.now().toString(36); S.titel = '';
      S.sitzung = { start: Date.now(), nachrichten: 0, tokens: 0 };
      out(neueSeite());
      zeigeKopf();
      hinweis('New chat');
      break;
    case 'exit': beenden(); break;
    case 'mode': {
      const x = { ask: 'ask', default: 'ask', normal: 'ask', auto: 'auto', yolo: 'auto', plan: 'plan', read: 'lesen', 'read-only': 'lesen', readonly: 'lesen', ro: 'lesen' }[rest.toLowerCase()];
      if (!x) {
        const r = [f(C.hell + C.fett, '  Mode') + f(C.leise, '  – now ') + f(C.hell, MODUS_NAME[S.modus])];
        for (const [k, i] of [['ask', 'reads freely, asks before each file change or command (default)'], ['auto', 'changes files and runs commands without asking (risky commands still ask)'], ['plan', 'only looks and writes a plan – you approve before it builds'], ['read-only', 'only looks, never changes anything']]) r.push('  ' + f(C.hell, k.padEnd(12)) + f(C.leise, i));
        r.push(f(C.dunkel, '  /mode ask | auto | plan | read-only  ·  Shift+Tab cycles ask → auto → plan'));
        lokal(r);
        break;
      }
      S.modus = x;
      if (x !== 'auto') S.erlaubt.clear();
      hinweis('Mode: ' + MODUS_NAME[x]);
      break;
    }
    case 'plan':
      S.modus = 'plan';
      if (rest) senden(rest); else hinweis('Plan mode – Glowline Code only looks and plans. Now describe the task.');
      break;
    case 'agents': {
      const m2 = /^([1-4])\s+([\s\S]+)$/.exec(rest);
      if (!m2) { hinweis('Use: /agents 2 build a todo app with a page and a backend'); break; }
      senden(m2[2], { agenten: +m2[1] });
      break;
    }
    case 'undo': case 'redo': {
      if (S.laeuft) { hinweis('Wait until the answer is done'); break; }
      const u = b.n === 'undo' ? S.staende.undo() : S.staende.redo();
      if (!u) { hinweis(b.n === 'undo' ? 'Nothing to undo' : 'Nothing to redo'); break; }
      const r = [f(C.hell, '● ') + f(C.hell + C.fett, b.n === 'undo' ? 'Undone' : 'Redone') + f(C.leise, ' · ' + u.titel)];
      for (const g of u.geaendert) r.push(f(C.dunkel, '  ⎿ ') + f(C.leise, `${g.was} ${A.rel(process.cwd(), g.pfad)}`));
      lokal(r);
      S.av.push({ role: 'user', content: `[I used /${b.n}: ${u.geaendert.map((g) => g.was + ' ' + A.rel(process.cwd(), g.pfad)).join(', ')}. Read the files again before you change them.]` }, { role: 'assistant', content: 'OK.' });
      break;
    }
    case 'todo': lokal([f(C.hell + C.fett, '  Tasks'), ...todoAnzeige(S.todo)]); break;
    case 'compact': {
      if (S.laeuft) { hinweis('Wait until the answer is done'); break; }
      if (S.av.length < 4) { hinweis('Nothing to compact yet'); break; }
      S.av.push({ role: 'assistant', content: '' });
      const ok = await kompaktieren({ modell: S.zuletztModell || S.fest }, HAUPT());
      if (S.av.length && S.av[S.av.length - 1].role === 'assistant' && !S.av[S.av.length - 1].content) S.av.pop();
      if (ok) sitzungSichern();
      break;
    }
    case 'resume': {
      const l = A.sitzungen(path.dirname(apiDatei));
      const hier = l.filter((x) => x.cwd && x.cwd.toLowerCase() === process.cwd().toLowerCase());
      const liste = [...hier, ...l.filter((x) => !hier.includes(x))].slice(0, 20);
      if (!rest) {
        const r = [f(C.hell + C.fett, '  Sessions') + f(C.leise, '  – /resume <number>')];
        liste.forEach((x, i) => r.push(kuerze('  ' + f(C.dunkel, String(i + 1).padStart(3)) + ' ' + f(C.text, x.titel) + f(C.dunkel, `  ${kurzPfad(x.cwd || '')} · ${new Date(x.zeit).toLocaleString()} · ${x.n} msg`), w)));
        if (!liste.length) r.push(f(C.leise, '  No saved sessions yet.'));
        lokal(r);
        break;
      }
      const x = liste[+rest - 1];
      const j = x && A.sitzungLaden(path.dirname(apiDatei), x.id);
      if (!j) { hinweis('No session ' + rest + ' – type /resume for the list'); break; }
      sitzungUebernehmen(j, w);
      break;
    }
    case 'diff': {
      const r = [];
      let n = 0;
      for (const d of S.staende.sitzung()) {
        let jetzt = null;
        try { jetzt = fs.readFileSync(d.pfad, 'utf8'); } catch {}
        const alt = d.alt == null ? null : d.alt.toString('utf8');
        if (alt === jetzt) continue;
        n++;
        const rp = A.rel(process.cwd(), d.pfad);
        if (jetzt == null) { r.push('', f(C.rot, '● ') + f(C.hell + C.fett, rp) + f(C.leise, '  removed')); continue; }
        const df = A.diff(alt, jetzt);
        r.push('', f(C.gruen, '● ') + f(C.hell + C.fett, rp) + f(C.leise, alt == null ? `  new · ${df.plus} ${df.plus === 1 ? 'line' : 'lines'}` : `  +${df.plus} −${df.minus}`), ...diffAnzeige(df, d.pfad, 80));
      }
      if (!n) { hinweis('No file changes in this session yet'); break; }
      lokal([f(C.hell + C.fett, `  Changes in this session · ${n} ${n === 1 ? 'file' : 'files'}`), ...r]);
      break;
    }
    case 'review': {
      if (S.laeuft) { hinweis('Wait until the answer is done'); break; }
      let stoff = '';
      for (const d of S.staende.sitzung()) {
        let jetzt = null;
        try { jetzt = fs.readFileSync(d.pfad, 'utf8'); } catch {}
        const alt = d.alt == null ? null : d.alt.toString('utf8');
        if (alt === jetzt) continue;
        const rp = A.rel(process.cwd(), d.pfad);
        if (jetzt == null) { stoff += `--- ${rp} (removed)\n`; continue; }
        stoff += `--- ${rp}${alt == null ? ' (new file)' : ''}\n` + A.diff(alt, jetzt).zeilen.map((z) => (z.art === '…' ? '...' : `${z.art} ${z.neu ?? z.alt ?? ''}: ${z.text}`)).join('\n') + '\n';
      }
      let woher = 'the changes made in this session';
      if (!stoff.trim()) {
        try { stoff = require('child_process').execFileSync('git', ['diff', '--no-color', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 8e6, windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }); woher = 'the uncommitted git changes'; } catch {}
      }
      if (!stoff.trim()) { hinweis('Nothing to review – no changes in this session and no uncommitted git changes'); break; }
      senden(`Review ${woher} below. Look for bugs, edge cases, security problems, broken behaviour and leftovers (debug code, TODOs). Read the surrounding code with read/grep where you need context. Don't change any files.\nAnswer with a list of findings, most severe first, each with file:line and a one-line fix idea, then a one-line verdict. If it all looks good, say so.${rest ? '\nFocus on: ' + rest : ''}\n\n\`\`\`diff\n${stoff.slice(0, 24000)}\n\`\`\``, { anzeige: '/review' + (rest ? ' ' + rest : ''), nurLesen: true });
      break;
    }
    case 'status': {
      const id = S.fest || S.zuletztModell;
      const ctx = bekannterKontext(id);
      const r = [f(C.hell + C.fett, '  Status')];
      const zeile = (k, v) => r.push(kuerze('  ' + f(C.leise, k.padEnd(10)) + v, w));
      const zweig = gitZweig(process.cwd());
      const rg = A.projektRegeln(process.cwd());
      const ch = S.staende.sitzung().length;
      zeile('Model', f(C.text, S.fest ? modellName(S.fest) + ' (fixed)' : 'Auto' + (S.zuletztModell ? ' · last: ' + modellName(S.zuletztModell) : '')));
      zeile('Mode', f(C.text, MODUS_NAME[S.modus]) + (S.erlaubt.size ? f(C.dunkel, ' · always allowed: ' + [...S.erlaubt].map((x) => (x === 'befehl' ? 'commands' : 'file changes')).join(', ')) : ''));
      zeile('Folder', f(C.text, kurzPfad(process.cwd())) + (zweig ? f(C.dunkel, '  ⎇ ' + zweig) : ''));
      zeile('Rules', rg.length ? f(C.text, rg.map((x) => kurzPfad(x.pfad)).join(', ')) : f(C.dunkel, 'none – /init writes an AGENTS.md'));
      zeile('Context', S.kontext ? f(C.text, kurzZahl(S.kontext) + (ctx ? ' / ' + kurzZahl(ctx) + ` (${Math.round((S.kontext / ctx) * 100)}%)` : '') + ' tokens') : f(C.dunkel, '–'));
      zeile('Session', f(C.text, S.titel || 'new') + f(C.dunkel, ` · ${S.av.length} messages`));
      zeile('Changes', ch ? f(C.text, `${ch} ${ch === 1 ? 'file' : 'files'}`) + f(C.dunkel, ' · /diff shows them · /undo takes back the last') : f(C.dunkel, 'none yet'));
      if (S.todo.length) zeile('Tasks', f(C.text, `${S.todo.filter((t) => t.status === 'done').length}/${S.todo.length} done`));
      lokal(r);
      break;
    }
    case 'theme': {
      const ids = Object.keys(D.GL);
      const wahl = String(rest || '').trim().toLowerCase();
      if (!wahl) {
        const r = [f(C.hell + C.fett, '  Themes') + f(C.leise, '  – /theme <number or name> · also in ⚙ Settings → CLIs')];
        ids.forEach((id, i) => {
          const d = D.GL[id], an = id === designId;
          r.push(kuerze('  ' + f(an ? C.gruen : C.dunkel, an ? '●' : ' ') + ' ' + f(C.dunkel, String(i + 1).padStart(2) + '.') + ' ' + f(an ? C.hell : C.text, d.name.padEnd(23)) + muster(d) + '  ' + f(C.leise, d.info), w));
        });
        lokal(r);
        break;
      }
      const id = ids.find((x, i) => x === wahl || String(i + 1) === wahl || D.GL[x].name.toLowerCase() === wahl) || ids.find((x) => D.GL[x].name.toLowerCase().startsWith(wahl));
      if (!id) { hinweis('Unknown theme – /theme lists them'); break; }
      wendeDesign(id);
      anfrage('POST', '/design', { design: id }).catch(() => {});
      lokal([f(C.gruen, '  ● ') + f(C.hell, 'Theme: ' + D.GL[id].name) + '  ' + muster(D.GL[id]) + f(C.leise, '  ' + D.GL[id].info)]);
      break;
    }
    case 'init':
      senden('Look at this project (list it and read the main files) and write a short AGENTS.md in the project folder with: what the project is, how to install, build, run and test it, the folder layout, and the code conventions you notice. Keep it under 60 lines. If AGENTS.md already exists, improve it.', { anzeige: '/init' });
      break;
    case 'retry': {
      const v = S.verlauf;
      const i = v.map((n) => n.role).lastIndexOf('user');
      if (i < 0 || S.laeuft) { hinweis(S.laeuft ? 'Wait for the answer first' : 'Nothing to retry'); break; }
      const alt = v[i];
      v.splice(i);
      { const k = S.av.map((n) => n.role).lastIndexOf('user'); if (k >= 0) S.av.splice(k); }
      senden(alt.content, { anhang: alt.anhang || null, ohneMedium: true });
      break;
    }
    case 'copy': {
      const a = [...S.verlauf].reverse().find((n) => n.role === 'assistant' && n.content && !n.lokal);
      if (!a) { hinweis('No answer yet'); break; }
      await anfrage('POST', '/kopieren', { text: a.content }).then(() => hinweis('Copied'), () => hinweis('Could not copy'));
      break;
    }
    case 'open': oeffneLetztes(); break;
    case 'think': case 'code': case 'fast':
      if (!rest) { hinweis(`Type your question after /${b.n}`); break; }
      senden(rest, { rolle: { think: 'denker', code: 'coder', fast: 'schnell' }[b.n], ohneStudio: true, anzeige: t });
      break;
    case 'thinking':
      S.immerDenken = rest ? !/^(off|aus|0|no|nein)$/i.test(rest) : !S.immerDenken;
      if (S.immerDenken) { S.fest = ''; S.immerSchnell = false; }
      hinweis(S.immerDenken ? 'Every message now goes to the reasoning model' : 'Cowork picks the model again');
      break;
    case 'image': case 'video': case 'voice':
      if (!rest) { hinweis(`Describe what you want after /${b.n}`); break; }
      senden(rest, { erzwinge: { art: b.n }, ohneMedium: b.n === 'voice', anzeige: t });
      break;
    case 'upscale': {
      const mm = rest && findeMedium(rest);
      if (rest && !mm) { hinweis('File not found: ' + kuerze(rest, 60)); break; }
      senden(mm ? 'Upscale ' + path.basename(mm.pfad) : 'Upscale this', { erzwinge: { art: 'upscale', quelle: mm ? mm.pfad : undefined }, anhang: mm && /\.(png|jpe?g|webp)$/i.test(mm.pfad) ? mm.pfad : null, ohneMedium: true, anzeige: t });
      break;
    }
    case 'file':
      if (!rest) { hinweis('Say what the file should contain, e.g. /file a jump game as HTML'); break; }
      senden(rest, { datei: true, ohneMedium: true, anzeige: t });
      break;
    case 'goal':
      if (!rest) { lokal([f(C.leise, S.ziel ? '  Current goal: ' + S.ziel + ' – /goal off clears it' : '  No goal set. Example: /goal all checks in test.js pass – the agent then keeps working until it is reached')]); break; }
      S.ziel = /^(off|aus|clear|none)$/i.test(rest) ? '' : rest.slice(0, 300);
      hinweis(S.ziel ? 'Goal set' : 'Goal cleared');
      break;
    case 'model': {
      try { info = await anfrage('GET', '/info'); } catch {}
      const l = (info && info.modelle) || [];
      if (!rest) {
        const r = [f(C.hell + C.fett, '  Models') + f(C.leise, '  – /model <number or name> · /auto to let Cowork pick')];
        l.slice(0, 60).forEach((x, i) => r.push(kuerze('  ' + f(C.dunkel, String(i + 1).padStart(3)) + ' ' + (x.id === S.fest ? f(C.hell, '› ' + x.name) : f(C.text, '  ' + x.name)) + f(C.dunkel, '  ' + x.id.split(',')[0]), w)));
        if (!l.length) r.push(f(C.leise, '  No models found – is Ollama running?'));
        lokal(r);
        break;
      }
      const nr = /^\d+$/.test(rest) ? l[+rest - 1] : null;
      const q = rest.toLowerCase();
      const treffer = nr || l.find((x) => x.name.toLowerCase() === q || x.id.toLowerCase() === q) || l.find((x) => x.name.toLowerCase().startsWith(q)) || l.find((x) => x.id.toLowerCase().includes(q));
      if (!treffer) { hinweis('No model called “' + rest + '” – type /model for the list'); break; }
      S.fest = treffer.id; S.immerDenken = false; S.immerSchnell = false;
      meldeModell();
      hinweis('Every message now goes to ' + treffer.name);
      break;
    }
    case 'auto': S.fest = ''; S.immerDenken = false; S.immerSchnell = false; meldeModell(); hinweis('Cowork picks the model again'); break;
    case 'effort': {
      const jetzt = S.immerDenken ? 'high' : S.immerSchnell ? 'low' : 'medium';
      const stufe = { low: 'low', l: 'low', fast: 'low', min: 'low', medium: 'medium', m: 'medium', mid: 'medium', auto: 'medium', high: 'high', h: 'high', max: 'high', think: 'high' }[rest.toLowerCase()];
      if (!stufe) {
        const r = [f(C.hell + C.fett, '  Effort') + f(C.leise, '  – now ') + f(C.hell, jetzt)];
        for (const [s, i] of [['low', 'every message goes to the fast model – quickest answers'], ['medium', 'Auto: Cowork picks the right model for each message'], ['high', 'every message goes to the reasoning model – thinks longer']]) r.push('  ' + (s === jetzt ? f(C.hell, '› ' + s.padEnd(9)) : f(C.text, '  ' + s.padEnd(9))) + f(C.leise, i));
        r.push(f(C.dunkel, '  /effort low | medium | high'));
        lokal(r);
        break;
      }
      S.fest = ''; S.immerDenken = stufe === 'high'; S.immerSchnell = stufe === 'low';
      hinweis({ low: 'Effort low – every message goes to the fast model', medium: 'Effort medium – Cowork picks the model again', high: 'Effort high – every message goes to the reasoning model' }[stufe]);
      break;
    }
    case 'usage': case 'stats': {
      let st;
      try { st = await anfrage('GET', '/stats'); } catch { hinweis('Could not read the stats'); break; }
      lokal(b.n === 'usage' ? usageZeilen(st) : statsZeilen(st));
      break;
    }
    case 'autostart': {
      const an = /^(on|an|ein|yes|ja)$/i.test(rest) ? true : /^(off|aus|no|nein)$/i.test(rest) ? false : undefined;
      try {
        const r = await anfrage('POST', '/autostart', { an });
        lokal([an === undefined
          ? f(C.leise, '  Start with Windows is ') + f(C.hell, r.an ? 'on' : 'off') + f(C.leise, ' · /autostart ' + (r.an ? 'off' : 'on') + ' to change it')
          : f(C.hell + C.fett, '  ✓ ') + f(C.hell, r.an ? 'Glowline now starts with Windows (hidden in the tray) – gl is ready right away.' : 'Glowline no longer starts with Windows – gl starts it when you need it.')]);
      } catch { hinweis('Update the Glowline app to use /autostart'); }
      break;
    }
    case 'update': await updateBefehl(); break;
    case 'mic': {
      let r;
      try { r = await anfrage('POST', '/hoeren/einrichten'); } catch { hinweis('Update the Glowline app to use voice input in gl'); break; }
      if (r && r.fehler) { lokal([f(C.rot, '  ' + r.fehler)]); break; }
      lokal(r && r.bereit
        ? [f(C.hell + C.fett, '  ✓ ') + f(C.hell, 'Voice input is ready (' + r.modell + ').') + f(C.leise, ' Hold Space, talk, let go – the text lands in the input.')]
        : [f(C.hell + C.fett, '  Voice input') + f(C.leise, ' · opened the setup in the Glowline window – download a speech model once (runs on this PC).'), f(C.leise, '  Then hold Space here, talk and let go.')]);
      break;
    }
  }
  bald();
}
// /update: neue Version suchen, zeigen was neu ist, laden (mit Balken), installieren – Glowline startet neu
async function updateBefehl() {
  let st;
  hinweis('Checking for updates…', 15000);
  try { st = await anfrage('GET', '/update'); } catch { hinweis('Update the Glowline app to use /update'); return; }
  S.hinweis = '';
  if (st.fehler && !st.neu) { lokal([f(C.rot, '  ' + st.fehler)]); return; }
  S.updateNeu = st.neu || null;
  if (!st.neu) { lokal([f(C.hell + C.fett, '  ✓ ') + f(C.hell, 'Glowline ' + st.version + ' is up to date.')]); return; }
  if (S.laeuft) { hinweis('Wait for the answer first'); return; }
  lokal([
    f(C.hell + C.fett, '  Updating to Glowline ' + st.neu) + f(C.leise, ' · you have ' + st.version),
    ...(st.punkte || []).map((z) => (z.startsWith('  ') ? kuerze(f(C.dunkel, '      ') + f(C.leise, z.trim()), spalten() - 1) : f(C.leise, '  • ') + f(C.text, z))),
  ]);
  try { st = await anfrage('POST', '/update/laden'); } catch { hinweis('Glowline is not reachable'); return; }
  while (!st.bereit && !st.fehler) {
    const p = st.gesamt ? (st.geladen / st.gesamt) * 100 : 0;
    hinweis(`Downloading Glowline ${st.neu}  ${balken(p, 20)}  ${Math.floor(p)} %  ·  ${(st.geladen / 1048576).toFixed(0)} / ${(st.gesamt / 1048576).toFixed(0)} MB`, 2000);
    await new Promise((r) => setTimeout(r, 400));
    try { st = await anfrage('GET', '/update/stand'); } catch { hinweis('Glowline is not reachable'); return; }
    if (!st.laedt && !st.bereit && !st.fehler) st.fehler = 'The download stopped – try /update now again';
  }
  S.hinweis = '';
  if (!st.bereit) { lokal([f(C.rot, '  ' + st.fehler)]); return; }
  let ok = false;
  try { ok = (await anfrage('POST', '/update/installieren')).ok; } catch {}
  if (!ok) { lokal([f(C.rot, '  Could not start the update – try /update now again')]); return; }
  lokal([f(C.hell + C.fett, '  ✓ ') + f(C.hell, `Installing Glowline ${st.neu} – Glowline restarts in a few seconds.`)]);
  beenden(0, 'Then type gl again to use Glowline ' + st.neu + '.');
}
function oeffneLetztes() {
  if (!S.letztes) { hinweis('Nothing to open yet'); return; }
  anfrage('POST', '/oeffnen', { pfad: S.letztes.pfad }).then((r) => hinweis(r && r.ok ? 'Opened ' + path.basename(S.letztes.pfad) : 'Can’t open that file'), () => hinweis('Glowline is not reachable'));
}

// ---------- Sprechen: Leertaste gedrueckt halten ----------
// Terminals melden kein Loslassen. Eine gehaltene Leertaste erkennt man an der Tasten-Wiederholung von Windows
// (nach ~0,5 s kommen ~30 Leerzeichen pro Sekunde); hoeren die auf, ist die Taste wieder oben.
// Glowline nimmt auf (die App hat das Mikrofon und die Spracherkennung), gl bekommt nur den Text.
const SP = { lauf: null, an: null, schreibt: false, pegel: [], uhr: null, pegelUhr: null };
const SP_SCHNELL = 150; // ms – so schnell tippt niemand drei Leerzeichen hintereinander
function leertaste(n) {
  if (S.frage) return;
  const jetzt = Date.now();
  if (SP.an) { SP.an.abstand = (jetzt - SP.an.letzte) / n; SP.an.letzte = jetzt; loslassenPlanen(); return; }
  if (SP.schreibt) return; // der Text kommt gleich – bis dahin nichts dazwischen tippen
  const l = SP.lauf;
  if (!l || jetzt - l.letzte > 1200) SP.lauf = { vorher: S.eingabe, cursor: S.cursor, schnell: 0, letzte: jetzt };
  else { l.schnell = jetzt - l.letzte < SP_SCHNELL ? l.schnell + 1 : 0; l.letzte = jetzt; }
  SP.lauf.schnell += n - 1; // mehrere Leerzeichen in einem Paket = Wiederholung
  einfuegen(' '.repeat(n));
  if (SP.lauf.schnell < 2) return;
  // gehalten: die Leerzeichen wieder weg, aufnehmen
  S.eingabe = SP.lauf.vorher; S.cursor = SP.lauf.cursor; SP.lauf = null;
  sprechenStart(jetzt);
}
function sprechenStart(jetzt) {
  const a = { modus: 'startet', letzte: jetzt, abstand: 33 };
  SP.an = a; SP.pegel = [];
  a.bereit = anfrage('POST', '/hoeren/start').catch(() => ({ fehler: 'Update the Glowline app to use voice input in gl' }));
  a.bereit.then((r) => {
    if (a.modus !== 'startet') return;
    if (r && r.ok) { a.modus = 'nimmt'; pegelHolen(a); } else { a.modus = 'fehler'; hinweis((r && r.fehler) || 'Voice input did not start', 5000); }
    bald();
  });
  loslassenPlanen();
  bald();
}
function loslassenPlanen() {
  clearTimeout(SP.uhr);
  // etwas Luft fuer Ruckler im Terminal, bei langsamer Wiederholung entsprechend mehr
  SP.uhr = setTimeout(loslassen, Math.min(700, Math.max(260, (SP.an ? SP.an.abstand : 33) * 5)));
}
function pegelHolen(a) {
  clearInterval(SP.pegelUhr);
  const uhr = setInterval(async () => {
    if (SP.an !== a || a.modus !== 'nimmt') return clearInterval(uhr);
    try { const r = await anfrage('GET', '/hoeren/pegel'); SP.pegel = [...SP.pegel, r.pegel || 0].slice(-12); bald(); } catch {}
  }, 110);
  SP.pegelUhr = uhr;
}
async function loslassen() {
  const a = SP.an;
  if (!a) return;
  SP.an = null;
  clearInterval(SP.pegelUhr);
  if (a.modus === 'fehler' || a.modus === 'abgebrochen') { bald(); return; }
  a.modus = 'fertig';
  SP.schreibt = true;
  bald();
  const s = await a.bereit;
  let r = s;
  if (s && s.ok) { try { r = await anfrage('POST', '/hoeren/stopp', {}); } catch { r = { fehler: 'Glowline is not reachable' }; } }
  SP.schreibt = false;
  if (r && r.text) {
    const vor = [...S.eingabe].slice(0, S.cursor).join('');
    einfuegen((vor && !/\s$/.test(vor) ? ' ' : '') + r.text);
  } else hinweis((r && r.fehler) || 'Didn’t catch anything – try again a bit closer to the microphone', 5000);
  bald();
}
// Esc / Ctrl+C beim Sprechen: Aufnahme wegwerfen. SP.an bleibt, bis die Leertaste oben ist (sonst ginge gleich die naechste los)
function sprechenAbbrechen() {
  const a = SP.an;
  if (!a || a.modus === 'abgebrochen') return;
  const lief = a.modus;
  a.modus = 'abgebrochen';
  clearInterval(SP.pegelUhr);
  if (lief !== 'fehler') a.bereit.then((s) => { if (s && s.ok) anfrage('POST', '/hoeren/stopp', { verwerfen: true }).catch(() => {}); });
  hinweis('Recording cancelled', 2000);
}
const BLOECKE = '▁▂▃▄▅▆▇█';
function sprechZeile(w) {
  if (SP.schreibt) return kuerze('  ' + f(C.gelb, '◌ ') + f(C.hell, 'Turning speech into text…'), w);
  const a = SP.an;
  if (!a || (a.modus !== 'startet' && a.modus !== 'nimmt')) return '';
  const wellen = Array.from({ length: 12 }, (_, i) => BLOECKE[Math.round(Math.min(1, (SP.pegel[SP.pegel.length - 12 + i] || 0) * 10) * 7)]).join('');
  return kuerze('  ' + f(C.rot, '● ') + f(C.hell + C.fett, a.modus === 'startet' ? 'Starting the microphone…' : 'Listening') + '  ' + f(C.gelb, wellen)
    + f(C.dunkel, '  release Space to finish · Esc cancels'), w);
}

// ---------- Tastatur ----------
function einfuegen(t) {
  const z = [...S.eingabe];
  const neu = [...t];
  z.splice(S.cursor, 0, ...neu);
  S.eingabe = z.join('');
  S.cursor += neu.length;
  S.wahl = 0;
  S.hPos = -1;
}
function absenden() {
  const tr = befehlTreffer();
  if (tr.length) {
    const b = tr[S.wahl] || tr[0];
    // Befehl mit Argument: erst vervollstaendigen, ohne Argument direkt ausfuehren
    if (b.arg && !['model', 'upscale', 'goal', 'thinking', 'effort', 'autostart', 'update', 'mode', 'resume', 'plan', 'review'].includes(b.n)) { S.eingabe = '/' + b.n + ' '; S.cursor = [...S.eingabe].length; bald(); return; }
    S.eingabe = '/' + b.n;
  }
  // "\" am Zeilenende + Enter = neue Zeile
  if (/\\$/.test(S.eingabe) && S.cursor === [...S.eingabe].length) { S.eingabe = S.eingabe.slice(0, -1); S.cursor--; einfuegen('\n'); bald(); return; }
  const t = S.eingabe;
  if (!t.trim()) return;
  S.eingabe = ''; S.cursor = 0; S.hPos = -1;
  befehlOderSenden(t);
  bald();
}
function wortGrenze(richtung) {
  const z = [...S.eingabe];
  let i = S.cursor;
  if (richtung < 0) { while (i > 0 && /\s/.test(z[i - 1])) i--; while (i > 0 && !/\s/.test(z[i - 1])) i--; }
  else { while (i < z.length && /\s/.test(z[i])) i++; while (i < z.length && !/\s/.test(z[i])) i++; }
  return i;
}
function historie(richtung) {
  if (!S.historie.length) return;
  if (S.hPos === -1) { if (richtung > 0) return; S.hEntwurf = S.eingabe; S.hPos = S.historie.length; }
  S.hPos = Math.max(0, Math.min(S.historie.length, S.hPos + richtung));
  S.eingabe = S.hPos === S.historie.length ? S.hEntwurf : S.historie[S.hPos];
  if (S.hPos === S.historie.length) S.hPos = -1;
  S.cursor = [...S.eingabe].length;
}
function taste(k) {
  // beim Sprechen zaehlen nur Esc und Ctrl+C (abbrechen)
  if (SP.an) { if (k === '\x1b' || k === '\x03') sprechenAbbrechen(); bald(); return; }
  SP.lauf = null;
  // Nachfrage offen: y/a/n, ↑↓ + Enter; Esc/Ctrl+C stoppt
  if (S.frage) {
    const fr = S.frage, n = fr.optionen.length;
    if (k === '\x1b[A' || k === '\x1bOA') fr.wahl = (fr.wahl + n - 1) % n;
    else if (k === '\x1b[B' || k === '\x1bOB' || k === '\t') fr.wahl = (fr.wahl + 1) % n;
    else if (k === '\r') fr.ok(fr.optionen[fr.wahl].taste);
    else if (k === '\x1b' || k === '\x03') { if (fr.lauf && S.laeuft === fr.lauf) S.laeuft.stopp(); else fr.ok('n'); }
    else { const o = fr.optionen.find((y) => y.taste === k.toLowerCase() || String(fr.optionen.indexOf(y) + 1) === k); if (o) fr.ok(o.taste); }
    bald();
    return;
  }
  const dt = dateiTreffer();
  if (dt.length && ['\x1b[A', '\x1bOA', '\x1b[B', '\x1bOB', '\t', '\r'].includes(k)) {
    S.wahl = Math.min(S.wahl, dt.length - 1);
    if (k === '\t' || k === '\r') dateiEinsetzen(dt[S.wahl] || dt[0]);
    else S.wahl = (S.wahl + (k.endsWith('A') ? dt.length - 1 : 1)) % dt.length;
    bald();
    return;
  }
  const z = [...S.eingabe];
  const tr = befehlTreffer();
  if (k !== '\x03') S.ctrlC = 0;
  switch (k) {
    case '\r': absenden(); return;
    case '\n': einfuegen('\n'); break; // Ctrl+J / Ctrl+Enter
    case '\x7f': case '\b': if (S.cursor > 0) { z.splice(S.cursor - 1, 1); S.eingabe = z.join(''); S.cursor--; S.wahl = 0; } break;
    case '\x1b[3~': if (S.cursor < z.length) { z.splice(S.cursor, 1); S.eingabe = z.join(''); } break;
    case '\x1b[D': case '\x1bOD': S.cursor = Math.max(0, S.cursor - 1); break;
    case '\x1b[C': case '\x1bOC': S.cursor = Math.min(z.length, S.cursor + 1); break;
    case '\x1b[1;5D': case '\x1b[1;3D': case '\x1bb': S.cursor = wortGrenze(-1); break;
    case '\x1b[1;5C': case '\x1b[1;3C': case '\x1bf': S.cursor = wortGrenze(1); break;
    case '\x1b[H': case '\x1bOH': case '\x1b[1~': case '\x01': S.cursor = 0; break;
    case '\x1b[F': case '\x1bOF': case '\x1b[4~': case '\x05': S.cursor = z.length; break;
    case '\x1b[A': case '\x1bOA': if (tr.length) S.wahl = (S.wahl + tr.length - 1) % tr.length; else historie(-1); break;
    case '\x1b[B': case '\x1bOB': if (tr.length) S.wahl = (S.wahl + 1) % tr.length; else historie(1); break;
    case '\t': if (tr.length) { const b = tr[S.wahl] || tr[0]; S.eingabe = '/' + b.n + (b.arg ? ' ' : ''); S.cursor = [...S.eingabe].length; } break;
    case '\x15': z.splice(0, S.cursor); S.eingabe = z.join(''); S.cursor = 0; break; // Ctrl+U
    case '\x0b': S.eingabe = z.slice(0, S.cursor).join(''); break; // Ctrl+K
    case '\x17': { const i = wortGrenze(-1); z.splice(i, S.cursor - i); S.eingabe = z.join(''); S.cursor = i; break; } // Ctrl+W
    case '\x0f': oeffneLetztes(); break; // Ctrl+O
    case '\x1b[Z': S.modus = MODI[(MODI.indexOf(S.modus) + 1) % MODI.length]; hinweis('Mode: ' + MODUS_NAME[S.modus] + (S.modus === 'plan' ? ' – Glowline Code only looks and plans' : ''), 2500); break; // Shift+Tab
    case '\x0c': out(neueSeite()); zeigeKopf(); break; // Ctrl+L
    case '\x1b':
      if (tr.length) { S.eingabe = ''; S.cursor = 0; }
      else if (S.laeuft) S.laeuft.stopp();
      else if (S.wartend) S.wartend = null;
      break;
    case '\x03':
      if (S.laeuft) { S.laeuft.stopp(); S.ctrlC = 0; }
      else if (S.eingabe) { S.eingabe = ''; S.cursor = 0; }
      else if (Date.now() - S.ctrlC < 2000) return beenden();
      else { S.ctrlC = Date.now(); hinweis('Press Ctrl+C again to exit', 2000); }
      break;
    case '\x04': if (!S.eingabe) return beenden(); break;
    default:
      // normale Zeichen (Steuerzeichen und unbekannte Sequenzen weglassen)
      if (!k.startsWith('\x1b') && !/[\x00-\x08\x0e-\x1f]/.test(k)) einfuegen(k);
  }
  bald();
}
// Eingabe zerlegen: Tasten, Escape-Sequenzen, eingefuegter Text
// ---------- Fenstergroesse vom Terminal ----------
let groesseWarten = null;
function frageGroesse() {
  if (fenster.offen > 3) {
    // Terminal antwortet nicht – nicht weiter fragen. Hat es frueher geantwortet, ging nur eine Antwort verloren: neu anfangen.
    if (!fenster.antwort || Date.now() - fenster.antwort < 3000) return;
    fenster.offen = 0;
  }
  fenster.offen++;
  out('\x1b[?2026h\x1b7\x1b[9999;9999H\x1b[6n\x1b8\x1b[?2026l');
}
function groesseErhalten(s, z) {
  fenster.antwort = Date.now();
  if (s < 20 || z < 5) return;
  const neu = s !== breiteFenster() || z !== hoeheFenster();
  fenster.spalten = s; fenster.zeilen = z;
  if (groesseWarten) { const w = groesseWarten; groesseWarten = null; w(); return; }
  // Glim pausiert bis zum Neuaufbau (sonst blinzelt er kurz an der alten Stelle ins umgebrochene Bild)
  if (neu) { live.kopf = null; clearTimeout(groesseUhr); groesseUhr = setTimeout(neuAufbauen, 25); }
}
// beim Start kurz auf die erste Antwort warten (hoechstens 400 ms)
function ersteGroesse() {
  return new Promise((ok) => { groesseWarten = ok; frageGroesse(); setTimeout(() => { if (groesseWarten === ok) { groesseWarten = null; ok(); } }, 400); });
}
let einPuffer = '', imPaste = false, pasteText = '', escUhr = null;
const LOG = process.env.GLOWLINE_CLI_LOG;
const log = (...x) => { if (LOG) try { fs.appendFileSync(LOG, x.map((y) => (typeof y === 'string' ? y : JSON.stringify(y))).join(' ') + '\n'); } catch {} };
function eingang(d) {
  log('ein', JSON.stringify(d));
  einPuffer += d;
  clearTimeout(escUhr);
  while (einPuffer.length) {
    if (imPaste) {
      const e = einPuffer.indexOf('\x1b[201~');
      if (e < 0) { pasteText += einPuffer; einPuffer = ''; break; }
      pasteText += einPuffer.slice(0, e);
      einPuffer = einPuffer.slice(e + 6);
      imPaste = false;
      // eine Groessen-Antwort, die mitten ins Einfuegen gefallen ist, nicht als Text einfuegen
      pasteText = pasteText.replace(/\x1b\[(\d+);(\d+)R/g, (_, z, s) => { if (fenster.offen) { fenster.offen--; groesseErhalten(+s, +z); } return ''; });
      SP.lauf = null;
      if (!SP.an) einfuegen(pasteText.replace(/\r\n?/g, '\n').replace(/\n$/, ''));
      pasteText = '';
      bald();
      continue;
    }
    if (einPuffer.startsWith('\x1b[200~')) { imPaste = true; einPuffer = einPuffer.slice(6); continue; }
    if (einPuffer[0] === '\x1b') {
      // Antwort auf die Groessen-Frage (nur wenn gefragt – Shift+F3 sieht genauso aus)
      const g = fenster.offen ? /^\x1b\[(\d+);(\d+)R/.exec(einPuffer) : null;
      if (g) { einPuffer = einPuffer.slice(g[0].length); fenster.offen--; groesseErhalten(+g[2], +g[1]); continue; }
      const m = /^\x1b(\[[0-9;]*[~A-Za-z]|O[A-Za-z]|[bf])/.exec(einPuffer);
      if (m) { taste(m[0]); einPuffer = einPuffer.slice(m[0].length); continue; }
      // einzelnes Esc: kurz warten, ob noch etwas folgt (laenger, wenn eine Groessen-Antwort unterwegs ist –
      // sonst wuerde eine geteilte Antwort wie ein Esc die laufende Antwort stoppen)
      if (einPuffer.length === 1) { escUhr = setTimeout(() => { if (einPuffer === '\x1b') { einPuffer = ''; taste('\x1b'); } }, fenster.offen ? 200 : 40); break; }
      if (einPuffer[1] === '\r') { einfuegen('\n'); bald(); einPuffer = einPuffer.slice(2); continue; } // Alt+Enter
      einPuffer = einPuffer.slice(1);
      taste('\x1b');
      continue;
    }
    // ohne Bracketed Paste: ein Stueck mit Text UND Enter ist eingefuegt, nicht getippt
    const bis = einPuffer.search(/\x1b/);
    const stueck = bis < 0 ? einPuffer : einPuffer.slice(0, bis);
    if (stueck.length > 1 && /[^\r\n]/.test(stueck) && /[\r\n]/.test(stueck.replace(/[\r\n]+$/, ''))) {
      SP.lauf = null;
      if (!SP.an) einfuegen(stueck.replace(/\r\n?/g, '\n').replace(/\n+$/, ''));
      einPuffer = einPuffer.slice(stueck.length);
      bald();
      continue;
    }
    // einzelne Zeichen (Ersatzpaare zusammenlassen)
    const ch = String.fromCodePoint(einPuffer.codePointAt(0));
    einPuffer = einPuffer.slice(ch.length);
    if (ch.length === 1 && ch < ' ' && ch !== '\r' && ch !== '\n' && ch !== '\t' && ch !== '\x7f') { taste(ch); continue; }
    if (ch === '\r' || ch === '\n' || ch === '\t' || ch === '\x7f') { taste(ch); continue; }
    if (S.frage) { taste(ch); bald(); continue; } // Nachfrage offen: y / a / n / 1-3 beantworten sie
    // mehrere normale Zeichen auf einmal einfuegen (schneller)
    let text = ch;
    while (einPuffer.length && !/^[\x00-\x1f\x7f]/.test(einPuffer)) { const c = String.fromCodePoint(einPuffer.codePointAt(0)); text += c; einPuffer = einPuffer.slice(c.length); }
    // nur Leerzeichen: vielleicht wird die Leertaste gehalten (Sprechen)
    if (/^ +$/.test(text)) leertaste(text.length);
    else if (!SP.an) { SP.lauf = null; einfuegen(text); }
    bald();
  }
}

// ---------- Start / Ende ----------
let ein = null;
function beenden(code = 0, abschied = 'Bye – Glowline keeps running in the tray.') {
  if (S.laeuft) try { S.laeuft.req && S.laeuft.req.destroy(); } catch {}
  if (!nurAusgabe) {
    out(liveLeeren() + schiebe(live.zeile + 2 - hoehe()) + geheZu(live.zeile + 1) + '\x1b[?2004l\x1b[?25h\x1b[23;0t');
    try { ein && ein.setRawMode(false); } catch {}
    out(f(C.dunkel, '  ' + abschied) + '\n');
  }
  process.exit(code);
}
// gespeicherte Sitzung weiterfuehren (/resume oder Start aus der Seitenleiste)
function sitzungUebernehmen(j, w) {
  if (S.laeuft) S.laeuft.stopp();
  if (j.cwd && j.cwd.toLowerCase() !== process.cwd().toLowerCase() && fs.existsSync(j.cwd)) { try { process.chdir(j.cwd); } catch {} }
  S.av = j.verlauf || []; S.sid = j.id; S.titel = j.titel; S.todo.length = 0;
  S.verlauf = (j.anzeige || []).map((n) => ({ role: n.role, content: n.content, text: n.content }));
  const r = [f(C.hell, '● ') + f(C.hell + C.fett, 'Resumed ') + f(C.text, j.titel) + f(C.leise, ' · ' + kurzPfad(process.cwd()))];
  for (const n of (j.anzeige || []).slice(-4)) r.push(kuerze(f(C.dunkel, n.role === 'user' ? '  › ' : '  ● ') + f(n.role === 'user' ? C.text : C.leise, n.content.replace(/\s+/g, ' ')), w));
  lokal(r);
}

async function start() {
  const text = freieArgs.join(' ').trim();
  if (nurAusgabe) {
    if (!text) { hilfeText(); process.exit(1); }
    try { await verbinden((t) => process.stderr.write(t + '\n')); } catch (e) { process.stderr.write(e.message + '\n'); process.exit(1); }
    await senden(text);
    const a = S.verlauf[S.verlauf.length - 1];
    process.exit(a && a.fehler ? 1 : 0);
  }
  // Tastatur: Glowlines Programm bekommt die Konsole nicht als stdin – direkt oeffnen
  // process.stdin nur anfassen, wenn es wirklich das Terminal ist (sonst liest es mit und schluckt Tasten)
  ein = tty.isatty(0) ? process.stdin : null;
  if (!ein) {
    try { ein = new tty.ReadStream(fs.openSync('\\\\.\\CONIN$', 'r+')); } catch { ein = null; }
  }
  if (!ein || !ein.isTTY) { process.stderr.write('Glowline needs a terminal window for the chat. Use  gl -p "question"  in scripts.\n'); process.exit(1); }
  log('stdin tty', tty.isatty(0), 'ein', ein === process.stdin ? 'stdin' : 'conin');
  ein.setRawMode(true);
  ein.setEncoding('utf8');
  // Tasten schon jetzt lesen (die Groessen-Antwort kommt ueber die Tastatur-Leitung)
  ein.on('data', eingang);
  await ersteGroesse();
  log('fenster', breiteFenster(), hoeheFenster(), 'stdout', process.stdout.columns, process.stdout.rows);
  // alten Inhalt nach oben in den Verlauf schieben: Glowline bekommt einen leeren Bildschirm
  // Fenstertitel: alten merken, solange gl laeuft "Glowline Code"
  out('\x1b[22;0t\x1b]0;Glowline Code\x07');
  out('\x1b[?2004h' + '\n'.repeat(hoehe()) + geheZu(1));
  live.zeile = 0;
  zeigeKopf();
  // verbinden (startet die App, wenn noetig)
  let warteText = 'Connecting…';
  S.laeuft = null;
  const uhr = setInterval(() => { S.hinweis = SPIN[Math.floor(Date.now() / 90) % SPIN.length] + ' ' + warteText; S.hinweisBis = Date.now() + 500; malen(); }, 90);
  try { await verbinden((t) => { warteText = t; }); } catch (e) {
    clearInterval(uhr);
    S.hinweis = '';
    drucke(umbrechen([{ t: e.message, s: C.rot }], spalten() - 1, f(C.rot, '  ✗ '), '    '));
    beenden(1);
    return;
  }
  clearInterval(uhr);
  S.hinweis = '';
  out(liveLeeren() + geheZu(1) + '\x1b[J');
  live.zeile = 0; bisher.length = 0; kopfIndex = null;
  zeigeKopf();
  blinzeln();
  process.stdout.on('resize', () => { frageGroesse(); clearTimeout(groesseUhr); groesseUhr = setTimeout(neuAufbauen, 80); });
  // Fenster groesser/kleiner gezogen? Das Terminal alle 150 ms fragen (Electron meldet es oft nicht, die Frage ist nur ein paar Bytes)
  setInterval(frageGroesse, 150).unref();
  // GPU-Anzeige alle paar Sekunden
  setInterval(async () => {
    try { const s = await anfrage('GET', '/status'); const neu = JSON.stringify([s.gpu, s.gespart, s.geladen]); if (neu !== JSON.stringify([S.gpu, S.gespart, S.geladen])) { S.gpu = s.gpu; S.gespart = s.gespart; S.geladen = s.geladen; bald(); } if (s.design && s.design !== designId) { wendeDesign(s.design); bald(); } } catch {}
  }, 2000).unref();
  S.gpu = info && info.gpu;
  // neue Glowline-Version? beim Start und dann alle 10 Minuten nachsehen (die App fragt GitHub hoechstens alle 5 Minuten)
  const updateSehen = () => anfrage('GET', '/update/hinweis').then((u) => { const n = (u && u.neu) || null; if (n !== S.updateNeu) { S.updateNeu = n; bald(); } }, () => {});
  setTimeout(updateSehen, 1500);
  setInterval(updateSehen, 10 * 60 * 1000).unref();
  malen();
  // App war aus: einmal zeigen, wie gl sofort bereit ist
  if (kaltstart) {
    anfrage('POST', '/autostart', {}).then((r) => { if (r && !r.an) drucke(f(C.dunkel, '  Tip: /autostart on – Glowline starts with Windows, then gl is ready instantly.')); }).catch(() => {});
  }
  if (START_FORTSETZEN) {
    const j = A.sitzungLaden(path.dirname(apiDatei), START_FORTSETZEN);
    if (j) sitzungUebernehmen(j, spalten() - 1); else hinweis('That session is gone – starting a new chat');
  }
  if (text) befehlOderSenden(text);
}
process.on('uncaughtException', (e) => {
  try { out(liveLeeren() + '\x1b[?2004l\x1b[?25h\x1b[23;0t'); ein && ein.setRawMode && ein.setRawMode(false); } catch {}
  process.stderr.write('\nGlowline terminal crashed: ' + (e && e.stack || e) + '\n');
  process.exit(1);
});
start();
