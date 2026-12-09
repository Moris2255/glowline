// ARTEX: ein lokales, autonomes Pentest-Werkzeug mit eigener Web-Oberflaeche (http://localhost:8787).
// Glowline bettet diese Oberflaeche als eigene Ansicht ein. Dieses Modul findet die ARTEX-Installation,
// startet davor PostgreSQL und dann ARTEX, prueft ob der Port erreichbar ist und stoppt beides wieder.
// Nur gegen eigene oder ausdruecklich freigegebene Ziele richten.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

// Hilfsprogramm ausfuehren und auf sein Ende warten. Ohne Ausgabe-Kanaele: pg_ctl startet den Datenbank-Server,
// der sonst die Kanaele erbt und offen haelt – dann kaeme die Rueckmeldung nie (execFile haengt).
function lauf(exe, args, { ms = 30000, los = false } = {}) {
  return new Promise((loese) => {
    let p;
    try { p = spawn(exe, args, { windowsHide: true, stdio: 'ignore', detached: los }); } catch { return loese(false); }
    if (los) { p.unref(); return loese(true); }
    const t = setTimeout(() => { try { p.kill(); } catch {} loese(false); }, ms);
    p.on('error', () => { clearTimeout(t); loese(false); });
    p.on('exit', (code) => { clearTimeout(t); loese(code === 0); });
  });
}

const PORT = 8787;
const URL = `http://localhost:${PORT}`;
let holeConfig = () => ({}), setzeConfig = () => {}, home = '';
let artexProc = null, wirStartetenPg = false;

function init({ cfg, setCfg, userData }) {
  holeConfig = cfg || holeConfig;
  setzeConfig = setCfg || setzeConfig;
  home = process.env.USERPROFILE || process.env.HOME || userData || '';
}

// ---------- Installation finden ----------
// Entweder der vom Nutzer gesetzte Ordner oder ein paar uebliche Orte. Ein gueltiger ARTEX-Ordner
// enthaelt Postgres (pg/pgsql/bin/pg_ctl.exe) und irgendwo darunter app/<version>/artex.exe.
function kandidaten() {
  const c = [];
  const gesetzt = (holeConfig().artexOrdner || '').trim();
  if (gesetzt) c.push(gesetzt);
  if (home) { c.push(path.join(home, 'Projekte', 'ARTEX')); c.push(path.join(home, 'ARTEX')); c.push(path.join(home, 'Documents', 'ARTEX')); }
  return [...new Set(c.filter(Boolean))];
}
function findeExe(appDir) {
  try {
    for (const e of fs.readdirSync(appDir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const exe = path.join(appDir, e.name, 'artex.exe');
      if (fs.existsSync(exe)) return exe;
    }
  } catch {}
  return null;
}
function pruefeOrdner(ordner) {
  if (!ordner) return null;
  const pgBin = path.join(ordner, 'pg', 'pgsql', 'bin');
  const pgCtl = path.join(pgBin, 'pg_ctl.exe');
  const pgData = path.join(ordner, 'pg', 'data');
  const exe = findeExe(path.join(ordner, 'app'));
  if (!fs.existsSync(pgCtl) || !exe) return null;
  return { ordner, pgBin, pgCtl, pgData, pgLog: path.join(ordner, 'pg', 'pg.log'), exe, appDir: path.dirname(exe) };
}
function gefunden() {
  for (const k of kandidaten()) { const g = pruefeOrdner(k); if (g) return g; }
  return null;
}
// Nutzer hat in Glowline einen Ordner gewaehlt: pruefen und merken
function setzeOrdner(ordner) {
  const g = pruefeOrdner(ordner);
  if (!g) return { ok: false };
  const cfg = holeConfig(); cfg.artexOrdner = ordner; setzeConfig();
  return { ok: true };
}

// ---------- Erreichbarkeit ----------
function erreichbar(ms = 1200) {
  return new Promise((loese) => {
    const req = http.get(URL, { timeout: ms }, (res) => { res.resume(); loese(true); });
    req.on('error', () => loese(false));
    req.on('timeout', () => { req.destroy(); loese(false); });
  });
}
function warteBis(erreicht, versuche = 40, abstand = 500) {
  return new Promise((loese) => {
    let n = 0;
    const tick = async () => {
      if ((await erreichbar()) === erreicht) return loese(true);
      if (++n >= versuche) return loese(false);
      setTimeout(tick, abstand);
    };
    tick();
  });
}

// ---------- Starten / Stoppen ----------
async function starten() {
  const g = gefunden();
  if (!g) return { ok: false, grund: 'nicht-gefunden' };
  if (await erreichbar()) return { ok: true, schon: true };
  // 1) PostgreSQL (kein Dienst, kein Admin) auf Port 5433 starten
  if (!(await lauf(path.join(g.pgBin, 'pg_isready.exe'), ['-p', '5433'], { ms: 5000 }))) {
    const ok = await lauf(g.pgCtl, ['-D', g.pgData, '-o', '-p 5433', '-l', g.pgLog, '-w', 'start']);
    if (ok) wirStartetenPg = true; // nur dann gehoert es uns und wird beim Stoppen wieder beendet
  }
  // 2) ARTEX starten (artex.exe im App-Ordner, damit es seine config.json findet)
  try {
    const log = fs.openSync(path.join(g.appDir, 'artex.log'), 'a');
    artexProc = spawn(g.exe, [], { cwd: g.appDir, windowsHide: true, stdio: ['ignore', log, log], detached: false });
    fs.closeSync(log);
    const p = artexProc;
    // z. B. Defender blockiert artex.exe: kommt als Ereignis, ohne Abfangen wuerde Glowline abstuerzen
    p.on('error', () => { if (artexProc === p) artexProc = null; });
    p.on('exit', () => { if (artexProc === p) artexProc = null; });
  } catch (e) { return { ok: false, grund: 'start-fehler', fehler: e.message }; }
  const da = await warteBis(true);
  if (!da) await stoppen(); // nicht hochgekommen: nichts unsichtbar weiterlaufen lassen
  return da ? { ok: true } : { ok: false, grund: 'kein-port' };
}
async function stoppen() {
  if (artexProc && artexProc.pid) {
    if (process.platform === 'win32') await lauf('taskkill', ['/pid', String(artexProc.pid), '/t', '/f'], { ms: 10000 });
    else { try { artexProc.kill(); } catch {} }
    artexProc = null;
  }
  // Nur das Postgres stoppen, das wir selbst gestartet haben
  if (wirStartetenPg) {
    const g = gefunden();
    if (g) await lauf(g.pgCtl, ['-D', g.pgData, '-m', 'fast', '-w', 'stop']);
    wirStartetenPg = false;
  }
}
function beimBeenden() {
  // synchron genug fuer will-quit: nur unseren ARTEX-Prozess beenden
  // losgeloest starten, damit es auch nach dem Ende von Glowline noch fertig wird
  if (artexProc && artexProc.pid) { lauf('taskkill', ['/pid', String(artexProc.pid), '/t', '/f'], { los: true }); artexProc = null; }
  if (wirStartetenPg) { const g = gefunden(); if (g) lauf(g.pgCtl, ['-D', g.pgData, '-m', 'fast', '-w', 'stop'], { los: true }); wirStartetenPg = false; }
}

async function status() {
  const g = gefunden();
  return { installiert: !!g, ordner: g ? g.ordner : (holeConfig().artexOrdner || ''), laeuft: await erreichbar(), unser: !!artexProc, url: URL, port: PORT };
}

// ---------- Messen: ARTEX fragt sein Modell ueber Glowline ----------
// ARTEX speichert seine Modell-Profile (Basis-URL, Modell) in seiner eigenen Datenbank. Damit Glowline Tokens pro
// Sekunde und "Saved" fuer ARTEX zeigen kann, zeigen die lokalen Profile (LM Studio, Ollama) waehrend Glowline laeuft
// auf Glowlines Mess-Proxy (/s/artex/<backend>/v1) – der reicht alles unveraendert an LM Studio / Ollama weiter.
// Beim Beenden von Glowline kommen die Original-Adressen zurueck, damit ARTEX auch ohne Glowline weiter klappt.
function dbZugang(g) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(g.appDir, 'config.json'), 'utf8')).database || {};
    return { host: d.host || '127.0.0.1', port: String(d.port || 5433), user: d.user || 'artex', db: d.dbname || 'artex', pw: d.password || '' };
  } catch { return null; }
}
function sqlArgs(z, befehl) { return ['-h', z.host, '-p', z.port, '-U', z.user, '-d', z.db, '-w', '-X', '-q', '-A', '-t', '-F', '\t', '-c', befehl]; }
function sql(g, befehl) {
  const z = dbZugang(g);
  const exe = path.join(g.pgBin, 'psql.exe');
  if (!z || !fs.existsSync(exe)) return Promise.resolve(null);
  return new Promise((loese) => {
    let aus = '', p;
    try { p = spawn(exe, sqlArgs(z, befehl), { windowsHide: true, env: { ...process.env, PGPASSWORD: z.pw, PGCONNECT_TIMEOUT: '3', PGCLIENTENCODING: 'UTF8' } }); } catch { return loese(null); }
    const t = setTimeout(() => { try { p.kill(); } catch {} loese(null); }, 20000);
    p.stdout.on('data', (d) => (aus += d));
    p.stderr.on('data', (d) => { if (process.env.GLOWLINE_TEST) console.log('ARTEX SQL FEHLER', String(d).trim()); });
    p.on('error', () => { clearTimeout(t); loese(null); });
    p.on('exit', (code) => { clearTimeout(t); loese(code === 0 ? aus : null); });
  });
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const portVon = (u) => { try { const x = new globalThis.URL(u); return x.port || (x.protocol === 'https:' ? '443' : '80'); } catch { return ''; } };
// Welches lokale Backend steckt hinter einem Profil? null = Cloud/fremd (bleibt unangetastet)
function backendVon(p, backends) {
  const basis = (p.basis || '').trim();
  if (!basis) return p.format === 'ollama' ? 'ollama' : null; // ARTEX nimmt fuer Ollama ohne Adresse 127.0.0.1:11434
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(basis)) return null;
  for (const b of ['lmstudio', 'ollama']) if (backends[b] && portVon(backends[b]) === portVon(basis)) return b;
  return null;
}
const glowBasis = (glowPort, backend) => `http://127.0.0.1:${glowPort}/s/artex/${backend}/v1`;
const istGlow = (basis, glowPort) => (basis || '').startsWith(`http://127.0.0.1:${glowPort}/s/artex/`);
function profileLesen(text) {
  return String(text || '').split(/\r?\n/).filter(Boolean).map((z) => {
    const [id, format, basis, model, standard] = z.split('\t');
    return { id: +id, format, basis: basis || '', model, standard: standard === 't' };
  }).filter((p) => p.id);
}
let profilStand = null; // { model, backend } des Standard-Profils (fuer die Leiste, bevor ARTEX etwas fragt)
async function messenEinrichten(glowPort, backends) {
  const g = gefunden();
  if (!g || !glowPort) return { ok: false };
  const LESEN = 'SELECT id, format, coalesce(base_url, \'\'), model, is_default FROM llm_profiles ORDER BY id';
  let text = await sql(g, LESEN);
  if (text == null) return { ok: false, grund: 'keine-db' };
  // direkt nach dem Start der Datenbank kommt die erste Antwort manchmal leer – einmal nachfragen
  if (!profileLesen(text).length) text = (await sql(g, LESEN)) || '';
  const cfg = holeConfig();
  const alt = { ...(cfg.artexBasis || {}) };
  let geaendert = 0;
  for (const p of profileLesen(text)) {
    if (istGlow(p.basis, glowPort)) continue;
    const b = backendVon(p, backends);
    if (!b) { delete alt[p.id]; continue; }
    if (await sql(g, `UPDATE llm_profiles SET base_url = ${q(glowBasis(glowPort, b))} WHERE id = ${p.id} AND coalesce(base_url, '') = ${q(p.basis)}`) != null) { alt[p.id] = p.basis; geaendert++; }
  }
  if (geaendert || JSON.stringify(alt) !== JSON.stringify(cfg.artexBasis || {})) { cfg.artexBasis = alt; setzeConfig(); }
  const std = profileLesen(await sql(g, 'SELECT id, format, coalesce(base_url, \'\'), model, is_default FROM llm_profiles WHERE is_default')).find((p) => p.standard);
  profilStand = std ? { model: std.model, backend: (std.basis.match(/\/s\/artex\/([a-z]+)\//) || [])[1] || backendVon(std, backends) } : null;
  return { ok: true, geaendert, profil: profilStand };
}
// Original-Adressen zurueck (synchron: laeuft beim Beenden von Glowline)
function messenZurueck(glowPort) {
  const cfg = holeConfig();
  const alt = cfg.artexBasis || {};
  const g = gefunden();
  if (!g || !Object.keys(alt).length) return false;
  const z = dbZugang(g);
  const exe = path.join(g.pgBin, 'psql.exe');
  if (!z || !fs.existsSync(exe)) return false;
  const befehl = Object.entries(alt).map(([id, basis]) => `UPDATE llm_profiles SET base_url = ${basis ? q(basis) : 'NULL'} WHERE id = ${+id} AND base_url LIKE ${q(`http://127.0.0.1:${glowPort}/s/artex/%`)};`).join(' ');
  const r = spawnSync(exe, sqlArgs(z, befehl), { windowsHide: true, timeout: 8000, env: { ...process.env, PGPASSWORD: z.pw, PGCONNECT_TIMEOUT: '3' } });
  if (r.status === 0) { cfg.artexBasis = {}; setzeConfig(); return true; }
  return false;
}
const profil = () => profilStand;

module.exports = { init, status, starten, stoppen, beimBeenden, erreichbar, setzeOrdner, gefunden, URL, PORT, messenEinrichten, messenZurueck, profil, backendVon, glowBasis, profileLesen };
