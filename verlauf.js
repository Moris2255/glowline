// Chat-Verlauf fuer die Seitenleiste: liest die eigenen Speicher der CLIs (nur lesen, nichts wird veraendert)
//   Claude Code   ~/.claude/projects/<ordner>/<id>.jsonl      fortsetzen: claude --resume <id>
//   Codex         ~/.codex/sessions/**/rollout-*.jsonl(.zst)   fortsetzen: codex resume <id>
//   OpenCode      ~/.local/share/opencode/opencode.db (SQLite) fortsetzen: opencode --session <id>
//   Qwen Code     ~/.qwen/projects/<ordner>/chats/<id>.jsonl   fortsetzen: qwen --resume <id>
//   Glowline Code <userData>/gl-sitzungen/<id>.json            fortsetzen: gl --fortsetzen <id>
// Grosse Protokolle (Claude Code schreibt hunderte MB) nur am Anfang und Ende lesen; Ergebnis je Datei zwischenspeichern.
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');

const KOPF = 96 * 1024, ENDE = 160 * 1024, MAX = 500;

// Lokal oder Cloud: am Modellnamen (Cloud-Modelle heissen claude-…, gpt-…, o3, gemini-… usw.). Ohne Modell: unbekannt (null).
const WOLKE = /^(claude|anthropic|gpt|chatgpt|o\d|codex|gemini|grok|kette|openrouter|mistral-(large|medium)|deepseek-(chat|reasoner)|kimi-k)/i;
function lokalModell(m) {
  m = String(m || '').replace(/^(ollama|lmstudio|llamacpp),/, '').trim();
  if (!m || m === '<synthetic>') return null;
  return !WOLKE.test(m) && !/[-:]cloud$/i.test(m); // Ollama-Cloud-Modelle (gemma4:31b-cloud)
}
// Test- und Automatik-Chats: liegen im Temp-Ordner (Selbsttests, Skript-Laeufe) – standardmaessig ausgeblendet
const TEMP = [os.tmpdir(), process.env.TEMP, process.env.TMP].filter(Boolean).map((p) => path.resolve(p).toLowerCase() + path.sep);
const istTest = (cwd, temp = TEMP) => !!cwd && temp.some((t) => (path.resolve(cwd).toLowerCase() + path.sep).startsWith(t));
const cache = new Map(); // Datei -> { schluessel, eintrag }

// Erste Zeile einer Nachricht als Titel: ohne eingebettete Steuer-Tags, Leerraum zusammengezogen
function titelAus(t) {
  const s = String(t || '').replace(/<(system-reminder|command-[a-z]+|local-command-[a-z]+)>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > 140 ? s.slice(0, 139) + '…' : s;
}
// Text, den kein Mensch geschrieben hat (Werkzeug-Ausgaben, Befehle, Umgebungs-Infos)
const technisch = (t) => !t || /^\s*(<|Caveat:|\[Request interrupted)/.test(t);

async function lesen(datei, groesse) {
  const fh = await fs.promises.open(datei, 'r');
  try {
    if (groesse <= KOPF + ENDE) return { kopf: (await fh.readFile()).toString('utf8'), ende: '' };
    const a = Buffer.alloc(KOPF), b = Buffer.alloc(ENDE);
    await fh.read(a, 0, KOPF, 0);
    await fh.read(b, 0, ENDE, groesse - ENDE);
    return { kopf: a.toString('utf8'), ende: b.toString('utf8') };
  } finally { await fh.close(); }
}
const zeilen = (t) => t.split('\n').map((z) => { try { return JSON.parse(z); } catch { return null; } }).filter(Boolean);

// je Datei nur neu lesen, wenn sie sich geaendert hat
async function mitCache(datei, bauen) {
  let st;
  try { st = await fs.promises.stat(datei); } catch { return null; }
  const schluessel = st.size + ':' + st.mtimeMs;
  const c = cache.get(datei);
  if (c && c.schluessel === schluessel) return c.eintrag;
  let eintrag = null;
  try { eintrag = await bauen(st); } catch {}
  if (eintrag) eintrag.zeit = eintrag.zeit || st.mtimeMs;
  cache.set(datei, { schluessel, eintrag });
  return eintrag;
}
async function dateienIn(ordner, filter) { try { return (await fs.promises.readdir(ordner)).filter(filter).map((n) => path.join(ordner, n)); } catch { return []; } }

// ---------- Claude Code ----------
function claudeText(m) {
  const c = m && m.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) { const t = c.find((x) => x && x.type === 'text' && !technisch(x.text)); return t ? t.text : ''; }
  return '';
}
async function claude(home) {
  const basis = path.join(home, '.claude', 'projects');
  const ordner = await dateienIn(basis, () => true);
  const dateien = (await Promise.all(ordner.map((o) => dateienIn(o, (n) => n.endsWith('.jsonl'))))).flat();
  return Promise.all(dateien.map((d) => mitCache(d, async (st) => {
    const { kopf, ende } = await lesen(d, st.size);
    let cwd = '', erste = '', ki = '', eigen = '', modell = '';
    for (const z of [...zeilen(kopf), ...zeilen(ende.slice(ende.indexOf('\n') + 1))]) {
      if (!cwd && z.cwd) cwd = z.cwd;
      if (z.type === 'assistant' && z.message && z.message.model && z.message.model !== '<synthetic>') modell = z.message.model;
      if (z.type === 'custom-title' && z.customTitle) eigen = z.customTitle;
      else if (z.type === 'ai-title' && z.aiTitle) ki = z.aiTitle;
      else if (!erste && z.type === 'user' && !z.isMeta && !z.isSidechain && !z.isCompactSummary) { const t = claudeText(z.message); if (!technisch(t)) erste = t; }
    }
    if (!erste && !eigen) return null; // leer (nur gestartet) – nicht zeigen
    return { cli: 'claude', id: path.basename(d, '.jsonl'), titel: titelAus(eigen || ki || erste), cwd, modell, datei: d, start: st.birthtimeMs };
  })));
}

// ---------- Codex ----------
async function codexDateien(o, tiefe) {
  if (tiefe > 4) return [];
  let e;
  try { e = await fs.promises.readdir(o, { withFileTypes: true }); } catch { return []; }
  const r = [];
  for (const x of e) {
    const p = path.join(o, x.name);
    if (x.isDirectory()) r.push(...await codexDateien(p, tiefe + 1));
    else if (/^rollout-.*\.jsonl(\.zst)?$/.test(x.name)) r.push(p);
  }
  return r;
}
async function codex(home) {
  const dateien = await codexDateien(path.join(home, '.codex', 'sessions'), 0);
  return Promise.all(dateien.map((d) => mitCache(d, async (st) => {
    let text;
    if (d.endsWith('.zst')) {
      if (!zlib.zstdDecompressSync) return null;
      text = zlib.zstdDecompressSync(await fs.promises.readFile(d), { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8');
    } else text = (await lesen(d, st.size)).kopf;
    let id = '', cwd = '', erste = '', modell = '';
    for (const z of zeilen(text.slice(0, 4 * 1024 * 1024))) {
      const p = z.payload || {};
      if (z.type === 'session_meta') { id = p.id || p.session_id || id; cwd = p.cwd || cwd; }
      if (z.type === 'turn_context' && p.model && !modell) modell = p.model;
      else if (!erste && z.type === 'event_msg' && p.type === 'user_message' && !technisch(p.message)) erste = p.message;
      else if (!erste && z.type === 'response_item' && p.type === 'message' && p.role === 'user') {
        const t = (p.content || []).find((x) => x && x.type === 'input_text' && !technisch(x.text));
        if (t) erste = t.text;
      }
      if (id && erste && modell) break;
    }
    if (!id || !erste) return null;
    return { cli: 'codex', id, titel: titelAus(erste), cwd, modell, datei: d, start: st.birthtimeMs };
  })));
}

// ---------- OpenCode (SQLite, nur lesen) ----------
function opencode(home) {
  const datei = path.join(home, '.local', 'share', 'opencode', 'opencode.db');
  if (!fs.existsSync(datei)) return [];
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(datei, { readOnly: true });
    return db.prepare('SELECT * FROM session WHERE parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC LIMIT 300').all()
      .filter((s) => !(/^New session - /.test(s.title) && !s.tokens_input)) // nur geoeffnet, nie etwas gefragt
      .map((s) => ({ cli: 'opencode', id: s.id, titel: titelAus(s.title), cwd: String(s.directory || '').replace(/\//g, path.sep), zeit: +s.time_updated, start: +(s.time_created || s.time_updated) }));
  } catch { return []; } finally { try { db && db.close(); } catch {} }
}

// ---------- Qwen Code ----------
async function qwen(home) {
  const basis = path.join(home, '.qwen', 'projects');
  const ordner = await dateienIn(basis, () => true);
  const dateien = (await Promise.all(ordner.map((o) => dateienIn(path.join(o, 'chats'), (n) => n.endsWith('.jsonl'))))).flat();
  return Promise.all(dateien.map((d) => mitCache(d, async (st) => {
    const { kopf } = await lesen(d, st.size);
    let cwd = '', erste = '', modell = '';
    for (const z of zeilen(kopf)) {
      if (!cwd && z.cwd) cwd = z.cwd;
      if (!modell && z.model && z.model !== 'test') modell = z.model;
      if (z.type === 'user' && (!z.provenance || z.provenance === 'real_user')) {
        const t = ((z.message && z.message.parts) || []).map((p) => p.text || '').join(' ');
        if (!technisch(t)) { erste = t; break; }
      }
    }
    if (!erste) return null;
    return { cli: 'qwen', id: path.basename(d, '.jsonl'), titel: titelAus(erste), cwd, modell, lokal: modell ? undefined : true, datei: d, start: st.birthtimeMs }; // Qwen Code laeuft in Glowline lokal
  })));
}

// ---------- Glowline Code ----------
async function glowline(userData) {
  const dateien = await dateienIn(path.join(userData, 'gl-sitzungen'), (n) => n.endsWith('.json'));
  return Promise.all(dateien.map((d) => mitCache(d, async () => {
    const j = JSON.parse(await fs.promises.readFile(d, 'utf8'));
    if (!j.id || !(j.verlauf || []).some((m) => m.role === 'user')) return null;
    return { cli: 'glowline', id: j.id, titel: titelAus(j.titel || ''), cwd: j.cwd || '', zeit: j.zeit, lokal: true, datei: d, immerApp: true }; // Glowline Code gibt es nur in der App
  })));
}

// Alle zusammen, neueste zuerst. Ein kaputter Speicher stoert die anderen nicht.
// In Glowline gestartet? Glowline merkt sich jeden Tab-Lauf (Werkzeug, Ordner, von–bis, fortgesetzte ID).
// Ein Chat gehoert dazu, wenn er im Ordner eines Laufs desselben Werkzeugs (oder einer Shell im Tab) in dessen Zeit entstand.
const ordnerGleich = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
function ausApp(e, laeufe) {
  return laeufe.some((l) => (l.id && l.id === e.id)
    || ((l.tool === e.cli || l.tool === 'shell') && ordnerGleich(l.cwd, e.cwd) && e.start >= l.von - 10000 && e.start <= (l.bis || Date.now()) + 10000));
}
async function liste({ home = os.homedir(), userData, temp, laeufe = [] } = {}) {
  const tempOrdner = temp ? temp.map((p) => path.resolve(p).toLowerCase() + path.sep) : TEMP; // Selbsttest: eigener "Temp"-Ordner
  const teile = await Promise.all([claude(home), codex(home), Promise.resolve().then(() => opencode(home)), qwen(home), userData ? glowline(userData) : []]
    .map((p) => Promise.resolve(p).catch(() => [])));
  const alle = teile.flat().filter((e) => e && e.id && e.titel);
  const ordnerDa = new Map();
  for (const e of alle) {
    if (e.lokal === undefined) e.lokal = lokalModell(e.modell);
    e.test = istTest(e.cwd, tempOrdner) || e.modell === 'test';
    e.app = !!e.immerApp || ausApp(e, laeufe); // jedes Mal neu: Eintraege liegen im Zwischenspeicher
    if (!ordnerDa.has(e.cwd)) ordnerDa.set(e.cwd, !!e.cwd && fs.existsSync(e.cwd));
    e.ordnerFehlt = !ordnerDa.get(e.cwd);
  }
  return alle.sort((a, b) => b.zeit - a.zeit).slice(0, MAX);
}

// Sitzungs-IDs landen in einer Befehlszeile: nur harmlose Zeichen
const gueltigeId = (id) => typeof id === 'string' && /^[\w.-]{1,120}$/.test(id);

module.exports = { liste, gueltigeId, titelAus, lokalModell, istTest, ausApp };
