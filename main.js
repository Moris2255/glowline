// Glowline: minimales Terminal fuer lokale KI-Modelle (Claude Code, Codex, OpenCode)
// mit Live-Leiste unten (tok/s, Prefill, erstes Token, Kontext, VRAM).
const { app, BrowserWindow, ipcMain, dialog, clipboard, Menu, screen, shell, protocol, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');
const pty = require('@lydell/node-pty');
const { StatsProxy, teileModell, istWolke, holeOhneFrist } = require('./proxy');
const konten = require('./konten');
const studio = require('./studio');
const agenten = require('./agenten');
const einrichtung = require('./einrichtung');
const erstellen = require('./erstellen');
const dateien = require('./dateien');
const link = require('./link');
const update = require('./update');
const nacht = require('./nacht');
const hoeren = require('./hoeren');
const terminal = require('./terminal');
const designs = require('./cli/designs.js');
const film = require('./film');
const handy = require('./handy');
const statistik = require('./statistik');
const gehirn = require('./gehirn');
const gedaechtnis = require('./gedaechtnis');
const artex = require('./artex');
const apps = require('./apps');
const addons = require('./addons');
const verlauf = require('./verlauf');
// eigene App "Glowline Link" (gleicher Code, eigener Installer): nutzt die Modelle eines PCs im Heimnetz
const LINK_APP = !!require('./package.json').glowlineLink || !!(process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_LINKAPP);
const autoChat = require('./auto');
const subagenten = require('./subagenten');
const { Agentsicht } = require('./agentsicht');
const { Blase } = require('./blase');
const { Kette } = require('./kette');
const { Readable } = require('stream');

const HOME = os.homedir();

// Standardwerte. Aenderbar in %APPDATA%\Glowline\config.json
const STANDARD = {
  // Glowline Link hat einen eigenen Port, falls beide auf einem Rechner laufen; der Selbsttest auch (die echte App laeuft oft nebenher)
  port: process.env.GLOWLINE_TEST ? 3466 : LINK_APP ? 3462 : 3460,
  backends: { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234' },
  defaultBackend: 'ollama',
  defaultModel: '', // leer = erstes geladenes bzw. verfuegbares Modell
  defaultTool: 'claude',
  startMit: '', // was beim Start aufgeht: '' = zuletzt benutzt, sonst Werkzeug-ID, 'cowork' oder 'studio'
  startFenster: '', // wie das Fenster startet: vollbild | gross (maximiert) | normal | minimiert ('' = vollbild, bzw. alt startVollbild)
  updates: 'auto', // auto = im Hintergrund laden + beim Beenden installieren | fragen = nur Bescheid sagen | aus
  beimSchliessen: 'beenden', // X oben rechts: beenden | minimieren | tray (laeuft im Infobereich weiter)
  lastDir: HOME,
  arbeitsgedaechtnis: '256k', // Agenten bekommen ein Gedaechtnis pro Aufgabe (weg, wenn die Aufgabe endet): aus | notiz | 256k | 512k | 1m | 1.5m Archiv
  obsidian: 'auto', // Obsidian-Vault fuer Cowork und die Agenten: auto (der zuletzt offene) | aus | Ordnerpfad
  ohneDenken: [], // Modelle ohne "Denken"-Unterstuetzung
  favoriten: [], // Modell-IDs fuer das kleine Modellmenue
  downloadZiel: 'ollama', // wohin Hugging-Face-Downloads gehen: ollama | lmstudio
  lmstudioModelsDir: '', // leer = Standardordner von LM Studio
  fontSize: 14,
  // Vergleichsmodell fuer die Anzeige "Saved" (USD pro Mio. Tokens), in der App per Klick auf "Saved" waehlbar
  preisModell: 'sonnet',
  preise: { name: 'Claude Sonnet', eingabe: 3, cache: 0.3, ausgabe: 15 },
  tokens: null, // gezaehlte Tokens { neu, cache, ausgabe }
  gespartAlt: 0, // Betrag aus Versionen vor 1.7 (damals direkt in $ gezaehlt)
  startWerte: null, // { dollar, tokens, anfragen }: Startwerte fuer die Gesamtzahlen (Settings → System, 10× Tab)
  helligkeit: 100, // Helligkeit der Oberflaeche in % (Settings → System)
  // Popover am Feld "Context" (Leiste): Effort je CLI, Ultracode (Claude Code), Compact-Punkt, Zusammenfassen im Leerlauf
  effort: {}, // { claude: 'high', codex: 'medium' } – fehlt = Standard des CLIs
  ultracode: false,
  autocompact: 'max', // '50' | '60' | '70' | '80' | 'max' (% des Kontexts; max = so spaet wie das CLI kann)
  leerlaufCompact: 'an',
  durchsicht: 15, // Window transparency in % (0 = aus); Standard 15 % mit dem weichgezeichneten Look
  durchsichtArt: 'blur',
  // ⚙ Settings → CLIs: Design je CLI ('' = das, was man im CLI selbst eingestellt hat) + Claude Code fuer lokale Modelle
  clis: {
    glowline: { design: 'glowline' },
    claude: { theme: '', lokal: false },
    codex: { theme: '' },
    opencode: { theme: '' },
    qwen: { theme: '' },
  },
  claude: {
    settings: '', // optional: eigene Claude-Code-Einstellungsdatei (JSON)
    systemPromptFile: '', // optional: Datei mit Zusatzregeln fuer den System-Prompt
    skipPermissions: false, // true = --dangerously-skip-permissions
    hideStatusLine: true,
    env: {
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: '128000',
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000', // nur reine Zahlen: Claude Code liest "100k" als 100
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '70',
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: '32000', // Denken + eine ganze Datei in einem Write: 16k war zu knapp (Aufgabe brach ab)
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '1800000',
      CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: '1800000',
      CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS: '1800000',
      API_TIMEOUT_MS: '3600000',
    },
  },
};

let cfg, cfgPfad, win, proxy;
const ptys = new Map();
let naechsteId = 1;

function mische(a, b) {
  const o = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    o[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? mische(a[k], v) : v;
  }
  return o;
}

function ladeConfig() {
  cfgPfad = path.join(app.getPath('userData'), 'config.json');
  let eigen = {};
  try { eigen = JSON.parse(fs.readFileSync(cfgPfad, 'utf8')); } catch {}
  cfg = mische(STANDARD, eigen);
  speichereConfig();
}

function speichereConfig() {
  try { fs.mkdirSync(path.dirname(cfgPfad), { recursive: true }); fs.writeFileSync(cfgPfad, JSON.stringify(cfg, null, 2)); } catch {}
}

// ---------- Backends ----------
async function holeJson(url, opt = {}) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(opt.zeit || 4000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function modellListe(mitWolke) {
  const aus = { ollama: { online: false, models: [] }, lmstudio: { online: false, models: [] }, wolke: {} };
  const wolke = mitWolke ? konten.wolkenListe().catch(() => ({})) : Promise.resolve({});
  aus.lmstudio.ordner = fs.existsSync(path.dirname(lmModellOrdner())) ? lmModellOrdner() : null;
  const O = cfg.backends.ollama, L = cfg.backends.lmstudio;
  await Promise.all([
    (async () => {
      try {
        const [tags, ps] = await Promise.all([holeJson(O + '/api/tags'), holeJson(O + '/api/ps')]);
        const geladen = new Map((ps.models || []).map((m) => [m.name, m]));
        aus.ollama.online = true;
        aus.ollama.models = (tags.models || []).map((m) => {
          const g = geladen.get(m.name);
          return {
            id: 'ollama,' + m.name, name: m.name, size: m.size,
            params: m.details && m.details.parameter_size, quant: m.details && m.details.quantization_level,
            loaded: !!g, vram: g ? g.size_vram : 0, ctx: g ? g.context_length : null,
          };
        });
      } catch {}
    })(),
    (async () => {
      const lm = (await lmModelle(L)) || ((await lmPortSuchen()) ? await lmModelle(cfg.backends.lmstudio) : null);
      if (lm) Object.assign(aus.lmstudio, { online: true, models: lm });
    })(),
  ]);
  const la = process.env.LOCALAPPDATA || '';
  aus.ollama.installiert = aus.ollama.online || await ollamaInstalliert();
  aus.lmstudio.installiert = aus.lmstudio.online || (!(process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_LM_FEHLT) && (fs.existsSync(path.join(HOME, '.lmstudio')) || fs.existsSync(path.join(la, 'Programs', 'LM Studio'))));
  aus.wolke = await wolke;
  // Cloud-Kette als eigenes „Modell“ in jeder Liste, sobald sie an ist
  const k = cfg.kette || {};
  if (mitWolke && k.modus && k.modus !== 'aus') {
    aus.wolke = { kette: { name: 'Cloud chain', verbunden: true, kette: true, models: [{ id: 'kette,auto', name: 'Cloud chain', model: 'auto', wolke: true, kette: true,
      info: k.modus === 'nur-cloud' ? 'free cloud models, one after another' : 'free cloud models, then local' }] }, ...aus.wolke };
  }
  return aus;
}

// "qwen3.5:9b-64k" -> 64 (Kontext in Tausend Tokens), sonst null
function kontextAusName(name) {
  const m = /[-:](\d{2,3})k$/i.exec(String(name || ''));
  return m && +m[1] >= 8 ? +m[1] : null;
}

async function ollamaInstalliert() {
  if (process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_OLLAMA_FEHLT) return false; // Test: PC ohne Ollama
  return fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe')) || !!(await findeProgramm('ollama', await frischerPfad()));
}

async function lmModelle(L) {
  try {
    const r = await holeJson(L + '/api/v0/models', { zeit: 2500 });
    // nur Sprachmodelle (keine Embeddings, keine Sprach-/Audio-Erweiterungen)
    return (r.data || []).filter((m) => m.type !== 'embeddings' && m.publisher !== 'model-extension-pack').map((m) => ({
      id: 'lmstudio,' + m.id, name: m.id, quant: m.quantization, params: m.arch,
      loaded: m.state === 'loaded', ctx: m.loaded_context_length || lmZiel(m.max_context_length) || null,
    }));
  } catch {
    try {
      const r = await holeJson(L + '/v1/models', { zeit: 2500 });
      return (r.data || []).map((m) => ({ id: 'lmstudio,' + m.id, name: m.id, loaded: false }));
    } catch { return null; }
  }
}

// ---------- Chat (eingebaut, ueber den Mess-Proxy -> Leiste misst mit) ----------
const chats = new Map();
// Modell-Id -> Backend; Cloud-Abos (nur im Werkzeug) und belegte Grafikkarte abfangen
function chatZiel(modellId) {
  const { backend, model } = teileModell(String(modellId || ''));
  const b = backend || 'ollama';
  const w = konten.WOLKEN[b];
  if (!model) throw new Error('No model selected');
  if (w && w.nurWerkzeug) throw new Error(`${w.name} works only inside ${WERKZEUG[w.nurWerkzeug]}. For chat, add an API key under Models → Accounts or pick a local model.`);
  if (!w && b !== 'kette' && studio.beschaeftigt().gpu) throw new Error('Studio is using the graphics card right now. Local chat works again when the job is done – cloud models work anytime.');
  return { b, w, model };
}

// Glowline Code im Tab: seine Anfragen laufen unter der Kennung des Tabs ueber den Mess-Proxy -> die Leiste unten misst mit
const messTab = new (require('async_hooks').AsyncLocalStorage)();
// Eine Chat-Antwort ueber den Proxy streamen (OpenAI- oder Anthropic-Format). beiTeil bekommt {text, denken} beim Mitschreiben.
async function streameChat({ b, w, model }, system, msgs, { signal, ohneDenken = false, maxTokens = 8192, beiTeil, werkzeuge } = {}) {
  const anthropic = w && w.format === 'anthropic';
  const url = `http://127.0.0.1:${cfg.port}/s/${messTab.getStore() || 'chat'}/${b}` + (anthropic ? '/v1/messages' : '/v1/chat/completions');
  const body = anthropic
    ? { model, max_tokens: maxTokens, stream: true, ...(system ? { system } : {}), messages: msgs }
    : { model, stream: true, stream_options: { include_usage: true }, ...(ohneDenken ? { reasoning_effort: 'none' } : {}), ...(werkzeuge && werkzeuge.length ? { tools: werkzeuge } : {}), messages: [...(system ? [{ role: 'system', content: system }] : []), ...msgs] };
  const r = await holeOhneFrist(url, { // ohne 5-Minuten-Limit: lange Prompts brauchen lokal so lange zum Einlesen
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: 'Bearer glowline', 'x-api-key': 'glowline', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const t = await r.text();
    let m = t;
    try { const j = JSON.parse(t); m = (j.error && (j.error.message || j.error)) || j.message || t; } catch {}
    const st = r.status === 408 || r.status === 429 || r.status >= 500 ? ` (HTTP ${r.status})` : '';
    throw new Error((String(typeof m === 'string' ? m : JSON.stringify(m)).slice(0, 400) || 'HTTP ' + r.status) + st);
  }
  const dec = new TextDecoder();
  let puffer = '', text = '', denken = '';
  const aufrufe = []; // Glowline Code: Werkzeug-Aufrufe (kommen in Stuecken)
  // manche Modelle schreiben ihr Denken als <think>...</think> in den Text
  const trenne = () => {
    const m = /^\s*<think>([\s\S]*?)(?:<\/think>\s*([\s\S]*))?$/.exec(text);
    return m ? { text: m[2] || '', denken: denken + m[1] } : { text, denken };
  };
  for await (const stueck of r.body) {
    puffer += dec.decode(stueck, { stream: true });
    let i;
    while ((i = puffer.indexOf('\n')) >= 0) {
      const z = puffer.slice(0, i).trim();
      puffer = puffer.slice(i + 1);
      if (!z.startsWith('data:')) continue;
      const roh = z.slice(5).trim();
      if (roh === '[DONE]') continue;
      let d;
      try { d = JSON.parse(roh); } catch { continue; }
      if (anthropic) {
        if (d.type === 'content_block_delta' && d.delta) { text += d.delta.text || ''; denken += d.delta.thinking || ''; }
        if (d.type === 'error') throw new Error((d.error && d.error.message) || 'error');
      } else if (Array.isArray(d.choices) && d.choices[0]) {
        const dl = d.choices[0].delta || {};
        text += dl.content || '';
        denken += dl.reasoning_content || dl.reasoning || '';
        for (const [k, tc] of (Array.isArray(dl.tool_calls) ? dl.tool_calls : []).entries()) {
          const i = Number.isInteger(tc.index) ? tc.index : aufrufe.length ? (tc.id && aufrufe.every((x) => x.id !== tc.id) ? aufrufe.length : aufrufe.length - 1 + k) : 0;
          const a = (aufrufe[i] = aufrufe[i] || { id: '', name: '', args: '' });
          if (tc.id) a.id = tc.id;
          if (tc.function && tc.function.name) a.name = a.name && a.name !== tc.function.name ? a.name + tc.function.name : tc.function.name;
          if (tc.function && tc.function.arguments != null) a.args += typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments);
        }
      }
    }
    if (beiTeil) { const t = trenne(); const l = aufrufe[aufrufe.length - 1]; if (werkzeuge && l && l.name) t.werkzeugTeil = { i: aufrufe.length - 1, name: l.name, args: l.args }; beiTeil(t); }
  }
  const fertig = trenne();
  if (werkzeuge) fertig.werkzeuge = aufrufe.filter((a) => a && a.name).map((a, i) => ({ id: a.id || 'call_' + i + '_' + Date.now().toString(36), name: a.name, args: a.args }));
  return fertig;
}

// Glowline Code: ein Schritt des Coding-Agenten. Die Werkzeuge laufen im Terminal (Projektordner, Nachfragen),
// hier nur das Modell: Nachrichten im OpenAI-Format inkl. Tool-Ergebnissen rein, Text + Tool-Calls raus.
async function agentSchritt(ziel, agent, { signal, melde }) {
  if (ziel.w && ziel.w.format === 'anthropic') throw new Error(`Glowline Code needs a local or OpenAI-compatible model for coding – ${ziel.w.name} models work in Claude Code. Pick another one with /model.`);
  const msgs = (Array.isArray(agent.nachrichten) ? agent.nachrichten : []).filter((m) => m && /^(user|assistant|tool)$/.test(m.role)).map((m) => {
    const x = { role: m.role, content: m.content == null ? '' : typeof m.content === 'string' ? m.content : m.content };
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) x.tool_calls = m.tool_calls;
    if (m.role === 'tool') x.tool_call_id = String(m.tool_call_id || '');
    return x;
  });
  let zuletzt = 0;
  const beiTeil = (t) => { if (Date.now() - zuletzt > 60) { zuletzt = Date.now(); melde(t); } };
  const werkzeuge = Array.isArray(agent.werkzeuge) ? agent.werkzeuge : [];
  try {
    return await streameChat(ziel, String(agent.system || ''), msgs, { signal, beiTeil, werkzeuge, maxTokens: 16000 });
  } catch (e) {
    // Modell kann keine Werkzeuge (Ollama: "does not support tools"): ohne – gl liest die Aufrufe dann aus dem Text
    if (!werkzeuge.length || !/support[s]? tools|tool use|tools? (is|are) not supported|function calling/i.test(e.message)) throw e;
    const r = await streameChat(ziel, String(agent.systemOhne || agent.system || ''), msgs.map((m) => (m.role === 'tool' ? { role: 'user', content: `[tool result]\n${m.content}` } : m.tool_calls ? { role: 'assistant', content: m.content + '\n' + m.tool_calls.map((t) => `<tool_call>${JSON.stringify({ name: t.function.name, arguments: t.function.arguments })}</tool_call>`).join('\n') } : m)), { signal, beiTeil, werkzeuge: [], maxTokens: 16000 });
    r.ohneWerkzeuge = true;
    return r;
  }
}

// Subagents: der Leiter teilt auf, die Agents arbeiten, der Leiter fuegt zusammen
async function subagentenLauf({ anzahl, msgs, system, frageText, fest, mitGehirn, ac, melde }) {
  const rollen = await autoChat.rollen();
  const sa = cfg.subagenten || {};
  if (mitGehirn) {
    let k = null;
    try { k = gehirn.kontext(frageText); } catch {}
    if (k) { system = [system, k.text].filter(Boolean).join('\n\n'); melde({ notizen: k.notizen }); }
  }
  let freiGemacht = false;
  const r = await subagenten.lauf({
    aufgabe: frageText, verlauf: msgs.slice(0, -1), anzahl: anzahl || sa.anzahl, system,
    cfg: { anzahl: sa.anzahl, modell: sa.modell || '', leiter: sa.leiter || '', fest: fest || '' },
    d: {
      rollen, signal: ac.signal, melde,
      istWolke: (id) => !!konten.WOLKEN[teileModell(String(id)).backend || 'ollama'],
      streame: async (id, sys, m, beiTeil) => {
        const z = chatZiel(id);
        if (!z.w && !freiGemacht) { freiGemacht = true; await Promise.race([studio.frei(), new Promise((ok) => setTimeout(ok, 1500))]); }
        return streameChat(z, sys, m, { signal: ac.signal, maxTokens: 16000, beiTeil });
      },
    },
  });
  melde({ text: r.text, denken: r.denken, agenten: r.agenten, phase: 'fertig', modell: r.leiter, fertig: true });
}

// aus: wohin die Antwort geht (Fenster oder Terminal); ordner: Standardordner fuer Dateien (Terminal: aktueller Ordner)
async function chatSenden({ id, model: modellId, system, nachrichten, medien, anhang, erzwinge, letztesMedium, auto: istAuto, bildFrage, vorigeRolle, rolle: vorgabeRolle, letzteDatei, datei: dateiErzwingen, ordner: standardOrdner, gehirn: mitGehirn, agenten: agentenWunsch, agent }, aus = (p) => sende('chat', p)) {
  const ac = new AbortController();
  chats.set(id, ac);
  const melde = (p) => aus({ id, ...p });
  let autoRolle = null;
  try {
    const msgs = (Array.isArray(nachrichten) ? nachrichten : []).filter((m) => m && /^(user|assistant)$/.test(m.role)).map((m) => ({ role: m.role, content: String(m.content) }));
    const frageText = msgs.length ? msgs[msgs.length - 1].content : '';
    // Glowline Code: weiterer Schritt derselben Aufgabe (nach Werkzeug-Ergebnissen) – gleiches Modell, kein Sortieren
    if (agent && agent.weiter) {
      const z = chatZiel(agent.modell || modellId);
      if (!z.w) await Promise.race([studio.frei(), new Promise((ok) => setTimeout(ok, 1500))]);
      const t = await agentSchritt(z, agent, { signal: ac.signal, melde });
      melde({ ...t, agent: true, modell: agent.modell || modellId, fertig: true });
      return;
    }
    // Subagents: per /agents oder in der Nachricht gewuenscht ("starte 2 Subagents und bau …")
    const anzahl = agentenWunsch || (!anhang && !(erzwinge && erzwinge.art) && !dateiErzwingen && cfg.subagenten?.aus !== true ? subagenten.wunsch(frageText, (cfg.subagenten || {}).anzahl || 2) : 0);
    if (anzahl && agent) {
      // Glowline Code: gl verteilt die Arbeit selbst nach Dateien – hier nur, welche Modelle leiten und bauen
      const ro = istAuto ? await autoChat.rollen() : null;
      const sa = cfg.subagenten || {};
      const rid = (r) => ro && ro[r] && ro[r].id;
      const arbeiter = istAuto ? sa.modell || rid('coder') || modellId : modellId;
      melde({ subagenten: +anzahl || 2, leiter: istAuto ? sa.leiter || rid('denker') || arbeiter : modellId, arbeiter, fertig: true });
      return;
    }
    if (anzahl) return await subagentenLauf({ anzahl: +anzahl || 0, msgs, system, frageText, fest: istAuto ? '' : modellId, mitGehirn, ac, melde });
    // Auto: Glowline sucht das Modell selbst aus (sortiert und schreibt Prompts mit dem schnellen Modell)
    const rollen = istAuto ? await autoChat.rollen() : null;
    if (rollen) modellId = rollen.schnell.id || modellId;
    if (istAuto && !modellId) throw new Error('No model installed yet – open Models → Express setup or download one.');
    let { b, w, model } = chatZiel(modellId);
    // lokales Modell: der Studio-Motor gibt vorher den Grafikspeicher frei
    if (!w) await Promise.race([studio.frei(), new Promise((ok) => setTimeout(ok, 1500))]);
    // Auto: Frage zu einem Bild ("was ist darauf?") geht ans Sehen-Modell statt ans Studio
    let bild = null;
    if (istAuto) {
      if (anhang && !autoChat.BILD_TUN.test(frageText)) bild = anhang;
      else if (!anhang && bildFrage && !erstellen.WORTE.test(frageText)) bild = bildFrage;
      else if (!anhang && letztesMedium && letztesMedium.bild && autoChat.BILD_FRAGE.test(frageText)) bild = letztesMedium.bild;
    }
    // "Erstelle auf meinem Desktop eine HTML-Datei mit …": das Coder-Modell schreibt, Glowline speichert
    let datei = null;
    if (!agent && !bild && !(erzwinge && erzwinge.art) && (dateiErzwingen || dateien.WORTE.test(frageText) || (eigeneDatei(letzteDatei) && !erstellen.WORTE.test(frageText)))) {
      datei = await dateien.pruefe({
        text: frageText, letzteDatei: eigeneDatei(letzteDatei), erzwinge: !!dateiErzwingen, standard: typeof standardOrdner === 'string' ? standardOrdner : null,
        frage: (sys, m, n) => erstellen.frage(String(modellId), sys, m, n, ac.signal),
      });
    }
    // "Erstelle mir ein Bild von …": dann macht das Studio die Arbeit statt einer Textantwort
    if (!datei && medien && !bild && (await erstellen.versuche({ modell: String(modellId), nachrichten: msgs, ac, melde, anhang, erzwinge, letztesMedium }))) return;
    if (agent && !bild && !(anhang && !(erzwinge && erzwinge.art))) {
      // Auto: das Coder-Modell arbeitet (/think: Denker, /fast: schnelles)
      if (istAuto) {
        const rolle = autoChat.ROLLEN.includes(vorgabeRolle) && vorgabeRolle !== 'sehen' ? vorgabeRolle : 'coder';
        autoRolle = rolle;
        modellId = (rollen[rolle] && rollen[rolle].id) || (rollen.coder && rollen.coder.id) || modellId;
        ({ b, w, model } = chatZiel(modellId));
        melde({ rolle, modell: modellId });
      }
      if (mitGehirn) {
        let k = null;
        try { k = gehirn.kontext(frageText); } catch {}
        if (k) { agent.system = [agent.system, k.text].filter(Boolean).join('\n\n'); melde({ notizen: k.notizen }); }
      }
      const t = await agentSchritt({ b, w, model }, agent, { signal: ac.signal, melde });
      melde({ ...t, agent: true, modell: modellId, fertig: true });
      return;
    }
    let ohneDenken = false;
    if (istAuto) {
      if (anhang && !bild) bild = anhang; // das Studio wollte nichts damit machen: dann eben anschauen
      // /think, /code, /fast oder /thinking on geben die Rolle vor
      const rolle = bild ? 'sehen' : datei ? 'coder' : autoChat.ROLLEN.includes(vorgabeRolle) ? vorgabeRolle : autoChat.rolleFuer(frageText, vorigeRolle);
      autoRolle = rolle;
      if (bild && !rollen.sehen.id) {
        melde({ rolle, text: 'To look at images, Auto needs a vision model – download one under Models → Download (e.g. qwen3-vl or llama3.2-vision), or pick one for “Vision” under Models → Cowork.', fertig: true });
        return;
      }
      modellId = rollen[rolle].id || modellId;
      ({ b, w, model } = chatZiel(modellId));
      system = [system, autoChat.SYSTEM[rolle]].filter(Boolean).join('\n\n');
      // schnelle Antworten ohne Denkphase (nur Ollama-Modelle, die Denken koennen – sonst gibt es einen Fehler)
      const caps = autoChat.faehigkeiten(modellId);
      ohneDenken = rolle === 'schnell' && b === 'ollama' && !!caps && caps.includes('thinking');
      melde({ rolle, modell: modellId, ...(bild ? { bild } : {}) });
    }
    if (datei) {
      system = [system, dateien.SYSTEM(datei.bearbeite && path.basename(datei.bearbeite))].filter(Boolean).join('\n\n');
      // Aenderung: aktuellen Inhalt mitschicken, damit das Modell die ganze neue Datei schreiben kann
      if (datei.bearbeite) {
        const alt = fs.readFileSync(datei.bearbeite, 'utf8').slice(0, 200000);
        msgs[msgs.length - 1].content += `\n\nCurrent content of ${path.basename(datei.bearbeite)}:\n\`\`\`\n${alt}\n\`\`\``;
      }
      melde({ datei: { status: erstellen.deutsch(frageText) ? 'Schreibt die Datei…' : 'Writing the file…', ordner: datei.name } });
    }
    // Obsidian-Vault: passende Notizen gehen als Wissen mit (nur Cowork, nicht beim Datei-Schreiben)
    if (mitGehirn && !datei) {
      let k = null;
      try { k = gehirn.kontext(frageText); } catch {}
      if (k) { system = [system, k.text].filter(Boolean).join('\n\n'); melde({ notizen: k.notizen }); }
    }
    if (bild) {
      if (!(typeof bild === 'string' && (studio.inAusgabe(bild) || freigegeben.has(path.resolve(bild))) && fs.existsSync(bild))) throw new Error('Image not found');
      const daten = fs.readFileSync(bild).toString('base64');
      const typ = /\.png$/i.test(bild) ? 'image/png' : /\.webp$/i.test(bild) ? 'image/webp' : 'image/jpeg';
      const letzte = msgs[msgs.length - 1];
      letzte.content = w && w.format === 'anthropic'
        ? [{ type: 'image', source: { type: 'base64', media_type: typ, data: daten } }, { type: 'text', text: letzte.content }]
        : [{ type: 'text', text: letzte.content }, { type: 'image_url', image_url: { url: `data:${typ};base64,${daten}` } }];
    }
    let zuletzt = 0;
    const t = await streameChat({ b, w, model }, system, msgs, {
      signal: ac.signal, ohneDenken, maxTokens: datei ? 32000 : 8192,
      beiTeil: (t) => {
        if (Date.now() - zuletzt <= 60) return;
        zuletzt = Date.now();
        // Datei: statt des Codes nur zeigen, wie weit sie ist
        if (datei) melde({ datei: { status: t.text.length ? `${erstellen.deutsch(frageText) ? 'Schreibt' : 'Writing'} · ${Math.max(1, Math.round(t.text.length / 1024))} KB` : erstellen.deutsch(frageText) ? 'Denkt nach…' : 'Thinking…' } });
        else melde(t);
      },
    });
    if (datei) {
      const l = dateien.lese(t.text, frageText);
      if (!l.dateien.length) { melde({ ...t, fertig: true, datei: null }); return; } // keine Datei geschrieben: normale Antwort zeigen
      const eigene = new Set(cfg.erstellteDateien || []);
      const gespeichert = dateien.speichere(datei.ordner, l.dateien, eigene, datei.bearbeite);
      cfg.erstellteDateien = [...gespeichert.map((g) => g.pfad.toLowerCase()), ...(cfg.erstellteDateien || [])].filter((p, i, a) => a.indexOf(p) === i).slice(0, 300);
      speichereConfig();
      const de = erstellen.deutsch(frageText);
      const text = l.hinweis || (datei.bearbeite ? (de ? 'Erledigt – die Datei ist aktualisiert.' : 'Done – the file is updated.') : de ? 'Fertig – die Datei liegt bereit.' : 'Done – your file is ready.');
      melde({ text, denken: t.denken, fertig: true, datei: { status: null, ordner: datei.name, geaendert: !!datei.bearbeite, dateien: gespeichert } });
      return;
    }
    melde({ ...t, fertig: true });
  } catch (e) {
    // Auto: sagen, welches Modell nicht wollte – und wo man ein anderes waehlt
    melde({ fertig: true, fehler: ac.signal.aborted ? 'stopped' : e.message + (autoRolle ? ` – the ${autoChat.NAME[autoRolle]} model failed. You can pick another one above the chat.` : '') });
  } finally {
    chats.delete(id);
  }
}

// LM Studio weicht auf einen anderen Port aus, wenn 1234 belegt ist. Dann die naechsten Ports durchprobieren
// (nur auf diesem PC, kurze Zeitgrenze) und die gefundene Adresse merken.
let lmSuchZeit = 0;
async function lmPortSuchen() {
  const m = /^http:\/\/(127\.0\.0\.1|localhost):(\d+)$/.exec(cfg.backends.lmstudio);
  // Test: nie echte Programme auf dem PC anfragen
  if (process.env.GLOWLINE_TEST || !m || Date.now() - lmSuchZeit < 10000) return false;
  lmSuchZeit = Date.now();
  const basis = +m[2] === 1234 ? 1234 : +m[2];
  const ports = [1234, 1235, 1236, 1237, 1238, 1239, 1240, basis].filter((p, i, a) => p !== +m[2] && a.indexOf(p) === i);
  const treffer = await Promise.all(ports.map((p) => holeJson(`http://127.0.0.1:${p}/api/v0/models`, { zeit: 600 })
    .then((r) => (Array.isArray(r.data) && r.data.every((x) => 'compatibility_type' in x || 'state' in x) ? p : null)).catch(() => null)));
  const port = treffer.find(Boolean);
  if (!port) return false;
  cfg.backends.lmstudio = `http://127.0.0.1:${port}`;
  speichereConfig();
  return true;
}

// LM-Studio-Server starten (Knopf im Modellfenster)
async function lmServerStarten() {
  await lms(['server', 'start']);
  for (let i = 0; i < 20; i++) {
    lmSuchZeit = 0;
    if ((await lmModelle(cfg.backends.lmstudio)) || (await lmPortSuchen())) { statusSchleife.lms = true; return true; }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

let lmsAttrappe = null; // Selbsttest: lms nicht wirklich aufrufen
function lms(args) {
  if (lmsAttrappe) return Promise.resolve(lmsAttrappe(args));
  const exe = path.join(HOME, '.lmstudio', 'bin', 'lms.exe');
  return new Promise((ok) => execFile(fs.existsSync(exe) ? exe : 'lms', args, { timeout: 300000 }, (e, so, se) => ok(e ? (se || e.message) : 'ok')));
}

// LM Studio laedt Modelle sonst mit seinem Standard-Kontext (oft nur 4k–32k). Claude Code & Co. schicken aber schnell
// 50k+ Tokens -> "Server error mid-response". Darum laedt Glowline LM-Studio-Modelle selbst mit grossem Kontext.
// Stufen (einstellbar unter ⚙ Settings → Agents): 32k, 64k, 128k, 256k – ab 64k mit Zwischenstufe (Stufe + die Haelfte: 96k, 192k),
// weil mehr Kontext auf kleinen Grafikkarten Tempo kostet (weniger Schichten passen auf die Karte)
const LM_STUFEN = [32768, 65536, 98304, 131072, 196608, 262144];
const LM_STANDARD = 131072;
const lmZiel = (max) => Math.min(LM_STUFEN.includes(+cfg.lmKontext) ? +cfg.lmKontext : LM_STANDARD, max || Infinity);
const lmKontext = new Map(); // Modell -> Kontext, mit dem es wirklich geladen ist
const lmLaeuft = new Map(); // Modell -> laufende Pruefung (nur eine gleichzeitig)
const lmGeprueft = new Map(); // Modell -> Zeitpunkt der letzten Pruefung
const lmZuGross = new Map(); // Modell -> Stufe, die nicht in den Speicher gepasst hat (nicht dauernd neu versuchen)
function lmBereit(model) {
  if (!model || !cfg.backends.lmstudio) return Promise.resolve(null);
  if (Date.now() - (lmGeprueft.get(model) || 0) < 15000) return Promise.resolve(lmKontext.get(model) || null);
  if (lmLaeuft.has(model)) return lmLaeuft.get(model);
  const p = (async () => {
    let info;
    try { info = ((await holeJson(cfg.backends.lmstudio + '/api/v0/models', { zeit: 2500 })).data || []).find((m) => m.id === model); } catch { return null; }
    if (!info || info.type === 'embeddings' || !info.max_context_length) return null; // unbekanntes Maximum: so lassen
    const ziel = lmZiel(info.max_context_length);
    const jetzt = info.state === 'loaded' ? info.loaded_context_length || 0 : 0;
    // passt: genau die Stufe – oder kleiner, weil die Stufe schon mal nicht in den Speicher gepasst hat
    if (jetzt === ziel || (jetzt && jetzt < ziel && lmZuGross.get(model) === ziel)) { lmKontext.set(model, jetzt); return jetzt; }
    if (jetzt) await lms(['unload', model]);
    // passt der grosse Kontext nicht in den Speicher: eine Stufe kleiner versuchen
    for (const k of [ziel, ...LM_STUFEN.filter((x) => x < ziel).reverse()]) {
      if (await lms(['load', model, '-y', '-c', String(k)]) === 'ok') { lmKontext.set(model, k); return k; }
      if (k === ziel) lmZuGross.set(model, ziel);
    }
    return null;
  })().finally(() => { lmLaeuft.delete(model); lmGeprueft.set(model, Date.now()); });
  lmLaeuft.set(model, p);
  return p;
}

// Neue Kontext-Stufe sofort anwenden (nicht erst bei der naechsten Anfrage): jedes geladene Sprachmodell in LM Studio
// mit der Stufe neu laden. Liefert [{ model, ctx }] – ctx kleiner als gewuenscht = passte nicht in den Speicher
let lmUmladenLaeuft = null;
function lmUmladen() {
  if (lmUmladenLaeuft) return lmUmladenLaeuft.then(() => lmUmladen()); // erst die laufende Runde fertig, dann mit dem neuesten Wert
  lmUmladenLaeuft = (async () => {
    if (!cfg.backends.lmstudio) return [];
    let l; try { l = (await holeJson(cfg.backends.lmstudio + '/api/v0/models', { zeit: 2500 })).data || []; } catch { return []; }
    const erg = [];
    for (const m of l.filter((x) => x.state === 'loaded' && x.type !== 'embeddings' && x.max_context_length)) {
      lmGeprueft.delete(m.id);
      erg.push({ model: m.id, ctx: await lmBereit(m.id), max: m.max_context_length });
    }
    return erg;
  })().finally(() => { lmUmladenLaeuft = null; });
  return lmUmladenLaeuft;
}

async function modellLaden(id, laden) {
  const { backend, model } = teileModell(id);
  if (istWolke(backend) || backend === 'kette') return 'ok';
  if (backend === 'lmstudio') {
    if (!laden) { lmKontext.delete(model); lmGeprueft.delete(model); return lms(['unload', model]); }
    lmGeprueft.delete(model);
    return (await lmBereit(model)) ? 'ok' : lms(['load', model, '-y']);
  }
  const r = await fetch(cfg.backends.ollama + '/api/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: laden ? '30m' : 0 }),
  });
  await r.text();
  return r.ok ? 'ok' : 'HTTP ' + r.status;
}

// Statuszeile: GPU + geladene Modelle, alle 2 s
let gpuZaehler = 0;
let gpuWert = null, gpuProzess = null, gpuFehler = 0;
function gpuStarten() {
  if (gpuProzess || gpuFehler > 3) return;
  try {
    gpuProzess = spawn('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,utilization.gpu,power.draw', '--format=csv,noheader,nounits', '-lms', '2000'], { windowsHide: true });
  } catch { gpuFehler++; return; }
  let puffer = '';
  gpuProzess.stdout.on('data', (d) => {
    puffer += d;
    const zeilen = puffer.split(/\r?\n/);
    puffer = zeilen.pop();
    const z = zeilen.filter(Boolean).pop();
    if (!z) return;
    const [name, used, total, util, power] = z.split(',').map((x) => x.trim());
    if (+total) gpuWert = { name, used: +used, total: +total, util: +util, power: parseFloat(power) };
  });
  gpuProzess.on('error', () => { gpuFehler = 99; gpuProzess = null; });
  gpuProzess.on('exit', () => { gpuProzess = null; gpuFehler++; });
}
function gpu() {
  if (LINK_APP) return link.fernGpu();
  gpuStarten();
  return Promise.resolve(gpuWert);
}

async function statusSchleife() {
  const [g, geladen] = await Promise.all([
    gpu(),
    holeJson(cfg.backends.ollama + '/api/ps', { zeit: 1500 }).then((r) => r.models || []).catch(() => null),
  ]);
  let lmsOnline = false;
  if (gpuZaehler++ % 5 === 0) {
    lmsOnline = await holeJson(cfg.backends.lmstudio + '/v1/models', { zeit: 800 }).then(() => true).catch(() => false);
    if (!lmsOnline && (await lmPortSuchen())) lmsOnline = true;
    statusSchleife.lms = lmsOnline;
  }
  statusSchleife.geladen = (geladen || []).map((m) => ({ name: m.name, ctx: m.context_length }));
  if (win && !win.isDestroyed()) {
    win.webContents.send('status', {
      gpu: g,
      ollama: geladen !== null,
      lmstudio: !!statusSchleife.lms,
      loaded: (geladen || []).map((m) => ({ name: m.name, vram: m.size_vram, ctx: m.context_length })),
    });
  }
  setTimeout(statusSchleife, win && !win.isDestroyed() && (win.isMinimized() || !win.isVisible()) ? 8000 : 2000);
}

// ---------- Terminals ----------
function sauberesEnv() {
  const e = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|ELECTRON_|CODEX_OSS_|OPENCODE_CONFIG)/.test(k) || /^npm_/i.test(k)) continue;
    e[k] = v;
  }
  e.TERM = 'xterm-256color';
  e.COLORTERM = 'truecolor';
  return e;
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'"; // PowerShell-Zitat

// ---------- Installierte Programme finden ----------
// PATH frisch aus der Registry: so findet Glowline auch Programme, die erst nach dem Start installiert wurden
function regPfad(schluessel) {
  return new Promise((ok) => execFile('reg.exe', ['query', schluessel, '/v', 'Path'], { windowsHide: true, timeout: 3000 }, (e, so) => {
    const m = /\sPath\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(String(so || ''));
    ok(m ? m[1].trim().replace(/%([^%]+)%/g, (x, n) => process.env[n] ?? x) : '');
  }));
}
async function frischerPfad() {
  const [sys, nutzer] = await Promise.all([regPfad('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), regPfad('HKCU\\Environment')]);
  const gesehen = new Set();
  // Test: PC ohne Node.js nachspielen
  const ohneNode = process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_OHNE_NODE ? (p) => !/nodejs|node_modules|[\\/]npm$|[\\/]node$|\.local[\\/]bin/i.test(p) || WERKZEUG_ORDNER().includes(p) : () => true;
  return [...sys.split(';'), ...nutzer.split(';'), ...(process.env.PATH || '').split(';'), ...WERKZEUG_ORDNER().filter((o) => fs.existsSync(o))].filter(ohneNode)
    .map((p) => p.trim()).filter((p) => p && !gesehen.has(p.toLowerCase()) && gesehen.add(p.toLowerCase())).join(';');
}
function mitPfad(env, pfad) {
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.Path = pfad;
  return env;
}
// .exe/.cmd bevorzugt (eine .ps1 kann an der Ausfuehrungsrichtlinie scheitern)
function findeProgramm(name, pfad) {
  if ((process.env.GLOWLINE_TEST_FEHLT || '').split(',').includes(name)) return Promise.resolve(null);
  return new Promise((ok) => execFile('where.exe', [name], { windowsHide: true, timeout: 5000, env: mitPfad({ ...process.env }, pfad) }, (e, so) => {
    const pfade = String(so || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    ok(pfade.find((p) => /\.(exe|cmd)$/i.test(p)) || pfade.find((p) => /\.ps1$/i.test(p)) || null);
  }));
}
async function werkzeugeInstalliert() {
  const pfad = await frischerPfad();
  const r = {};
  await Promise.all(Object.keys(INSTALL).map(async (t) => { r[t] = !!(await findeProgramm(INSTALL[t].exe || t, pfad)); }));
  return r;
}
// npm: Paket fuer "npm install -g", ps: offizielles Installationsskript des Herstellers
const INSTALL = {
  claude: { name: 'Claude Code', ps: 'https://claude.ai/install.ps1' },
  codex: { name: 'Codex', npm: '@openai/codex' },
  opencode: { name: 'OpenCode', npm: 'opencode-ai' },
  // konto: meldet sich selbst an und nutzt seine eigenen Modelle (Glowline startet es nur im Ordner)
  antigravity: { name: 'Antigravity', exe: 'agy', ps: 'https://antigravity.google/cli/install.ps1', konto: true },
  gemini: { name: 'Gemini CLI', npm: '@google/gemini-cli', konto: true },
  qwen: { name: 'Qwen Code', npm: '@qwen-code/qwen-code' },
  copilot: { name: 'GitHub Copilot', npm: '@github/copilot', konto: true },
  droid: { name: 'Droid', ps: 'https://app.factory.ai/cli/windows', konto: true },
  cline: { name: 'Cline', npm: 'cline', konto: true },
};
const WERKZEUG = { ...Object.fromEntries(Object.entries(INSTALL).map(([k, v]) => [k, v.name])), shell: 'PowerShell', glowline: 'Glowline Code' };
function meldung(env, zeilen) {
  const text = ['', ...zeilen, ''].map((t, i) => `Write-Host ${q(t)}${i === 1 ? ' -ForegroundColor Yellow' : i > 1 && t ? ' -ForegroundColor DarkGray' : ''}`).join('; ');
  return { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', text], env };
}
// Ordner, in denen installierte Werkzeuge landen (auch wenn der PATH sie noch nicht kennt)
const NODE_ORDNER = () => path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'Glowline', 'node');
const WERKZEUG_ORDNER = () => [NODE_ORDNER(), path.join(process.env.APPDATA || '', 'npm'), path.join(HOME, '.local', 'bin')];
const FERTIG_MARKE = '[glowline:installed]';
// Fehlendes Werkzeug: Glowline installiert es selbst im Terminal – bei Bedarf mit eigenem Node.js
// (ohne Admin-Rechte, nach %LOCALAPPDATA%\Glowline\node). Danach startet das Werkzeug von allein.
function installSkript(tool) {
  const i = INSTALL[tool];
  const s = (t) => "'" + String(t).replace(/'/g, "''") + "'";
  const z = [
    "$ErrorActionPreference = 'Continue'",
    "$ProgressPreference = 'SilentlyContinue'",
    '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    // Ordner dauerhaft in den Benutzer-PATH, damit das Werkzeug auch in anderen Terminals geht
    'function Add-UserPath($dir) {',
    "  $alt = [Environment]::GetEnvironmentVariable('Path', 'User')",
    process.env.GLOWLINE_TEST ? '  # Test: Benutzer-PATH bleibt unberuehrt' : "  if (-not (($alt -split ';') -contains $dir)) { [Environment]::SetEnvironmentVariable('Path', (($alt.TrimEnd(';') + ';' + $dir).TrimStart(';')), 'User') }",
    "  if (-not (($env:Path -split ';') -contains $dir)) { $env:Path = $dir + ';' + $env:Path }",
    '}',
    "Write-Host ''",
    `Write-Host ${s(`  Installing ${i.name} - Glowline does everything, just wait a moment.`)} -ForegroundColor Yellow`,
    "Write-Host ''",
  ];
  if (i.npm) {
    z.push(
      `$nodeDir = ${s(NODE_ORDNER())}`,
      "if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {",
      "  if (-not (Test-Path (Join-Path $nodeDir 'npm.cmd'))) {",
      "    Write-Host '  Node.js is missing - downloading it (about 35 MB) ...' -ForegroundColor DarkGray",
      "    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }",
      "    try {",
      // erst in eine Variable: PowerShell 5.1 reicht die Liste sonst als ein einziges Objekt weiter
      "      $liste = Invoke-RestMethod 'https://nodejs.org/dist/index.json' -TimeoutSec 60 -UseBasicParsing",
      "      $v = ($liste | Where-Object { $_.lts } | Select-Object -First 1).version",
      "      if (-not ($v -match '^v\\d+\\.\\d+\\.\\d+$')) { throw 'could not find the current Node.js version' }",
      "      $name = \"node-$v-win-$arch\"",
      "      $zip = Join-Path $env:TEMP \"$name.zip\"",
      "      $tmp = Join-Path $env:TEMP \"glowline-$name\"",
      "      Invoke-WebRequest \"https://nodejs.org/dist/$v/$name.zip\" -OutFile $zip -UseBasicParsing -TimeoutSec 900",
      "      New-Item -ItemType Directory -Force $tmp | Out-Null",
      "      tar.exe -xf $zip -C $tmp",
      "      if (-not (Test-Path (Join-Path $tmp $name))) { Expand-Archive $zip $tmp -Force }",
      "      New-Item -ItemType Directory -Force (Split-Path $nodeDir) | Out-Null",
      "      if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }",
      "      Move-Item (Join-Path $tmp $name) $nodeDir",
      "      Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue",
      "      Write-Host \"  Node.js $v is ready.\" -ForegroundColor DarkGray",
      "    } catch { Write-Host ('  Could not download Node.js: ' + $_.Exception.Message) -ForegroundColor Red; return }",
      "  }",
      "  Add-UserPath $nodeDir",
      "}",
      "Add-UserPath (Join-Path $env:APPDATA 'npm')",
      `npm install -g ${s(i.npm)}`,
      '$ok = ($LASTEXITCODE -eq 0)',
    );
  } else {
    z.push(
      `try { & ([scriptblock]::Create((Invoke-RestMethod ${s(i.ps)} -UseBasicParsing))); $ok = $true } catch { Write-Host ('  ' + $_.Exception.Message) -ForegroundColor Red; $ok = $false }`,
      "Add-UserPath (Join-Path $env:USERPROFILE '.local\\bin')",
    );
  }
  z.push(
    `if ($ok -and (Get-Command ${s(i.exe || tool)} -ErrorAction SilentlyContinue)) {`,
    `  Write-Host ''; Write-Host ${s(`  ${i.name} is installed - starting it ...`)} -ForegroundColor Green; Write-Host ${s(FERTIG_MARKE)}`,
    '} else {',
    `  Write-Host ''; Write-Host ${s(`  The install did not finish (see above). Check your internet and choose ${i.name} again in the tool menu to retry.`)} -ForegroundColor Red`,
    '}',
  );
  const datei = path.join(app.getPath('userData'), `install-${tool}.ps1`);
  fs.writeFileSync(datei, '﻿' + z.join('\r\n'), 'utf8');
  return datei;
}
// dasselbe unsichtbar (Express-Einrichtung): meldet die letzte Zeile als Status, wirft bei Fehler
async function werkzeugInstallieren(tool, ac, status) {
  if (!INSTALL[tool]) throw new Error('unknown tool');
  const env = mitPfad(sauberesEnv(), await frischerPfad());
  const datei = installSkript(tool);
  let aus = '';
  const code = await new Promise((ok, fehler) => {
    const p = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', datei], { windowsHide: true, env });
    const zeile = (x) => {
      aus = (aus + x).slice(-4000);
      const z = String(x).split(/\r?\n/).map((t) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim()).filter((t) => t && !t.startsWith('[glowline')).pop();
      if (z) status(z.slice(0, 120));
    };
    p.stdout.on('data', zeile);
    p.stderr.on('data', zeile);
    const weg = () => { try { execFile('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }, () => {}); } catch {} };
    ac.signal.addEventListener('abort', weg, { once: true });
    p.on('error', fehler);
    p.on('close', (c) => { ac.signal.removeEventListener('abort', weg); ok(c); });
  });
  if (ac.signal.aborted) throw new Error('cancelled');
  if (!aus.includes(FERTIG_MARKE)) {
    const grund = aus.split(/\r?\n/).map((t) => t.trim()).filter((t) => /error|could not|failed/i.test(t) && !/did not finish|^npm error (A complete log|$)/i.test(t)).slice(0, 2).join(' ');
    throw new Error((grund || `${INSTALL[tool].name} could not be installed (code ${code})`).slice(0, 200));
  }
}

// Hat der Nutzer in Claude Code selbst eine Statuszeile eingerichtet (~/.claude/settings.json)?
function nutzerStatuszeile() {
  const ordner = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
  try { return !!JSON.parse(fs.readFileSync(path.join(ordner, 'settings.json'), 'utf8')).statusLine; } catch { return false; }
}

// Einstellungen eines CLIs aus ⚙ Settings → CLIs; Theme-Namen nur aus der bekannten Liste (landen in Befehlszeilen)
function cliEinst(tool) {
  const e = { ...((cfg.clis && cfg.clis[tool]) || {}) };
  if (!designs.passt(tool, e.theme)) e.theme = '';
  if (!designs.modusPasst(tool, e.modus)) e.modus = '';
  return e;
}

// Dateien je Agent (MCP-Liste, Zusatz-Prompt): mehrere Agents starten fast gleichzeitig – aus einer gemeinsamen Datei
// koennte das Programm des einen schon die Angaben des naechsten lesen (z. B. dessen Arbeitsgedaechtnis)
const tabOrdner = () => path.join(app.getPath('userData'), 'tabs');
function tabDatei(tab, name) { fs.mkdirSync(tabOrdner(), { recursive: true }); return path.join(tabOrdner(), String(tab).replace(/[^\w-]/g, '') + '-' + name); }
function tabDateienWeg(tab) { try { for (const n of fs.readdirSync(tabOrdner())) if (n.startsWith(tab + '-')) fs.rmSync(path.join(tabOrdner(), n), { force: true }); } catch {} }

// Effort-Stufen je CLI (Popover am Feld "Context"); Ultracode nur Claude Code
const EFFORT = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['minimal', 'low', 'medium', 'high', 'xhigh'] };
const compactProzent = () => (/^[5-8]0$/.test(String(cfg.autocompact)) ? +cfg.autocompact : 0);
const compactPunkt = new Map(); // tab -> Tokens, ab denen Claude Code zusammenfasst (fuers Zusammenfassen im Leerlauf)
async function baueBefehl(tool, modellId, tab, aufgabe, fortsetzen) {
  const { backend, model } = teileModell(modellId || cfg.defaultModel || '');
  // Seitenleiste "History": diese Sitzung des Werkzeugs weiterfuehren (ID landet in der Befehlszeile – nur harmlose Zeichen)
  const fort = verlauf.gueltigeId(fortsetzen) ? fortsetzen : '';
  const basis = `http://127.0.0.1:${cfg.port}/s/${tab}/${backend || 'auto'}`;
  const pfad = await frischerPfad();
  const env = mitPfad(sauberesEnv(), pfad);
  let zeile = null;
  let exe = null;
  // Glowline Code (gl) als Tab: laeuft mit Glowlines eigenem Programm und spricht mit dieser App (Cowork, Modelle, Studio)
  if (tool === 'glowline') {
    // ueber eine .cmd wie gl.cmd: direkt gestartet bekommt die Glowline-exe (Fensterprogramm) keine Konsole im Tab
    const cmd = path.join(app.getPath('userData'), 'gl-tab.cmd');
    fs.writeFileSync(cmd, terminal.cmdDatei(process.execPath, cliPfad(), path.join(app.getPath('userData'), 'terminal.json')));
    const fest = /^[a-z]+,[^\s"&|<>^%]+$/.test(String(modellId || '')) ? ['--modell', modellId] : [];
    return { file: 'cmd.exe', args: ['/d', '/c', cmd, '--eingebettet', ...designs.modusArgs('glowline', cliEinst('glowline').modus), ...fest, ...(fort ? ['--fortsetzen', fort] : [])], env: { ...env, GLOWLINE_TAB: tab } };
  }
  if (INSTALL[tool]) {
    exe = await findeProgramm(INSTALL[tool].exe || tool, pfad);
    if (!exe) return { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', installSkript(tool)], env, fehlt: tool };
    if (INSTALL[tool].konto) {
      const args = ['-NoLogo', '-NoProfile', '-NoExit', '-Command', [`& ${q(exe)}`, ...designs.modusArgs(tool, cliEinst(tool).modus)].join(' ')];
      if (/\.ps1$/i.test(exe)) args.splice(2, 0, '-ExecutionPolicy', 'Bypass');
      // Gemini CLI (Google-Login oder Gemini-API-Schluessel): Anfragen laufen samt Login unveraendert ueber den Mess-Proxy
      if (tool === 'gemini') {
        if (!env.CODE_ASSIST_ENDPOINT) env.CODE_ASSIST_ENDPOINT = `http://127.0.0.1:${cfg.port}/s/${tab}/google`;
        if (!env.GOOGLE_GEMINI_BASE_URL) env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${cfg.port}/s/${tab}/googleapi`;
      }
      return { file: 'powershell.exe', args, env };
    }
  }

  const wolke = istWolke(backend) ? konten.WOLKEN[backend] : null;
  if (wolke) {
    const passt = {
      claude: ['abo', 'anthropic'], codex: ['chatgpt', 'openai'],
      opencode: Object.keys(konten.WOLKEN).filter((k) => !konten.WOLKEN[k].nurWerkzeug),
      qwen: Object.keys(konten.WOLKEN).filter((k) => konten.WOLKEN[k].format === 'openai'),
    }[tool];
    if (passt && !passt.includes(backend)) {
      const wo = wolke.nurWerkzeug ? WERKZEUG[wolke.nurWerkzeug] : wolke.format === 'openai' ? 'OpenCode, Qwen Code or Chat' : 'OpenCode or Chat';
      return meldung(env, [`${wolke.name} models work in ${wo}, not in ${WERKZEUG[tool]}.`, 'Pick another model (bottom right) or switch the tool.']);
    }
  }

  const mitStudio = studio.status().eingerichtet; // Agenten bekommen die Studio-Werkzeuge (MCP)
  const mitGehirn = !LINK_APP && !!gehirn.aktiv(); // und den Obsidian-Vault – Lesen und Schreiben ohne Nachfrage
  const mitGedaechtnis = !LINK_APP && cfg.arbeitsgedaechtnis !== false && cfg.arbeitsgedaechtnis !== 'aus' && gedaechtnis.gueltig(aufgabe); // und ein Arbeitsgedaechtnis fuer diese Aufgabe
  const mitBruecke = !LINK_APP && cfg.bruecke !== 'aus' && /^t\d+$/.test(tab); // und die Bridge zu den anderen Agents (bruecke.js)
  if (tool === 'claude') {
    if (!wolke) {
      Object.assign(env, cfg.claude.env, { ANTHROPIC_BASE_URL: basis, ANTHROPIC_AUTH_TOKEN: 'glowline' });
      // Modell mit festem Kontext im Namen (z. B. "qwen3.5:9b-64k"): Claude Code nicht mehr schicken lassen, als passt
      const lmK = backend === 'lmstudio' && !kontextAusName(model) ? Math.floor((lmKontext.get(model) || lmZiel()) / 1024) : null;
      const k = kontextAusName(model) || lmK;
      // Claude Code liest CLAUDE_CODE_AUTO_COMPACT_WINDOW nur als reine Zahl ("99k" wird 99, dann nimmt es sein Minimum 100000).
      // Alte gespeicherte Werte wie "100k" darum umrechnen.
      const fenster = /^(\d+(?:\.\d+)?)k$/i.exec(String(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW || '').trim());
      if (env.CLAUDE_CODE_MAX_OUTPUT_TOKENS === '16000') env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = '32000'; // alter Glowline-Standard, nicht vom Nutzer
      if (fenster) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(Math.round(fenster[1] * 1000));
      // Fenster = ganzer Kontext. Claude Code haelt selbst Platz frei (Antwort, 13k Puffer, fasst bei ~80 % davon zusammen):
      // bei 128k ab ca. 90k. Frueher 78 % + 70-%-Grenze obendrauf: fasste schon ab ~59k zusammen und kam aus dem Zusammenfassen nicht raus.
      if (k && (k < 128 || lmK)) {
        Object.assign(env, { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(k * 1000), CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(k * 1000) });
        if (env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE === '70') delete env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE; // alter Glowline-Standard, nicht vom Nutzer
      }
    }
    // Abo: Claude Code meldet sich selbst an, der Proxy misst nur mit. API-Schluessel: setzt der Proxy ein.
    else if (backend === 'abo') env.ANTHROPIC_BASE_URL = basis;
    else Object.assign(env, { ANTHROPIC_BASE_URL: basis, ANTHROPIC_AUTH_TOKEN: 'glowline' });
    // Compact-Punkt (Popover "Autocompact"): Claude Code fasst bei min(Fenster−Reserve−13k, PCT % von Fenster−Reserve) zusammen,
    // Reserve = min(max. Ausgabe, 20k). "80 %" soll 80 % des ganzen Kontexts heissen – darum hier umrechnen.
    {
      const fensterT = Math.min(+env.CLAUDE_CODE_AUTO_COMPACT_WINDOW || 200000, +env.CLAUDE_CODE_MAX_CONTEXT_TOKENS || Infinity);
      const wirksam = fensterT - Math.min(+env.CLAUDE_CODE_MAX_OUTPUT_TOKENS || 32000, 20000);
      const pct = compactProzent();
      if (pct) env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE = String(Math.min(100, Math.round((fensterT * pct / 100 / wirksam) * 1000) / 10));
      else if (env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE === '70') delete env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE;
      const o = parseFloat(env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE);
      compactPunkt.set(tab, Math.min(wirksam - 13000, o > 0 && o <= 100 ? Math.floor(wirksam * o / 100) : Infinity));
    }
    const a = [q(exe)];
    // Eigene Einstellungsdatei: optionale Nutzer-Einstellungen, ohne Statuszeile (die Werte zeigt ja Glowline unten an).
    // Keine leere Statuszeile drueber legen: auch eine leere kostet eine ganze Zeile unter der Eingabe. Und die
    // Nutzer-Einstellungen nicht abschalten (--setting-sources): dann fehlen seine CLAUDE.md und Skills.
    // Hat der Nutzer selbst eine Statuszeile eingerichtet, blendet nur disableAllHooks sie ganz aus (Zeile weg,
    // Eingabe rutscht nach unten) – kostet in Glowline seine Hooks, CLAUDE.md und Skills bleiben.
    let einst = {};
    try { einst = JSON.parse(fs.readFileSync(cfg.claude.settings, 'utf8')); } catch {}
    if (cfg.claude.hideStatusLine) {
      delete einst.statusLine;
      if (einst.disableAllHooks === undefined && nutzerStatuszeile()) einst.disableAllHooks = true;
    }
    if (einst.spinnerTipsEnabled === undefined) einst.spinnerTipsEnabled = false; // weniger Text unter der Eingabe
    const cc = cliEinst('claude');
    if (cc.theme) einst.theme = cc.theme; // nur in Glowlines Tabs, die eigene Claude-Code-Einstellung bleibt
    if (cfg.ultracode) einst.ultracode = true; // Popover: ⚡ Ultra Code (dynamische Workflows bei jeder Aufgabe)
    const einstPfad = path.join(app.getPath('userData'), 'claude-settings.json');
    fs.writeFileSync(einstPfad, JSON.stringify(einst, null, 2));
    a.push('--settings', q(einstPfad));
    if (EFFORT.claude.includes((cfg.effort || {}).claude)) a.push('--effort', cfg.effort.claude);
    if (mitStudio || mitGehirn || mitGedaechtnis || mitBruecke) {
      const server = {};
      if (mitStudio) server['glowline-studio'] = { type: 'http', url: agenten.url() };
      if (mitGehirn) server['glowline-obsidian'] = { type: 'http', url: agenten.urlObsidian() };
      if (mitGedaechtnis) server['glowline-memory'] = { type: 'http', url: agenten.urlGedaechtnis(aufgabe) };
      if (mitBruecke) server['glowline-agents'] = { type: 'http', url: agenten.urlBruecke(tab) };
      const mcpPfad = tabDatei(tab, 'claude-mcp.json');
      fs.writeFileSync(mcpPfad, JSON.stringify({ mcpServers: server }, null, 2));
      a.push('--mcp-config', q(mcpPfad));
      // ohne Nachfrage; mit = – sonst schluckt die Liste folgende Argumente
      const frei = [mitGehirn && 'mcp__glowline-obsidian', mitGedaechtnis && 'mcp__glowline-memory', mitBruecke && 'mcp__glowline-agents'].filter(Boolean);
      if (frei.length) a.push('--allowedTools=' + frei.join(','));
    }
    // Zusatz zum System-Prompt: eigene Datei des Nutzers + Startanweisung fuers Arbeitsgedaechtnis (sonst liest
    // Claude Code es nicht zuverlaessig – MCP-Werkzeuge laedt es erst bei Bedarf nach)
    const anhang = [];
    if (cfg.claude.systemPromptFile && fs.existsSync(cfg.claude.systemPromptFile)) { try { anhang.push(fs.readFileSync(cfg.claude.systemPromptFile, 'utf8')); } catch {} }
    if (mitGedaechtnis) anhang.push('This session belongs to a task with a working memory (glowline-memory MCP server). Before doing anything else in this session – and again after the context was cleared or compacted – call mcp__glowline-memory__read_memory. Keep the memory note current while you work, and save details (analyses, docs you read, logs, findings) with mcp__glowline-memory__archive_save if it is available. When the user asks about earlier work, search with mcp__glowline-memory__archive_search before saying you do not know.');
    if (anhang.length) {
      const anhangPfad = tabDatei(tab, 'claude-anhang.md');
      fs.writeFileSync(anhangPfad, anhang.join('\n\n'));
      a.push('--append-system-prompt-file', q(anhangPfad));
    }
    // Getweakt fuer lokale Modelle: kurzer System-Prompt + nur die Kern-Werkzeuge (Bash, Read, Edit, Write, Glob, Grep).
    // Gemessen ~17k -> ~4k Tokens pro Anfrage. CLAUDE.md, MCP-Server und Einstellungen bleiben. Nur bei lokalen Modellen.
    if (cc.lokal && !wolke) {
      const lokalPfad = path.join(app.getPath('userData'), 'claude-lokal.md');
      fs.writeFileSync(lokalPfad, fs.readFileSync(path.join(__dirname, 'cli', 'claude-lokal.md'), 'utf8')); // aus der asar raus, Claude Code liest sie selbst
      a.push('--system-prompt-file', q(lokalPfad), q('--tools=' + designs.CLAUDE_LOKAL_TOOLS));
    }
    const startModus = designs.modusArgs('claude', cc.modus);
    if (cfg.claude.skipPermissions && !startModus.length) a.push('--dangerously-skip-permissions');
    a.push(...startModus);
    if (fort) a.push('--resume', q(fort));
    a.push('--model', q(wolke ? model : (backend || 'ollama') + ',' + model));
    zeile = '& ' + a.join(' ');
  } else if (tool === 'codex' && backend === 'chatgpt') {
    // eigenes ChatGPT-Login und Standardmodell von Codex – die Anfragen laufen ueber den Mess-Proxy (der reicht das
    // Login unveraendert an chatgpt.com weiter), damit die Leiste auch hier Tokens pro Sekunde & Co. zeigt
    const anbieter = `model_providers.glowchat={ name = 'ChatGPT', base_url = '${basis}', wire_api = 'responses', requires_openai_auth = true }`;
    zeile = `& ${q(exe)} -c ${q("model_provider='glowchat'")} -c ${q(anbieter)}`;
  } else if (tool === 'codex' && wolke) {
    // OpenAI-API ueber den Proxy: der setzt den Schluessel ein und misst
    env.GLOWLINE_KEY = 'glowline';
    const anbieter = `model_providers.glowline={ name = 'Glowline', base_url = '${basis}/v1', env_key = 'GLOWLINE_KEY', wire_api = 'responses' }`;
    zeile = `& ${q(exe)} -c ${q("model_provider='glowline'")} -c ${q(anbieter)} -m ${q(model)}`;
  } else if (tool === 'codex') {
    env.CODEX_OSS_BASE_URL = basis + '/v1';
    zeile = `& ${q(exe)} --oss --local-provider ${backend === 'lmstudio' ? 'lmstudio' : 'ollama'} -m ${q(model)}`;
  } else if (tool === 'opencode') {
    const liste = await modellListe();
    const modelle = {};
    for (const m of [...liste.ollama.models, ...liste.lmstudio.models]) {
      modelle[m.name] = { name: m.name, limit: { context: m.ctx || (kontextAusName(m.name) || 128) * 1000, output: 16000 } };
    }
    const provider = {
      glowline: {
        npm: '@ai-sdk/openai-compatible', name: 'Glowline',
        // ohne Zeitlimit: lokale Modelle lesen grosse Kontexte minutenlang ein, und Glowline laesst Anfragen warten, bis im Kontext Platz ist
        options: { baseURL: (wolke ? `http://127.0.0.1:${cfg.port}/s/${tab}/auto` : basis) + '/v1', apiKey: 'glowline', timeout: false, headerTimeout: false }, models: modelle,
      },
    };
    let gewaehlt = 'glowline/' + model;
    if (wolke) {
      // Cloud-Anbieter ueber den Proxy (Schluessel setzt der Proxy ein)
      provider['g-' + backend] = {
        npm: wolke.format === 'anthropic' ? '@ai-sdk/anthropic' : '@ai-sdk/openai-compatible', name: wolke.name,
        options: { baseURL: basis + '/v1', apiKey: 'glowline' }, models: { [model]: { name: model } },
      };
      gewaehlt = `g-${backend}/${model}`;
    } else modelle[model] = modelle[model] || { name: model, limit: { context: 128000, output: 16000 } };
    const oc = { $schema: 'https://opencode.ai/config.json', provider, model: gewaehlt };
    // timeout gilt auch fuer Werkzeug-Aufrufe (Videos dauern Minuten)
    if (mitStudio) oc.mcp = { 'glowline-studio': { type: 'remote', url: agenten.url(), enabled: true, timeout: 1800000 } };
    if (mitGehirn) oc.mcp = { ...(oc.mcp || {}), 'glowline-obsidian': { type: 'remote', url: agenten.urlObsidian(), enabled: true } };
    if (mitGedaechtnis) oc.mcp = { ...(oc.mcp || {}), 'glowline-memory': { type: 'remote', url: agenten.urlGedaechtnis(aufgabe), enabled: true } };
    if (mitBruecke) oc.mcp = { ...(oc.mcp || {}), 'glowline-agents': { type: 'remote', url: agenten.urlBruecke(tab), enabled: true, timeout: 960000 } };
    // Start-Modus: Bearbeiten ohne Nachfrage / nur planen ueber die Konfiguration, „ohne Fragen“ per --auto
    const ocModus = cliEinst('opencode').modus;
    if (ocModus === 'edits') oc.permission = { edit: 'allow', bash: 'ask', webfetch: 'ask' };
    if (ocModus === 'plan') oc.default_agent = 'plan';
    env.OPENCODE_CONFIG_CONTENT = JSON.stringify(oc);
    if (cliEinst('opencode').theme) env.OPENCODE_CLI_CONFIG_CONTENT = JSON.stringify({ theme: { name: cliEinst('opencode').theme } });
    // --standalone: eigener Server, sonst nimmt OpenCode 2 den Hintergrund-Dienst ohne unsere Einstellungen
    zeile = [`& ${q(exe)} --standalone`, ...designs.modusArgs('opencode', ocModus), ...(fort ? ['--session', q(fort)] : [])].join(' ');
  } else if (tool === 'qwen') {
    // Qwen Code spricht OpenAI-Format: lokale Modelle und Cloud-Schluessel laufen ueber den Proxy
    const a = [q(exe), '--openai-base-url', q(basis + '/v1'), '--openai-api-key', 'glowline', '-m', q(model)];
    if (fort) a.push('--resume', q(fort));
    if (mitStudio || mitGehirn || mitGedaechtnis || mitBruecke) {
      const server = {};
      if (mitStudio) server['glowline-studio'] = { httpUrl: agenten.url(), timeout: 1800000 };
      if (mitBruecke) server['glowline-agents'] = { httpUrl: agenten.urlBruecke(tab), trust: true, timeout: 960000 };
      if (mitGehirn) server['glowline-obsidian'] = { httpUrl: agenten.urlObsidian(), trust: true }; // trust = ohne Nachfrage
      if (mitGedaechtnis) server['glowline-memory'] = { httpUrl: agenten.urlGedaechtnis(aufgabe), trust: true };
      const mcpPfad = tabDatei(tab, 'qwen-mcp.json');
      fs.writeFileSync(mcpPfad, JSON.stringify({ mcpServers: server }, null, 2));
      a.push('--mcp-config', q(mcpPfad));
    }
    if (cliEinst('qwen').theme) {
      let sys = {};
      try { sys = JSON.parse(fs.readFileSync(path.join(process.env.ProgramData || 'C:\\ProgramData', 'qwen-code', 'settings.json'), 'utf8')); } catch {}
      sys.ui = { ...(sys.ui || {}), theme: cliEinst('qwen').theme };
      const sysPfad = path.join(app.getPath('userData'), 'qwen-system.json');
      fs.writeFileSync(sysPfad, JSON.stringify(sys, null, 2));
      env.QWEN_CODE_SYSTEM_SETTINGS_PATH = sysPfad;
    }
    zeile = '& ' + a.join(' ');
  }
  // Codex: "resume <id>" muss direkt hinter dem Programm stehen, die anderen Angaben gelten auch dort
  if (tool === 'codex' && zeile && fort) zeile = zeile.replace(`& ${q(exe)}`, `& ${q(exe)} resume ${q(fort)}`);
  // Start-Modus (⚙ Settings → CLIs): Codex und Qwen Code bekommen ihn als Argument
  if ((tool === 'codex' || tool === 'qwen') && zeile) zeile = [zeile, ...designs.modusArgs(tool, cliEinst(tool).modus)].join(' ');
  // Codex: Syntax-Theme nur fuer diesen Start
  if (tool === 'codex' && zeile && EFFORT.codex.includes((cfg.effort || {}).codex)) zeile += ` -c ${q(`model_reasoning_effort='${cfg.effort.codex}'`)}`;
  if (tool === 'codex' && zeile && !wolke && compactProzent()) {
    const ctx = (backend === 'lmstudio' && (lmKontext.get(model) || lmZiel())) || (kontextAusName(model) || 0) * 1000;
    if (ctx) zeile += ` -c model_auto_compact_token_limit=${Math.round(ctx * compactProzent() / 100)}`;
  }
  if (tool === 'codex' && zeile && cliEinst('codex').theme) zeile += ` -c ${q(`tui.theme='${cliEinst('codex').theme}'`)}`;

  if (tool === 'codex' && zeile && mitStudio) zeile += ` -c ${q(`mcp_servers.glowline_studio.url='${agenten.url()}'`)} -c mcp_servers.glowline_studio.tool_timeout_sec=1800`;
  if (tool === 'codex' && zeile && mitGedaechtnis) zeile += ` -c ${q(`mcp_servers.glowline_memory.url='${agenten.urlGedaechtnis(aufgabe)}'`)} -c ${q("mcp_servers.glowline_memory.default_tools_approval_mode='approve'")}`;
  if (tool === 'codex' && zeile && mitBruecke) zeile += ` -c ${q(`mcp_servers.glowline_agents.url='${agenten.urlBruecke(tab)}'`)} -c ${q("mcp_servers.glowline_agents.default_tools_approval_mode='approve'")} -c mcp_servers.glowline_agents.tool_timeout_sec=960`;
  if (tool === 'codex' && zeile && mitGehirn) zeile += ` -c ${q(`mcp_servers.glowline_obsidian.url='${agenten.urlObsidian()}'`)} -c ${q("mcp_servers.glowline_obsidian.default_tools_approval_mode='approve'")}`;
  const args = zeile ? ['-NoLogo', '-NoProfile', '-NoExit', '-Command', zeile] : ['-NoLogo'];
  if (exe && /\.ps1$/i.test(exe)) args.splice(2, 0, '-ExecutionPolicy', 'Bypass');
  return { file: 'powershell.exe', args, env };
}

// ---------- Hugging Face + Downloads ----------
// Ziele: Ollama laedt selbst ("hf.co/<repo>:<quant>"), fuer LM Studio legt Glowline die GGUF-Datei in dessen Modellordner.
const HF = 'https://huggingface.co';
const hfKopf = () => { const k = konten.schluessel('huggingface'); return k ? { authorization: 'Bearer ' + k } : {}; };
const QUANT = /(?:^|[-_.])((?:UD-)?I?Q\d(?:_[A-Z0-9]+)*|F16|BF16|F32)(?:-\d{5}-of-\d{5})?\.gguf$/i;
const REPO = /^[\w-][\w.-]*\/[\w-][\w.-]*$/;
const downloads = new Map(); // key -> AbortController

function lmModellOrdner() {
  if (cfg.lmstudioModelsDir) return cfg.lmstudioModelsDir;
  let home = path.join(HOME, '.lmstudio');
  try { const p = fs.readFileSync(path.join(HOME, '.lmstudio-home-pointer'), 'utf8').trim(); if (p) home = p; } catch {}
  return path.join(home, 'models');
}

async function hfSuche(q) {
  const r = await holeJson(`${HF}/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=30`, { zeit: 12000, headers: hfKopf() });
  return r.map((m) => ({ repo: m.id || m.modelId, downloads: m.downloads || 0 }));
}

// Alle Quantisierungen eines Repos mit Groesse und Dateien (mehrteilige Dateien werden zusammengezaehlt)
async function hfDateien(repo) {
  if (!REPO.test(repo)) throw new Error('invalid repo');
  const r = await holeJson(`${HF}/api/models/${repo}/tree/main?recursive=true`, { zeit: 15000, headers: hfKopf() });
  const quants = new Map();
  for (const f of r) {
    if (f.type !== 'file' || !/\.gguf$/i.test(f.path) || /mmproj/i.test(f.path)) continue;
    const m = QUANT.exec(f.path.split('/').pop());
    if (!m) continue;
    const q = m[1].toUpperCase();
    const e = quants.get(q) || { quant: q, size: 0, files: [] };
    // nur Teile derselben aufgeteilten Datei (-00001-of-00003) gehoeren zusammen, sonst gilt die erste Datei
    const teil = (p) => /-\d{5}-of-\d{5}\.gguf$/i.test(p);
    if (e.files.length && !(teil(f.path) && teil(e.files[0]))) continue;
    e.size += (f.lfs && f.lfs.size) || f.size || 0;
    e.files.push(f.path);
    quants.set(q, e);
  }
  const ordner = path.join(lmModellOrdner(), ...repo.split('/'));
  return [...quants.values()]
    .map((e) => ({ ...e, lmstudio: e.files.every((p) => fs.existsSync(path.join(ordner, path.basename(p)))) }))
    .sort((a, b) => a.size - b.size);
}

async function herunterladen(d) {
  const { key, ziel, repo, quant } = d || {};
  if (!key || downloads.has(key)) return;
  const ac = new AbortController();
  downloads.set(key, ac);
  const melde = (o) => sende('download', { key, ...o });
  try {
    // Cowork "Use recommended": nur Modelle aus der Empfehlungsliste, direkt aus der Ollama-Bibliothek
    if (ziel === 'bibliothek') {
      const erlaubt = Object.keys(einrichtung.STUFEN).flatMap((st) => Object.values(empfehlungFuer(st)).map((e) => e.name));
      if (!erlaubt.includes(repo)) throw new Error('invalid model');
      await ollamaHolen(repo, ac, melde);
      melde({ status: 'success', fertig: true });
      return;
    }
    if (!REPO.test(repo) || !/^[\w-]+$/.test(quant)) throw new Error('invalid model');
    if (ziel === 'ollama') await ollamaHolen(`hf.co/${repo}:${quant}`, ac, melde);
    else if (ziel === 'lmstudio' && LINK_APP) throw new Error('In Glowline Link, models are stored on your PC – set the download target to Ollama');
    else if (ziel === 'lmstudio') await dateienHolen(repo, d.files, d.total, path.join(lmModellOrdner(), ...repo.split('/')), ac, melde);
    else throw new Error('unknown target');
    melde({ status: 'success', fertig: true });
  } catch (e) {
    melde({ status: 'error', fertig: true, fehler: ac.signal.aborted ? 'cancelled' : e.message });
  } finally {
    downloads.delete(key);
  }
}

async function ollamaHolen(name, ac, melde) {
  const r = await fetch(cfg.backends.ollama + '/api/pull', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: name, stream: true }), signal: ac.signal,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const dec = new TextDecoder();
  let puffer = '', zuletzt = 0;
  for await (const stueck of r.body) {
    puffer += dec.decode(stueck, { stream: true });
    let i;
    while ((i = puffer.indexOf('\n')) >= 0) {
      const zeile = puffer.slice(0, i).trim();
      puffer = puffer.slice(i + 1);
      if (!zeile) continue;
      const d = JSON.parse(zeile);
      if (d.error) throw new Error(d.error);
      if (Date.now() - zuletzt > 250) {
        zuletzt = Date.now();
        melde({ status: d.status, completed: d.completed || 0, total: d.total || 0 });
      }
    }
  }
}

// GGUF-Dateien direkt von Hugging Face in einen Ordner laden (erst als .part, dann umbenennen)
async function dateienHolen(repo, dateien, gesamt, ordner, ac, melde) {
  if (!Array.isArray(dateien) || !dateien.length || dateien.some((p) => typeof p !== 'string' || !/\.gguf$/i.test(p) || p.includes('..'))) throw new Error('invalid files');
  fs.mkdirSync(ordner, { recursive: true });
  let fertig = 0, zuletzt = 0;
  try {
    for (const p of dateien) {
      const ziel = path.join(ordner, path.basename(p));
      if (fs.existsSync(ziel)) { fertig += fs.statSync(ziel).size; continue; }
      const teil = ziel + '.part';
      const r = await fetch(`${HF}/${repo}/resolve/main/${p.split('/').map(encodeURIComponent).join('/')}`, { signal: ac.signal, headers: hfKopf() });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const ws = fs.createWriteStream(teil);
      try {
        for await (const stueck of r.body) {
          fertig += stueck.length;
          if (!ws.write(stueck)) await new Promise((ok) => ws.once('drain', ok));
          if (Date.now() - zuletzt > 250) {
            zuletzt = Date.now();
            melde({ status: 'downloading', completed: fertig, total: gesamt || 0 });
          }
        }
        await new Promise((ok, nein) => ws.end((e) => (e ? nein(e) : ok())));
      } catch (e) {
        ws.destroy();
        if (!ws.closed) await new Promise((ok) => ws.once('close', ok));
        fs.rmSync(teil, { force: true });
        throw e;
      }
      fs.renameSync(teil, ziel);
    }
  } finally {
    // leere Ordner nach Abbruch wieder wegraeumen
    for (const o of [ordner, path.dirname(ordner)]) try { fs.rmdirSync(o); } catch {}
  }
}

// Vor Bild/Video/Stimme: Sprachmodelle aus dem Grafikspeicher nehmen (8 GB reichen sonst nicht fuer beides)
async function vramFrei() {
  const r = await holeJson(cfg.backends.ollama + '/api/ps', { zeit: 1500 }).catch(() => null);
  const weg = ((r && r.models) || []).map((m) => modellLaden('ollama,' + m.name, false).catch(() => {}));
  const lm = statusSchleife.lms ? await lmModelle(cfg.backends.lmstudio).catch(() => null) : null;
  for (const m of lm || []) if (m.loaded) weg.push(modellLaden(m.id, false).catch(() => {}));
  await Promise.all(weg);
}

// glowline://datei?f=<Pfad>: nur Studio-Ergebnisse und Dateien, die man selbst ausgewaehlt hat
const freigegeben = new Set();
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
function dateiProtokoll() {
  protocol.handle('glowline', (req) => {
    const f = path.resolve(new URL(req.url).searchParams.get('f') || '.');
    const typ = MIME[path.extname(f).toLowerCase()];
    if (!(studio.inAusgabe(f) || freigegeben.has(f) || film.inOrdner(f)) || !typ || !fs.existsSync(f)) return new Response('not found', { status: 404 });
    const groesse = fs.statSync(f).size;
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
    if (r && groesse) {
      const start = r[1] ? Math.min(+r[1], groesse - 1) : 0, ende = r[2] ? Math.min(+r[2], groesse - 1) : groesse - 1;
      return new Response(Readable.toWeb(fs.createReadStream(f, { start, end: ende })), {
        status: 206, headers: { 'content-type': typ, 'content-range': `bytes ${start}-${ende}/${groesse}`, 'accept-ranges': 'bytes', 'content-length': String(ende - start + 1) },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(f)), { headers: { 'content-type': typ, 'content-length': String(groesse), 'accept-ranges': 'bytes' } });
  });
}
protocol.registerSchemesAsPrivileged([{ scheme: 'glowline', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);

const sendeHoerer = new Set(); // z. B. das Terminal (Studio-Fortschritt)
function sende(kanal, ...a) {
  if (win && !win.isDestroyed()) win.webContents.send(kanal, ...a);
  for (const h of sendeHoerer) { try { h(kanal, a[0]); } catch {} }
  if (kanal === 'studio') link.studioEreignis(a[0]); // Fortschritt von Link-Auftraegen an den Laptop
}

// Bubble oben am Bildschirm, wenn man in einer anderen App ist (blase.js)
const blase = new Blase({
  hauptfenster: () => win, cfg: () => cfg, test: !!process.env.GLOWLINE_TEST,
  schreibe: (tab, t) => { const p = ptys.get(Number(String(tab).slice(1))); if (p) p.write(t); },
});
ipcMain.on('blase:vorschau', (_e, stil) => blase.vorschau(stil));

ipcMain.handle('pty:spawn', async (_e, o) => {
  const id = naechsteId++;
  const tab = 't' + id;
  const cwd = o.cwd && fs.existsSync(o.cwd) ? o.cwd : HOME;
  const { file, args, env, fehlt } = await baueBefehl(o.tool, o.model, tab, o.aufgabe, o.fortsetzen);
  const p = pty.spawn(file, args, { name: 'xterm-256color', cols: o.cols || 120, rows: o.rows || 30, cwd, env, useConpty: true });
  const laufEnde = fehlt || !o.tool ? () => {} : laufBeginn(o.tool, cwd, o.fortsetzen);
  // Ausgabe buendeln, damit schnelle Modelle das Fenster nicht mit IPC fluten
  let puffer = '', geplant = false, ende = '';
  p.onData((d) => {
    // Werkzeug wurde eben installiert: Oberflaeche startet es neu
    if (fehlt) { ende = (ende + d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).slice(-300); if (ende.includes(FERTIG_MARKE)) { ende = ''; setTimeout(() => sende('werkzeug:installiert', id, fehlt), 400); } }
    blase.schirm(tab, d);
    ausgabeMerken(tab);
    puffer += d;
    if (geplant) return;
    geplant = true;
    setTimeout(() => { sende('pty:data', id, puffer); puffer = ''; geplant = false; }, 8);
  });
  p.onExit(({ exitCode }) => { laufEnde(); compactPunkt.delete(tab); tabKontext.delete(tab); ptys.delete(id); blase.weg(tab); aktivitaet.delete(tab); tabDateienWeg(tab); setTimeout(() => sende('pty:exit', id, exitCode), 20); });
  ptys.set(id, p);
  blase.werkzeug(tab, o.tool);
  if (o.model) cfg.defaultModel = o.model;
  if (o.tool && o.tool !== 'shell') cfg.defaultTool = o.tool;
  if (o.cwd) cfg.lastDir = cwd;
  speichereConfig();
  return { id, tab, cwd, fehlt };
});
ipcMain.on('pty:write', (_e, id, d) => { const p = ptys.get(id); if (p) { p.write(d); blase.eingabe('t' + id, d); eingabeMerken('t' + id, d); } });
ipcMain.on('pty:resize', (_e, id, c, r) => { const p = ptys.get(id); if (p && c > 0 && r > 0) try { p.resize(c, r); } catch {} });
// ganzen Baum beenden: manche Werkzeuge (z. B. Cline) laufen sonst nach dem Wechsel im Hintergrund weiter
function ptyWeg(p) {
  try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 }); } catch {}
  try { p.kill(); } catch {}
}
ipcMain.on('pty:kill', (_e, id) => { const p = ptys.get(id); if (p) { ptys.delete(id); ptyWeg(p); } blase.weg('t' + id); aktivitaet.delete('t' + id); tabDateienWeg('t' + id); });

// ---------- Mehrere Agents: Zustand je Agent (Agent-Leiste, Aufleuchten) und die Bridge zwischen ihnen ----------
// Arbeitet ein Agent? Der Proxy weiss es genau (Anfragen mit Werkzeugen, blase.js). Ohne Proxy (z. B. Codex mit
// ChatGPT-Konto): laufende Ausgabe, die laenger als 1,5 s anhaelt und nicht nur das Echo des Getippten ist.
const aktivitaet = new Map(); // tab -> { start, aus, ein }
function ausgabeMerken(tab) {
  const j = Date.now(), a = aktivitaet.get(tab) || {};
  if (!a.aus || j - a.aus > 1000) a.start = j;
  a.aus = j;
  aktivitaet.set(tab, a);
}
function eingabeMerken(tab, d) {
  // Fokus rein/raus und Maus-Meldungen schickt das Terminal von selbst – das ist kein Tippen
  if (typeof d === 'string' && !d.replace(/\x1b\[[IO]/g, '').replace(/\x1b\[<[\d;]+[mM]/g, '').replace(/\x1b\[M[\s\S]{3}/g, '')) return;
  const a = aktivitaet.get(tab) || {};
  a.ein = Date.now();
  aktivitaet.set(tab, a);
}
function agentZustand(tab) {
  const T = blase.tabs.get(tab), ak = aktivitaet.get(tab) || {}, j = Date.now();
  if (T && T.frage) return { art: 'frage', titel: T.frage.titel, info: T.frage.info, optionen: T.frage.optionen };
  const proxy = T && T.seit && (T.laeuft || T.nachlauf || (T.werkzeug && j - T.werkzeug.zeit < 90000));
  const schirm = ak.aus && j - ak.aus < 1500 && ak.aus - ak.start > 1500 && ak.aus - (ak.ein || 0) > 1000;
  if (proxy || schirm) {
    const unter = T && T.werkzeug && proxy ? T.werkzeug.name + (T.werkzeug.info ? '  ' + T.werkzeug.info : '') : '';
    return { art: 'arbeitet', unter, seit: (proxy && T.seit) || ak.start, ki: !!proxy };
  }
  return { art: 'ruhe' };
}
// Zusammenfassen im Leerlauf (Popover "Autocompact" / Settings): ist ein Claude-Code-Agent fertig, der Kontext schon
// zu drei Vierteln bis zum Compact-Punkt voll und tippt niemand, schickt Glowline /compact – dann wartet die
// naechste Nachricht nicht minutenlang aufs Zusammenfassen.
const LEERLAUF_MS = process.env.GLOWLINE_TEST ? 1500 : 45000;
const tabKontext = new Map(); // tab -> { tokens, gesendet, ruhig, naechster }
function kontextMerken(s) {
  if (!s || s.phase !== 'ende' || !/^t\d+$/.test(String(s.tab)) || s.status !== 'ok' || !(s.eingabe > 0)) return;
  const alt = tabKontext.get(s.tab) || {}, tokens = s.eingabe + (s.ausgabe || 0);
  // nach dem Zusammenfassen ist der Kontext deutlich kleiner: dann darf es wieder
  tabKontext.set(s.tab, { tokens, gesendet: alt.gesendet && tokens >= alt.tokens * 0.6 ? alt.gesendet : 0, ruhig: 0, naechster: alt.naechster || 0 });
}
// Befehle aus dem Popover (/effort …): sofort, ausser das Modell rechnet gerade an einer Anfrage oder man hat eben erst
// im Terminal getippt. Nicht auf "ruhig" warten: das haelt nach Werkzeugen bis zu 90 s an (Ultra Code aus kam viel zu spaet).
const tabBefehle = new Map(); // tab -> { text, seit }
const tabFrei = (tab, j) => { const T = blase.tabs.get(tab); return !(T && T.laeuft) && !(T && T.frage) && j - ((aktivitaet.get(tab) || {}).ein || 0) > 1200; };
function leerlaufTakt() {
  const j = Date.now();
  for (const [tab, b] of tabBefehle) {
    if (!ptys.has(Number(tab.slice(1))) || j - b.seit > 600000) { tabBefehle.delete(tab); continue; }
    if (!tabFrei(tab, j)) continue;
    tabBefehle.delete(tab);
    fensterJs(`tabBefehl(${JSON.stringify(tab)}, ${JSON.stringify(b.text)}, ${JSON.stringify(/^\/effort\b/.test(b.text) ? '' : b.text)})`).catch(() => {});
  }
  if ([false, 'aus'].includes(cfg.leerlaufCompact)) return;
  for (const [tab, k] of tabKontext) {
    const punkt = compactPunkt.get(tab);
    if (!ptys.has(Number(tab.slice(1))) || !punkt || !isFinite(punkt) || k.gesendet || j < k.naechster || k.tokens < punkt * 0.75) continue;
    if (agentZustand(tab).art !== 'ruhe') { k.ruhig = 0; continue; }
    if (!k.ruhig) k.ruhig = j;
    if (j - k.ruhig < LEERLAUF_MS || j - ((aktivitaet.get(tab) || {}).ein || 0) < LEERLAUF_MS) continue;
    k.gesendet = j;
    fensterJs(`tabBefehl(${JSON.stringify(tab)}, '/compact', 'Compacting while idle')`).then((ok) => { if (!ok) { k.gesendet = 0; k.naechster = Date.now() + 60000; } }).catch(() => { k.gesendet = 0; });
  }
}
setInterval(leerlaufTakt, 1000).unref?.();
ipcMain.handle('tab:befehl', (_e, tab, text) => {
  if (!/^t\d+$/.test(String(tab)) || !/^\/effort [a-z]+( (on|off))?$/.test(String(text))) return false;
  tabBefehle.set(tab, { text, seit: Date.now() });
  leerlaufTakt(); // gleich versuchen, nicht erst beim naechsten Takt
  return true;
});
let agentListe = []; // vom Fenster: [{ tab, name, tool, model, cwd }] in der Reihenfolge der Agents
ipcMain.on('agenten:liste', (_e, l) => {
  if (!Array.isArray(l)) return;
  agentListe = l.slice(0, 32).filter((a) => a && /^t\d+$/.test(a.tab)).map((a) => ({ tab: a.tab, name: String(a.name || '').slice(0, 24), tool: String(a.tool || ''), model: a.model ? String(a.model) : null, cwd: String(a.cwd || '') }));
});
// Freigabe direkt aus der Agent-Leiste (Allow / Deny) – nur die Tasten, die die Frage anbietet
ipcMain.handle('agent:antwort', (_e, tab, taste) => blase.antworte(String(tab), String(taste)));
const fensterJs = (code) => (win && !win.isDestroyed() ? win.webContents.executeJavaScript(code, true) : Promise.reject(new Error('Glowline window is closed')));
const bruecke = require('./bruecke').erstellen({
  liste: () => agentListe.filter((a) => ptys.has(Number(a.tab.slice(1)))),
  zustand: agentZustand,
  lesen: (tab, n) => fensterJs(`brueckeLesen(${JSON.stringify(tab)}, ${+n || 60})`),
  zustellen: (tab, t, von) => fensterJs(`brueckeZustellen(${JSON.stringify(tab)}, ${JSON.stringify(t)}, ${JSON.stringify(von)})`),
  eingabeZeit: (tab) => (aktivitaet.get(tab) || {}).ein || 0,
  test: !!process.env.GLOWLINE_TEST,
});
agenten.setzeBruecke(bruecke);
// Zustand ans Fenster schicken, wenn er sich aendert; braucht ein Agent dich und Glowline ist hinten: Taskleiste blinkt
let letzterZustand = '', fragenVorher = 0;
setInterval(() => {
  const z = {};
  for (const id of ptys.keys()) {
    const tab = 't' + id, x = agentZustand(tab), w = bruecke.wartend(tab);
    z[tab] = w ? { ...x, wartend: w } : x;
  }
  const s = JSON.stringify(z);
  const fragen = Object.values(z).filter((x) => x.art === 'frage').length;
  if (fragen > fragenVorher && win && !win.isDestroyed() && !win.isFocused() && !process.env.GLOWLINE_TEST) win.flashFrame(true);
  fragenVorher = fragen;
  if (s === letzterZustand) return;
  letzterZustand = s;
  if (win && !win.isDestroyed()) win.webContents.send('agenten:zustand', z);
}, 500).unref?.();

ipcMain.handle('models:list', () => modellListe(true));
// Seitenleiste "History": Chats aller CLIs (nur gelesen)
let verlaufHome, verlaufTemp; // nur im Selbsttest: erfundene CLI-Speicher statt der echten, eigener "Temp"-Ordner fuer Test-Chats
// Tab-Laeufe merken, damit die History nur Chats zeigt, die in Glowline entstanden sind (verlauf.js ausApp)
const laeufeDatei = () => path.join(app.getPath('userData'), 'gl-laeufe.json');
let laeufe = null;
function laeufeLaden() {
  if (laeufe) return laeufe;
  try { laeufe = JSON.parse(fs.readFileSync(laeufeDatei(), 'utf8')); } catch { laeufe = []; }
  if (!Array.isArray(laeufe)) laeufe = [];
  const jetzt = Date.now();
  for (const l of laeufe) if (!l.bis) l.bis = jetzt; // Glowline wurde beendet, waehrend der Tab lief
  return laeufe;
}
function laeufeSpeichern() {
  const grenze = Date.now() - 180 * 86400000;
  laeufe = laeufe.filter((l) => (l.bis || Date.now()) > grenze).slice(-3000);
  try { fs.writeFileSync(laeufeDatei(), JSON.stringify(laeufe)); } catch {}
}
function laufBeginn(tool, cwd, fortsetzen) {
  const l = { tool, cwd, von: Date.now(), bis: null };
  if (verlauf.gueltigeId(fortsetzen)) l.id = fortsetzen;
  laeufeLaden().push(l); laeufeSpeichern();
  return () => { l.bis = Date.now(); laeufeSpeichern(); };
}
ipcMain.handle('verlauf:liste', () => verlauf.liste({ home: verlaufHome, userData: app.getPath('userData'), temp: verlaufTemp, laeufe: laeufeLaden() }).catch(() => []));
ipcMain.handle('tools:check', () => werkzeugeInstalliert());
ipcMain.handle('konten:status', () => konten.status());
ipcMain.handle('konten:setzen', (_e, id, wert) => { konten.setzeSchluessel(id, wert); return konten.status(); });
ipcMain.on('link:oeffnen', (_e, url) => { if (/^https:\/\/[\w.-]+\//.test(String(url))) shell.openExternal(url); });
ipcMain.on('chat:senden', (_e, a) => chatSenden({ ...a, ordner: null }));
// Glowline-Gehirn: Stand (an/aus, Ordner, Obsidian da?), Antwort als Notiz speichern, an/aus, Obsidian installieren
const gehirnStand = () => { const a = gehirn.aktiv(); return { aktiv: a, notizen: a ? gehirn.anzahlNotizen() : 0, obsidian: gehirn.obsidianStand() }; };
ipcMain.handle('gehirn:vaults', () => gehirnStand());
ipcMain.handle('gehirn:speichern', (_e, titel, text, modell) => {
  try { const r = gehirn.speichereAntwort(titel, text, modell); return { ok: true, rel: r.rel, url: gehirn.oeffnenUrl(r.rel) }; } catch (e) { return { fehler: e.message }; }
});
ipcMain.handle('gehirn:setzen', (_e, an) => {
  cfg.obsidian = an ? 'glowline' : 'aus';
  speichereConfig();
  if (an) { try { gehirn.anlegen(); } catch {} if (!gehirn.obsidianExe()) gehirn.obsidianInstallieren(); }
  return gehirnStand();
});
ipcMain.handle('gehirn:installieren', () => gehirn.obsidianInstallieren());
// Notiz (oder mit leerem rel das ganze Gehirn) in Obsidian oeffnen – fehlt Obsidian: installieren, solange den Ordner zeigen
ipcMain.on('gehirn:oeffnen', (_e, rel) => {
  const v = gehirn.aktiv();
  if (!v) return;
  if (!gehirn.obsidianExe()) { gehirn.obsidianInstallieren(); if (!rel) shell.openPath(v.pfad); return; }
  const u = gehirn.oeffnenUrl(String(rel || ''));
  if (u) shell.openExternal(u);
});
// Arbeitsgedaechtnis der Aufgabe: ansehen und vergessen
ipcMain.handle('gedaechtnis:lesen', (_e, id) => ({ text: gedaechtnis.lese(id), archiv: gedaechtnis.gueltig(id) ? gedaechtnis.archivStand(id) : null }));
ipcMain.on('gedaechtnis:loeschen', (_e, id) => gedaechtnis.loesche(id));
// ARTEX (lokales Pentest-Werkzeug): Status, starten/stoppen, Ordner waehlen, im Browser oeffnen
ipcMain.handle('artex:status', () => artex.status());
ipcMain.handle('artex:profil', () => artex.profil());
// ARTEX-Profile auf den Mess-Proxy zeigen lassen (nicht im Test: echte ARTEX-Datenbank nie anfassen)
function artexMessen() {
  if (process.env.GLOWLINE_TEST || !proxy || !proxy.server) return Promise.resolve(null);
  return artex.messenEinrichten(cfg.port, cfg.backends).then((r) => { if (r && r.ok) sende('artex-profil', r.profil); return r; }).catch(() => null);
}
ipcMain.handle('artex:start', async () => { const r = await artex.starten(); if (r && r.ok) artexMessen(); return r; });
ipcMain.handle('artex:stop', async () => { await artex.stoppen(); return artex.status(); });
ipcMain.handle('artex:ordner', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Select your ARTEX folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, abgebrochen: true };
  return artex.setzeOrdner(r.filePaths[0]);
});
ipcMain.on('artex:extern', () => shell.openExternal(artex.URL));
// Eigene Apps (per GitHub-Link): klonen + erraten, speichern, starten/stoppen, Status, entfernen, im Browser oeffnen
ipcMain.handle('apps:liste', () => apps.liste());
ipcMain.handle('apps:status', (_e, id) => apps.status(id));
ipcMain.handle('apps:hinzufuegen', (_e, url) => apps.klonen(String(url || '')));
ipcMain.handle('apps:speichern', (_e, o) => apps.speichere(o || {}));
ipcMain.handle('apps:start', (_e, id) => apps.start(id));
ipcMain.handle('apps:stop', async (_e, id) => { await apps.stop(id); return apps.status(id); });
ipcMain.handle('apps:entfernen', (_e, id) => apps.entfernen(id));
ipcMain.handle('apps:pruefen', (_e, abstand) => apps.pruefeAlle(+abstand || 0).then((l) => l.map((a) => a.id)));
ipcMain.handle('apps:aktualisieren', (_e, id, erzwingen) => apps.aktualisiere(id, { erzwingen: !!erzwingen }));
ipcMain.on('apps:extern', (_e, id) => { const a = apps.hol(id); if (a && a.port) shell.openExternal(`http://localhost:${a.port}`); });
// Add-ons (Spec Kit) im Arbeitsordner einrichten/entfernen – Fortschritt als Hinweis im Fenster
const addonMelde = (text) => sende('addons-fortschritt', text);
ipcMain.handle('addons:speckitStatus', (_e, ordner) => addons.speckitStatus(String(ordner || '')));
ipcMain.handle('addons:speckitEinrichten', async (_e, ordner) => {
  const w = await werkzeugeInstalliert();
  return addons.speckitEinrichten(String(ordner || ''), Object.keys(w || {}).filter((k) => w[k]), addonMelde);
});
ipcMain.handle('addons:speckitEntfernen', (_e, ordner) => addons.speckitEntfernen(String(ordner || ''), addonMelde));
ipcMain.handle('auto:rollen', async (_e, neu) => ({ rollen: await autoChat.rollen(!!neu), namen: autoChat.NAME }));
ipcMain.handle('auto:setzen', (_e, rolle, id) => {
  if (!autoChat.ROLLEN.includes(rolle)) return;
  cfg.autoRollen = { ...(cfg.autoRollen || {}), [rolle]: typeof id === 'string' ? id : '' };
  speichereConfig();
  autoChat.vergiss();
});
// Empfohlenes Modell je Rolle passend zum PC (gleiche Stufen wie die Express-Einrichtung)
const SEHEN_STUFE = { schnell: ['qwen3-vl:4b', 3.3], mittel: ['qwen3-vl:8b', 6.1], stark: ['qwen3-vl:30b', 19.6] };
function empfehlungFuer(stufe) {
  const st = einrichtung.STUFEN[stufe] || einrichtung.STUFEN.schnell;
  const h = einrichtung.HELFER.normal, c = st.coder.normal, dk = st.denker.normal, v = SEHEN_STUFE[stufe] || SEHEN_STUFE.schnell;
  return {
    schnell: { name: h[0], gb: h[1], variante: einrichtung.varianteVon(h) },
    coder: { name: c[0], gb: c[1], variante: einrichtung.varianteVon(c) },
    denker: { name: dk[0], gb: dk[1], variante: einrichtung.varianteVon(dk) },
    sehen: { name: v[0], gb: v[1] },
  };
}
ipcMain.handle('auto:empfehlung', async () => {
  const sys = await einrichtung.system();
  const tags = await fetch(cfg.backends.ollama + '/api/tags', { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);
  const namen = new Set(((tags && tags.models) || []).map((m) => m.name));
  const da = (n) => n && (namen.has(n) ? n : namen.has(n + ':latest') ? n + ':latest' : null);
  const rollen = {};
  for (const [r, e] of Object.entries(empfehlungFuer(sys.empfohlen))) {
    const vorhanden = da(e.variante) || da(e.name);
    rollen[r] = { name: e.name, gb: e.gb, id: vorhanden ? 'ollama,' + vorhanden : null };
  }
  return {
    stufe: (einrichtung.STUFEN[sys.empfohlen] || {}).name || '', ollama: !!tags,
    pc: [sys.gpu ? `${sys.gpu.name.replace(/^NVIDIA\s+(GeForce\s+)?/i, '')} ${Math.round(sys.gpu.vram)} GB` : 'no NVIDIA GPU', `${Math.round(sys.ram)} GB RAM`].join(' · '),
    rollen,
  };
});
// "Saved costs" fuer Bilder, Videos und Stimme: jedes lokal erzeugte Ergebnis zaehlen (Cloud-Auftraege kosten ja wirklich)
const studioAuftragEcht = studio.auftrag;
studio.auftrag = async (a, ...rest) => {
  const r = await studioAuftragEcht(a, ...rest);
  try {
    const m = studio.KATALOG[a && a.modell];
    const n = r && !r.fehler && Array.isArray(r.dateien) ? r.dateien.length : 0;
    if (m && !m.wolke && n) {
      statistik.medien(m.art, n);
      const z = { bild: 0, videoSek: 0, zeichen: 0, ...(cfg.medienZaehler || {}) };
      if (m.art === 'bild') z.bild += n;
      else if (m.art === 'video') z.videoSek += Math.max(1, Math.min(10, +a.sekunden || 5));
      else if (m.art === 'stimme') z.zeichen += String(a.prompt || '').length;
      cfg.medienZaehler = z;
      speichereConfig();
      sende('kosten', z);
    }
  } catch {}
  return r;
};
ipcMain.on('chat:stopp', (_e, id) => { const ac = chats.get(id); if (ac) ac.abort(); });
ipcMain.handle('lmstudio:start', () => lmServerStarten());

// Installer von Ollama / LM Studio per Knopf in den Downloads-Ordner (abgebrochene Downloads machen weiter)
const INSTALLER = {
  ollama: { url: 'https://ollama.com/download/OllamaSetup.exe', datei: 'OllamaSetup.exe' },
  lmstudio: { url: 'https://lmstudio.ai/download/latest/win32/x64', datei: 'LM-Studio-Setup.exe' },
};
const installer = new Map(); // id -> { geladen, gesamt, datei, fertig, fehler, ac }
function installerStand(id) {
  const s = installer.get(id);
  return s ? { id, geladen: s.geladen, gesamt: s.gesamt, datei: s.datei ? path.basename(s.datei) : null, fertig: !!s.fertig, fehler: s.fehler || null, laeuft: !!s.ac } : { id };
}
async function installerHolen(id) {
  const q = INSTALLER[id];
  if (!q || (installer.get(id) || {}).ac) return installerStand(id);
  const ac = new AbortController();
  const s = { geladen: 0, gesamt: 0, ac };
  installer.set(id, s);
  const melde = () => sende('installer', installerStand(id));
  melde();
  let zuletzt = 0;
  try {
    const test = process.env.GLOWLINE_TEST;
    const url = test && process.env.GLOWLINE_TEST_INSTALLER ? process.env.GLOWLINE_TEST_INSTALLER + '/' + id : q.url;
    // erst nachschauen, wie die Datei heisst (LM Studio leitet auf die aktuelle Version weiter)
    const kopf = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ac.signal, headers: { 'user-agent': 'Glowline' } });
    if (!kopf.ok) throw new Error(`Download failed (HTTP ${kopf.status})`);
    const name = path.basename(new URL(kopf.url).pathname);
    s.datei = path.join(test || app.getPath('downloads'), /^[\w.-]+\.exe$/i.test(name) ? name : q.datei);
    s.gesamt = +kopf.headers.get('content-length') || 0;
    let da = 0;
    try { da = fs.statSync(s.datei).size; } catch {}
    // liegt schon komplett im Ordner: nicht nochmal laden
    if (!da || (s.gesamt && da !== s.gesamt)) {
      await studio.ladeDatei(url, s.datei, ac, (g, t) => {
        s.geladen = g;
        if (t) s.gesamt = t;
        if (Date.now() - zuletzt > 400) { zuletzt = Date.now(); melde(); }
      }, { 'user-agent': 'Glowline' });
    }
    s.geladen = s.gesamt;
    s.fertig = true;
  } catch (e) {
    s.fehler = ac.signal.aborted ? 'Cancelled' : `Download failed – ${String((e && e.message) || e).slice(0, 160)}`;
  }
  s.ac = null;
  melde();
  return installerStand(id);
}
// Express-Einrichtung, wenn winget fehlt oder scheitert: Ollama-Setup selbst laden und still installieren
// (installiert sich fuer den aktuellen Nutzer, ohne Adminrechte)
async function ollamaStillInstallieren(ac, status) {
  const stopp = () => { const s = installer.get('ollama'); if (s && s.ac) s.ac.abort(); };
  ac.signal.addEventListener('abort', stopp, { once: true });
  const t = setInterval(() => {
    const s = installer.get('ollama');
    if (s && s.gesamt) status(`Downloading Ollama · ${(s.geladen / 1e9).toFixed(1)} of ${(s.gesamt / 1e9).toFixed(1)} GB`, Math.min(99, Math.round((s.geladen / s.gesamt) * 100)));
  }, 500);
  let st;
  try { st = await installerHolen('ollama'); } finally { clearInterval(t); ac.signal.removeEventListener('abort', stopp); }
  if (ac.signal.aborted) throw new Error('cancelled');
  if (!st.fertig) throw new Error(st.fehler || 'Download failed');
  status('Installing Ollama…', null);
  const datei = installer.get('ollama').datei;
  await new Promise((ok) => {
    const p = spawn(datei, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-'], { windowsHide: true });
    const weg = () => { try { p.kill(); } catch {} };
    ac.signal.addEventListener('abort', weg, { once: true });
    p.on('error', ok);
    p.on('close', () => { ac.signal.removeEventListener('abort', weg); ok(); });
  });
}
ipcMain.handle('installer:holen', (_e, id) => installerHolen(id));
// ---------- Glowline Link ----------
ipcMain.handle('link:stand', async () => (LINK_APP ? { app: true, ...(await link.laptopStand()) } : { app: false, ...link.stand() }));
ipcMain.handle('link:teilen', (_e, an) => (LINK_APP ? null : link.teilen(!!an)));
ipcMain.handle('link:neu', () => (LINK_APP ? null : link.neuKoppeln()));
ipcMain.handle('link:suchen', () => link.suchen());
ipcMain.handle('link:koppeln', async (_e, host, code) => {
  if (!LINK_APP) throw new Error('only in Glowline Link');
  const v = await link.koppeln(host, code);
  sende('config', cfg);
  return v;
});
ipcMain.handle('link:wecken', () => (LINK_APP ? link.wecken() : false));
// PC: mit Windows starten (unsichtbar im Infobereich), damit ein Laptop ihn aufwecken und gleich benutzen kann
function autostart(an) {
  if (LINK_APP) return false;
  if (typeof an === 'boolean' && !process.env.GLOWLINE_TEST) app.setLoginItemSettings({ openAtLogin: an, path: process.execPath, args: ['--tray'] });
  if (typeof an === 'boolean' && process.env.GLOWLINE_TEST) cfg.testAutostart = an;
  return process.env.GLOWLINE_TEST ? !!cfg.testAutostart : app.getLoginItemSettings({ path: process.execPath, args: ['--tray'] }).openAtLogin;
}
ipcMain.handle('link:autostart', (_e, an) => autostart(an));
ipcMain.handle('link:trennen', () => { if (LINK_APP) { link.trennen(); sende('config', cfg); } return true; });
ipcMain.handle('installer:stand', (_e, id) => installerStand(id));
// Auto-Update (update.js)
// Nacht-Warteschlange (nacht.js)
// Stats-Seite (statistik.js)
ipcMain.handle('statistik:stand', () => statistik.stand());
ipcMain.handle('update:notizen', () => update.notizen());
ipcMain.on('update:seite', () => { if (!process.env.GLOWLINE_TEST) shell.openExternal('https://github.com/Moris2255/glowline/releases/tag/v' + app.getVersion()); });
ipcMain.on('statistik:zaehle', (_e, x) => statistik.zaehle(x));
// Spracheingabe (hoeren.js, Parakeet auf dem Prozessor) – auch in Glowline Link
ipcMain.handle('hoeren:stand', () => hoeren.stand());
ipcMain.handle('hoeren:holen', (_e, id) => hoeren.holen(id));
ipcMain.handle('hoeren:entfernen', () => hoeren.entfernen());
ipcMain.handle('hoeren:schreiben', (_e, wav) => hoeren.schreiben(wav));
ipcMain.on('hoeren:abbrechen', () => hoeren.abbrechen());
// Filmemacher (nur auf dem PC: braucht die eigene Grafikkarte)
const nurPc = () => { if (LINK_APP) throw new Error('The film maker runs on your PC'); };
ipcMain.handle('film:liste', () => (LINK_APP ? [] : film.liste()));
ipcMain.handle('film:laden', (_e, id) => (LINK_APP ? null : film.lade(String(id))));
ipcMain.handle('film:bedarf', (_e, id) => (LINK_APP ? [] : film.bedarf(id ? String(id) : null)));
ipcMain.handle('film:planen', (_e, o) => { nurPc(); return film.planen(o || {}); });
ipcMain.handle('film:aendern', (_e, id, neu) => { nurPc(); return film.aendern(String(id), neu); });
ipcMain.handle('film:loeschen', (_e, id) => { nurPc(); return film.loeschen(String(id)); });
ipcMain.on('film:machen', (_e, id) => { if (!LINK_APP) film.machen(String(id)); });
ipcMain.on('film:abbrechen', (_e, id) => { if (!LINK_APP) film.abbrechen(String(id)); });
ipcMain.handle('handy:teilen', (_e, datei, titel) => {
  if (typeof datei !== 'string' || !studio.inAusgabe(datei)) throw new Error('Only files from the Studio can be shared');
  return handy.teilen(datei, typeof titel === 'string' ? titel : '');
});
ipcMain.on('handy:stopp', (_e, s) => { if (typeof s === 'string') handy.stopp(s); });
ipcMain.handle('film:nacht', (_e, id) => {
  nurPc();
  const f = film.lade(String(id));
  if (!f) throw new Error('Film not found');
  return nacht.dazu({ film: f.id }, { titel: f.titel });
});
ipcMain.handle('nacht:stand', () => (LINK_APP ? null : nacht.stand()));
ipcMain.handle('nacht:dazu', (_e, a) => { if (LINK_APP) throw new Error('The night queue runs on your PC'); return nacht.dazu(a); });
ipcMain.handle('nacht:weg', (_e, nr) => nacht.weg(String(nr)));
ipcMain.handle('nacht:aufraeumen', () => nacht.aufraeumen());
ipcMain.handle('nacht:zeiten', (_e, s, e) => nacht.zeiten(s, e));
ipcMain.handle('nacht:jetzt', () => nacht.jetztStarten());
ipcMain.handle('nacht:stopp', () => nacht.stoppen());
ipcMain.handle('update:stand', () => update.stand());
ipcMain.handle('update:pruefen', () => update.pruefen().catch((e) => ({ ...update.stand(), fehler: String((e && e.message) || e) })));
ipcMain.handle('update:jetzt', () => update.jetzt());
ipcMain.handle('update:laden', () => update.laden());
ipcMain.on('installer:abbrechen', (_e, id) => { if (id === 'update') return update.abbrechen(); const s = installer.get(id); if (s && s.ac) s.ac.abort(); });
ipcMain.on('installer:oeffnen', (_e, id) => { const s = installer.get(id); if (s && s.fertig) shell.openPath(s.datei); });
ipcMain.on('installer:zeigen', (_e, id) => { const s = installer.get(id); if (s && s.datei) shell.showItemInFolder(fs.existsSync(s.datei) ? s.datei : path.dirname(s.datei)); });
ipcMain.handle('models:load', (_e, id, laden) => modellLaden(id, laden));
ipcMain.on('download:start', (_e, d) => herunterladen(d));
ipcMain.on('download:cancel', (_e, key) => { const ac = downloads.get(key); if (ac) ac.abort(); });
ipcMain.handle('hf:search', (_e, q) => hfSuche(q));
ipcMain.handle('hf:files', (_e, repo) => hfDateien(repo));
ipcMain.handle('studio:status', async () => { if (studio.frisch) await studio.frisch(true); return studio.status(); });
ipcMain.on('studio:einrichten', () => studio.einrichten());
ipcMain.on('studio:modell', (_e, id) => studio.modellHolen(id));
ipcMain.on('studio:abbrechen', (_e, v) => studio.abbrechen(v));
ipcMain.on('studio:auftrag', (_e, a) => studio.auftrag({ ...a, id: 'ui' + String(a.id || Date.now()), vonAgent: false }, vramFrei));
ipcMain.handle('studio:galerie', () => studio.galerie());
ipcMain.handle('studio:waehle', async (_e, art) => {
  const filter = art === 'audio' ? [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }]
    : art === 'bildvideo' ? [{ name: 'Images and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm'] }]
      : [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filter });
  if (r.canceled) return null;
  freigegeben.add(path.resolve(r.filePaths[0]));
  return r.filePaths[0];
});
ipcMain.on('studio:freigeben', (_e, f) => { if (typeof f === 'string' && /\.(png|jpe?g|webp|mp4|webm|wav|mp3|flac|ogg|m4a)$/i.test(f)) freigegeben.add(path.resolve(f)); });
// von Cowork erstellte Dateien: oeffnen (nur ansehbare Typen, Skripte nie ausfuehren) und im Ordner zeigen
const eigeneDatei = (f) => (typeof f === 'string' && (cfg.erstellteDateien || []).includes(path.resolve(f).toLowerCase()) && fs.existsSync(f) ? path.resolve(f) : null);
ipcMain.on('datei:oeffnen', (_e, f) => { const p = eigeneDatei(f); if (p && dateien.ANSEHEN.test(p)) shell.openPath(p); });
ipcMain.on('datei:zeigen', (_e, f) => { const p = eigeneDatei(f); if (p) shell.showItemInFolder(p); });
ipcMain.on('studio:zeigen', (_e, f) => { if (f && studio.inAusgabe(f)) shell.showItemInFolder(f); else if (!f) { fs.mkdirSync(studio.P().ausgabe, { recursive: true }); shell.openPath(studio.P().ausgabe); } });
ipcMain.handle('studio:wegwerfen', async (_e, f) => { if (!studio.inAusgabe(f)) return false; await shell.trashItem(f); return true; });
ipcMain.handle('config:get', () => cfg);
// Cloud-Kette (Models → Accounts): Modell "kette,auto" springt bei Limits von Anbieter zu Anbieter
const kette = new Kette({ cfg: () => cfg, lokale: async () => { const l = await modellListe(false); return [...l.ollama.models.filter((m) => m.loaded), ...l.ollama.models, ...l.lmstudio.models].map((m) => m.id); } });
ipcMain.handle('kette:status', () => kette.zustand());
ipcMain.handle('cli:designs', () => ({ gl: designs.GL, themes: designs.THEMES, modi: designs.MODI, modusFuer: designs.MODUS_FUER }));
ipcMain.handle('einrichtung:system', () => einrichtung.system(true));
ipcMain.handle('einrichtung:plan', (_e, wahl) => einrichtung.plan(wahl));
ipcMain.handle('einrichtung:start', (_e, wahl) => einrichtung.starten(wahl));
ipcMain.handle('einrichtung:stand', () => einrichtung.stand());
ipcMain.on('einrichtung:abbrechen', () => einrichtung.abbrechen());
ipcMain.handle('config:set', (_e, patch) => {
  Object.assign(cfg, mische(cfg, patch)); speichereConfig();
  if (patch && 'steuerung' in patch && steuerung) { if (cfg.steuerung === 'an') steuerung.an(); else steuerung.aus(); }
  if (patch && ('durchsicht' in patch || 'durchsichtArt' in patch)) durchsichtMaterial();
  if (patch && 'lmKontext' in patch) { lmGeprueft.clear(); lmZuGross.clear(); lmUmladen().catch(() => {}); } // neue Kontext-Stufe: geladene LM-Studio-Modelle sofort passend neu laden
  return cfg;
});
// Kontext-Regler (Leiste unten): Stufe setzen und die geladenen LM-Studio-Modelle gleich damit neu laden
ipcMain.handle('lm:kontext', async (_e, wert) => {
  if (!LM_STUFEN.includes(+wert)) return { ok: false };
  cfg.lmKontext = String(+wert); speichereConfig(); lmGeprueft.clear(); lmZuGross.clear();
  return { ok: true, modelle: await lmUmladen() };
});
// Glowline steuern (MCP): Adresse + fertiger Befehl fuer Claude Code (nur wenn eingeschaltet)
let steuerung = null;
ipcMain.handle('steuerung:info', () => (steuerung ? { an: steuerung.laeuft(), url: steuerung.url(), befehl: steuerung.befehl() } : null));
ipcMain.handle('dir:pick', async (_e, start) => {
  const r = await dialog.showOpenDialog(win, { defaultPath: start || cfg.lastDir, properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('clip:read', () => clipboard.readText());
// Rechtsklick in Textfeldern / auf markiertem Text: Cut, Copy, Paste, Select all (Electron zeigt sonst gar kein Menue).
// Das Terminal hat sein eigenes Rechtsklick-Verhalten (kopieren/einfuegen) und verhindert dieses Menue.
function rechtsklickEintraege(p) {
  const e = p.editFlags || {};
  const l = [];
  if (p.isEditable) l.push({ label: 'Cut', role: 'cut', enabled: !!e.canCut });
  if (p.isEditable || p.selectionText) l.push({ label: 'Copy', role: 'copy', enabled: !!e.canCopy });
  if (p.isEditable) l.push({ label: 'Paste', role: 'paste', enabled: !!e.canPaste });
  if (p.isEditable) l.push({ type: 'separator' }, { label: 'Select all', role: 'selectAll', enabled: !!e.canSelectAll });
  return l;
}
function rechtsklickMenue(wc) {
  wc.on('context-menu', (_e, p) => {
    const l = rechtsklickEintraege(p);
    if (!l.length) return;
    wc.letztesRechtsklickMenue = l.filter((x) => x.label).map((x) => x.label + (x.enabled ? '' : ' (off)'));
    if (process.env.GLOWLINE_TEST) return; // im Test nicht wirklich aufklappen
    Menu.buildFromTemplate(l).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
  });
}
ipcMain.on('clip:write', (_e, t) => clipboard.writeText(t));
ipcMain.on('win:title', (_e, t) => { if (win) win.setTitle(t); });

// ---------- Fenster ----------
// Oberflaeche passend zum Bildschirm vergroessern: auf grossen Bildschirmen mit 100 % Skalierung
// wirkt 13-px-Schrift sonst winzig (1920 px breit -> 115 %, Laptop -> 100 %)
function zoomAuto() {
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  return Math.min(1.3, Math.max(1, Math.round((wa.width / 1650) * 20) / 20));
}
const zoomJetzt = () => (typeof cfg.zoom === 'number' ? cfg.zoom : zoomAuto());
function setzeZoom() {
  if (!win || win.isDestroyed()) return;
  const z = zoomJetzt();
  win.webContents.setZoomFactor(z);
  if (win.windowsKnoepfe) try { win.setTitleBarOverlay({ color: '#0e0e0e', symbolColor: '#cfccc7', height: Math.round(32 * z) }); } catch {}
}
// Einstellung "Window buttons" = Windows: echte Windows-Knoepfe oben rechts (gilt ab dem naechsten Start – Electron kann das nur beim Erstellen)
const windowsKnoepfe = () => !process.env.GLOWLINE_TEST && cfg && cfg.ampelSeite === 'windows';
// Einstellung "Window transparency": "Clear" (Desktop scharf sichtbar) braucht ein beim Erstellen durchsichtiges Fenster
// (gilt ab dem naechsten Start), "Blurred" ist das Acryl von Windows und laesst sich jederzeit umschalten
const durchsichtAn = () => !!cfg && +cfg.durchsicht > 0;
const durchsichtKlar = () => (process.env.GLOWLINE_TEST ? !!process.env.GLOWLINE_TEST_DURCHSICHT : durchsichtAn() && cfg.durchsichtArt !== 'blur');
function durchsichtMaterial() {
  if (!win || win.isDestroyed()) return;
  const blur = durchsichtAn() && cfg.durchsichtArt === 'blur';
  try { win.setBackgroundMaterial(blur ? 'acrylic' : 'none'); } catch {}
  try { win.setBackgroundColor(blur || win.durchsichtKlar ? '#00000000' : '#0e0e0e'); } catch {}
}

// ---------- Fenster: Startart, Schliessen, Infobereich ----------
let wirklichBeenden = false, tray = null;
function startFenster() {
  // gerade nach einem Update neu gestartet: so wieder aufgehen, wie das Fenster vorher war
  const nu = cfg.nachUpdate;
  if (nu) {
    delete cfg.nachUpdate; speichereConfig();
    if (Date.now() - (nu.zeit || 0) < 10 * 60 * 1000 && ['vollbild', 'gross', 'normal', 'minimiert', 'tray'].includes(nu.art)) { startFenster.grenzen = nu.grenzen; return nu.art; }
  }
  if (['vollbild', 'gross', 'normal', 'minimiert'].includes(cfg.startFenster)) return cfg.startFenster;
  return cfg.startVollbild === false ? 'gross' : 'vollbild';
}
// vor dem Neustart fuers Update: Fensterzustand merken (startFenster nimmt ihn beim naechsten Start)
function merkeFensterFuerUpdate() {
  const da = win && !win.isDestroyed();
  const art = !da || !win.isVisible() ? 'tray' : win.isMinimized() ? 'minimiert' : win.isFullScreen() ? 'vollbild' : win.isMaximized() ? 'gross' : 'normal';
  cfg.nachUpdate = { zeit: Date.now(), art, grenzen: da ? win.getNormalBounds() : null };
  speichereConfig();
}
function normalGroesse() {
  const wa = screen.getPrimaryDisplay().workArea;
  const b = Math.round(wa.width * 0.72), h = Math.round(wa.height * 0.78);
  return { x: wa.x + Math.round((wa.width - b) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: b, height: h };
}
// Fenster so aufmachen, wie es eingestellt ist (maximiert, Vollbild, Fenster …)
function oeffneWieEingestellt(art, grenzen) {
  win.gezeigt = true;
  if (art === 'normal') { if (win.isMaximized()) win.unmaximize(); win.setBounds(grenzen || normalGroesse()); win.show(); }
  else if (art === 'gross') { win.maximize(); win.show(); }
  else if (art === 'minimiert') win.minimize();
  else { win.show(); win.setFullScreen(true); }
}
function zeigeFenster() {
  if (!win || win.isDestroyed()) return;
  // im Infobereich gestartet (Autostart oder von Glowline Code): beim ersten Oeffnen wie eingestellt, nicht in der Rohgroesse mit Rand
  if (!win.gezeigt) { const art = startFenster(); oeffneWieEingestellt(art === 'tray' || art === 'minimiert' ? 'gross' : art, startFenster.grenzen); win.focus(); return; }
  if (!win.isVisible()) win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}
function trayAnlegen() {
  if (tray) return;
  tray = new Tray(path.join(__dirname, 'build', 'icon.ico'));
  tray.setToolTip(LINK_APP ? 'Glowline Link' : 'Glowline');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open ' + (LINK_APP ? 'Glowline Link' : 'Glowline'), click: zeigeFenster },
    { type: 'separator' },
    { label: 'Quit', click: () => { wirklichBeenden = true; app.quit(); } },
  ]));
  tray.on('click', zeigeFenster);
}
function inDenTray() {
  trayAnlegen();
  if (win.isFullScreen()) { win.once('leave-full-screen', () => win.hide()); win.setFullScreen(false); } else win.hide();
  if (!cfg.trayHinweis) {
    cfg.trayHinweis = true;
    speichereConfig();
    try { tray.displayBalloon({ title: 'Glowline keeps running', content: 'Click the icon to open it again. Right-click → Quit to close it for real.' }); } catch {}
  }
}

// Ampel oben links (rot = Schliessen wie das alte X, gilt also auch "Beim Schliessen", gelb = Minimieren, gruen = Maximieren/zurueck)
ipcMain.on('fenster', (e, a) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed()) return;
  if (a === 'zu') w.close();
  else if (a === 'min') w.minimize();
  else if (a === 'max') { if (w.isFullScreen()) vollbildUmschalten(w); else if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
  else if (a === 'voll') vollbildUmschalten(w);
});

// Vollbild an/aus (F11, gruener Knopf 3 s halten). Ein maximiertes Fenster ohne Rahmen geht unter Windows
// nicht immer direkt in den Vollbildmodus: erst zurueck auf normal, danach wieder maximieren.
function vollbildUmschalten(w) {
  if (!w || w.isDestroyed()) return;
  if (w.isFullScreen()) {
    const gross = w.warGross;
    w.warGross = false;
    if (gross) w.once('leave-full-screen', () => { if (!w.isDestroyed()) w.maximize(); });
    w.setFullScreen(false);
    return;
  }
  w.warGross = w.isMaximized();
  if (w.warGross) w.unmaximize();
  w.setFullScreen(true);
}

function fenster() {
  // Startet fast bildschirmfuellend: nur ein schmaler Rand rundherum, damit die runden Ecken sichtbar bleiben
  const RAND = 10;
  const wa = screen.getPrimaryDisplay().workArea;
  const test = !!process.env.GLOWLINE_TEST;
  win = new BrowserWindow({
    x: test ? 0 : wa.x + RAND, y: test ? 0 : wa.y + RAND,
    width: test ? +(process.env.GLOWLINE_TEST_B || 1900) : wa.width - 2 * RAND, height: test ? +(process.env.GLOWLINE_TEST_H || 1012) : wa.height - 2 * RAND,
    minWidth: 640, minHeight: 360,
    show: false,
    ...(durchsichtKlar() ? { transparent: true, backgroundColor: '#00000000' } : { backgroundColor: '#0e0e0e' }),
    title: LINK_APP ? 'Glowline Link' : 'Glowline',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    roundedCorners: true,
    titleBarStyle: 'hidden', // eigene Fensterknoepfe im Mac-Stil (renderer: #ampel) – oder die von Windows (Einstellung)
    ...(windowsKnoepfe() ? { titleBarOverlay: { color: '#0e0e0e', symbolColor: '#cfccc7', height: 32 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
      webviewTag: true, // nur fuer die eingebettete ARTEX-Oberflaeche (localhost)
      offscreen: !!process.env.GLOWLINE_TEST,
    },
  });
  Menu.setApplicationMenu(null);
  // Eingebettete ARTEX-Oberflaeche: ohne preload/Node und nur auf localhost:8787 – alles andere oeffnet der Browser
  const nurLokal = (u) => /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}(\/|$|\?)/.test(String(u)) || /^data:text\/html,/.test(String(u));
  win.webContents.on('will-attach-webview', (e, wp, params) => {
    delete wp.preload; wp.nodeIntegration = false; wp.contextIsolation = true; wp.sandbox = true;
    if (!nurLokal(params.src)) e.preventDefault();
  });
  win.webContents.on('did-attach-webview', (_e, gast) => {
    rechtsklickMenue(gast);
    gast.on('will-navigate', (e, u) => { if (!nurLokal(u)) { e.preventDefault(); if (/^https?:\/\//.test(u)) shell.openExternal(u); } });
    gast.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  });
  rechtsklickMenue(win.webContents);
  // Fenster bleibt immer Glowline: eine daneben fallen gelassene Datei oder ein Link ersetzt sonst die ganze App
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Bubble: weg, sobald man in Glowline ist – wieder da, wenn man woanders hingeht
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'hide', 'show']) win.on(ev, () => blase.aendern());
  win.on('focus', () => { try { win.flashFrame(false); } catch {} });
  // Ampel oben links: grau, wenn das Fenster keinen Fokus hat; gruener Knopf weiss, ob maximiert
  win.windowsKnoepfe = windowsKnoepfe();
  win.durchsichtKlar = durchsichtKlar();
  durchsichtMaterial();
  const zustand = () => { if (!win.isDestroyed()) win.webContents.send('fenster:zustand', { fokus: win.isFocused(), gross: win.isMaximized(), windows: win.windowsKnoepfe, klar: win.durchsichtKlar }); };
  for (const ev of ['focus', 'blur', 'maximize', 'unmaximize', 'restore']) win.on(ev, zustand);
  win.webContents.on('did-finish-load', zustand);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Testmodus: Fenster ausserhalb des Bildschirms, ohne Fokus und ohne Taskleiste
  if (process.env.GLOWLINE_TEST) { win.gezeigt = true; win.webContents.on('paint', (_e, _d, bild) => { win.letztesBild = bild; }); }
  else win.once('ready-to-show', () => {
    // mit Windows gestartet: unsichtbar im Infobereich (Link-Teilen laeuft trotzdem)
    if (process.argv.includes('--tray')) { trayAnlegen(); return; }
    const art = startFenster(), grenzen = startFenster.grenzen;
    if (grenzen) win.setBounds(grenzen); // nach einem Update: wieder an derselben Stelle
    if (art === 'tray') { trayAnlegen(); return; }
    oeffneWieEingestellt(art, grenzen);
  });
  // X oben rechts: je nach Einstellung beenden, minimieren oder im Infobereich weiterlaufen
  win.on('close', (e) => {
    if (wirklichBeenden || (test && !process.env.GLOWLINE_TEST_FENSTER)) return;
    if (cfg.beimSchliessen === 'minimieren') { e.preventDefault(); win.minimize(); }
    else if (cfg.beimSchliessen === 'tray') { e.preventDefault(); inDenTray(); }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), test ? { query: { test: '1' } } : undefined);
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F12') win.webContents.toggleDevTools();
    // F11 = Vollbild wie im Windows Terminal (Titelzeile verschwindet, nur Terminal + Leiste)
    if (i.key === 'F11') { e.preventDefault(); if (!i.isAutoRepeat) vollbildUmschalten(win); }
    // Strg + / Strg - / Strg 0: Oberflaeche groesser, kleiner, automatisch
    if (i.control && !i.alt && ['+', '=', '-', '0'].includes(i.key)) {
      e.preventDefault();
      const z = i.key === '0' ? null : Math.round(Math.min(1.6, Math.max(0.8, zoomJetzt() + (i.key === '-' ? -0.05 : 0.05))) * 100) / 100;
      cfg.zoom = z;
      speichereConfig();
      setzeZoom();
      sende('zoom', Math.round(zoomJetzt() * 100));
    }
  });
  win.webContents.on('did-finish-load', setzeZoom);
  win.on('moved', () => { if (!cfg.zoom) setzeZoom(); });
  // Schliessen aus Versehen: nachfragen, solange im Studio etwas laeuft
  win.on('close', (e) => {
    if (process.env.GLOWLINE_TEST || (!wirklichBeenden && ['minimieren', 'tray'].includes(cfg.beimSchliessen))) return; // laeuft ja weiter
    const b = studio.beschaeftigt();
    const ein = einrichtung.laeuft();
    const inst = [...installer.values()].some((x) => x.ac);
    if (!b.auftraege && !b.laden && !ein && !inst) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true,
      message: b.auftraege ? 'Studio is still generating' : ein ? 'The setup is still installing' : b.laden ? 'A Studio download is still running' : 'An installer is still downloading',
      detail: b.auftraege ? 'Closing Glowline cancels the running job.' : ein ? 'You can open the setup again later (Models → Express setup), finished parts are kept.' : 'You can resume the download later, it continues where it stopped.',
    });
    if (r === 0) { e.preventDefault(); wirklichBeenden = false; }
  });
  win.on('enter-full-screen', () => sende('vollbild', true));
  win.on('leave-full-screen', () => sende('vollbild', false));
}

// Test: Studio-Auftraege aus dem Chat nur vorspielen (ohne Grafikkarte); Ergebnis = vorhandene Datei aus der Galerie
function chatStudioAttrappe() {
  const ende = { bild: /\.png$/i, upscale: /\.png$/i, video: /\.mp4$/i, stimme: /\.wav$/i };
  return {
    ...studio,
    status: () => {
      const s = studio.status();
      for (const m of Object.values(s.modelle)) m.da = !(process.env.GLOWLINE_TEST_ATTRAPPE === 'ohnevideo' && m.art === 'video');
      return { ...s, eingerichtet: true };
    },
    auftrag: async (a) => {
      const art = studio.KATALOG[a.modell].art;
      const kopf = { vorgang: 'auftrag:' + a.id, art, modell: a.modell, prompt: a.prompt || '', vonChat: true, vonFilm: !!a.vonFilm };
      console.log('ATTRAPPE', JSON.stringify({ ...a, prompt: String(a.prompt || '').slice(0, 140) }));
      for (const p of [0, 40, 80]) {
        sende('studio', { ...kopf, prozent: p, text: 'Generating' });
        await new Promise((ok) => setTimeout(ok, 500));
      }
      const g = studio.galerie().map((x) => x.datei);
      const f = g.find((x) => ende[art].test(x)) || g[0]; // kein Beispiel dieser Art: irgendeine Datei
      const r = f ? { dateien: [f] } : { fehler: 'no sample file' };
      sende('studio', { ...kopf, fertig: true, ...r });
      return r;
    },
  };
}

// Unsichtbarer Selbsttest: GLOWLINE_TEST=<Ordner fuer Bilder>, Fenster bleibt verborgen
async function testLauf(ordner) {
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (c) => win.webContents.executeJavaScript(c);
  const bild = async (name) => { win.webContents.invalidate(); await warte(300); if (win.letztesBild) fs.writeFileSync(path.join(ordner, name + '.png'), win.letztesBild.toPNG()); };
  // warten, bis die Oberflaeche wirklich geladen ist (gebaute .exe startet beim ersten Mal langsamer)
  for (let i = 0; i < 60 && !(await js('!!window.glowlineBereit').catch(() => false)); i++) await warte(500);
  await warte(1000);
  await bild('1-start');
  if (process.env.GLOWLINE_TEST_NUR === 'studio') {
    // GLOWLINE_TEST_STUDIO=bild,upscale,video,stimme: welche Auftraege wirklich laufen sollen
    const was = String(process.env.GLOWLINE_TEST_STUDIO || '').split(',').filter(Boolean);
    // GLOWLINE_TEST_DESIGN=classic: alle Gruppen im alten Design pruefen (Standard: Modern)
    if (process.env.GLOWLINE_TEST_DESIGN) await js(`cfg.design = ${JSON.stringify(process.env.GLOWLINE_TEST_DESIGN)}; designAnwenden(cfg.design); 1`).catch(() => {});
    // GLOWLINE_TEST_GROESSE=1280x720: kleineres Fenster (z. B. Laptop) pruefen
    if (process.env.GLOWLINE_TEST_GROESSE) { const [b, h] = process.env.GLOWLINE_TEST_GROESSE.split('x').map(Number); win.setContentSize(b, h); await warte(800); }
    const warteAuftrag = async (max) => {
      for (let i = 0; i < max * 2; i++) {
        const l = await js(`(() => { const l = laufenderAuftrag(); return l ? JSON.stringify({ f: !!l.fertig, t: l.text, p: l.prozent, e: l.fehler || null, d: l.dateien || null, z: l.dauer || null }) : 'null'; })()`);
        const o = JSON.parse(l);
        if (o && o.f) return o;
        if (i % 20 === 0) console.log('  ...', l);
        await warte(500);
      }
      return 'TIMEOUT';
    };
    for (const b of ['bild', 'video', 'upscale', 'stimme']) {
      await js(`zeigeStudio('${b}')`);
      await warte(1500);
      await bild('s-' + b);
      console.log('BEREICH', b, await js(`[...document.querySelectorAll('.s-modell')].map((m) => m.querySelector('b').textContent + ' [' + (m.querySelector('.s-m-status, .m-knopf') || {}).textContent + ']').join(' | ') + ' | Knopf: ' + (document.querySelector('#studio-los') ? document.querySelector('#studio-los').title || 'bereit' : document.querySelector('.s-einrichten b') && 'EINRICHTEN')`));
    }
    console.log('MENUE', await js(`(document.querySelector('#tool-chip').click(), [...document.querySelectorAll('#tools [data-studio] b')].map((x) => x.textContent).join(' | '))`));
    await warte(600);
    await bild('s-menue');
    await js(`schliesseMenues()`);
    if (process.env.GLOWLINE_TEST_MODELL) {
      await js(`zeigeStudio('bild'); setzeChatModell(${JSON.stringify(process.env.GLOWLINE_TEST_MODELL)}); sz.felder.bild.prompt = 'ein Leuchtturm im Sturm bei Nacht'; zeichneStudio(); document.querySelector('.s-verbessern').click()`);
      for (let i = 0; i < 120 && (await js('!!sz.verbessern')); i++) await warte(500);
      console.log('VERBESSERT', (await js('sz.felder.bild.prompt')).slice(0, 300));
      await bild('s-verbessert');
    }
    if (was.includes('bild')) {
      const t0 = Date.now();
      await js(`zeigeStudio('bild'); sz.felder.bild.prompt = sz.felder.bild.prompt.length > 40 ? sz.felder.bild.prompt : 'A lighthouse on a cliff in a storm at night, huge waves, dramatic light beam, cinematic photo'; sz.felder.bild.format = 1; zeichneStudio(); starte()`);
      await warte(3000);
      await bild('s-bild-laeuft');
      const r = await warteAuftrag(600);
      console.log('BILD', JSON.stringify(r), Math.round((Date.now() - t0) / 1000) + 's');
      await warte(1500);
      await bild('s-bild-fertig');
      // gleich nochmal: Motor ist jetzt warm
      const t1 = Date.now();
      await js(`starte()`);
      console.log('BILD2', JSON.stringify(await warteAuftrag(300)), Math.round((Date.now() - t1) / 1000) + 's');
    }
    if (was.includes('upscale')) {
      await js(`(() => { const g = sz.galerie.find((x) => x.datei.includes(String.fromCharCode(92) + 'bild' + String.fromCharCode(92))); sz.felder.upscale.bild = g ? g.datei : null; })(); zeigeStudio('upscale')`);
      await warte(1000);
      await js(`starte()`);
      console.log('UPSCALE', JSON.stringify(await warteAuftrag(300)));
      await warte(1500);
      await bild('s-upscale-fertig');
    }
    if (was.includes('video')) {
      const t0 = Date.now();
      await js(`zeigeStudio('video'); sz.felder.video.prompt = 'A red fox runs through deep snow at sunset, slow tracking shot, golden light, cinematic'; sz.felder.video.format = 3; sz.felder.video.sekunden = 2; zeichneStudio(); starte()`);
      await warte(5000);
      await bild('s-video-laeuft');
      console.log('VIDEO', JSON.stringify(await warteAuftrag(1800)), Math.round((Date.now() - t0) / 1000) + 's');
      await warte(2500);
      await bild('s-video-fertig');
    }
    if (was.includes('stimme')) {
      await js(`zeigeStudio('stimme'); sz.felder.stimme.prompt = 'Hallo! Das ist ein kurzer Test der neuen Stimme in Glowline.'; zeichneStudio(); starte()`);
      console.log('STIMME', JSON.stringify(await warteAuftrag(1200)));
      await warte(1500);
      await bild('s-stimme-fertig');
    }
    if (was.includes('menue')) {
      // Menue aus dem Terminal heraus: Gruppen zu; dann Workspace aufklappen
      await js(`zeigeTerminal(); document.querySelector('#tool-chip').click()`);
      await warte(600);
      await bild('m-zu');
      await js(`document.querySelectorAll('#tools [data-modus]').length`);
      await warte(400);
      await bild('m-workspace');
      console.log('MENUE2', await js(`[...document.querySelectorAll('#tools > button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.querySelector('b').textContent).join(' | ')`));
      await js(`schliesseMenues()`);
      // gespielter laufender Auftrag: Verbessern-Knopf gesperrt, danach wieder frei
      console.log('VERBESSERN', await js(`(() => { zeigeStudio('bild'); sz.auftraege.set('auftrag:test', { vorgang: 'auftrag:test', fertig: false }); zeichneStudio(); const a = document.querySelector('.s-verbessern').disabled; sz.auftraege.get('auftrag:test').fertig = true; zeichneStudio(); return 'laeuft=' + a + ' danach=' + document.querySelector('.s-verbessern').disabled; })()`));
    }
    if (was.includes('format')) {
      // Klick neben die Format-Knoepfe darf das Format nicht aendern
      await js(`zeigeStudio('bild')`);
      await warte(1200);
      console.log('FORMAT', await js(`(() => { sz.felder.bild.format = 1; zeichneStudio(); const box = document.querySelector('.s-formate'); const r = box.getBoundingClientRect(); const ziel = document.elementFromPoint(r.right + 30, r.top + r.height / 2); ziel.click(); box.parentElement.click(); const z = [...document.querySelectorAll('.s-feld')].map((x) => x.tagName.toLowerCase() + ':' + x.firstChild.textContent).join(' '); return 'format=' + sz.felder.bild.format + ' | ' + z; })()`));
    }
    if (was.includes('mitte')) {
      // viele Bilder in der Galerie: die rechte Seite darf nicht breiter als das Fenster werden, das Bild bleibt mittig
      await js(`zeigeStudio('bild')`); await warte(1200);
      await js(`sz.auswahl = { datei: sz.galerie.find((g) => /\.png$/.test(g.datei)).datei }; zeichneStudio()`); await warte(1000); await bild('s-mitte');
      console.log('STUDIO MITTE', await js(`(() => { const r = document.querySelector('#studio-rechts').getBoundingClientRect(), b = document.querySelector('.s-buehne').getBoundingClientRect(), i = document.querySelector('.s-buehne > img').getBoundingClientRect(), g = document.querySelector('.s-galerie'); return (r.right <= innerWidth && Math.abs((i.left + i.right) / 2 - (b.left + b.right) / 2) < 3 ? 'ok' : 'FEHLT') + ' rechts=' + Math.round(r.right) + '/' + innerWidth + ' galerie=' + g.children.length + ' scrollt=' + (g.scrollWidth > g.clientWidth); })()`));
    }
    if (was.includes('gehirn')) {
      // Obsidian-Vault: Cowork-Kontext, MCP-Werkzeuge ohne Nachfrage, Sicherung, nichts ausserhalb des Vaults
      const vault = path.join(process.env.GLOWLINE_TEST, 'Glowline Brain');
      fs.rmSync(vault, { recursive: true, force: true });
      fs.mkdirSync(path.join(vault, 'Wissen'), { recursive: true });
      fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
      fs.writeFileSync(path.join(vault, 'Wissen', 'Python unter Windows.md'), '# Python unter Windows\n\nFuer Benachrichtigungen unter Windows nimm winotify statt win10toast.\n\nSiehe [[Lernen]].');
      fs.writeFileSync(path.join(vault, 'Lernen.md'), '# Lernen\n\nKarteikarten und Pausen helfen beim Lernen fuer Pruefungen.');
      fs.writeFileSync(path.join(vault, 'Index.md'), 'Start: [[Lernen]] und [[Python unter Windows]]');
      cfg.obsidian = 'auto'; // alter Wert = an
      console.log('GEHIRN EIGENES', gehirn.aktiv() && gehirn.aktiv().pfad === vault && Object.values(JSON.parse(fs.readFileSync(path.join(process.env.GLOWLINE_TEST, 'obsidian.json'), 'utf8')).vaults).some((v) => v.path === vault)
        && /vault=Glowline%20Brain/.test(gehirn.oeffnenUrl('')) ? 'ok' : 'FEHLT ' + JSON.stringify(gehirn.aktiv()));
      const k = gehirn.kontext('Wie mache ich Windows Benachrichtigungen in Python?');
      const leer = gehirn.kontext('Was ist die Hauptstadt von Frankreich?');
      console.log('GEHIRN KONTEXT', k && k.notizen[0].titel === 'Python unter Windows' && /winotify/.test(k.text) && !leer ? 'ok' : 'FEHLT ' + JSON.stringify(k && k.notizen) + ' leer=' + !!leer);
      const mcp = async (m) => (await (await fetch(agenten.urlObsidian(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...m }) })).json()).result;
      const ruf = async (name, args) => { const r = await mcp({ method: 'tools/call', params: { name, arguments: args } }); return (r.isError ? 'FEHLER ' : '') + r.content[0].text; };
      const init = await mcp({ method: 'initialize', params: {} });
      const tools = (await mcp({ method: 'tools/list' })).tools.map((t) => t.name);
      const such = await ruf('search_notes', { query: 'winotify Benachrichtigung' });
      const neu = await ruf('write_note', { path: 'Ideen/Neue Idee', content: '# Neue Idee\n\nTest' });
      const edit = await ruf('edit_note', { path: 'Lernen.md', old_text: 'Karteikarten', new_text: 'Lernkarten' });
      const zug = await ruf('move_note', { from: 'Lernen.md', to: 'Wissen/Lernen gut.md' });
      const links = fs.readFileSync(path.join(vault, 'Index.md'), 'utf8');
      const weg = await ruf('delete_note', { path: 'Ideen/Neue Idee.md' });
      const raus = await ruf('write_note', { path: '../boese.md', content: 'x' });
      const versteckt = await ruf('read_note', { path: '.obsidian/app.json' });
      const sicherung = fs.existsSync(path.join(app.getPath('userData'), 'gehirn-sicherung', 'Glowline Brain', new Date().toISOString().slice(0, 10), 'Lernen.md'));
      console.log('GEHIRN MCP', init.serverInfo.name === 'glowline-obsidian' && tools.length === 9 && /Python unter Windows/.test(such) && /^Created Ideen\/Neue Idee\.md/.test(neu) && /^Changed/.test(edit)
        && /updated links in 2 notes/.test(zug) && /\[\[Lernen gut\]\]/.test(links) && /trash/.test(weg) && fs.existsSync(path.join(vault, '.trash', 'Neue Idee.md'))
        && /^FEHLER .*outside/.test(raus) && /^FEHLER .*Hidden/.test(versteckt) && !fs.existsSync(path.join(process.env.GLOWLINE_TEST, 'boese.md')) && sicherung
        ? 'ok' : 'FEHLT ' + JSON.stringify({ tools: tools.length, such: such.slice(0, 60), neu, edit, zug, links, weg, raus, versteckt, sicherung }));
      // Agenten bekommen den Vault – Claude Code ohne Nachfrage
      const st = studio.status;
      studio.status = () => ({ ...st(), eingerichtet: false });
      const b = await baueBefehl('claude', 'ollama/test:1b', 'gehirntest');
      const cmcp = JSON.parse(fs.readFileSync(tabDatei('gehirntest', 'claude-mcp.json'), 'utf8'));
      const cx = await baueBefehl('codex', 'ollama/test:1b', 'gehirntest');
      const qw = await baueBefehl('qwen', 'ollama/test:1b', 'gehirntest');
      const qmcp = JSON.parse(fs.readFileSync(tabDatei('gehirntest', 'qwen-mcp.json'), 'utf8'));
      studio.status = st;
      const z = (x) => x.args[x.args.length - 1];
      console.log('GEHIRN AGENTEN', /--allowedTools=mcp__glowline-obsidian/.test(z(b)) && cmcp.mcpServers['glowline-obsidian'] && !cmcp.mcpServers['glowline-studio']
        && /glowline_obsidian\.default_tools_approval_mode=''approve''/.test(z(cx)) && qmcp.mcpServers['glowline-obsidian'].trust === true ? 'ok' : 'FEHLT ' + z(b) + ' | ' + z(cx));
      // Fenster: Chips unter der Antwort + "Save to Obsidian"
      await js(`gehirnPruefen()`); await warte(500);
      await js(`zeigeWorkspace('auto'); { const v = chat.verlaeufe[chat.modus] || (chat.verlaeufe[chat.modus] = []); v.length = 0; v.push({ role: 'user', content: 'Python Benachrichtigung?' }, { role: 'assistant', content: '# Benachrichtigungen\\n\\nNimm winotify.', modell: 'test', frage: 'Python Benachrichtigung?', notizen: [{ rel: 'Wissen/Python unter Windows.md', titel: 'Python unter Windows' }] }); } zeichneChat()`);
      await warte(800); await bild('gehirn-chat');
      const chips = await js(`[...document.querySelectorAll('.n-notizen button')].map((b) => b.textContent).join(',')`);
      await js(`[...document.querySelectorAll('.n-fuss button')].find((b) => b.textContent === 'Save to Obsidian').click()`);
      await warte(800);
      const gesp = fs.existsSync(path.join(vault, 'Saved answers', 'Benachrichtigungen.md')) && /source: Glowline/.test(fs.readFileSync(path.join(vault, 'Saved answers', 'Benachrichtigungen.md'), 'utf8'));
      console.log('GEHIRN FENSTER', chips === 'Python unter Windows' && gesp && (await js(`[...document.querySelectorAll('.n-fuss button')].some((b) => b.textContent === '✓ In Obsidian')`)) ? 'ok' : 'FEHLT chips=' + chips + ' gespeichert=' + gesp);
      // Obsidian-Knopf in der Leiste gibt es nicht mehr (An/Aus unter ⚙ Settings)
      console.log('GEHIRN SCHALTER', (await js(`!document.querySelector('#obsidian-chip')`)) ? 'ok' : 'FEHLT Knopf noch da');
      cfg.obsidian = 'aus';
      const aus = await baueBefehl('claude', 'ollama/test:1b', 'gehirntest');
      console.log('GEHIRN AUS', !/glowline-obsidian/.test(z(aus)) && !gehirn.kontext('Wie mache ich Windows Benachrichtigungen in Python?') ? 'ok' : 'FEHLT');
    }
    if (was.includes('gedaechtnis')) {
      // Arbeitsgedaechtnis: MCP pro Aufgabe, ohne Nachfrage, Knopf in der Leiste, weg bei neuem Ordner
      const id = 'a1b2c3d4e5f6a7b8c9d0';
      const post = async (u, m) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...m }) }); return r.status === 200 ? (await r.json()).result : r.status; };
      const u = agenten.urlGedaechtnis(id);
      const ruf = async (name, args) => { const r = await post(u, { method: 'tools/call', params: { name, arguments: args } }); return (r.isError ? 'FEHLER ' : '') + r.content[0].text; };
      const init = await post(u, { method: 'initialize', params: {} });
      const tools = (await post(u, { method: 'tools/list' })).tools.map((t) => t.name).join(',');
      const leer = await ruf('read_memory', {});
      await ruf('write_memory', { content: '# Ziel\n- Login bauen\n- [ ] Tests' });
      await ruf('append_memory', { text: '- Entscheidung: JWT' });
      const ed = await ruf('edit_memory', { old_text: '- [ ] Tests', new_text: '- [x] Tests' });
      const voll = await ruf('read_memory', {});
      const zuLang = await ruf('write_memory', { content: 'x'.repeat(gedaechtnis.MAX + 1) });
      const fremd = await post(agenten.urlGedaechtnis('../boese'), { method: 'tools/list' });
      console.log('GEDAECHTNIS MCP', init.serverInfo.name === 'glowline-memory' && /read_memory first/.test(init.instructions) && tools === 'read_memory,write_memory,append_memory,edit_memory,archive_save,archive_search,archive_read'
        && /empty/.test(leer) && /^Changed/.test(ed) && voll.startsWith('# Ziel\n- Login bauen\n- [x] Tests\n- Entscheidung: JWT\n\n---\nArchive: 0 entries') && /^FEHLER .*too long/.test(zuLang) && fremd === 404 ? 'ok' : 'FEHLT ' + JSON.stringify({ tools, leer, ed, voll, zuLang: zuLang.slice(0, 40), fremd }));
      // Archiv ("virtueller Kontext"): speichern, suchen, lesen, voll ist voll, Groesse einstellbar
      {
        const s1 = await ruf('archive_save', { title: 'Auth-Analyse', text: 'Der Login nutzt JWT mit 15 Minuten Ablauf.\n\nRefresh-Token liegt als httpOnly-Cookie.' });
        await ruf('archive_save', { title: 'Fehlerlog', text: 'TypeError: cannot read property token of undefined in auth.js:42' });
        const such = await ruf('archive_search', { query: 'Wie lange gilt das JWT?' });
        const lies = await ruf('archive_read', { number: 2 });
        const stand = await ruf('read_memory', {});
        cfg.arbeitsgedaechtnis = 'notiz';
        const nurNotiz = (await post(u, { method: 'tools/list' })).tools.length;
        const aus = await ruf('archive_save', { title: 'x', text: 'y' });
        cfg.arbeitsgedaechtnis = '256k';
        const gross = 'Wort '.repeat(47000); // knapp 60k Tokens pro Eintrag
        let voll = '';
        for (let i = 0; i < 6 && !voll; i++) { const r = await ruf('archive_save', { title: 'Teil ' + i, text: gross }); if (/^FEHLER/.test(r)) voll = r; }
        const init2 = await post(u, { method: 'initialize', params: {} });
        cfg.arbeitsgedaechtnis = '1m';
        const init3 = await post(u, { method: 'initialize', params: {} });
        cfg.arbeitsgedaechtnis = '256k';
        console.log('GEDAECHTNIS ARCHIV', /^Saved as entry #1/.test(s1) && /^## #1 Auth-Analyse/.test(such) && /auth\.js:42/.test(lies) && /Archive: 2 entries/.test(stand)
          && nurNotiz === 4 && /^FEHLER .*archive is off/.test(aus) && /^FEHLER .*Archive full/.test(voll) && /archive of 256k tokens/.test(init2.instructions) && /archive of 1M tokens/.test(init3.instructions)
          ? 'ok' : 'FEHLT ' + JSON.stringify({ s1: /^Saved as entry #1/.test(s1), such: /^## #1 Auth-Analyse/.test(such), lies: /auth\.js:42/.test(lies), stand: /Archive: 2 entries/.test(stand), nurNotiz, aus: /^FEHLER .*archive is off/.test(aus), voll: /^FEHLER .*Archive full/.test(voll), i2: /archive of 256k tokens/.test(init2.instructions), i3: /archive of 1M tokens/.test(init3.instructions), voll2: voll.slice(0, 120) }));
      }
      // Agenten bekommen es ohne Nachfrage
      const st = studio.status, ob = cfg.obsidian;
      studio.status = () => ({ ...st(), eingerichtet: false }); cfg.obsidian = 'aus';
      const z = (x) => x.args[x.args.length - 1];
      const b = await baueBefehl('claude', 'ollama/test:1b', 'gedtest', id);
      const cmcp = JSON.parse(fs.readFileSync(tabDatei('gedtest', 'claude-mcp.json'), 'utf8'));
      const cx = await baueBefehl('codex', 'ollama/test:1b', 'gedtest', id);
      await baueBefehl('qwen', 'ollama/test:1b', 'gedtest', id);
      const qmcp = JSON.parse(fs.readFileSync(tabDatei('gedtest', 'qwen-mcp.json'), 'utf8'));
      cfg.arbeitsgedaechtnis = 'aus';
      const ohne = await baueBefehl('claude', 'ollama/test:1b', 'gedtest', id);
      cfg.arbeitsgedaechtnis = '256k'; studio.status = st; cfg.obsidian = ob;
      console.log('GEDAECHTNIS AGENTEN', /--allowedTools=mcp__glowline-memory/.test(z(b)) && /--append-system-prompt-file/.test(z(b)) && /read_memory/.test(fs.readFileSync(tabDatei('gedtest', 'claude-anhang.md'), 'utf8')) && cmcp.mcpServers['glowline-memory'].url.endsWith('/gedaechtnis/' + id)
        && /glowline_memory\.default_tools_approval_mode=''approve''/.test(z(cx)) && qmcp.mcpServers['glowline-memory'].trust === true && !/--allowedTools|--mcp-config|--append-system-prompt/.test(z(ohne)) ? 'ok' : 'FEHLT ' + z(b) + ' | ' + z(ohne));
      // Kein Memory-Knopf mehr in der Leiste: Stand + "Forget" + Groesse stehen in ⚙ Settings → Agents & tools → Working memory
      await js(`zeigeTerminal && zeigeTerminal(); aufgabe = '${id}'; 1`).catch(() => js(`aufgabe = '${id}'; 1`));
      await js(`document.body.dataset.ansicht = 'terminal'; 1`);
      await ruf('append_memory', { text: '- naechster Schritt: Logout' }); await warte(400);
      const keinKnopf = await js(`!document.querySelector('#gedaechtnis-chip, #gedaechtnis')`);
      await js(`oeffneEinstellungen('agenten')`); await warte(900);
      const zeileText = () => js(`(document.querySelector('#einst .einst-gedaechtnis') || {}).innerText || ''`);
      const z1 = await zeileText();
      const notizTitel = await js(`/Logout/.test(document.querySelector('#einst .einst-gedaechtnis small').title)`);
      await bild('gedaechtnis-settings');
      await js(`[...document.querySelectorAll('#einst .einst-gedaechtnis .anp-knopf')].find((b) => b.textContent === 'Forget').click()`); await warte(700);
      const weg = !gedaechtnis.lese(id);
      const z2 = await zeileText();
      console.log('GEDAECHTNIS LEISTE', keinKnopf && /note saved · archive \d+ entr(y|ies) · \d+k of 256k tokens/.test(z1) && notizTitel && weg && /no note yet/.test(z2) && !/Forget/.test(z2) ? 'ok' : 'FEHLT ' + JSON.stringify({ keinKnopf, z1, notizTitel, weg, z2 }));
      // Groesse in den Settings waehlen: 1.5M, Notiz, aus
      const waehle = async (v) => { await js(`(() => { const w = document.querySelector('#einst .einst-gedaechtnis select'); w.value = '${v}'; w.dispatchEvent(new Event('change')); })()`); await warte(600); return [cfg.arbeitsgedaechtnis, await zeileText()]; };
      const stufen = await js(`[...document.querySelectorAll('#einst .einst-gedaechtnis option')].map((o) => o.value).join(',')`);
      const [g15] = await waehle('1.5m'); const max15 = gedaechtnis.archivStand(id).max;
      const [gN] = await waehle('notiz'); const [gA, tA] = await waehle('aus');
      await waehle('256k');
      await js(`schliesseBib()`);
      console.log('GEDAECHTNIS GROESSE', stufen === '256k,512k,1m,1.5m,notiz,aus' && g15 === '1.5m' && max15 === 1500000 && gN === 'notiz'
        && gA === 'aus' && /^Working memory\s+Off/.test(tA) && cfg.arbeitsgedaechtnis === '256k' ? 'ok' : 'FEHLT ' + JSON.stringify({ stufen, g15, max15, gN, gA, tA }));
      // Kontext-Stufe fuer LM-Studio-Modelle: 32k/64k/96k/128k/192k/256k, Wahl landet in der Config
      {
        const lmStufen = await js(`[...document.querySelectorAll('#einst .einst-lmkontext option')].map((o) => o.textContent).join(',') + '|' + document.querySelector('#einst .einst-lmkontext select').value`);
        await js(`(() => { const w = document.querySelector('#einst .einst-lmkontext select'); w.value = '262144'; w.dispatchEvent(new Event('change')); })()`); await warte(600);
        const lmGewaehlt = cfg.lmKontext;
        delete cfg.lmKontext; speichereConfig();
        console.log('LM KONTEXT', lmStufen === '32k,64k,96k,128k,192k,256k|131072' && lmGewaehlt === '262144' && lmZiel(1048576) === 131072 ? 'ok' : 'FEHLT ' + JSON.stringify({ lmStufen, lmGewaehlt }));
      }
      await js(`schliesseMenues()`);
      // Aufgabe: gleicher Ordner = gleiches Gedaechtnis, neuer Ordner = neu (altes geloescht)
      const o1 = path.join(process.env.GLOWLINE_TEST, 'ordner1'), o2 = path.join(process.env.GLOWLINE_TEST, 'ordner2');
      fs.mkdirSync(o1, { recursive: true }); fs.mkdirSync(o2, { recursive: true });
      await js(`starteSitzung({ tool: 'shell', cwd: ${JSON.stringify(o1)} })`); await warte(800);
      const a1 = await js('aufgabe');
      gedaechtnis.schreibe(a1, 'Stand 1');
      await js(`starteSitzung({ tool: 'shell' })`); await warte(800);
      const a2 = await js('aufgabe');
      await js(`starteSitzung({ tool: 'shell', cwd: ${JSON.stringify(o2)} })`); await warte(800);
      const a3 = await js('aufgabe');
      console.log('GEDAECHTNIS AUFGABE', a1 && a1 === a2 && a3 !== a1 && !gedaechtnis.lese(a1) && gedaechtnis.gueltig(a3) ? 'ok' : 'FEHLT ' + [a1, a2, a3, gedaechtnis.lese(a1)].join(' | '));
    }
    if (was.includes('artex')) {
      // ARTEX findet seine Installation (pg + app/<ver>/artex.exe), prueft Ordner, Status; Ansicht schaltet um
      const gut = path.join(process.env.GLOWLINE_TEST, 'ARTEX');
      fs.mkdirSync(path.join(gut, 'pg', 'pgsql', 'bin'), { recursive: true });
      fs.mkdirSync(path.join(gut, 'app', 'artex-0.6.0-windows-amd64'), { recursive: true });
      fs.writeFileSync(path.join(gut, 'pg', 'pgsql', 'bin', 'pg_ctl.exe'), '');
      fs.writeFileSync(path.join(gut, 'app', 'artex-0.6.0-windows-amd64', 'artex.exe'), '');
      const schlecht = path.join(process.env.GLOWLINE_TEST, 'nichtartex');
      fs.mkdirSync(schlecht, { recursive: true });
      const vorher = cfg.artexOrdner;
      cfg.artexOrdner = schlecht;
      const stSchlecht = await artex.status();
      cfg.artexOrdner = gut;
      const stGut = await artex.status();
      const setzFalsch = artex.setzeOrdner(schlecht);
      cfg.artexOrdner = '';
      const setzGut = artex.setzeOrdner(gut); // setzt cfg.artexOrdner wieder
      const g = artex.gefunden();
      await js(`zeigeArtex()`); await warte(600);
      const ansichtArtex = await js(`document.body.dataset.ansicht`);
      const sichtbar = await js(`!document.querySelector('#artex').classList.contains('versteckt')`);
      // Start oder Stop – laeuft ARTEX schon ausserhalb (Autostart), gibt es nur "Reload"
      const knopf = await js(`['#ax-start', '#ax-stop', '#ax-neu'].some((k) => !document.querySelector(k).classList.contains('versteckt'))`);
      // Alte Einstellung "Start mit ARTEX" funktioniert weiter
      await js(`zeigeWorkspace('auto')`); await warte(300);
      // ARTEX ist nicht fest dabei: nur als Empfehlung auf ⚙ Settings → Apps (Karte → Open), "← Apps" fuehrt dorthin zurueck
      await js(`oeffneEinstellungen('apps')`); await warte(900);
      await js(`document.querySelector('#bib-apps-inhalt [data-empf="artex"] button').click()`); await warte(600);
      const auf = await js(`document.body.dataset.ansicht`);
      await js(`document.querySelector('#ax-zurueck').click()`); await warte(900);
      const frei = await js(`bibOffen() && bibTab === 'apps' && !!document.querySelector('#bib-apps-inhalt [data-empf="artex"]') && !document.querySelector('#tools [data-artex], #tools [data-apps]') && !START_WAHL.some((x) => x[0] === 'artex')`);
      await js(`schliesseBib()`);
      const startMit = cfg.startMit;
      await js(`zeigeWorkspace('auto'); cfg.startMit = 'artex'; startAnsicht()`); await warte(600);
      const alsStart = await js(`document.body.dataset.ansicht`);
      await js(`cfg.startMit = ${JSON.stringify(startMit || '')}; 1`);
      console.log('ARTEX EMPFOHLEN', auf === 'artex' && frei && alsStart === 'artex' ? 'ok' : 'FEHLT ' + JSON.stringify({ auf, frei, alsStart }));
      // Mit echtem ARTEX (GLOWLINE_TEST_ARTEX_ECHT=1): Start ueber den Knopf, Konsole laedt im Tab, Stop beendet es
      if (process.env.GLOWLINE_TEST_ARTEX_ECHT) {
        cfg.artexOrdner = '';
        await js(`zeigeArtex()`); await warte(500);
        await js(`document.querySelector('#ax-start').click()`);
        let url = '', titel = '';
        for (let i = 0; i < 60 && !/ARTEX/.test(titel); i++) { await warte(500); [url, titel] = await js(`(() => { const v = document.querySelector('#ax-view'); try { return [v.getURL(), v.getTitle()]; } catch { return ['', '']; } })()`); }
        const stopDa = await js(`!document.querySelector('#ax-stop').classList.contains('versteckt')`);
        await js(`document.querySelector('#ax-stop').click()`);
        let weg = false;
        for (let i = 0; i < 20 && !weg; i++) { await warte(500); weg = !(await artex.erreichbar()); }
        console.log('ARTEX ECHT', /localhost:8787/.test(url) && /ARTEX/.test(titel) && stopDa && weg ? 'ok' : 'FEHLT ' + JSON.stringify({ url, titel, stopDa, weg }));
      }
      cfg.artexOrdner = vorher;
      console.log('ARTEX', typeof stSchlecht.laeuft === 'boolean' && stGut.installiert && stGut.ordner === gut && typeof stGut.laeuft === 'boolean'
        && !setzFalsch.ok && setzGut.ok && g && g.exe.endsWith('artex.exe') && ansichtArtex === 'artex' && sichtbar && knopf
        ? 'ok' : 'FEHLT ' + JSON.stringify({ sl: typeof stSchlecht.laeuft, g: stGut.installiert, o: stGut.ordner === gut, l: typeof stGut.laeuft, sf: setzFalsch.ok, sg: setzGut.ok, exe: !!g, a: ansichtArtex, sichtbar, knopf }));
    }
    if (was.includes('einfuegen')) {
      // Strg+V in Eingabefeldern, im Cowork-Chat und in der eingebetteten App-Ansicht (Zwischenablage danach wiederherstellen)
      const alt = await clipboard.readText(); // in dieser Electron-Version asynchron
      const strgV = async (wc) => { wc.focus(); for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'V', modifiers: ['control'] }); await warte(400); };
      clipboard.writeText('https://github.com/test/einfuegen');
      await js(`oeffneEinstellungen('apps')`); await warte(900);
      await js(`document.querySelector('#bib-apps-inhalt .app-karte-neu').click()`); await warte(300);
      await js(`document.querySelector('#bib-apps-inhalt .app-ein').focus(); 1`);
      await strgV(win.webContents);
      const feld = await js(`document.querySelector('#bib-apps-inhalt .app-ein').value`);
      await js(`schliesseBib(); zeigeWorkspace('auto')`); await warte(600);
      await js(`document.querySelector('#chat-text').value = ''; document.querySelector('#chat-text').focus(); 1`);
      await strgV(win.webContents);
      const chat = await js(`document.querySelector('#chat-text').value`);
      // Rechtsklick in ein Feld: Menue mit Cut/Copy/Paste/Select all
      const klickAuf = async (wc, sel, inGast) => {
        wc.letztesRechtsklickMenue = null;
        const r = await (inGast ? wc.executeJavaScript(`(() => { const b = document.querySelector('${sel}').getBoundingClientRect(); return [Math.round(b.x + 5), Math.round(b.y + 5)]; })()`) : js(`(() => { const b = document.querySelector('${sel}').getBoundingClientRect(); return [Math.round(b.x + 5), Math.round(b.y + 5)]; })()`));
        const z = wc.getZoomFactor ? wc.getZoomFactor() : 1;
        for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: Math.round(r[0] * z), y: Math.round(r[1] * z), button: 'right', clickCount: 1 });
        await warte(500);
        return (wc.letztesRechtsklickMenue || ['kein Menue']).join(',');
      };
      const rechts = await klickAuf(win.webContents, '#chat-text');
      // eingebettete App
      await js(`zeigeTerminal(); document.querySelector('#apps').classList.remove('versteckt'); document.querySelector('#apps-leer').classList.add('versteckt'); { const v = document.querySelector('#apps-view'); v.classList.remove('versteckt'); v.src = 'data:text/html,<input id=x autofocus>'; } 1`); await warte(1500);
      const gast = require('electron').webContents.getAllWebContents().find((w) => w.getType() === 'webview');
      let app = 'kein webview';
      let rechtsApp = '-';
      if (gast) { await gast.executeJavaScript(`document.getElementById('x').focus()`); await strgV(gast); app = await gast.executeJavaScript(`document.getElementById('x').value`); rechtsApp = await klickAuf(gast, '#x', true); }
      await js(`document.querySelector('#apps').classList.add('versteckt'); zeigeTerminal()`); await warte(400);
      const rechtsTerm = await klickAuf(win.webContents, '.xterm-screen');
      if (typeof alt === 'string' && alt) clipboard.writeText(alt);
      const ziel = 'https://github.com/test/einfuegen', menue = 'Cut (off),Copy (off),Paste,Select all';
      console.log('EINFUEGEN', feld === ziel && chat === ziel && app === ziel && rechts === menue && rechtsApp === menue && rechtsTerm === 'kein Menue' ? 'ok' : 'FEHLT');
      console.log('EINFUEGEN feld=' + JSON.stringify(feld) + ' chat=' + JSON.stringify(chat) + ' app=' + JSON.stringify(app) + ' rechtsklick chat=' + rechts + ' app=' + rechtsApp + ' terminal=' + rechtsTerm);
    }
    if (was.includes('rechtsklickterm')) {
      // Rechtsklick ins Terminal fuegt die Zwischenablage genau EINMAL ein (echter Mausklick, gezaehlt am Programm-Eingang):
      // normales Programm -> Glowline fuegt ein; Claude Code mit Mausmodus -> nur der Klick geht durch, Claude Code fuegt selbst ein
      const alt = await clipboard.readText();
      clipboard.writeText('RK_TEST_123');
      const runde = async (tool, maus) => {
        await js(`zeigeTerminal(); window.__rk = []; { const a = agenten.find((x) => x.box.offsetParent) || agenten[0]; window.__rkAlt = a.sitzung; a.sitzung = ${tool ? `{ id: 'rk', tool: '${tool}', kennung: 'rk' }` : 'null'}; window.__rkD = a.term.onData((d) => window.__rk.push(d)); a.term.write(${maus ? `'\\x1b[?1000h\\x1b[?1006h'` : `'\\x1b[?1000l\\x1b[?1006l'`}); } 1`); await warte(300);
        const r = await js(`(() => { const a = agenten.find((x) => x.box.offsetParent) || agenten[0]; const b = a.xbox.querySelector('.xterm-screen').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()`);
        const z = win.webContents.getZoomFactor();
        for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(r[0] * z), y: Math.round(r[1] * z), button: 'right', clickCount: 1 });
        await warte(700);
        const d = JSON.parse(await js(`(() => { window.__rkD.dispose(); const a = agenten.find((x) => x.box.offsetParent) || agenten[0]; a.sitzung = window.__rkAlt; a.term.write('\\x1b[?1000l\\x1b[?1006l'); return JSON.stringify(window.__rk); })()`));
        return { text: d.join('').split('RK_TEST_123').length - 1, klick: d.some((x) => /^\x1b\[<2;/.test(x)) };
      };
      const normal = await runde(null, false), claude = await runde('claude', true), andere = await runde('codex', true);
      if (typeof alt === 'string' && alt) clipboard.writeText(alt);
      console.log('RECHTSKLICK TERMINAL', normal.text === 1 && claude.text === 0 && claude.klick && andere.text === 1 ? 'ok' : 'FEHLT', JSON.stringify({ normal, claude, andere }));
    }
    if (was.includes('rkecht')) {
      // echtes Claude Code (Abo): Rechtsklick, dann zaehlen, wie oft der Text in der Eingabezeile steht – nichts abschicken
      const alt = await clipboard.readText();
      clipboard.writeText('RKECHT42');
      await js(`zeigeTerminal(); starteSitzung({ tool: 'claude', model: 'abo,claude-sonnet-4-5' }); 1`);
      await warte(15000);
      const modus = await js(`aktiv.term.modes.mouseTrackingMode`);
      const r = await js(`(() => { const b = aktiv.xbox.querySelector('.xterm-screen').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()`);
      const z = win.webContents.getZoomFactor();
      for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(r[0] * z), y: Math.round(r[1] * z), button: 'right', clickCount: 1 });
      await warte(3000);
      const text = await js(`(() => { const b = aktiv.term.buffer.active; let t = ''; for (let i = 0; i < b.length; i++) t += b.getLine(i).translateToString(true) + '\\n'; return t; })()`);
      await bild('rkecht');
      const mal = text.split('RKECHT42').length - 1;
      await js(`window.api.write(aktiv.sitzung.id, '\\x15'); 1`);
      if (typeof alt === 'string' && alt) clipboard.writeText(alt);
      console.log('RECHTSKLICK ECHT', mal === 1 ? 'ok' : 'FEHLT', JSON.stringify({ modus, mal }));
    }
    if (was.includes('dlknopf')) {
      // Download laeuft: Punkt am Zahnrad, Downloads-Knopf in der Settings-Seitenleiste fuehrt zur Downloads-Seite
      await js(`downloads.set('test', { repo: 'test/modell', quant: 'Q4_K_M', ziel: 'ollama', geladen: 50, gesamt: 100 }); dlAktualisieren(); 1`); await warte(300);
      const punkt = await js(`!document.querySelector('#dl-chip').classList.contains('versteckt')`);
      await js(`oeffneBib('meine')`); await warte(800);
      await bild('dl-meine');
      await js(`document.querySelector('#dl-chip').click()`); await warte(800);
      const tab = await js(`bibTab + ' ' + !document.querySelector('#bib-dl').classList.contains('versteckt') + ' ' + document.querySelector('#bib-dl').innerText.length`);
      await bild('dl-seite');
      await js(`oeffneBib('laden')`); await warte(1500); await bild('dl-laden');
      await js(`document.querySelector('#bib-downloads .dl .m-name').click()`); await warte(400);
      const zeile = await js(`bibTab`);
      await js(`downloads.delete('test'); dlAktualisieren(); schliesseBib(); 1`);
      // Update: Klick auf "Update" wenn fertig geladen startet NICHT neu, sondern fragt erst (Fenster mit "Restart now")
      // "What's new" aus echten Release Notes: Ueberschrift + Details darunter, ohne den Tests-Abschnitt
      const notizPunkte = update.punkte('## Glowline 9.9.9 – x\n\n### Download page: a new search clears the old model\n- When you search for something else, the sizes of the model from the last search disappear.\n- Lead-in:\n  - sub point\n\n### Tests\n- self-test hfsuche\n');
      const upd = { neu: '9.9.9', version: '6.0.0', modus: 'auto', laedt: false, geladen: 1, gesamt: 1, punkte: [...notizPunkte, ...Array.from({ length: 20 }, (_, i) => 'Change number ' + (i + 1) + ' with some longer text so the box scrolls')] };
      const notizOk = notizPunkte.length === 2 && notizPunkte[0] === 'Download page: a new search clears the old model' && /^ {2}– When you search/.test(notizPunkte[1]);
      await js(`cfg.updateGesehen = '9.9.9-bereit'; zeigeUpdate(${JSON.stringify({ ...upd, bereit: true })}); document.querySelector('#update-pop').classList.add('versteckt'); document.querySelector('#update-chip').click(); 1`); await warte(300);
      const frage1 = await js(`!document.querySelector('#update-pop').classList.contains('versteckt') && document.querySelector('#up-los').textContent`);
      await js(`document.querySelector('#up-spaeter').click(); updateGewollt = true; zeigeUpdate(${JSON.stringify({ ...upd, bereit: false, laedt: true })}); 1`); await warte(200);
      const waehrend = await js(`document.querySelector('#update-pop').classList.contains('versteckt')`);
      await js(`zeigeUpdate(${JSON.stringify({ ...upd, bereit: true })}); 1`); await warte(200);
      const frage2 = await js(`!document.querySelector('#update-pop').classList.contains('versteckt') && document.querySelector('#up-los').textContent`);
      const detail = await js(`/•  Download page: a new search clears the old model\\n\\u2003\\u2003– When you search/.test(document.querySelector('#up-text').textContent)`);
      await bild('update-frage');
      await js(`document.querySelector('#up-spaeter').click(); zeigeUpdate(${JSON.stringify({ ...upd, neu: null, bereit: false })}); 1`);
      console.log('UPDATE FRAGT', frage1 === 'Restart now' && waehrend && frage2 === 'Restart now' && notizOk && detail ? 'ok' : 'FEHLT ' + JSON.stringify({ frage1, waehrend, frage2, notizOk, detail, notizPunkte }));
      console.log('DL KNOPF', punkt && /^downloads true/.test(tab) && zeile === 'downloads' ? 'ok' : 'FEHLT ' + JSON.stringify({ punkt, tab, zeile }));
    }
    if (was.includes('gltab')) {
      // Glowline Code als Tab: gl laeuft im Fenster-Terminal, ohne eigene Werte-Leiste und ohne /update, Menue-Eintrag oben
      const schirm = () => js(`(() => { const b = term.buffer.active, z = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); if (l) z.push(l.translateToString(true)); } return z.join('\\n'); })()`);
      await js(`zeigeTerminal(); starteSitzung({ tool: 'glowline' }); 1`);
      let text = '';
      for (let i = 0; i < 40 && !/Ask anything/.test(text); i++) { await warte(500); text = await schirm(); }
      await bild('gltab');
      const titel = await js(`document.querySelector('#titel-text').textContent`);
      const kopfDa = /Glowline Code/.test(text) && /Ask anything/.test(text);
      const ohneLeiste = !/GPU power|First token|Saved costs|Prefill/.test(text);
      // Befehlsliste: /up… findet im Tab kein /update
      await js(`window.api.write(sitzung.id, '/up'); 1`); await warte(700);
      const befehle = await schirm();
      const ohneUpdate = !/\/update/.test(befehle);
      await js(`window.api.write(sitzung.id, '\x15'); 1`); await warte(300);
      // Modell unten rechts waehlen → /model im Tab
      const modellId = await js(`(alleModelle().find((m) => !m.wolke) || {}).id || ''`);
      if (modellId) { await js(`waehleModell('${modellId}')`); await warte(1500); }
      const nachModell = await schirm();
      const modellOk = !modellId || /Every message now goes to/.test(nachModell);
      const menue = await js(`menueReihenfolge()[0] + '|' + !!document.querySelector('#tools > [data-tool="glowline"]')`);
      // Cloud-Kette im Tab waehlen, dann ⚙ Settings oeffnen + schliessen: Knopf und gl bleiben bei der Kette
      const ketteVorher = cfg.kette;
      cfg.kette = { modus: 'nur-cloud' };
      await js(`window.api.models().then((l) => { liste = l; waehleModell('kette,auto'); }); 1`); await warte(2500);
      const chipNachWahl = await js(`$('#modell-name').textContent`);
      await js(`$('#einst-chip').click()`); await warte(1500);
      await bild('gltab-einst');
      await js(`schliesseBib()`); await warte(800);
      const chipNachEinst = await js(`$('#modell-name').textContent`);
      await js(`window.api.write(sitzung.id, '/status'); 1`); await warte(300); await js(`window.api.write(sitzung.id, '\\r'); 1`); await warte(1200);
      const glStatus = (await schirm()).split('\n').filter((x) => /Model/.test(x)).slice(-1)[0] || '';
      // Tab neu starten (wie Enter nach dem Beenden oder Werkzeug neu oeffnen): gl startet wieder mit der Kette
      await js(`starteSitzung({ tool: 'glowline' }); 1`);
      let neu = '';
      for (let i = 0; i < 40 && !/Ask anything/.test(neu); i++) { await warte(500); neu = await schirm(); }
      await js(`window.api.write(sitzung.id, '/status'); 1`); await warte(300); await js(`window.api.write(sitzung.id, '\\r'); 1`); await warte(1200);
      const glNeustart = (await schirm()).split('\n').filter((x) => /Model/.test(x)).slice(-1)[0] || '';
      const chipNeustart = await js(`$('#modell-name').textContent`);
      // /auto im Tab: Knopf zeigt sofort wieder Auto, gespeichert ist nichts mehr
      await js(`window.api.write(sitzung.id, '/auto'); 1`); await warte(300); await js(`window.api.write(sitzung.id, '\\r'); 1`); await warte(1200);
      const chipAuto = await js(`$('#modell-name').textContent`);
      const gespeichertAuto = cfg.glModell === '';
      await js(`cfg.glModell = ''; 1`); cfg.glModell = '';
      const ketteOk = chipNachWahl === 'Cloud chain' && chipNachEinst === 'Cloud chain' && /Cloud chain \(fixed\)/.test(glStatus) && /Cloud chain \(fixed\)/.test(glNeustart) && chipNeustart === 'Cloud chain' && chipAuto === 'Auto' && gespeichertAuto;
      console.log('GL TAB KETTE', ketteOk ? 'ok' : 'FEHLT', JSON.stringify({ chipNachWahl, chipNachEinst, glStatus, glNeustart, chipNeustart, chipAuto, gespeichertAuto }));
      cfg.kette = ketteVorher;
      await js(`starteSitzung({ tool: 'shell' }); 1`); await warte(800);
      const ok = kopfDa && ohneLeiste && ohneUpdate && modellOk && ketteOk && menue === 'glowline|true' && /Glowline Code/.test(titel);
      // Peak-Strich schiebt sich live mit, sobald die Geschwindigkeit drueber geht (nicht erst am Ende der Antwort)
      {
        const kenn = await js(`aktiveKennung()`);
        const sende = (x) => win.webContents.send('stat', { tab: kenn, id: 'pk1', ...x });
        sende({ phase: 'start', t0: Date.now(), backend: 'lmstudio', model: 'peak-test' }); sende({ phase: 'erstes', ttft: 0.4 });
        sende({ phase: 'lauf', tokens: 60, tps: 13.7 }); await warte(300);
        const vorher = await js(`document.querySelector('#spitze-text').textContent`);
        sende({ phase: 'lauf', tokens: 20, tps: 40 }); await warte(200); // Anfang zappelt: zaehlt noch nicht
        sende({ phase: 'lauf', tokens: 140, tps: 14.2 }); await warte(300);
        const live = await js(`document.querySelector('#spitze-text').textContent`);
        sende({ phase: 'ende', status: 'ok', ausgabe: 150, tps: 14, eingabe: 10 }); await warte(300);
        const danach = await js(`document.querySelector('#spitze-text').textContent`);
        const peakOk = /13[.,]7/.test(vorher) && /14[.,]2/.test(live) && /14[.,]2/.test(danach);
        console.log('PEAK LIVE', peakOk ? 'ok' : 'FEHLT', JSON.stringify({ vorher, live, danach }));
      }
      console.log('GL TAB', ok ? 'ok' : 'FEHLT', JSON.stringify({ kopfDa, ohneLeiste, ohneUpdate, modellId, modellOk, menue, titel }));
      if (!ok) console.log('GL TAB SCHIRM', JSON.stringify(text.split('\n').filter((x) => x.trim()).slice(-25)));
    }
    if (was.includes('glagent')) {
      // Glowline Code als Coding-Agent gegen ein nachgebautes Modell: Werkzeuge, Freigabe, Diff, /undo, Text-Werkzeug,
      // Planmodus, Subagents nach Dateien, /resume, /compact
      const http = require('http');
      const anfragen = [];
      const wackel = {};
      const sse = (r, teile) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); for (const t of teile) r.write('data: ' + JSON.stringify(t) + '\n\n'); r.write('data: [DONE]\n\n'); r.end(); };
      const textA = (t) => [{ choices: [{ index: 0, delta: { role: 'assistant', content: t } }] }, { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10 } }];
      const toolA = (name, args) => [{ choices: [{ index: 0, delta: { role: 'assistant', content: '', tool_calls: [{ index: 0, id: 'c' + Date.now(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] }, { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }];
      const toolLangsam = async (r, name, args) => {
        r.writeHead(200, { 'content-type': 'text/event-stream' });
        const roh = JSON.stringify(args);
        r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: '', tool_calls: [{ index: 0, id: 'cl' + Date.now(), type: 'function', function: { name, arguments: '' } }] } }] }) + '\n\n');
        for (let i = 0; i < roh.length; i += 12) { r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: roh.slice(i, i + 12) } }] } }] }) + '\n\n'); await warte(25); }
        r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) + '\n\ndata: [DONE]\n\n');
        r.end();
      };
      const fake = http.createServer(async (q, r) => {
        let b = '';
        for await (const x of q) b += x;
        if (q.url.startsWith('/api/tags')) return r.end(JSON.stringify({ models: [{ name: 'testcoder:14b', model: 'testcoder:14b', size: 9e9, modified_at: new Date().toISOString(), details: { parameter_size: '14.8B', quantization_level: 'Q4_K_M', family: 'qwen2' } }] }));
        if (q.url.startsWith('/api/show')) return r.end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info: {}, details: { parameter_size: '14.8B' } }));
        if (q.url.startsWith('/api/ps')) return r.end(JSON.stringify({ models: [] }));
        if (!q.url.includes('/chat/completions')) return r.end('{}');
        const j = JSON.parse(b);
        anfragen.push(j);
        const sys = String((j.messages.find((m) => m.role === 'system') || {}).content || '');
        const msgs = j.messages.filter((m) => m.role !== 'system');
        const lu = msgs.map((m) => m.role).lastIndexOf('user');
        const ersteU = String((msgs.find((m) => m.role === 'user') || {}).content || '');
        const nachU = msgs.slice(lu + 1).filter((m) => m.role === 'tool').length;
        const u = String((msgs[lu] || {}).content || '');
        if (/You lead/.test(sys)) return sse(r, textA('```json\n{"parts":[{"title":"Part A","files":["sub_a.js"],"task":"write a"},{"title":"Part B","files":["sub_b.js"],"task":"write b"}]}\n```'));
        if (/summarize/i.test(sys)) return sse(r, textA('- goal: testing Glowline Code'));
        const sm = /^You are subagent (\d)/.exec(ersteU);
        if (sm) return sse(r, nachU ? textA('built part ' + sm[1]) : toolA('write', { path: sm[1] === '1' ? 'sub_a.js' : 'sub_b.js', content: 'module.exports = ' + sm[1] + ';\n' }));
        if (/HELLO/.test(u) && nachU === 0) return toolLangsam(r, 'write', { path: 'hello.js', content: 'const a = 1;\nfunction gruss(n) {\n  return "hi " + n;\n}\nconsole.log("hi");\n' });
        if (/Review the changes/.test(u)) return sse(r, textA('No problems found. Verdict: looks good.'));
        if (/EDITME/.test(u)) return sse(r, nachU === 0 ? toolA('edit', { path: 'sub_a.js', old: 'module.exports = 1;', new: 'module.exports = 42;' }) : textA('edited'));
        if (/HELLO/.test(u)) return sse(r, nachU === 0 ? null : nachU === 1 ? toolA('bash', { command: 'Write-Output glowline-ok' }) : textA('Done – created hello.js.'));
        if (/TEXTTOOL/.test(u)) return sse(r, nachU === 0 ? textA('<tool_call>{"name": "read", "arguments": {"path": "hello.js"}}</tool_call>') : textA('The file prints hi.'));
        if (/PLANME/.test(u)) return sse(r, textA('1. Add a function\n2. Test it'));
        // Aussetzer: erste Anfrage und erster Folgeschritt je einmal 503 – gl versucht es selbst nochmal
        if (/WACKEL/.test(u)) {
          const k = nachU === 0 ? 'w0' : 'w1';
          wackel[k] = (wackel[k] || 0) + 1;
          if (wackel[k] === 1 && k === 'w0') { r.writeHead(503, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"server overloaded"}}'); }
          // mitten in der Arbeit: 400 ohne erkennbaren Grund (so meldet OpenRouter Ausfaelle von Gratis-Modellen)
          if (wackel[k] === 1) { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"Provider returned error","code":400}}'); }
          return sse(r, nachU === 0 ? toolA('list', { path: '.' }) : textA('wackel fertig'));
        }
        // Kontext zu voll: erst nach dem Zusammenfassen klappt es
        if (/VOLLTEST/.test(u)) {
          wackel.voll = (wackel.voll || 0) + 1;
          if (!msgs.some((m) => /^Summary of our work so far/.test(String(m.content)))) { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"This model\'s maximum context length is 32768 tokens. However, your messages resulted in 40000 tokens."}}'); }
          return sse(r, textA('voll fertig'));
        }
        if (/reply was empty/.test(u)) return sse(r, textA('recovered after empty'));
        if (/LEERTEST/.test(u)) return sse(r, textA(''));
        // nach den Subagents: Leiter liest einen Teil und meldet (mit /goal) das Ziel als erreicht
        if (/^The subagents are done/.test(u)) return sse(r, nachU === 0 ? toolA('read', { path: 'sub_a.js' }) : textA(/Goal check/.test(u) ? 'GOAL DONE – sub files exist and are connected.' : 'parts connected'));
        if (/^Goal check/.test(u)) return sse(r, textA(anfragen.filter((x) => x.messages.some((m) => m.role === 'user' && /^Goal check/.test(m.content))).length >= 2 ? 'GOAL DONE – goal.txt exists.' : 'still working'));
        if (/GOALTEST/.test(u)) return sse(r, nachU === 0 ? toolA('write', { path: 'goal.txt', content: 'x\n' }) : textA('first part done'));
        return sse(r, textA('ok'));
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      const altOllama = cfg.backends.ollama;
      cfg.backends.ollama = `http://127.0.0.1:${fake.address().port}`;
      await modellListe(true).catch(() => {});
      const dir = path.join(ordner, 'projekt');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const schirm = () => js(`(() => { const b = term.buffer.active, z = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); if (l) z.push(l.translateToString(true)); } return z.join('\\n'); })()`);
      const tipp = (t) => js(`window.api.write(sitzung.id, ${JSON.stringify(t)}); 1`);
      const warteAuf = async (re, ms = 20000) => { for (let i = 0; i < ms / 250; i++) { const t = await schirm(); if (re.test(t)) return t; await warte(250); } return await schirm(); };
      const e = {};
      await js(`zeigeTerminal(); starteSitzung({ tool: 'glowline', cwd: ${JSON.stringify(dir)} }); 1`);
      e.start = /Ask anything/.test(await warteAuf(/Ask anything/));
      await tipp('/model testcoder\r');
      e.modell = /Every message now goes to/.test(await warteAuf(/Every message now goes to/));
      // 1) write + bash mit Freigabe
      await tipp('HELLO please\r');
      let t = await warteAuf(/Create hello\.js\?/);
      e.diff = /console\.log\("hi"\)/.test(t) && /\(new file\)/.test(t);
      e.strom = /^\s+1 │ const a = 1;/m.test(t) && /^\s+3 │ {3}return "hi " \+ n;/m.test(t) && (t.match(/\(new file\)/g) || []).length === 1;
      e.frageWrite = /Create hello\.js\?/.test(t);
      e.rahmen = /╭─+╮/.test(t) && /1\. Yes/.test(t) && /3\. No/.test(t);
      await bild('ga-frage');
      await warte(300);
      const bz = blase.anzeige();
      e.blaseGl = bz.art === 'frage' && bz.titel === 'Create hello.js?' && bz.optionen.length === 3 && bz.optionen[0].taste === 'y';
      e.blaseAntwort = blase.antworte(await js('sitzung.kennung'), 'y'); // Antwort per Klick in der Bubble statt Taste
      t = await warteAuf(/Run this command\?/);
      e.frageBash = /Run this command\?/.test(t) && fs.existsSync(path.join(dir, 'hello.js'));
      await tipp('a');
      t = await warteAuf(/Done – created hello\.js/);
      e.fertig = /Done – created hello\.js/.test(t) && /glowline-ok/.test(t);
      const erste = anfragen.find((x) => x.messages.some((m) => m.role === 'user' && /HELLO/.test(m.content)));
      e.werkzeuge = erste ? (erste.tools || []).map((x) => x.function.name).join() : '-';
      // die Leiste unten misst gl im Tab (Anfragen laufen unter der Kennung des Tabs, nicht 'chat')
      e.leiste = await js(`(() => { const m = stats.get(sitzung.kennung); return !!(m && m.letzte && m.letzte.status === 'ok' && /testcoder/.test(m.model)); })()`);
      e.system = !!erste && /Glowline Code, a coding agent/.test(erste.messages[0].content);
      await bild('ga-fertig');
      // 2) /undo nimmt die neue Datei wieder weg
      await tipp('/undo\r');
      t = await warteAuf(/Undone/);
      e.undo = /Undone/.test(t) && !fs.existsSync(path.join(dir, 'hello.js'));
      // 3) Werkzeug-Aufruf als Text (Modell ohne saubere Tool-Calls)
      await tipp('TEXTTOOL\r');
      t = await warteAuf(/The file prints hi/);
      e.textWerkzeug = /The file prints hi/.test(t) && /● Explored/.test(t) && /⎿ Read hello\.js/.test(t) && !/<tool_call>/.test(t);
      // 4) Planmodus: Shift+Tab zweimal, nur lesende Werkzeuge, danach "Build this plan?"
      await tipp('\x1b[Z'); await warte(300); await tipp('\x1b[Z'); await warte(300);
      await tipp('PLANME\r');
      t = await warteAuf(/Build this plan\?/);
      e.plan = /Build this plan\?/.test(t);
      const planA = anfragen.filter((x) => x.messages.some((m) => m.role === 'user' && /PLANME/.test(m.content))).pop();
      e.planWerkzeuge = planA ? (planA.tools || []).map((x) => x.function.name).join() : '-';
      await bild('ga-plan');
      await tipp('n'); await warte(500);
      // 5) Subagents nach Dateien (auto, ohne Nachfragen)
      await tipp('/mode auto\r'); await warte(400);
      await tipp('SUBTEST starte 2 subagents und baue a und b\r');
      t = await warteAuf(/parts connected/, 30000);
      e.zusammen = /connecting the parts and checking that it all works/.test(t) && /parts connected/.test(t)
        && anfragen.some((x) => x.messages.some((m) => m.role === 'tool') && x.messages.some((m) => m.role === 'user' && /^The subagents are done/.test(m.content)));
      e.saGl = await js(`(() => { const z = saStand.get(sitzung.kennung); return !!z && z.subs.filter((x) => x.von === 2 && x.status === 'fertig').map((x) => x.titel).join() === 'write a,write b'; })()`);
      e.subagents = /Subagents finished/.test(t) && fs.existsSync(path.join(dir, 'sub_a.js')) && fs.existsSync(path.join(dir, 'sub_b.js')) && /Subagent 2\/2/.test(t);
      await bild('ga-subagents');
      // 5b) Aenderung mit Wort-Diff, /diff, @datei, /status, /review
      await tipp('EDITME\r');
      t = await warteAuf(/edited/);
      e.edit = /-\s.*module\.exports = 1;/.test(t) && /\+\s.*module\.exports = 42;/.test(t) && /files? \+1 −1/.test(t);
      await tipp('/diff\r');
      t = await warteAuf(/Changes in this session/);
      e.diffBefehl = /Changes in this session · 2 files/.test(t) && /sub_a\.js/.test(t);
      await bild('ga-diff');
      await tipp('lies @sub_');
      t = await warteAuf(/@sub_b\.js/);
      e.mention = /› @sub_a\.js/.test(t) && /@sub_b\.js/.test(t);
      await tipp('\t'); await warte(400);
      e.mentionEin = /lies @sub_a\.js/.test(await schirm());
      await tipp('\x15'); await warte(300);
      await tipp('/status\r');
      t = await warteAuf(/Changes\s+2 files/);
      e.status = /Mode\s+auto/.test(t) && /Changes\s+2 files/.test(t);
      // leere Antwort: gl stoesst an statt aufzuhoeren
      await tipp('LEERTEST\r');
      t = await warteAuf(/recovered after empty/);
      e.leer = /empty answer – asking it to go on/.test(t) && /recovered after empty/.test(t);
      // /goal: arbeitet nach der ersten Antwort weiter, bis das Modell GOAL DONE meldet
      await tipp('/goal goal.txt exists\r'); await warte(300);
      await tipp('GOALTEST\r');
      t = await warteAuf(/Goal reached/, 30000);
      e.ziel = /Goal not confirmed yet/.test(t) && /still working/.test(t) && /✓ Goal reached: goal\.txt exists/.test(t) && fs.existsSync(path.join(dir, 'goal.txt'))
        && anfragen.some((x) => /goal\.txt exists\nKeep working with your tools/.test(String(x.messages[0].content)));
      await bild('ga-ziel');
      // /goal + Subagents: nach den Subagents prueft der Leiter das Ziel (vorher war danach einfach Schluss)
      await tipp('/goal sub files exist\r'); await warte(300);
      await tipp('SUBZIEL use 2 subagents to build a and b\r');
      t = await warteAuf(/Goal reached: sub files exist/, 30000);
      e.subZiel = /Subagents done – connecting the parts and checking the goal/.test(t) && /✓ Goal reached: sub files exist/.test(t);
      await tipp('/theme dracula\r');
      t = await warteAuf(/Theme: Dracula/);
      e.theme = /Theme: Dracula/.test(t) && cfg.clis.glowline.design === 'dracula';
      await tipp('/theme 1\r');
      await warteAuf(/Theme: Glowline/);
      await tipp('/review\r');
      t = await warteAuf(/looks good/);
      const revA = anfragen.filter((x) => x.messages.some((m) => m.role === 'user' && /Review the changes/.test(m.content))).pop();
      e.review = /looks good/.test(t) && !!revA && (revA.tools || []).map((x) => x.function.name).join() === 'read,list,grep,todo';
      // Aussetzer (503) bei der ersten Anfrage und mitten in der Arbeit: kein "continue" noetig
      await tipp('WACKEL test\r');
      t = await warteAuf(/wackel fertig/, 40000);
      e.nochmal = /wackel fertig/.test(t) && (t.match(/trying again in 3 s/g) || []).length >= 2 && wackel.w0 === 2 && wackel.w1 === 2 && /Provider returned error – trying again/.test(t);
      await tipp('VOLLTEST bitte\r');
      t = await warteAuf(/voll fertig/, 40000);
      e.zuVoll = /voll fertig/.test(t) && /too long for the model – compacting and trying again/.test(t) && /Compacted \d+ messages/.test(t);
      // 6) /compact + /resume
      await tipp('/compact\r');
      t = await warteAuf(/Compacted/);
      e.compact = /Compacted/.test(t);
      await tipp('/resume\r');
      t = await warteAuf(/Sessions/);
      e.resume = /HELLO please/.test(t);
      cfg.backends.ollama = altOllama;
      fake.close();
      await js(`starteSitzung({ tool: 'shell' }); 1`); await warte(800);
      const ok = e.nochmal && e.zuVoll && e.zusammen && e.blaseGl && e.blaseAntwort && e.saGl && e.leiste && e.leer && e.ziel && e.subZiel && e.theme && e.strom && e.rahmen && e.edit && e.diffBefehl && e.mention && e.mentionEin && e.status && e.review && e.start && e.modell && e.diff && e.frageWrite && e.frageBash && e.fertig && e.werkzeuge === 'read,edit,write,list,grep,bash,todo' && e.system
        && e.undo && e.textWerkzeug && e.plan && e.planWerkzeuge === 'read,list,grep,todo' && e.subagents && e.compact && e.resume;
      console.log('GL AGENT', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
      if (!ok) console.log('GL AGENT SCHIRM', JSON.stringify(t.split('\n').filter((x) => x.trim()).slice(-40)));
      fs.writeFileSync(path.join(ordner, 'glagent.txt'), await schirm().catch(() => ''));
    }
    if (was.includes('klein')) {
      // Warnung bei zu kleinem Modell fuer Coding-Agenten (Groesse aus Ollama oder dem Namen, MoE "a1b" zaehlt aktiv)
      const r = await js(`(() => {
        liste = { ollama: { online: true, models: [
          { id: 'ollama,lfm3:1.7b', name: 'lfm3:1.7b', params: '1.7B', size: 1.1e9 },
          { id: 'ollama,lfm2.5:8b-a1b-q4_K_M', name: 'lfm2.5:8b-a1b-q4_K_M', params: '8.3B', size: 5.2e9 },
          { id: 'ollama,kat-coder:35b', name: 'kat-coder:35b', params: '35.1B', size: 19e9 },
          { id: 'ollama,hf.co/peculiar-ragdoll/Tiel-Coder-35B-A3B-GGUF:UD-IQ4_XS', name: 'hf.co/peculiar-ragdoll/Tiel-Coder-35B-A3B-GGUF:UD-IQ4_XS', size: 18e9 },
          { id: 'ollama,gemma4-coder-uncensored:12b', name: 'gemma4-coder-uncensored:12b', params: '11.8B', size: 7.5e9 },
          { id: 'ollama,lfm2.5:24b-128k', name: 'lfm2.5:24b-128k', params: '23.8B', size: 14e9 },
          { id: 'ollama,hf.co/LiquidAI/LFM2.5-350M-GGUF:Q4_K_M', name: 'hf.co/LiquidAI/LFM2.5-350M-GGUF:Q4_K_M', size: 2e8 },
        ] }, lmstudio: { online: false, models: [] }, wolke: {} };
        const k = (n) => zuKlein('ollama,' + n);
        const erg = { lfm17: k('lfm3:1.7b'), lfm8a1: k('lfm2.5:8b-a1b-q4_K_M'), kat: k('kat-coder:35b'), tiel: k('hf.co/peculiar-ragdoll/Tiel-Coder-35B-A3B-GGUF:UD-IQ4_XS'),
          gemma12: k('gemma4-coder-uncensored:12b'), lfm24: k('lfm2.5:24b-128k'), m350: k('hf.co/LiquidAI/LFM2.5-350M-GGUF:Q4_K_M') };
        erg.warnClaude = warneKlein('ollama,lfm3:1.7b', 'claude'); erg.text = document.querySelector('#hinweis').textContent;
        erg.warnShell = warneKlein('ollama,lfm3:1.7b', 'shell'); erg.warnGut = warneKlein('ollama,kat-coder:35b', 'claude');
        erg.warnA1 = warneKlein('ollama,lfm2.5:8b-a1b-q4_K_M', 'opencode'); erg.textA1 = document.querySelector('#hinweis').textContent;
        return erg;
      })()`);
      await bild('klein');
      const ok = r.lfm17 && r.lfm8a1 && !r.kat && !r.tiel && !r.gemma12 && !r.lfm24 && r.m350 && r.warnClaude && !r.warnShell && !r.warnGut && r.warnA1
        && /has only 1\.7B parameters – too small for Claude Code/.test(r.text) && /only uses 1B at a time – too small for OpenCode/.test(r.textA1) && /like /.test(r.text);
      console.log('KLEIN', ok ? 'ok' : 'FEHLT', JSON.stringify(r));
      await js(`window.api.models().then((l) => { liste = l; }); 1`);
    }
    if (was.includes('saview')) {
      // Subagents im Fenster: der Proxy erkennt sie an den Anfragen (hier im Format von Claude Code) – Chip, Split, frei, aus
      const http = require('http');
      let frei = null;
      const tor = new Promise((ok) => { frei = ok; });
      const sse = async (r, ev, vorEnde) => {
        r.writeHead(200, { 'content-type': 'text/event-stream' });
        const schick = (e) => r.write('event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n');
        ev.forEach(schick);
        if (vorEnde) await vorEnde;
        schick({ type: 'message_delta', delta: { stop_reason: 'x' }, usage: { output_tokens: 20 } });
        schick({ type: 'message_stop' });
        r.end();
      };
      const text = (t) => [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } }, { type: 'content_block_stop', index: 0 }];
      const tool = (name, input) => [{ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name, input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 1 }];
      const start = { type: 'message_start', message: { usage: { input_tokens: 50, output_tokens: 1 } } };
      const fake = http.createServer(async (q, r) => {
        let b = '';
        for await (const x of q) b += x;
        if (!q.url.includes('/v1/messages')) return r.end('{}');
        const j = JSON.parse(b), erste = String(j.messages[0].content);
        if (/^MAIN/.test(erste)) return sse(r, [start, ...text('Splitting the work.'), ...tool('Task', { description: 'two parts' })]);
        if (j.messages.length === 1) return sse(r, [start, ...text('Looking at the code for: ' + erste), ...tool('Read', { file_path: /TODO/.test(erste) ? 'src/todo.js' : 'src/test.js' })], tor);
        return sse(r, [start, ...text('Finished: ' + erste)]);
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      const altOllama = cfg.backends.ollama;
      cfg.backends.ollama = `http://127.0.0.1:${fake.address().port}`;
      await js(`zeigeTerminal(); starteSitzung({ tool: 'shell' }); 1`); await warte(1500);
      const k = await js('sitzung.kennung');
      const post = (system, messages) => fetch(`http://127.0.0.1:${cfg.port}/s/${k}/ollama/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'testcoder', stream: true, max_tokens: 100, system, tools: [{ name: 'Read', input_schema: { type: 'object' } }], messages }) }).then((x) => x.text());
      const art = (a) => js(`cfg.clis = { ...(cfg.clis || {}), shell: { subagenten: '${a}' } }; zeichneSa(); 1`);
      const e = {};
      await post('You are the main agent', [{ role: 'user', content: 'MAIN build the game' }]);
      const p1 = post('You are an agent for the CLI', [{ role: 'user', content: 'Find all TODO comments' }]);
      const p2 = post('You are an agent for the CLI', [{ role: 'user', content: 'Write the unit tests' }]);
      await warte(700);
      await art('chip'); await warte(200);
      e.chip = await js(`!saChip.classList.contains('versteckt') && saChip.textContent`);
      await js(`saChip.click(); 1`); await warte(300);
      e.pop = await js(`saPop.querySelectorAll('.sa-karte').length + '|' + [...saPop.querySelectorAll('.sa-titel')].map((x) => x.textContent).sort().join(',') + '|' + /▸ Read\\s+src\\/todo\\.js/.test(saPop.textContent)`);
      await bild('sa-chip');
      await art('split'); await warte(500);
      e.split = await js(`document.querySelector('#terms').classList.contains('sa-split') + '|' + saSeite.querySelectorAll('.sa-karte').length + '|' + (el.getBoundingClientRect().width < document.querySelector('#terms').getBoundingClientRect().width * 0.55) + '|' + saPop.classList.contains('versteckt')`);
      await bild('sa-split');
      await art('frei'); await warte(500);
      e.frei = await js(`saFrei.querySelectorAll('.sa-karte').length + '|' + [...saFrei.querySelectorAll('.sa-karte')].every((x) => x.style.left && x.style.width) + '|' + !document.querySelector('#terms').classList.contains('sa-split')`);
      await bild('sa-frei');
      await art('aus'); await warte(300);
      e.aus = await js(`saChip.classList.contains('versteckt') && saSeite.classList.contains('versteckt') && saFrei.classList.contains('versteckt') && !saFrei.querySelector('.sa-karte')`);
      frei();
      await Promise.all([p1, p2]);
      await post('You are an agent for the CLI', [{ role: 'user', content: 'Find all TODO comments' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'y' }]);
      await post('You are an agent for the CLI', [{ role: 'user', content: 'Write the unit tests' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'y' }]);
      await art('chip'); await warte(300);
      e.fertig = await js(`saChip.textContent`);
      e.weg = await js(`saEingabe.set(sitzung.kennung, Date.now() + 1); zeichneSa(); saChip.classList.contains('versteckt')`);
      await js(`cfg.clis.shell = undefined; delete cfg.clis.shell; oeffneEinstellungen('clis')`); await warte(600);
      e.einst = await js(`document.querySelectorAll('.cli-karte[data-cli="glowline"] .sa-wahl').length + '|' + (document.querySelector('.cli-karte[data-cli="glowline"] .sa-wahl.an') || {}).textContent`);
      await bild('sa-einst');
      await js(`schliesseBib(); 1`);
      cfg.backends.ollama = altOllama;
      fake.close();
      const ok = /^2 subagents running/.test(e.chip) && e.pop === '2|Find all TODO comments,Write the unit tests|true' && e.split === 'true|2|true|true'
        && e.frei === '2|true|true' && e.aus && /^2 subagents done/.test(e.fertig) && e.weg && e.einst === '4|Chip';
      console.log('SA VIEW', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('blase')) {
      // Bubble oben am Bildschirm: arbeitet (mit Werkzeug), Freigabe-Frage am Bildschirm-Text erkannt + per Klick beantwortet, fertig, Fokus, Einstellung
      const http = require('http');
      let frei = null;
      const tor = new Promise((ok) => { frei = ok; });
      const sse = async (r, ev, vorEnde) => {
        r.writeHead(200, { 'content-type': 'text/event-stream' });
        const schick = (x) => r.write('event: ' + x.type + '\ndata: ' + JSON.stringify(x) + '\n\n');
        schick({ type: 'message_start', message: { usage: { input_tokens: 50, output_tokens: 1 } } });
        if (vorEnde) await vorEnde;
        ev.forEach(schick);
        schick({ type: 'message_delta', delta: { stop_reason: 'x' }, usage: { output_tokens: 20 } });
        schick({ type: 'message_stop' });
        r.end();
      };
      const text = (t) => [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } }, { type: 'content_block_stop', index: 0 }];
      const tool = (name, input) => [{ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name, input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 1 }];
      const fake = http.createServer(async (q, r) => {
        let b = '';
        for await (const x of q) b += x;
        if (!q.url.includes('/v1/messages')) return r.end('{}');
        const j = JSON.parse(b);
        if (j.messages.length === 1) return sse(r, [...text('Reading the game.'), ...tool('Read', { file_path: 'src/game.js' })], tor);
        return sse(r, text('All done.'));
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      const altOllama = cfg.backends.ollama;
      cfg.backends.ollama = `http://127.0.0.1:${fake.address().port}`;
      cfg.blase = 'immer';
      blase.fokusTest = false;
      await js(`zeigeTerminal(); starteSitzung({ tool: 'shell' }); 1`); await warte(1500);
      const k = await js('sitzung.kennung');
      blase.werkzeug(k, 'claude'); // so tun, als liefe Claude Code im Tab
      const post = (messages) => fetch(`http://127.0.0.1:${cfg.port}/s/${k}/ollama/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'testcoder', stream: true, max_tokens: 100, system: 'You are the main agent', tools: [{ name: 'Read', input_schema: { type: 'object' } }], messages }) }).then((x) => x.text());
      const bj = (code) => blase.w.webContents.executeJavaScript(code);
      const bildB = async (n) => { try { const img = await blase.w.webContents.capturePage(); fs.writeFileSync(path.join(ordner, n + '.png'), img.toPNG()); } catch {} };
      const e = {};
      const p1 = post([{ role: 'user', content: 'Build the game' }]);
      await warte(2000);
      let z = blase.anzeige();
      e.denkt = z.art + '|' + z.name + '|' + z.unter;
      frei();
      await p1; await warte(900);
      z = blase.anzeige();
      e.werkzeug = z.art + '|' + z.unter;
      e.dom = await bj(`document.getElementById('b').className + '|' + document.querySelector('.name').textContent + '|' + document.querySelector('.unter').textContent`);
      e.sichtbar = blase.sichtbar;
      await bildB('blase-arbeitet');
      // Freigabe-Frage wie bei Claude Code
      blase.schirm(k, '\x1b[2J\x1b[1;1H Bash command\r\n\r\n   npm test\r\n   Run the tests\r\n\r\n Do you want to proceed?\r\n \u276f 1. Yes\r\n   2. Yes, and don\'t ask again for npm test commands\r\n   3. No, and tell Claude what to do differently (esc)\r\n');
      await warte(1200);
      z = blase.anzeige();
      e.frage = z.art + '|' + z.titel + '|' + z.info;
      e.frageDom = await bj(`document.getElementById('b').className + '|' + document.querySelector('.name').textContent + '|' + [...document.querySelectorAll('button.wahl')].map((x) => x.textContent).join(',')`);
      await bildB('blase-frage');
      // Klicks: Maus ueber dem Allow-Knopf -> trifft die Form, daneben (durchsichtig) -> nicht
      await warte(200);
      const kb = await bj(`(() => { const r = document.querySelector('button.wahl.haupt').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const wb = blase.w.getBounds();
      e.treffer = !!blase.form && blase.trifft({ x: wb.x + kb.x, y: wb.y + kb.y }) && !blase.trifft({ x: wb.x + 3, y: wb.y + 200 });
      // Glowline verlassen: das Terminal meldet „Fokus weg“ (ESC[O) – die Frage muss bleiben
      await js(`window.api.write(sitzung.id, '\\x1b[O'); window.api.write(sitzung.id, '\\x1b[I'); 1`); await warte(500);
      e.fokusMeldung = blase.anzeige().art === 'frage';
      await bj(`document.querySelector('button.wahl.haupt').click(); 1`); await warte(500);
      e.antwort = !!blase.letzteAntwort && blase.letzteAntwort.taste === '\r' && blase.letzteAntwort.tab === k && blase.anzeige().art !== 'frage';
      // Haupt-Agent antwortet ohne Werkzeug: fertig
      await post([{ role: 'user', content: 'Build the game' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'y' }]);
      await warte(600);
      e.nachlauf = blase.anzeige().art === 'arbeitet'; // noch nicht „fertig“ – oft geht es gleich weiter
      await warte(2600);
      z = blase.anzeige();
      e.fertig = z.art + '|' + z.titel;
      await bildB('blase-fertig');
      // Klick auf den Tropfen („click to open“) holt Glowline nach vorne
      blase.geoeffnet = null;
      await bj(`document.getElementById('b').click(); 1`); await warte(400);
      e.oeffnen = blase.geoeffnet === k;
      // in Glowline selbst: keine Bubble
      blase.fokusTest = true; blase.aendern();
      e.fokus = JSON.parse(blase.letzte).art === 'weg';
      blase.fokusTest = false; blase.aendern();
      // Einstellung: „Questions and done“ zeigt kein Arbeiten, „Off“ gar nichts
      const T = blase.tab(k);
      Object.assign(T, { laeuft: 1, seit: Date.now() - 5000, fertig: 0 });
      cfg.blase = 'fragen'; blase.aendern();
      e.nurFragen = JSON.parse(blase.letzte).art === 'weg';
      cfg.blase = 'immer'; blase.aendern();
      e.immer = JSON.parse(blase.letzte).art === 'arbeitet';
      Object.assign(T, { laeuft: 0, seit: 0 });
      cfg.blase = 'aus'; blase.frage(k, { titel: 'Run it?', optionen: [{ text: 'Yes', taste: 'y' }] });
      e.aus = JSON.parse(blase.letzte).art === 'weg';
      cfg.blase = 'immer';
      // pro CLI: bei Claude Code aus -> keine Bubble, andere Werkzeuge bleiben
      cfg.clis = { ...(cfg.clis || {}), claude: { ...((cfg.clis || {}).claude || {}), blase: false } };
      blase.frage(k, { titel: 'Run it?', optionen: [{ text: 'Yes', taste: 'y' }] });
      e.cliAus = JSON.parse(blase.letzte).art === 'weg';
      cfg.clis.claude.blase = true; blase.aendern();
      e.cliAn = JSON.parse(blase.letzte).art === 'frage';
      delete cfg.clis.claude.blase;
      blase.frage(k, null);
      await js(`cliAuf.add('antigravity'); oeffneEinstellungen('clis')`); await warte(600);
      e.cliZeile = await js(`(() => { const k = document.querySelector('.cli-karte[data-cli="antigravity"]'); const h = k && k.querySelector('.blase-zeile input'); if (!h || !h.checked) return false; h.click(); return cfg.clis.antigravity.blase === false && /no bubble/.test(document.querySelector('.cli-karte[data-cli="antigravity"] .cli-kopf small').textContent); })()`);
      await bild('blase-cli');
      await js(`setzeCli('antigravity', { blase: true }); 1`);
      await js(`oeffneEinstellungen('allgemein')`); await warte(600);
      e.einst = await js(`[...document.querySelectorAll('#einst-inhalt select')].some((x) => x.value === 'immer' && [...x.options].some((o) => o.value === 'nurfragen')) && document.querySelectorAll('.blase-wahl').length === 2 && document.querySelector('.blase-wahl.an').dataset.stil === 'insel'`);
      await bild('blase-einst');
      {
        // Reihenfolge-Chips: Pfeile, Punkt und Name genau auf der Mitte des Chips
        const m = await js(`(() => { const c = document.querySelector('.ae-punkt'); if (!c) return null; const b = c.getBoundingClientRect(), mitte = (b.top + b.bottom) / 2;
          return { hoehe: Math.round(b.height), versatz: Math.max(...[...c.children].map((e) => { const r = e.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - mitte); })) }; })()`);
        console.log('AMPEL CHIPS MITTIG', m && m.hoehe === 30 && m.versatz <= 0.5 ? 'ok' : 'FEHLT', JSON.stringify(m));
      }
      await js(`schliesseBib(); 1`);
      // Vorschau-Knopf spielt den Ablauf auch, wenn Glowline vorne ist
      blase.fokusTest = true; blase.vorschau(); await warte(300);
      e.vorschau = JSON.parse(blase.letzte).art === 'arbeitet';
      blase.geoeffnet = null; blase.klick({ aktion: 'oeffnen', tab: 'demo' });
      e.vorschauOeffnen = blase.geoeffnet === '' && !blase.demo;
      // Aussehen „Tropfen“: faellt herunter und schwebt (nicht mit der Kante verbunden)
      cfg.blaseStil = 'tropfen'; blase.fokusTest = false;
      blase.frage(k, { titel: 'Create game.js?', info: 'new file · 120 lines', optionen: [{ text: 'Yes', taste: 'y' }, { text: 'Yes, always', taste: 'a' }, { text: 'No', taste: 'n' }] });
      for (const [i, t] of [[1, 60], [2, 120], [3, 110], [4, 90]]) { /* Einzelbilder vom Fallen */ await warte(t); await bildB('blase-fall-' + i); }
      e.faellt = await bj(`document.getElementById('b').className + '|' + document.body.className`);
      await warte(1100);
      e.tropfen = await bj(`(() => { const r = document.getElementById('b').getBoundingClientRect(); return document.getElementById('b').className + '|' + document.body.className + '|' + (r.top > 10); })()`);
      await bildB('blase-tropfen');
      blase.frage(k, null); await warte(400);
      cfg.blase = 'nurfragen'; Object.assign(T, { fertig: Date.now() }); blase.aendern();
      e.nurFragenModus = JSON.parse(blase.letzte).art === 'weg';
      cfg.blase = 'immer'; T.fertig = 0; delete cfg.blaseStil;
      delete blase.fokusTest;
      cfg.backends.ollama = altOllama;
      fake.close();
      const ok = e.denkt === 'arbeitet|Claude Code|thinking…' && e.werkzeug === 'arbeitet|▸ Read  src/game.js' && e.dom === 'arbeitet zeigt|Claude Code|▸ Read  src/game.js' && e.sichtbar
        && e.frage === 'frage|Do you want to proceed?|Run the tests' && e.frageDom === 'frage zeigt|Glowline needs your opinion|Deny,Allow' && e.antwort
        && e.fertig === 'fertig|Claude Code is done' && e.nachlauf && e.treffer && /^fall\|stil-tropfen/.test(e.faellt) && e.tropfen === 'frage zeigt|stil-tropfen|true' && e.nurFragenModus && e.fokusMeldung && e.oeffnen && e.vorschauOeffnen && e.fokus && e.nurFragen && e.immer && e.aus && e.cliAus && e.cliAn && e.cliZeile && e.einst && e.vorschau;
      console.log('BLASE', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('hfsuche')) {
      // Download-Seite: neue Suche leert das rechts gewaehlte Modell der alten Suche
      await js(`oeffneBib('laden')`);
      await warte(500);
      const r = await js(`(async () => {
        hf = { q: 'deepseek', laedt: false, ergebnisse: [{ repo: 'a/DeepSeek-R1-GGUF', downloads: 5 }], fehler: null, repo: 'a/DeepSeek-R1-GGUF', dateien: [] };
        const s = document.querySelector('#hf-suche'); s.value = 'deepseek'; zeichneLaden();
        const vorher = document.querySelector('#hf-details').textContent;
        s.value = 'qwen3 coder'; s.dispatchEvent(new Event('input'));
        const neu = document.querySelector('#hf-details').textContent;
        s.value = ''; s.dispatchEvent(new Event('input'));
        const leer = document.querySelector('#hf-details').textContent;
        return { vorher: /DeepSeek-R1/.test(vorher), neu: !/DeepSeek-R1/.test(neu), leer: !/DeepSeek-R1/.test(leer) };
      })()`);
      await bild('hfsuche');
      console.log('HF SUCHE', r.vorher && r.neu && r.leer ? 'ok' : 'FEHLT', JSON.stringify(r));
    }
    if (was.includes('clis')) {
      // ⚙ Settings → CLIs: Themes landen nur in Glowlines Tabs, Claude Code getweakt fuer lokale Modelle, Designs fuer gl
      const e = {};
      const vorher = JSON.parse(JSON.stringify(cfg.clis));
      const letzte = (b) => String(b.args[b.args.length - 1] || '');
      cfg.clis = mische(cfg.clis, { claude: { theme: 'light', lokal: true }, codex: { theme: 'dracula' }, opencode: { theme: 'tokyonight' }, qwen: { theme: 'Dracula' } });
      const ud = app.getPath('userData');
      const cl = await baueBefehl('claude', 'ollama,qwen3:8b', 'tabT', '');
      e.claudeDa = !cl.fehlt;
      if (e.claudeDa) {
        const z = letzte(cl);
        e.tools = z.includes(q('--tools=Bash,Read,Edit,Write,Glob,Grep'));
        e.prompt = z.includes('--system-prompt-file') && /You are Claude Code/.test(fs.readFileSync(path.join(ud, 'claude-lokal.md'), 'utf8'));
        e.theme = JSON.parse(fs.readFileSync(path.join(ud, 'claude-settings.json'), 'utf8')).theme === 'light';
        const wo = await baueBefehl('claude', 'abo,claude-sonnet-4-5', 'tabT', '');
        e.wolkeOhne = !/--tools=/.test(letzte(wo));
        cfg.clis.claude.lokal = false;
        e.ohne = !/--tools=|--system-prompt-file/.test(letzte(await baueBefehl('claude', 'ollama,qwen3:8b', 'tabT', '')));
      }
      const cx = await baueBefehl('codex', 'ollama,qwen3:8b', 'tabT', '');
      e.codex = !!cx.fehlt || letzte(cx).includes(`tui.theme=''dracula''`);
      const oc = await baueBefehl('opencode', 'ollama,qwen3:8b', 'tabT', '');
      e.opencode = !!oc.fehlt || (JSON.parse(oc.env.OPENCODE_CLI_CONFIG_CONTENT || '{}').theme || {}).name === 'tokyonight';
      const qw = await baueBefehl('qwen', 'ollama,qwen3:8b', 'tabT', '');
      e.qwen = !!qw.fehlt || JSON.parse(fs.readFileSync(qw.env.QWEN_CODE_SYSTEM_SETTINGS_PATH, 'utf8')).ui.theme === 'Dracula';
      cfg.clis.codex.theme = 'x" ; calc ; "';
      e.boese = !/calc/.test(letzte(await baueBefehl('codex', 'ollama,qwen3:8b', 'tabT', '')));
      cfg.clis = mische(cfg.clis, { claude: { theme: '' }, codex: { theme: '' }, opencode: { theme: '' }, qwen: { theme: '' } });
      // Start-Modus je CLI: landet als Argument (bzw. bei OpenCode in der Konfiguration) im Startbefehl
      cfg.clis = mische(cfg.clis, { claude: { modus: 'auto' }, codex: { modus: 'plan' }, qwen: { modus: 'edits' }, opencode: { modus: 'plan' }, glowline: { modus: 'auto' } });
      const mc = await baueBefehl('claude', 'ollama,qwen3:8b', 'tabT', '');
      e.modusClaude = !!mc.fehlt || letzte(mc).includes('--dangerously-skip-permissions');
      const mx = await baueBefehl('codex', 'ollama,qwen3:8b', 'tabT', '');
      e.modusCodex = !!mx.fehlt || letzte(mx).includes('--sandbox read-only');
      const mq = await baueBefehl('qwen', 'ollama,qwen3:8b', 'tabT', '');
      e.modusQwen = !!mq.fehlt || letzte(mq).includes('--approval-mode auto-edit');
      const mo = await baueBefehl('opencode', 'ollama,qwen3:8b', 'tabT', '');
      e.modusOpencode = !!mo.fehlt || JSON.parse(mo.env.OPENCODE_CONFIG_CONTENT).default_agent === 'plan';
      const mg = await baueBefehl('glowline', 'ollama,qwen3:8b', 'tabT', '');
      e.modusGl = mg.args.join(' ').endsWith('--eingebettet --modus auto --modell ollama,qwen3:8b') && (await baueBefehl('glowline', '', 'tabT', '')).args.join(' ').endsWith('--eingebettet --modus auto');
      cfg.clis.glowline.modus = 'edits'; // gibt es bei Glowline Code nicht -> normal
      e.modusFalsch = (await baueBefehl('glowline', '', 'tabT', '')).args.join(' ').endsWith('--eingebettet');
      cfg.clis.claude.modus = '';
      const mn = await baueBefehl('claude', 'ollama,qwen3:8b', 'tabT', '');
      e.modusNormal = !!mn.fehlt || !/--dangerously|--permission-mode/.test(letzte(mn));
      cfg.clis = mische(cfg.clis, { codex: { modus: '' }, qwen: { modus: '' }, opencode: { modus: '' }, glowline: { modus: '' } });
      // LM Studio: Modelle mit grossem Kontext laden (nicht mit LM Studios Standard von 32k), vor jeder Anfrage pruefen
      {
        const lmVorher = cfg.backends.lmstudio;
        const lm = { state: 'not-loaded', ctx: null, anfragen: 0 };
        const aufrufe = [];
        let scheitern = 0;
        lmsAttrappe = (a) => {
          aufrufe.push(a.join(' '));
          if (a[0] === 'unload') { lm.state = 'not-loaded'; lm.ctx = null; return 'ok'; }
          if (scheitern > 0) { scheitern--; return 'not enough memory'; }
          lm.state = 'loaded'; lm.ctx = +a[a.indexOf('-c') + 1]; return 'ok';
        };
        const fake = require('http').createServer((q, r) => {
          if (q.url === '/api/v0/models') return r.end(JSON.stringify({ data: [{ id: 'qwen/qwen4-35b-a3b', type: 'vlm', state: lm.state, max_context_length: 1048576, loaded_context_length: lm.ctx || undefined }] }));
          if (q.url.startsWith('/v1/messages?kaputt')) {
            r.writeHead(200, { 'content-type': 'text/event-stream' });
            r.write('event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":5,"output_tokens":0}}}\n\n');
            r.write('event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n');
            r.write('event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Jetzt render.js:"}}\n\n');
            setTimeout(() => r.end('event: error\ndata: {"type":"error","error":{"type":"api_error","message":"Failed to generate a valid tool call."}}\n\n'), 300);
            return;
          }
          if (q.url.startsWith('/v1/messages')) {
            r.writeHead(200, { 'content-type': 'text/event-stream' });
            r.write('event: message_start\ndata: {"type":"message_start"}\n\n');
            setTimeout(() => { r.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"content\\":\\"ganze Datei\\"}"}}\n\n'); r.end('event: message_stop\ndata: {"type":"message_stop"}\n\n'); }, 1500);
            return;
          }
          if (q.url.startsWith('/v1/chat/completions?voll')) {
            r.writeHead(200, { 'content-type': 'text/event-stream' });
            const m = 'Engine protocol predict stream returned an error: {"code":500,"message":"Context size has been exceeded.","type":"server_error"}';
            return r.end('event: error\ndata: ' + JSON.stringify({ error: { message: m }, message: m }) + '\n\n');
          }
          if (q.url.startsWith('/v1/chat/completions?langsam')) {
            lm.aktiv = (lm.aktiv || 0) + 1; lm.maxAktiv = Math.max(lm.maxAktiv || 0, lm.aktiv);
            q.resume();
            return setTimeout(() => { lm.aktiv--; r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"choices":[{"message":{"role":"assistant","content":"ok"}}]}'); }, 500);
          }
          lm.anfragen++;
          r.writeHead(200, { 'content-type': 'application/json' });
          r.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
        });
        await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
        cfg.backends.lmstudio = 'http://127.0.0.1:' + fake.address().port;
        lmKontext.clear(); lmGeprueft.clear();
        e.lmListe = ((await lmModelle(cfg.backends.lmstudio)) || [])[0]?.ctx === 131072; // nicht 1 Mio.
        // Anfrage ueber den Proxy: Modell nicht geladen -> mit 128k laden, dann erst weiterreichen
        const frage = () => fetch(`http://127.0.0.1:${cfg.port}/s/tabT/lmstudio/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [{ role: 'user', content: 'hi' }] }) }).then((x) => x.text());
        await frage();
        e.lmLaden = aufrufe.join('|') === 'load qwen/qwen4-35b-a3b -y -c 131072' && lm.anfragen === 1;
        // LM Studio hat es inzwischen selbst mit 32k neu geladen -> entladen und wieder gross laden
        lm.ctx = 32000; lmGeprueft.clear(); aufrufe.length = 0;
        await frage();
        e.lmNeu = aufrufe.join('|') === 'unload qwen/qwen4-35b-a3b|load qwen/qwen4-35b-a3b -y -c 131072' && lm.ctx === 131072;
        // gleich danach: nicht nochmal pruefen
        aufrufe.length = 0; await frage();
        e.lmRuhe = !aufrufe.length && lm.anfragen === 3;
        // 128k passt nicht in den Speicher -> naechste Stufe 96k, und Claude Code bekommt die echte Groesse
        lm.state = 'not-loaded'; lm.ctx = null; lmGeprueft.clear(); aufrufe.length = 0; scheitern = 1;
        await lmBereit('qwen/qwen4-35b-a3b');
        e.lmKleiner = aufrufe.join('|') === 'load qwen/qwen4-35b-a3b -y -c 131072|load qwen/qwen4-35b-a3b -y -c 98304' && lm.ctx === 98304;
        const lc = await baueBefehl('claude', 'lmstudio,qwen/qwen4-35b-a3b', 'tabT', '');
        // 128k (wie beim Nutzer): Fenster = ganzer Kontext als reine Zahl, ohne die alte 70-%-Grenze; alte "100k" werden umgerechnet
        lmKontext.set('qwen/qwen4-35b-a3b', 131072);
        const pctVorher = cfg.claude.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, fensterVorher = cfg.claude.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
        const ausVorher = cfg.claude.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS;
        Object.assign(cfg.claude.env, { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '70', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100k', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '16000' });
        const lc128 = await baueBefehl('claude', 'lmstudio,qwen/qwen4-35b-a3b', 'tabT', '');
        cfg.claude.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = ausVorher;
        e.lmAusgabe = !!lc128.fehlt || lc128.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS === '32000';
        const lcOl = await baueBefehl('claude', 'ollama,qwen3.5:9b', 'tabT', '');
        Object.assign(cfg.claude.env, { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: pctVorher, CLAUDE_CODE_AUTO_COMPACT_WINDOW: fensterVorher });
        lmKontext.set('qwen/qwen4-35b-a3b', 98304);
        e.lmClaude = !!lc.fehlt || (lc.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS === '96000' && lc.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === '96000'
          && lc128.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS === '128000' && lc128.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === '128000' && !('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE' in lc128.env)
          && lcOl.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === '100000' && lcOl.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE === '70');
        // 128k hat nicht gepasst: nicht bei jeder Anfrage nochmal versuchen
        lmGeprueft.clear(); aufrufe.length = 0;
        await lmBereit('qwen/qwen4-35b-a3b');
        e.lmBleibt = !aufrufe.length;
        // Stufe 256k gewaehlt -> gross neu laden, Claude Code bekommt 256000; dann 32k -> wieder klein
        cfg.lmKontext = '262144'; lmGeprueft.clear(); lmZuGross.clear(); aufrufe.length = 0;
        await lmBereit('qwen/qwen4-35b-a3b');
        const l2 = await baueBefehl('claude', 'lmstudio,qwen/qwen4-35b-a3b', 'tabT', '');
        e.lm256 = aufrufe.join('|') === 'unload qwen/qwen4-35b-a3b|load qwen/qwen4-35b-a3b -y -c 262144' && (!!l2.fehlt || l2.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS === '256000');
        cfg.lmKontext = '32768'; lmGeprueft.clear(); aufrufe.length = 0;
        await lmBereit('qwen/qwen4-35b-a3b');
        e.lm32 = aufrufe.join('|') === 'unload qwen/qwen4-35b-a3b|load qwen/qwen4-35b-a3b -y -c 32768';
        // Regler unten (Klick auf "Prompt"): 96k waehlen -> sofort entladen + mit 96k laden, Anzeige sagt es
        aufrufe.length = 0;
        await js(`if (bibOffen()) schliesseBib(); zeigeTerminal(); 1`); await warte(400);
        await js(`cfg.lmKontext = '32768'; kontextRegler(); 1`); await warte(300);
        const kpOffen = await js(`!$('#kontext-pop').classList.contains('versteckt') && $('#kp-stufen').textContent === '32k64k96k128k192k256k' && $('#kp-regler').value === '0'`);
        await js(`kpSetzen(98304).then(() => window.__kp = 1); 1`);
        for (let i = 0; i < 40 && !(await js(`window.__kp === 1`)); i++) await warte(100);
        await warte(200); await bild('lm-kontext-regler');
        const kpStand = await js(`$('#kp-stand').textContent + '|' + $('#kp-stand').className + '|' + $('#kp-regler').value`);
        await js(`schliesseMenues(); delete window.__kp; 1`);
        e.lmRegler = kpOffen && aufrufe.join('|') === 'unload qwen/qwen4-35b-a3b|load qwen/qwen4-35b-a3b -y -c 98304' && kpStand === 'qwen4-35b-a3b now has 96k|kp-stand ok|2' && cfg.lmKontext === '98304';
        console.log('LM REGLER', e.lmRegler ? 'ok' : 'FEHLT ' + JSON.stringify({ kpOffen, aufrufe, kpStand, lmKontext: cfg.lmKontext }));
        delete cfg.lmKontext; lmZuGross.clear();
        // lange Stille mitten in der Antwort: Glowline schickt Pings (sonst legt Claude Code nach ~6 min auf), nur zwischen Ereignissen
        proxy.pingMs = 300; lmGeprueft.set('qwen/qwen4-35b-a3b', Date.now());
        const still = await fetch(`http://127.0.0.1:${cfg.port}/s/tabT/lmstudio/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', stream: true, max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }) }).then((x) => x.text());
        proxy.pingMs = 0;
        // Werkzeug-Aufruf an max_tokens abgeschnitten: statt "event: error" ein sauberes Ende mit max_tokens (Claude Code macht dann weiter)
        const kaputt = await fetch(`http://127.0.0.1:${cfg.port}/s/tabT/lmstudio/v1/messages?kaputt=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', stream: true, max_tokens: 32000, messages: [{ role: 'user', content: 'hi' }] }) }).then((x) => x.text());
        const kEr = kaputt.split('\n\n').filter(Boolean).map((x) => { try { return JSON.parse(x.split('\ndata: ')[1]); } catch { return null; } });
        e.lmRettung = !/event: error/.test(kaputt) && /Jetzt render\.js/.test(kaputt)
          && kEr.slice(-3).map((d) => d && d.type).join(',') === 'content_block_stop,message_delta,message_stop'
          && kEr[kEr.length - 2].delta.stop_reason === 'max_tokens' && kEr[kEr.length - 3].index === 0;
        if (!e.lmRettung) console.log('RETTUNG', JSON.stringify(kaputt));
        const ereignisse = still.split('\n\n').filter(Boolean);
        e.lmPing = ereignisse.filter((x) => x === 'event: ping\ndata: {"type": "ping"}').length >= 2 && /ganze Datei/.test(still) && ereignisse.every((x) => /^event: [a-z_]+\ndata: \{/.test(x)) && /message_stop/.test(ereignisse[ereignisse.length - 1]);
        // "Context size has been exceeded." bekommt Woerter, an denen OpenCode/Claude Code einen Kontext-Ueberlauf erkennen
        const lmPost = (art, inhalt) => fetch(`http://127.0.0.1:${cfg.port}/s/tabT/lmstudio/v1/chat/completions?${art}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', stream: art === 'voll', max_tokens: 16000, messages: [{ role: 'user', content: inhalt }] }) }).then((x) => x.text());
        lmKontext.set('qwen/qwen4-35b-a3b', 98304); lmGeprueft.set('qwen/qwen4-35b-a3b', Date.now());
        const voll = await lmPost('voll', 'hi');
        // geteilter Kontext: zwei grosse Anfragen (je ~60k) passen nicht zusammen in 96k -> nacheinander; zwei kleine gleichzeitig
        const gross = 'x'.repeat(210000);
        lm.maxAktiv = 0; await Promise.all([lmPost('langsam', gross), lmPost('langsam', gross)]); const maxGross = lm.maxAktiv;
        lm.maxAktiv = 0; await Promise.all([lmPost('langsam', 'a'), lmPost('langsam', 'b')]); const maxKlein = lm.maxAktiv;
        const belegt = JSON.stringify([...proxy.lmBelegt.values()]);
        const ocB = await baueBefehl('opencode', 'lmstudio,qwen/qwen4-35b-a3b', 'tabT', '');
        let ocOpt = null; try { ocOpt = JSON.parse(ocB.env.OPENCODE_CONFIG_CONTENT).provider.glowline.options; } catch {}
        const ocFrist = !!ocB.fehlt || (!!ocOpt && ocOpt.timeout === false && ocOpt.headerTimeout === false);
        e.lmVoll = /Context size has been exceeded \(context window exceeded, prompt is too long/.test(voll) && maxGross === 1 && maxKlein === 2 && belegt === '[{"summe":0,"laeuft":0,"warte":[]}]' && ocFrist;
        console.log('LM KONTEXT TEILEN', e.lmVoll ? 'ok' : 'FEHLT ' + JSON.stringify({ voll: voll.slice(0, 300), maxGross, maxKlein, belegt, ocFrist, ocOpt }));
        lmsAttrappe = null; cfg.backends.lmstudio = lmVorher; lmKontext.clear(); lmGeprueft.clear();
        fake.close();
      }
      // Einstellungsseite: 5 aufklappbare CLIs, Design waehlen speichert und aendert die Vorschau
      await js(`oeffneEinstellungen('clis')`);
      await warte(800);
      e.karten = await js(`document.querySelectorAll('#einst-inhalt .cli-karte').length`);
      e.namen = await js(`[...document.querySelectorAll('#einst-inhalt .cli-kopf b')].map((b) => b.textContent).join('|')`);
      e.glAuf = await js(`!!document.querySelector('.cli-karte[data-cli="glowline"].auf select')`); // Glowline Code ist offen
      const farbeVor = await js(`(document.querySelector('.cli-vorschau .s-kw') || {}).style ? document.querySelector('.cli-vorschau .s-kw').style.color : ''`);
      await js(`(() => { const w = document.querySelector('.cli-karte[data-cli="glowline"] select'); w.value = 'dracula'; w.dispatchEvent(new Event('change')); })()`);
      await warte(500);
      e.design = cfg.clis.glowline.design === 'dracula';
      const farbeNach = await js(`document.querySelector('.cli-vorschau .s-kw').style.color`);
      e.vorschau = !!farbeVor && farbeVor !== farbeNach;
      await js(`document.querySelector('#einst-inhalt .cli-karte[data-cli="claude"] .cli-kopf').click()`);
      await warte(400);
      e.haken = await js(`!!document.querySelector('.cli-karte[data-cli="claude"] input[type=checkbox]')`);
      await js(`(() => { const h = document.querySelector('.cli-karte[data-cli="claude"] input[type=checkbox]'); h.checked = true; h.dispatchEvent(new Event('change')); })()`);
      await warte(400);
      e.hakenGespeichert = cfg.clis.claude.lokal === true;
      e.zusammenfassung = /local tweak/i.test(await js(`document.querySelector('.cli-karte[data-cli="claude"] .cli-kopf small').textContent`));
      // Start-Modus in der Karte waehlen
      e.modusZeile = await js(`[...document.querySelectorAll('.cli-karte[data-cli="claude"] .modus-zeile option')].map((o) => o.value).join(',')`);
      await js(`(() => { const w = document.querySelector('.cli-karte[data-cli="claude"] .modus-zeile select'); w.value = 'edits'; w.dispatchEvent(new Event('change')); })()`);
      await warte(400);
      e.modusGespeichert = cfg.clis.claude.modus === 'edits' && /accept edits/i.test(await js(`document.querySelector('.cli-karte[data-cli="claude"] .cli-kopf small').textContent`));
      e.glModi = await js(`[...document.querySelectorAll('.cli-karte[data-cli="glowline"] .modus-zeile option')].map((o) => o.value).join(',')`);
      await bild('clis');
      // gl bekommt das Design ueber /status (wechselt live)
      const tj = JSON.parse(fs.readFileSync(path.join(ud, 'terminal.json'), 'utf8'));
      const st = await fetch(`http://127.0.0.1:${tj.port}/status`, { headers: { 'x-glowline': tj.schluessel } }).then((r) => r.json());
      e.glStatus = st.design === 'dracula';
      cfg.clis = vorher; speichereConfig();
      const ok = e.glAuf && (!e.claudeDa || (e.tools && e.prompt && e.theme && e.wolkeOhne && e.ohne)) && e.codex && e.opencode && e.qwen && e.boese && e.karten === 6
        && e.namen === 'Glowline Code|Claude Code|Codex|OpenCode|Qwen Code|Antigravity' && e.design && e.vorschau && e.haken && e.hakenGespeichert && e.zusammenfassung && e.glStatus
        && e.modusClaude && e.modusCodex && e.modusQwen && e.modusOpencode && e.modusGl && e.modusFalsch && e.modusNormal
        && e.modusZeile === ',edits,auto,plan' && e.modusGespeichert && e.glModi === ',auto,plan'
        && e.lmListe && e.lmLaden && e.lmNeu && e.lmRuhe && e.lmKleiner && e.lmClaude && e.lmBleibt && e.lm256 && e.lm32 && e.lmPing && e.lmRettung && e.lmAusgabe && e.lmVoll;
      console.log('CLIS', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('kette')) {
      // Cloud-Kette: Anbieter A am Limit (429) -> B antwortet; B faellt aus -> lokaler Notnagel C; alle weg -> 503
      const e = {};
      const http = require('http');
      const zaehler = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0 };
      const fake = http.createServer((q, r) => {
        const id = q.url.split('/')[1];
        zaehler[id]++;
        let body = '';
        q.on('data', (d) => { body += d; });
        q.on('end', () => {
          try { e['modell_' + id] = JSON.parse(body).model; e['verlauf_' + id] = JSON.parse(body).messages.length; e['re_' + id] = 'reasoning_effort' in JSON.parse(body); } catch {}
          if (id === 'a') { r.writeHead(429, { 'content-type': 'application/json', 'retry-after': '120' }); return r.end('{"error":{"message":"rate limit"}}'); }
          if (id === 'd') { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"Unrecognized request argument supplied: foo"}}'); }
          if (id === 'e') { r.writeHead(429, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"Rate limit exceeded: free-models-per-day"}}'); }
          if (id === 'f') { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"API key not valid. Please pass a valid API key."}}'); }
          if (id === 'b' && zaehler.b > 1) { r.writeHead(500, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"down"}}'); }
          r.writeHead(200, { 'content-type': 'text/event-stream' });
          r.end(`data: {"choices":[{"delta":{"content":"hi from ${id}"}}]}\n\ndata: [DONE]\n\n`);
        });
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      const fp = fake.address().port;
      const hinweise = [];
      const altMelden = kette.melden;
      kette.melden = (x) => hinweise.push(x);
      const vorher = cfg.kette;
      kette.test = [
        { backend: 'fa', model: 'm-a', name: 'Provider A', basis: `http://127.0.0.1:${fp}/a` },
        { backend: 'fb', model: 'm-b', name: 'Provider B', basis: `http://127.0.0.1:${fp}/b` },
        { backend: 'fc', model: 'm-c', name: 'local c', wolke: false, basis: `http://127.0.0.1:${fp}/c` },
      ];
      const frage = async () => {
        const r = await fetch(`http://127.0.0.1:${cfg.port}/s/tK/kette/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'auto', stream: true, messages: [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }] }) });
        return r.status + '|' + (await r.text()).replace(/[\s\S]*"content":"([^"]*)"[\s\S]*/, '$1');
      };
      e.erste = await frage();
      e.kontext = e.verlauf_b === 3 && e.modell_b === 'm-b';
      e.hinweis1 = hinweise.length === 1 && hinweise[0].name === 'Provider B' && /Provider A: limit reached/.test(hinweise[0].grund);
      e.zweite = await frage();
      e.aGesperrt = zaehler.a === 1; // A wird bis zum Reset uebersprungen
      e.hinweis2 = hinweise.length === 2 && hinweise[1].lokal === true;
      e.dritte = await frage();
      e.ohneNeuenHinweis = hinweise.length === 2;
      // 400 (unbekanntes Feld): weiter ohne Sperre · Tageslimit (429 per-day): ganzer Anbieter gesperrt · falscher Schluessel als 400: ganzer Anbieter
      const C = kette.test[2];
      kette.test = [
        { backend: 'fd', model: 'm-d', name: 'Provider D', basis: `http://127.0.0.1:${fp}/d` },
        { backend: 'fe', model: 'm-e1', name: 'Provider E', basis: `http://127.0.0.1:${fp}/e` },
        { backend: 'fe', model: 'm-e2', name: 'Provider E', basis: `http://127.0.0.1:${fp}/e` },
        { backend: 'ff', model: 'm-f', name: 'Provider F', basis: `http://127.0.0.1:${fp}/f` },
        C,
      ];
      e.vierte = await frage();
      e.vierte2 = await frage();
      e.fehler400 = zaehler.d === 2; // 400 sperrt nicht
      e.tageslimit = zaehler.e === 1 && !!kette.gesperrt('fe,irgendwas'); // zweites Modell von E gar nicht erst versucht
      e.schluessel400 = zaehler.f === 1 && !!kette.gesperrt('ff,*');
      e.ohneNone = (await (async () => { kette.test = [{ backend: 'fg', model: 'm-g', name: 'Provider G', basis: `http://127.0.0.1:${fp}/g` }]; await fetch(`http://127.0.0.1:${cfg.port}/s/tK/kette/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'auto', reasoning_effort: 'none', messages: [{ role: 'user', content: 'x' }] }) }).then((r) => r.text()); return e.re_g === false; })());
      // GET (z. B. Modellliste) geht ans lokale Backend, nicht in die Kette
      e.get = (await fetch(`http://127.0.0.1:${cfg.port}/s/tK/kette/v1/models`).then((r) => r.status)) !== 503;
      kette.test = [kette.test[0], { backend: 'fa', model: 'm-a', name: 'Provider A', basis: `http://127.0.0.1:${fp}/a` }].slice(1);
      e.alleWeg = (await frage()).startsWith('503|');
      kette.test = null;
      // Ein/Aus: „Cloud chain“ im Modell-Menue nur wenn an
      cfg.kette = { modus: 'aus' };
      e.ausListe = !(await modellListe(true)).wolke.kette;
      e.ausAntwort = (await frage()).startsWith('503|');
      cfg.kette = { modus: 'nur-cloud' };
      const ml = await modellListe(true);
      e.anListe = Object.keys(ml.wolke)[0] === 'kette' && ml.wolke.kette.models[0].id === 'kette,auto';
      // Einstellungen: Models → Accounts zeigt die Kette mit allen Anbietern, kostenpflichtige aus
      cfg.kette = { modus: 'cloud-lokal' };
      await js(`oeffneBib('konten')`);
      await warte(1500);
      const zeilen = () => js(`document.querySelectorAll('#konten-liste .kette-zeile[data-anbieter]').length + '|' + document.querySelectorAll('#konten-liste .kette-zeile.aus').length + '|' + !!document.querySelector('.kette-lokal') + '|' + document.querySelector('.kette-kopf .kette-modi .an').dataset.modus`);
      e.zu = await zeilen(); // bezahlte zugeklappt
      await js(`document.querySelector('.kette-mehr').click()`); await warte(1200);
      e.seite = await zeilen();
      await js(`kettePaid = false; document.querySelector('.kette-zeile[data-anbieter="groq"] .k-schluessel')?.click()`); await warte(1200);
      e.keyFeld = await js(`!!document.querySelector('.kette-key input')`);
      await bild('kette');
      await js(`ketteSchluessel = ''; zeichneKonten()`); await warte(1200);
      await js(`document.querySelectorAll('.kette-zeile[data-anbieter] .k-pfeil')[1].click()`); // OpenRouter nach unten
      await warte(800);
      e.reihenfolge = (cfg.kette.reihenfolge || []).slice(0, 2).join(',') === 'gemini,openrouter';
      // Modell-Menue: Feld mit Modus-Knoepfen + Anbietern; Klick auf „Only cloud“ stellt um
      await js(`schliesseBib(); $('#modell-chip').click()`); await warte(1500);
      e.chip = await js(`modellAnzeige('kette,auto') + '|' + istWolkeId('kette,auto')`);
      e.mini = await js(`document.querySelectorAll('#m-kette .mk-modus option').length + '|' + document.querySelectorAll('#m-kette .mk-anbieter').length + '|' + !!document.querySelector('#m-kette .mk-zeile')`);
      await bild('kette-menue');
      await js(`(() => { const s = document.querySelector('#m-kette .mk-modus'); s.value = 'nur-cloud'; s.dispatchEvent(new Event('change')); })()`); await warte(1200);
      e.miniModus = cfg.kette.modus === 'nur-cloud' && await js(`document.querySelector('#m-kette .mk-modus').value === 'nur-cloud' && !$('#modelle').classList.contains('versteckt')`);
      await js(`schliesseMenues()`);
      const st = await kette.zustand();
      e.zustand = st.anbieter[0].id === 'gemini' && st.anbieter.find((a) => a.id === 'openai').an === false;
      // Claude Code bekommt "kette,auto" als Modell und den Proxy als Ziel
      const cl = await baueBefehl('claude', 'kette,auto', 'tabT', '');
      e.claude = !!cl.fehlt || String(cl.args[cl.args.length - 1]).includes('kette,auto');
      await js(`schliesseBib()`);
      // optional echt: keine Cloud-Schluessel -> die Kette landet beim lokalen Ollama (OpenAI- und Claude-Code-Format)
      if (process.env.GLOWLINE_TEST_KETTE_ECHT) {
        cfg.kette = { modus: 'cloud-lokal', lokal: 'ollama,' + process.env.GLOWLINE_TEST_KETTE_ECHT };
        const oa = await fetch(`http://127.0.0.1:${cfg.port}/s/tE/kette/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer glowline' },
          body: JSON.stringify({ model: 'kette,auto', reasoning_effort: 'none', messages: [{ role: 'user', content: 'Say only the word OK.' }] }) });
        e.echtOpenAI = oa.status + '|' + String(((await oa.json()).choices || [{}])[0].message?.content || '').trim().slice(0, 40);
        const an = await fetch(`http://127.0.0.1:${cfg.port}/s/tE/kette/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'glowline', 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: 'kette,auto', max_tokens: 200, messages: [{ role: 'user', content: 'Say only the word OK.' }] }) });
        const aj = await an.json();
        e.echtClaude = an.status + '|' + String((aj.content || []).map((x) => x.text || '').join('')).trim().slice(0, 40) + '|' + (aj.error ? JSON.stringify(aj.error).slice(0, 120) : '');
        e.echtHinweis = hinweise.some((h) => h.lokal);
        await fetch(cfg.backends.ollama + '/api/generate', { method: 'POST', body: JSON.stringify({ model: process.env.GLOWLINE_TEST_KETTE_ECHT, keep_alive: 0 }) }).then((r) => r.text()).catch(() => {});
        console.log('KETTE ECHT', JSON.stringify({ openai: e.echtOpenAI, claude: e.echtClaude, hinweis: e.echtHinweis }));
      }
      cfg.kette = vorher; kette.melden = altMelden; speichereConfig();
      fake.close();
      const ok = e.erste === '200|hi from b' && e.kontext && e.hinweis1 && e.zweite === '200|hi from c' && e.aGesperrt && e.hinweis2 && e.dritte === '200|hi from c'
        && e.ohneNeuenHinweis && e.vierte === '200|hi from c' && e.vierte2 === '200|hi from c' && e.fehler400 && e.tageslimit && e.schluessel400 && e.ohneNone && e.get && e.alleWeg && e.ausListe && e.ausAntwort && e.anListe && e.zu === '4|0|true|cloud-lokal' && e.seite === '8|4|true|cloud-lokal' && e.keyFeld && e.chip === 'Cloud chain|true' && e.reihenfolge && /^3\|[1-9]\d*\|true$/.test(e.mini) && e.miniModus && e.zustand && e.claude;
      console.log('KETTE', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('leertaste')) {
      // Leertaste in den Terminal-Tabs: kurz = Leerzeichen, gehalten = Aufnahme → Text eingefuegt, Esc bricht ab, aus = normal
      await js(`zeigeTerminal(); window.__lt = { getippt: [], eingefuegt: [] };
        window.__ltAlt = { ltTippen, aufnahmeStart, aufnahmeStopp, term, paste: term.paste };
        window.__altSitzung = sitzung; sitzung = { id: 'test', tool: 'claude', beendet: false };
        hz.st = Object.assign({}, hz.st, { bereit: true }); cfg.leertasteSprechen = true;
        ltTippen = (t) => window.__lt.getippt.push(t);
        term.paste = (t) => window.__lt.eingefuegt.push(t);
        aufnahmeStart = async (id) => { hz.aufnahme = { id }; return null; };
        aufnahmeStopp = async (verwerfen) => { hz.aufnahme = null; return verwerfen ? { fehler: 'Cancelled' } : { text: 'hallo welt' }; };
        term.focus(); 1`); await warte(400);
      const taste = async (type, extra = {}) => { win.webContents.sendInputEvent({ type, keyCode: 'Space', ...extra }); await warte(30); };
      const stand = () => js(`JSON.stringify(window.__lt) + ' aktiv=' + LT.aktiv + ' anzeige=' + !document.querySelector('#lt-anzeige')?.classList.contains('versteckt')`);
      // 1) kurz tippen
      await taste('keyDown'); await warte(80); await taste('keyUp'); await warte(200);
      const kurz = await stand();
      // 2) halten (mit Tasten-Wiederholung), loslassen
      await js(`window.__lt = { getippt: [], eingefuegt: [] }; 1`);
      await taste('keyDown'); await warte(250);
      for (let i = 0; i < 6; i++) { await taste('keyDown', { modifiers: ['isAutoRepeat'] }); await warte(60); }
      const waehrend = await stand();
      await bild('leertaste');
      await taste('keyUp'); await warte(400);
      const gehalten = await stand();
      // 3) halten + Esc
      await js(`window.__lt = { getippt: [], eingefuegt: [] }; 1`);
      await taste('keyDown'); await warte(600);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await warte(100); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await taste('keyUp'); await warte(300);
      const esc = await stand();
      // 4) schnelles Tippen: Leertaste noch unten, naechste Taste kommt → Leerzeichen sofort, keine Aufnahme
      await js(`window.__lt = { getippt: [], eingefuegt: [] }; 1`);
      await taste('keyDown'); await warte(60);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'A' }); await warte(500);
      await taste('keyUp'); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'A' }); await warte(200);
      const schnell = await stand();
      // 5) in den Settings ausgeschaltet → Leertaste geht normal durch (nicht abgefangen)
      await js(`window.__lt = { getippt: [], eingefuegt: [] }; cfg.leertasteSprechen = false; term.focus(); 1`);
      await taste('keyDown'); await warte(600); await taste('keyUp'); await warte(200);
      const aus = await stand();
      // Attrappen zurueck, sonst landen spaetere Tests (terminal, agenten) in ihnen
      await js(`cfg.leertasteSprechen = true; sitzung = window.__altSitzung; ({ ltTippen, aufnahmeStart, aufnahmeStopp } = window.__ltAlt); window.__ltAlt.term.paste = window.__ltAlt.paste; 1`);
      const ok = kurz.startsWith('{"getippt":[" "],"eingefuegt":[]}') && waehrend.includes('aktiv=true anzeige=true') && waehrend.startsWith('{"getippt":[],')
        && gehalten.startsWith('{"getippt":[],"eingefuegt":["hallo welt"]}') && gehalten.includes('aktiv=false anzeige=false')
        && esc.startsWith('{"getippt":[],"eingefuegt":[]}') && esc.includes('aktiv=false')
        && schnell.startsWith('{"getippt":[" "],"eingefuegt":[]}') && aus.startsWith('{"getippt":[],"eingefuegt":[]}');
      console.log('LEERTASTE', ok ? 'ok' : 'FEHLT', '| kurz', kurz, '| waehrend', waehrend, '| gehalten', gehalten, '| esc', esc, '| schnell', schnell, '| aus', aus);
    }
    if (was.includes('aufraeumen')) {
      // Update-Ordner: alte und gerade installierte Installer + halbe Downloads weg, ein neuerer fertiger Installer bleibt
      const uo = path.join(process.env.GLOWLINE_TEST, 'update');
      fs.mkdirSync(uo, { recursive: true });
      const v = app.getVersion();
      const dateien = ['Glowline-Setup-1.0.0.exe', `Glowline-Setup-${v}.exe`, 'Glowline-Setup-99.0.0.exe', 'Glowline-Setup-99.0.0.exe.part', 'Glowline-Link-Setup-2.0.0.exe', 'andere.txt'];
      for (const f of dateien) fs.writeFileSync(path.join(uo, f), 'x');
      const weg = update.aufraeumen();
      const rest = fs.readdirSync(uo).sort().join(',');
      for (const f of fs.readdirSync(uo)) fs.rmSync(path.join(uo, f), { force: true });
      console.log('UPDATE AUFRAEUMEN', weg === 4 && rest === 'Glowline-Setup-99.0.0.exe,andere.txt' ? 'ok' : 'FEHLT', weg, rest);
    }
    if (was.includes('appupdate')) {
      // App-Updates: lokales "GitHub" (file://), Klon wie beim Hinzufuegen, neue Version erkennen und holen
      const { execFileSync } = require('child_process');
      const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd, windowsHide: true, stdio: 'pipe' }).toString().trim();
      const ur = path.join(process.env.GLOWLINE_TEST, 'ursprung-upd');
      await apps.ordnerWeg(ur); fs.mkdirSync(ur, { recursive: true }); // Git-Ordner: normales rmSync scheitert an schreibgeschuetzten Dateien
      const schreib = (port, dep) => {
        fs.writeFileSync(path.join(ur, 'package.json'), JSON.stringify({ name: 'upd', scripts: { start: 'node server.js' }, dependencies: dep ? { leer: '1.0.0' } : {} }));
        fs.writeFileSync(path.join(ur, 'README.md'), `Open http://localhost:${port}`);
        fs.writeFileSync(path.join(ur, 'server.js'), `// v ${port}`);
      };
      schreib(41001, false);
      g(ur, 'init', '-q'); g(ur, 'add', '-A'); g(ur, 'commit', '-q', '-m', 'Erste Version');
      const ziel = path.join(app.getPath('userData'), 'apps', 'upd');
      await apps.ordnerWeg(ziel);
      g(process.env.GLOWLINE_TEST, 'clone', '-q', '--depth', '1', 'file:///' + ur.replace(/\\/g, '/'), ziel);
      const v = apps.analysiere(ziel);
      const e = apps.speichere({ name: 'Upd', quelle: 'https://github.com/test/upd', ordner: ziel, install: v.install, start: v.start, port: v.port });
      cfg.apps.find((x) => x.id === e.id).eingerichtet = true;
      const p1 = await apps.pruefeUpdate(e.id);
      // neue Version: anderer Port + neue Abhaengigkeit
      schreib(41002, true); g(ur, 'add', '-A'); g(ur, 'commit', '-q', '-m', 'Neue Version mit Port 41002');
      const p2 = await apps.pruefeUpdate(e.id);
      await js(`oeffneEinstellungen('apps')`); await warte(1200);
      const karteVor = await js(`(() => { const k = document.querySelector('#bib-apps-inhalt [data-app="${e.id}"]'); return !!k && !!k.querySelector('.app-karte-kopf .app-update') && k.querySelectorAll('.app-karte-reihe button:not(.app-weg)').length === 2 && !!k.querySelector('.app-karte-reihe .app-weg'); })()`);
      await bild('apps-update');
      // lokal geaenderte Datei: nicht einfach ueberschreiben
      fs.writeFileSync(path.join(ziel, 'server.js'), '// von Hand geaendert');
      const lokal = await apps.aktualisiere(e.id);
      // eigener Start-Befehl bleibt, erratener Port zieht nach
      cfg.apps.find((x) => x.id === e.id).start = 'node server.js --mein';
      const r = await apps.aktualisiere(e.id, { erzwingen: true });
      const nach = apps.hol(e.id);
      const inhaltNeu = fs.readFileSync(path.join(ziel, 'README.md'), 'utf8').includes('41002');
      // noch eine Version, diesmal ueber den Knopf auf der Karte
      fs.appendFileSync(path.join(ur, 'README.md'), '\nmore'); g(ur, 'commit', '-q', '-am', 'Dritte Version');
      await apps.pruefeUpdate(e.id);
      await js(`appsStartseite()`); await warte(800);
      await js(`document.querySelector('#bib-apps-inhalt [data-app="${e.id}"] .app-update').click()`);
      let klick = false;
      for (let i = 0; i < 30 && !klick; i++) { await warte(300); klick = fs.readFileSync(path.join(ziel, 'README.md'), 'utf8').includes('more') && !apps.hol(e.id).updateDa; }
      await warte(800);
      const karteNach = await js(`(() => { const k = document.querySelector('#bib-apps-inhalt [data-app="${e.id}"]'); return !!k && !k.querySelector('.app-update'); })()`);
      const schon = await apps.aktualisiere(e.id);
      await js(`schliesseBib()`);
      // Deinstallieren eines echten Git-Klons: Ordner muss weg sein (frueher blieb er wegen schreibgeschuetzter .git-Dateien liegen)
      const wegGit = await apps.entfernen(e.id);
      const gitWeg = wegGit.ordnerOk && !fs.existsSync(ziel);
      console.log('APP DEINSTALLIEREN GIT', gitWeg ? 'ok' : 'FEHLT ' + JSON.stringify(wegGit));
      await apps.ordnerWeg(ur);
      const ok = gitWeg && p1.ok && !p1.neu && p2.ok && p2.neu && p2.titel === 'Neue Version mit Port 41002' && karteVor
        && !lokal.ok && lokal.grund === 'lokale-aenderungen' && lokal.dateien === 1
        && r.ok && r.neuInstall && nach.port === 41002 && nach.start === 'node server.js --mein' && !nach.eingerichtet && !nach.updateDa && inhaltNeu
        && klick && karteNach && schon.ok && schon.schon;
      console.log('APP UPDATE', ok ? 'ok' : 'FEHLT', JSON.stringify({ p1, p2: { neu: p2.neu, titel: p2.titel }, karteVor, lokal, r, port: nach.port, start: nach.start, eingerichtet: nach.eingerichtet, inhaltNeu, klick, karteNach, schon }));
    }
    if (was.includes('speckit')) {
      // Echt: uv holen, Spec Kit fuer Claude Code + Codex in einen leeren Ordner einrichten und wieder entfernen (braucht Internet, ~1 min)
      const d = path.join(process.env.GLOWLINE_TEST, 'speckit-echt');
      fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'eigen.txt'), 'bleibt');
      const schritte = [];
      const r = await addons.speckitEinrichten(d, ['claude', 'codex', 'antigravity'], (t) => schritte.push(t));
      const skill = fs.existsSync(path.join(d, '.claude', 'skills', 'speckit-plan', 'SKILL.md')) && fs.existsSync(path.join(d, '.agents', 'skills', 'speckit-plan', 'SKILL.md'));
      const nochmal = await addons.speckitEinrichten(d, ['claude', 'codex']);
      const weg = await addons.speckitEntfernen(d);
      const rest = fs.readdirSync(d).join(',');
      const ok = r.ok && r.integrationen.join() === 'claude,codex' && skill && nochmal.ok && !nochmal.neu.length && weg.ok && rest === 'eigen.txt';
      console.log('SPECKIT ECHT', ok ? 'ok' : 'FEHLT ' + JSON.stringify({ r, skill, nochmal, weg, rest, schritte }));
    }
    if (was.includes('ultraaus')) {
      // Ultra Code an und wieder aus – langsam und schnell hintereinander
      await js(`zeigeTerminal(); schliesseMenues(); cfg.ultracode = false; kontextRegler(); 1`); await warte(500);
      const st = () => js(`JSON.stringify([cfg.ultracode, $('#kp-ultra').classList.contains('an'), getComputedStyle($('#kp-ultra')).backgroundColor, $('#kp-w-eff').textContent])`);
      const r = [];
      await js(`$('#kp-ultra').click(); 1`); await warte(1600); r.push(await st());
      await js(`$('#kp-ultra').click(); 1`); await warte(1600); r.push(await st());
      await js(`$('#kp-ultra').click(); 1`); await warte(300); await js(`$('#kp-ultra').click(); 1`); await warte(1600); r.push(await st());
      const box = await js(`JSON.stringify((() => { const b = $('#kp-ultra').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return [e && e.tagName, e && e.className && String(e.className), e && !!e.closest('#kp-ultra')]; })())`);
      await js(`$('#kp-ultra').click(); 1`); await warte(200);
      const waehrend = await js(`JSON.stringify((() => { const b = $('#kp-ultra').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return [e && e.tagName, e && !!e.closest('#kp-ultra')]; })())`);
      console.log('ULTRAAUS', JSON.stringify({ r, box, waehrend }));
    }
    if (was.includes('c2')) {
      // Popover am Feld "Context": Stufenregler (Context/Autocompact/Effort), ⚡ Ultra Code, Startoptionen, Befehle im Leerlauf
      const alt = { effort: cfg.effort, ultracode: cfg.ultracode, autocompact: cfg.autocompact, lmKontext: cfg.lmKontext, leer: cfg.leerlaufCompact };
      await js(`zeigeTerminal(); schliesseMenues(); cfg.lmKontext = '131072'; cfg.autocompact = 'max'; cfg.effort = {}; cfg.ultracode = false; kontextRegler(); 1`); await warte(500);
      const auf = JSON.parse(await js(`JSON.stringify({ offen: !$('#kontext-pop').classList.contains('versteckt'), ctx: $('#kp-stufen').textContent, ctxW: $('#kp-w-ctx').textContent,
        ac: $('#kp-ac-stufen').textContent, acW: $('#kp-w-ac').textContent, eff: $('#kp-eff-stufen').textContent, effW: $('#kp-w-eff').textContent,
        punkte: document.querySelectorAll('#kontext-pop .stufen-regler i').length, hier: document.querySelectorAll('#kontext-pop .stufen-regler i.hier').length,
        ultra: !$('#kp-ultra').classList.contains('versteckt') && $('#kp-ultra').textContent.trim(), effSicht: !$('#kp-r-eff').classList.contains('versteckt'),
        breite: Math.round($('#kp-ultra').getBoundingClientRect().width), popB: Math.round($('#kontext-pop').getBoundingClientRect().width) })`));
      const aufOk = auf.offen && auf.ctx === '32k64k96k128k192k256k' && auf.ctxW === '128k' && auf.ac === '50%60%70%80%Max' && auf.acW.startsWith('Max')
        && auf.eff === 'LowMedHighXHighMax' && auf.effW === 'High' && auf.punkte === 16 && auf.hier === 3 && auf.ultra === 'Ultra Code' && auf.effSicht && auf.popB - auf.breite === 34;
      await bild('c2-auf');
      // Autocompact 80 %, Effort XHigh
      await js(`$('#kp-ac-stufen span:nth-child(4)').click(); $('#kp-eff-stufen span:nth-child(4)').click(); 1`); await warte(500);
      const gesetzt = JSON.parse(await js(`JSON.stringify({ acW: $('#kp-w-ac').textContent, effW: $('#kp-w-eff').textContent, pop: $('#kp-eff').classList.contains('pop') })`));
      const setzOk = cfg.autocompact === '80' && cfg.effort.claude === 'xhigh' && gesetzt.acW === '80 % · at 95k' && gesetzt.effW === 'XHigh' && gesetzt.pop;
      // ⚡ Ultra Code: Pixel fliegen, Knopf wird bernstein, Effort-Spur auch
      await js(`$('#kp-ultra').click(); 1`); await warte(300);
      const pixel = +await js(`(() => { const c = document.querySelector('#kp-ultra .kp-pixel canvas'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
      await bild('c2-pixel');
      await warte(1500);
      if (process.env.GLOWLINE_TEST_WELLE) { await js(`$('#kp-ultra').classList.remove('an'); 1`); await warte(500); for (let i = 0; i < 10; i++) { await js(`$('#kp-ultra').classList.remove('an'); ultraPixel(${[0.03, 0.07, 0.12, 0.18, 0.26, 0.35, 0.45, 0.56, 0.7, 0.85][i]}); 1`); await warte(60); await bild('c2-welle' + i); } await js(`$('#kp-ultra .kp-pixel').replaceChildren(); $('#kp-ultra').classList.add('an'); 1`); }
      await warte(1100);
      const u = JSON.parse(await js(`JSON.stringify({ an: $('#kp-ultra').classList.contains('an'), amb: $('#kp-eff-regler').classList.contains('amb'), effW: $('#kp-w-eff').textContent,
        farbe: getComputedStyle($('#kp-ultra')).backgroundColor, modern: document.documentElement.classList.contains('modern'), spur: document.documentElement.classList.contains('modern') ? getComputedStyle($('#kp-eff')).getPropertyValue('--fuell').trim() === '#fff' : getComputedStyle($('#kp-eff')).backgroundImage.includes('245, 184, 61'), rand: $('#kontext-pop').classList.contains('ultra'), mini: !!$('#kp-mini .blitz') })`));
      const ultraOk = pixel > 200 && !await js(`!!document.querySelector('#kp-ultra .kp-pixel canvas')`) && cfg.ultracode === true && u.an && u.amb && u.effW === 'Ultra' && u.farbe === (u.modern ? 'rgb(235, 232, 227)' : 'rgb(245, 184, 61)') && u.spur && u.rand && u.mini;
      await bild('c2-ultra');
      // Startoptionen fuer Claude Code (Fenster 256k, Ausgabe 32k -> wirksam 236k; 80 % von 256k = 204,8k -> 86,8 % von 236k)
      const ccEnv = cfg.claude.env;
      cfg.claude.env = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '256000', CLAUDE_CODE_MAX_CONTEXT_TOKENS: '256000', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '32000' };
      const b = await baueBefehl('claude', 'ollama/test:1b', 't91');
      const einstC = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'claude-settings.json'), 'utf8'));
      const zC = b.args[b.args.length - 1];
      cfg.effort = { ...cfg.effort, codex: 'xhigh' };
      const cx = await baueBefehl('codex', 'ollama/test:128k', 't92');
      const zX = cx.args[cx.args.length - 1];
      cfg.ultracode = false; cfg.autocompact = 'max'; cfg.effort = {};
      const b2 = await baueBefehl('claude', 'ollama/test:1b', 't93');
      cfg.claude.env = ccEnv;
      const startOk = /--effort xhigh/.test(zC) && einstC.ultracode === true && b.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE === '86.8' && compactPunkt.get('t91') === 204848
        && /model_reasoning_effort=''xhigh''/.test(zX) && /model_auto_compact_token_limit=102400/.test(zX)
        && !/--effort/.test(b2.args[b2.args.length - 1]) && !b2.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE && compactPunkt.get('t93') === 223000;
      // Leerlauf: /compact fuer einen ruhigen, fast vollen Claude-Tab; /effort aus dem Popover wartet ebenso
      await js(`window.__tbAlt = tabBefehl; window.__tb = []; tabBefehl = (t, x) => (window.__tb.push(t + ' ' + x), true); 1`);
      ptys.set(91, { fake: true }); ptys.set(94, { fake: true });
      kontextMerken({ phase: 'ende', tab: 't91', status: 'ok', eingabe: 160000, ausgabe: 2000 }); // 162k >= 75 % von 205k
      compactPunkt.set('t94', 204848); kontextMerken({ phase: 'ende', tab: 't94', status: 'ok', eingabe: 30000, ausgabe: 100 }); // zu leer
      aktivitaet.set('t91', { ...(aktivitaet.get('t91') || {}), ein: Date.now() }); // tippt gerade
      await warte(1200);
      const zuFrueh = JSON.parse(await js(`JSON.stringify(window.__tb)`)).length === 0;
      blase.tab('t94').werkzeug = { name: 'Bash', zeit: Date.now() - 10000 }; blase.tab('t94').seit = Date.now() - 20000; // galt frueher bis zu 90 s als "arbeitet"
      const t0 = Date.now();
      const ipcOk = await js(`window.api.tabBefehl('t94', '/effort low')`) === true && await js(`window.api.tabBefehl('t94', '/effort low; rm x')`) === false;
      await warte(300);
      const sofort = JSON.parse(await js(`JSON.stringify(window.__tb)`)).includes('t94 /effort low') && Date.now() - t0 < 1500;
      blase.tab('t94').laeuft = 1; await js(`window.api.tabBefehl('t94', '/effort high')`); await warte(1300);
      const wartetBeiAnfrage = !JSON.parse(await js(`JSON.stringify(window.__tb)`)).includes('t94 /effort high');
      blase.tab('t94').laeuft = 0; blase.tab('t94').seit = 0; blase.tab('t94').werkzeug = null;
      await warte(4500);
      const tb = JSON.parse(await js(`JSON.stringify(window.__tb)`));
      const leerOk = zuFrueh && ipcOk && sofort && wartetBeiAnfrage && tb.includes('t94 /effort high') && tb.includes('t91 /compact') && tb.includes('t94 /effort low') && !tb.includes('t94 /compact') && tb.filter((x) => x === 't91 /compact').length === 1;
      await js(`tabBefehl = window.__tbAlt; 1`);
      ptys.delete(91); ptys.delete(94); tabKontext.delete('t91'); tabKontext.delete('t94'); compactPunkt.clear();
      // Codex-Tab: Effort mit Codex-Stufen, kein Ultra
      await js(`schliesseMenues(); window.__s = sitzung; sitzung = { tool: 'codex', beendet: false }; kontextRegler(); 1`); await warte(300);
      const codex = JSON.parse(await js(`JSON.stringify({ eff: $('#kp-eff-stufen').textContent, name: $('#kp-eff-name').textContent, ultra: $('#kp-ultra').classList.contains('versteckt') })`));
      await js(`schliesseMenues(); sitzung = { tool: 'opencode', beendet: false }; kontextRegler(); 1`); await warte(300);
      const oc = await js(`$('#kp-r-eff').classList.contains('versteckt') && $('#kp-r-ac').classList.contains('versteckt') && $('#kp-ultra').classList.contains('versteckt')`);
      await js(`schliesseMenues(); sitzung = window.__s; 1`);
      const toolOk = codex.eff === 'MinLowMedHighXHigh' && codex.name === 'Effort · Codex' && codex.ultra && oc;
      // Settings: Schalter "Compact while idle"
      await js(`oeffneEinstellungen('agenten')`); await warte(600);
      const einst = await js(`!!document.querySelector('.einst-leerlauf select') && document.querySelector('.einst-leerlauf select').value`);
      await js(`schliesseBib()`);
      Object.assign(cfg, { effort: alt.effort, ultracode: alt.ultracode, autocompact: alt.autocompact, lmKontext: alt.lmKontext, leerlaufCompact: alt.leer });
      await js(`Object.assign(cfg, ${JSON.stringify({ effort: alt.effort, ultracode: alt.ultracode, autocompact: alt.autocompact, lmKontext: alt.lmKontext })}); 1`);
      console.log('C2', aufOk && setzOk && ultraOk && startOk && leerOk && toolOk && einst === 'an' ? 'ok' : 'FEHLT', JSON.stringify({ aufOk, auf, setzOk, gesetzt, ultraOk, pixel, u, startOk,
        teile: [/--effort xhigh/.test(zC), einstC.ultracode, /model_reasoning_effort=''xhigh''/.test(zX), (/model_auto_compact_token_limit=\d+/.exec(zX) || [''])[0], /--effort/.test(b2.args[b2.args.length - 1]), b2.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, compactPunkt.get('t93')], pct: b.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, punkt91: compactPunkt.get('t91'), zX: zX.slice(-160), b2pct: b2.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, leerOk, zuFrueh, ipcOk, sofort, wartetBeiAnfrage, tb, toolOk, codex, oc, einst }));
    }
    if (was.includes('wofuer')) {
      // Proxy erkennt Denk-Stuecke (Chat-Format, Anthropic, Ollama), Statistik speichert Bereich + Nachdenken, Stats-Seite zeigt es
      const p = proxy, st = { id: 9e6, deltas: 0, denkDeltas: 0, erstes: 1, gesendet: Date.now(), t0: Date.now() };
      for (const d of [{ choices: [{ delta: { reasoning_content: 'a' } }] }, { choices: [{ delta: { reasoning_content: 'b' } }] }, { choices: [{ delta: { content: 'c' } }] },
        { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'x' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'y' } },
        { message: { thinking: 't' }, done: false }, { message: { content: 'u' }, done: false }]) p.ereignis(st, JSON.stringify(d));
      const proxyOk = st.deltas === 7 && st.denkDeltas === 4;
      const vorher = JSON.stringify(statistik.stand().tage[statistik.heute()] || {});
      statistik.zaehle({ tokens: 6000, ausgabe: 1000, model: 'lmstudio,test-denker', bereich: 'denken', denken: 700 });
      statistik.zaehle({ tokens: 3000, ausgabe: 500, model: 'lmstudio,test-denker', bereich: 'coding', denken: 100 });
      statistik.zaehle({ tokens: 1000, ausgabe: 100, model: 'lmstudio,test-denker', bereich: 'quatsch', denken: 50 });
      const a = statistik.stand().tage[statistik.heute()].arten['test-denker'];
      const speicherOk = a.denken === 6000 && a.coding === 3000 && !a.quatsch && a.nachdenken === 800 && a.ausgabe === 1500;
      await js(`oeffneEinstellungen('stats')`); await warte(400); await js(`zeigeTab('stats')`); await warte(1200);
      const klick = await js(`(() => { const z = [...document.querySelectorAll('.stats-modell.klickbar')].find((e) => e.textContent.startsWith('test-denker')); if (!z) return false; z.click(); return true; })()`);
      await warte(1200);
      const ansicht = JSON.parse(await js(`JSON.stringify({ an: document.querySelector('.stats-umschalter button.an').dataset.ansicht, wahl: document.querySelector('.stats-modellwahl').value, reihen: [...document.querySelectorAll('.stats-modell')].map((m) => m.textContent), zeiger: document.querySelector('.stats-umschalter').classList.contains('seg-bereit') })`));
      const anzeigeOk = klick && ansicht.an === 'wofuer' && ansicht.wahl === 'test-denker' && ansicht.reihen[0] === 'Reasoning6.7k' && ansicht.reihen.includes('Coding3.3k') && ansicht.reihen.some((r) => /^Thinking5\d %$/.test(r)) && ansicht.zeiger;
      await bild('wofuer');
      await js(`document.querySelector('.stats-umschalter [data-ansicht="modelle"]').click()`); await warte(1000);
      const zurueck = await js(`document.querySelector('.stats-titel:not(:first-child)') ? '' : ''`) === '' && await js(`[...document.querySelectorAll('.stats-modell')].every((m) => !/^(Coding|Reasoning|Thinking)/.test(m.textContent))`);
      console.log('WOFUER', proxyOk && speicherOk && anzeigeOk && zurueck ? 'ok' : 'FEHLT', JSON.stringify({ proxyOk, st: [st.deltas, st.denkDeltas], speicherOk, a, klick, ansicht, zurueck, vorher: vorher.length }));
      await js(`schliesseBib()`);
    }
    if (was.includes('statsbild')) {
      // nur Bild: Stats-Seite (mit GLOWLINE_TEST_STATS = Kopie einer echten statistik.json + Startwerten)
      await js(`oeffneEinstellungen('stats')`); await warte(400); await js(`zeigeTab('stats')`); await warte(1500);
      await bild('statsbild');
      console.log('STATSBILD', await js(`[...document.querySelectorAll('.stats-karte')].map((k) => k.querySelector('b').textContent).join(' | ') + ' || ' + [...document.querySelectorAll('.stats-modell')].map((m) => m.textContent).join(' / ')`));
      await js(`document.querySelector('.stats-umschalter [data-ansicht="wofuer"]').click()`); await warte(1200);
      await js(`(document.querySelector('.stats-kopf') || document.body).scrollIntoView()`); await warte(300);
      await bild('statsbild-wofuer');
      console.log('STATSBILD WOFUER', await js(`document.querySelector('.stats-modellwahl').value + ' || ' + [...document.querySelectorAll('.stats-modell')].map((m) => m.textContent).join(' / ') + ' || ' + document.querySelector('.stats-wofuer-kopf small').textContent`));
    }
    if (was.includes('kpmitte')) {
      // Kontext-Regler: jede Zahl steht genau unter dem Punkt (Punkt 16 px breit, laeuft von 8 px bis Breite - 8 px)
      await js(`zeigeTerminal(); kontextRegler(); 1`); await warte(500);
      const m = JSON.parse(await js(`JSON.stringify((() => { const r = $('#kp-regler').getBoundingClientRect(), kh = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kh')) || 9; return [...document.querySelectorAll('#kp-stufen span')].map((s, i, a) => { const b = s.getBoundingClientRect(); return Math.round((b.left + b.width / 2 - (r.left + kh + (r.width - 2 * kh) * i / (a.length - 1))) * 10) / 10; }); })())`));
      const name = await js(`$('#f-kontext label').textContent`);
      await bild('kp-mitte');
      await js(`schliesseMenues(); 1`);
      console.log('KONTEXT MITTE', m.length === 6 && m.every((d) => Math.abs(d) <= 1) && name === 'Context' ? 'ok' : 'FEHLT', JSON.stringify({ m, name }));
    }
    if (was.includes('leiste')) {
      // Die Leiste unten fuer JEDES Format und JEDEN Anbieter: ein falscher Server spricht alle Formate
      // (Anthropic, OpenAI Chat mit/ohne include_usage, Responses, Ollama), der echte Mess-Proxy steht dazwischen.
      const http = require('http');
      const N = 30, SCHRITT = 20; // 30 Tokens, alle 20 ms -> ~50 tok/s
      let ungefragtUsage = 0;
      const fake = http.createServer((q, r) => {
        let b = ''; q.on('data', (d) => (b += d)); q.on('end', async () => {
          const j = JSON.parse(b || '{}');
          const pfad = q.url.replace(/\?.*$/, '');
          const warte2 = (ms) => new Promise((x) => setTimeout(x, ms));
          const sse = (o) => r.write('data: ' + JSON.stringify(o) + '\n\n');
          await warte2(150); // "Prefill"
          if (pfad.endsWith('/messages')) {
            if (!j.stream) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: 'x'.repeat(N) }], usage: { input_tokens: 1200, output_tokens: N } })); }
            r.setHeader('content-type', 'text/event-stream');
            r.write('event: message_start\n'); sse({ type: 'message_start', message: { usage: { input_tokens: 1200, output_tokens: 1 } } });
            for (let i = 0; i < N; i++) { sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'w' } }); await warte2(SCHRITT); }
            sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: N } }); sse({ type: 'message_stop' });
            return r.end();
          }
          if (/:streamGenerateContent$/.test(pfad)) {
            // Gemini: Stuecke zu je 5 Tokens, Google-Login packt alles in { response: ... }
            r.setHeader('content-type', 'text/event-stream');
            const pack = (o) => (pfad.startsWith('/v1internal') ? { response: o, traceId: 't' } : o);
            for (let i = 0; i < N / 5; i++) { sse(pack({ candidates: [{ content: { role: 'model', parts: [{ text: 'w w w w w ' }] } }] })); await warte2(SCHRITT * 5); }
            sse(pack({ candidates: [{ content: { role: 'model', parts: [{ text: '' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: N, totalTokenCount: 1200 + N } }));
            return r.end();
          }
          if (pfad.endsWith('/responses')) {
            // ChatGPT (Codex-Login): ohne content-type, und die Leitung bleibt nach dem Ende noch offen (Codex legt selbst auf)
            const offen = !pfad.startsWith('/v1/');
            if (!offen) r.setHeader('content-type', 'text/event-stream');
            for (let i = 0; i < N; i++) { sse({ type: 'response.output_text.delta', delta: 'w' }); await warte2(SCHRITT); }
            sse({ type: 'response.completed', response: { usage: { input_tokens: 1200, output_tokens: N, input_tokens_details: { cached_tokens: 0 } } } });
            if (offen) await warte2(3000);
            return r.end();
          }
          if (pfad.endsWith('/chat/completions')) {
            const usage = { prompt_tokens: 1200, completion_tokens: N, total_tokens: 1200 + N };
            if (!j.stream) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'x'.repeat(N) } }], usage })); }
            r.setHeader('content-type', 'text/event-stream');
            for (let i = 0; i < N; i++) { sse({ choices: [{ index: 0, delta: { content: 'w' } }] }); await warte2(SCHRITT); }
            sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
            if (j.stream_options && j.stream_options.include_usage) sse({ choices: [], usage });
            r.write('data: [DONE]\n\n');
            return r.end();
          }
          if (pfad === '/api/chat') {
            r.setHeader('content-type', 'application/x-ndjson');
            for (let i = 0; i < N; i++) { r.write(JSON.stringify({ message: { content: 'w' }, done: false }) + '\n'); await warte2(SCHRITT); }
            return r.end(JSON.stringify({ message: { content: '' }, done: true, prompt_eval_count: 1200, eval_count: N, eval_duration: N * SCHRITT * 1e6 }) + '\n');
          }
          r.statusCode = 404; r.end('{}');
        });
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      const basisFake = 'http://127.0.0.1:' + fake.address().port;
      const altB = { ...cfg.backends }, altWolke = proxy.wolke, altLm = proxy.vorLm, altDurch = proxy.durch;
      proxy.durch = { google: basisFake, googleapi: basisFake };
      cfg.backends.ollama = basisFake; cfg.backends.lmstudio = basisFake;
      proxy.wolke = (b, pfad) => basisFake + pfad;
      proxy.vorLm = null;
      // Was der Client zu sehen bekommt (darf keine ungefragten Zusatz-Stuecke enthalten)
      const frage = async (tab, backend, pfad, body) => {
        const ac = new AbortController();
        const r = await fetch(`http://127.0.0.1:${cfg.port}/s/${tab}/${backend}${pfad}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal });
        let text = '';
        if (pfad === '/responses') {
          // wie Codex: nach response.completed sofort auflegen
          const dec = new TextDecoder();
          try { for await (const s of r.body) { text += dec.decode(s, { stream: true }); if (text.includes('response.completed')) { ac.abort(); break; } } } catch {}
        } else text = await r.text();
        if (pfad === '/v1/chat/completions' && body.stream && !(body.stream_options && body.stream_options.include_usage) && /"choices":\[\]/.test(text)) ungefragtUsage++;
        return text;
      };
      const msg = [{ role: 'user', content: 'x'.repeat(4000) }];
      const FORMATE = {
        'anthropic-strom': ['/v1/messages', { model: 'm', stream: true, max_tokens: 100, messages: msg }],
        'anthropic-ganz': ['/v1/messages', { model: 'm', max_tokens: 100, messages: msg }],
        'responses-strom': ['/v1/responses', { model: 'm', stream: true, input: msg }],
        'chat-strom+usage': ['/v1/chat/completions', { model: 'm', stream: true, stream_options: { include_usage: true }, messages: msg }],
        'chat-strom': ['/v1/chat/completions', { model: 'm', stream: true, messages: msg }],
        'chat-ganz': ['/v1/chat/completions', { model: 'm', messages: msg }],
        'ollama-strom': ['/api/chat', { model: 'm', messages: msg }],
        'responses-offen': ['/responses', { model: 'm', stream: true, input: msg }],
        'gemini-login': ['/v1internal:streamGenerateContent?alt=sse', { model: 'm', project: 'p', request: { contents: [{ role: 'user', parts: [{ text: 'x'.repeat(4000) }] }] } }],
        'gemini-api': ['/v1beta/models/testmodell:streamGenerateContent?alt=sse', { contents: [{ role: 'user', parts: [{ text: 'x'.repeat(4000) }] }] }],
      };
      // Werkzeug -> was es spricht, mit welchen Anbietern
      const lokal = ['ollama', 'lmstudio'];
      const chatWolken = ['openai', 'openrouter', 'gemini', 'deepseek', 'groq', 'mistral', 'xai'];
      const FAELLE = [
        ['claude', 'anthropic-strom', [...lokal, 'abo', 'anthropic']],
        ['codex', 'responses-strom', [...lokal, 'openai']],
        ['codex', 'chat-strom', lokal],
        ['opencode', 'chat-strom+usage', [...lokal, ...chatWolken]],
        ['opencode', 'anthropic-strom', ['anthropic']],
        ['qwen', 'chat-strom', [...lokal, ...chatWolken]],
        ['glowline', 'chat-strom+usage', [...lokal, ...chatWolken]],
        ['chat', 'chat-strom+usage', [...lokal, ...chatWolken]],
        ['app', 'ollama-strom', ['ollama']],
        ['app', 'chat-ganz', lokal],
        ['artex', 'chat-strom', lokal],
        ['claude', 'anthropic-ganz', lokal],
        ['codex', 'responses-offen', ['chatgpt']],
        ['gemini', 'gemini-login', ['google']],
        ['gemini', 'gemini-api', ['googleapi']],
      ];
      const tabelle = [];
      let nr = 0;
      for (const [werkzeug, format, anbieter] of FAELLE) for (const b of anbieter) {
        const tab = werkzeug === 'app' ? 'app~lt' + (++nr) : werkzeug === 'artex' ? 'artex' : werkzeug === 'chat' ? 'chat' : 'lt' + (++nr);
        await js(`stats.delete(${JSON.stringify(tab)})`);
        const sparVor = +(await js('gespartJetzt()'));
        const [pfad, body] = FORMATE[format];
        await frage(tab, b, pfad, format === 'gemini-api' ? body : { ...body, model: 'testmodell' });
        await warte(250);
        const m = JSON.parse(await js(`(() => { const m = stats.get(${JSON.stringify(tab)}); const e = m && m.letzte; return JSON.stringify(e ? { tps: e.tps, ttft: e.ttft, prefill: e.prefill, ein: e.eingabe, aus: e.ausgabe, status: e.status, model: m.model, runde: !!(m.runde && m.runde.ende) } : null); })()`));
        const spar = +(await js('gespartJetzt()')) - sparVor;
        const wolke = !lokal.includes(b);
        const fehlt = [];
        if (!m) fehlt.push('keine Messung');
        else {
          if (m.status !== 'ok') fehlt.push('status ' + m.status);
          if (!(m.tps > 20) && !/ganz/.test(format)) fehlt.push('tok/s');
          if (!(m.ttft > 0) && !/ganz/.test(format)) fehlt.push('first token');
          if (!(m.ein > 0)) fehlt.push('prompt');
          if (!(m.aus >= N * 0.9)) fehlt.push('output');
          if (!m.runde) fehlt.push('turn');
          if (!/testmodell/.test(m.model || '')) fehlt.push('modell');
          if (!wolke && !(spar > 0)) fehlt.push('saved');
          if (wolke && spar !== 0) fehlt.push('saved bei Cloud');
        }
        tabelle.push({ werkzeug, format, b, fehlt, m, spar: +spar.toFixed(5) });
      }
      cfg.backends = Object.assign(cfg.backends, altB); proxy.wolke = altWolke; proxy.vorLm = altLm; proxy.durch = altDurch;
      fake.close();
      const schlecht = tabelle.filter((x) => x.fehlt.length);
      for (const x of schlecht) console.log('  LEISTE LUECKE', x.werkzeug, x.format, x.b, '->', x.fehlt.join(', '), JSON.stringify(x.m));
      console.log('LEISTE ALLE ANBIETER', !schlecht.length && !ungefragtUsage ? 'ok' : 'FEHLT', tabelle.length + ' Faelle, ' + schlecht.length + ' mit Luecken, ungefragte Usage-Stuecke ' + ungefragtUsage);
    }
    if (was.includes('knopfcheck')) {
      // Misst JEDEN sichtbaren Knopf / jedes Feld / Drop-down auf allen Seiten gegen den Standard (30px hoch, 8px rund)
      const messe = (wo) => js(`(() => {
        const raus = [];
        const sichtbar = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; let x = e; while (x) { const st = getComputedStyle(x); if (st.display === 'none' || st.visibility === 'hidden') return false; x = x.parentElement; } return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
        const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') + (e.type && e.tagName === 'INPUT' ? '[' + e.type + ']' : '') + ' in ' + (e.parentElement ? (e.parentElement.id ? '#' + e.parentElement.id : '.' + String(e.parentElement.className).split(' ')[0]) : '');
        for (const e of document.querySelectorAll('button, select, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), textarea')) {
          if (!sichtbar(e)) continue;
          const st = getComputedStyle(e), r = e.getBoundingClientRect();
          raus.push({ n: name(e), t: (e.textContent || e.placeholder || e.value || '').trim().slice(0, 24), h: Math.round(r.height), rund: st.borderTopLeftRadius, fs: st.fontSize, tag: e.tagName });
        }
        return JSON.stringify({ wo: ${JSON.stringify(wo)}, raus });
      })()`);
      const alle = [];
      const nimm = async (wo) => { await warte(900); alle.push(JSON.parse(await messe(wo))); };
      for (const t of ['allgemein', 'agenten', 'clis', 'apps', 'system', 'meine', 'laden', 'downloads', 'cowork', 'konten', 'stats']) {
        await js(`${t === 'meine' || t === 'laden' || t === 'downloads' || t === 'cowork' || t === 'konten' || t === 'stats' ? `oeffneBib('${t}')` : `oeffneEinstellungen('${t}')`}`);
        await nimm('settings:' + t); if (t === 'konten' || t === 'meine') await bild('kc-' + t);
        if (t === 'system') { await js(`(() => { for (let i = 0; i < 10; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); })()`); await nimm('settings:system-geheim'); await bild('kc-system'); }
      }
      await js(`schliesseBib()`);
      await js(`zeigeTerminal()`); await nimm('terminal');
      await js(`zeigeWorkspace('chat')`).catch(() => {}); await nimm('chat'); await bild('kc-chat');
      const bereiche = JSON.parse(await js(`JSON.stringify(Object.keys(BEREICHE))`));
      for (const b of bereiche) { await js(`zeigeStudio('${b}')`); await nimm('studio:' + b); }
      await js(`zeigeTerminal()`);
      require('fs').writeFileSync(require('path').join(process.env.GLOWLINE_TEST, 'knopfcheck.json'), JSON.stringify(alle, null, 1));
      // erlaubt anders: Umschalter-Innenknoepfe, Karten, Listenzeilen, Ampel, schmale Titelleiste, Text-Links, Pfeile in Chips, Textfelder
      const ERLAUBT = /in (#studio-tabs|\.anzahl-knoepfe|\.chat-modi|\.kette-modi|\.s-formate|#p-tabs|\.bib-tabs|\.sa-wahlen|#ampel|#titel|\.ae-punkt|\.s-galerie|\.apps-raster|\.cli-karte|#ziele)$|^button\.(k-link|kette-mehr)|^textarea/;
      const MODERN = await js(`document.documentElement.classList.contains('modern')`); // Modern: Pillen 36, Classic: 30 / 8 rund
      const falsch = new Map();
      for (const s of alle) for (const e of s.raus) if (!(MODERN ? e.h === 36 && (e.rund === '999px' || (e.tag === 'INPUT' && e.rund === '12px')) : e.h === 30 && e.rund === '8px') && !ERLAUBT.test(e.n)) falsch.set(e.n + ' h' + e.h + ' r' + e.rund, s.wo);
      console.log('KNOPFCHECK', falsch.size ? 'FEHLT' : 'ok', alle.reduce((n, s) => n + s.raus.length, 0) + ' Elemente auf ' + alle.length + ' Seiten', JSON.stringify([...falsch]));

    }
    if (was.includes('modern')) {
      // Design "Modern": Screenshots aller Bereiche + jede sichtbare Größe gegen das Größen-System messen
      // (Schrift 11/13/15/20/28, Ecken 0/8/12/16/Pille/Kreis, Abstände 0/2/4/8/12/16/24/32)
      await js(`(() => { cfg.design = 'modern'; designAnwenden('modern'); })()`);
      const pruefe = (wo) => js(`(() => {
        const SCHRIFT = [11, 13, 15, 20, 28], ECKE = [0, 8, 12, 16], AB = [0, 2, 4, 8, 12, 16, 24, 32];
        const raus = [];
        const sichtbar = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; let x = e; while (x) { const st = getComputedStyle(x); if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) return false; x = x.parentElement; } return true; };
        const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
        const pfad = (e) => { const t = []; let x = e; for (let k = 0; x && k < 3; k++, x = x.parentElement) t.unshift(name(x)); return t.join(' > '); };
        for (const e of document.querySelectorAll('body *')) {
          if (e.closest('.xterm, svg, canvas, webview, .term, #ampel, .ae-punkt, .modern-frei') || /^(SCRIPT|STYLE|BR|OPTION)$/.test(e.tagName) || !sichtbar(e)) continue;
          const st = getComputedStyle(e), f = [];
          const hatText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          const fs = parseFloat(st.fontSize);
          if (hatText && !SCHRIFT.includes(fs)) f.push('schrift ' + fs);
          const r = e.getBoundingClientRect();
          const halb = Math.min(r.width, r.height) / 2;
          for (const k of ['borderTopLeftRadius', 'borderBottomRightRadius']) {
            const v = st[k]; if (v.includes('%')) continue; const z = parseFloat(v);
            if (!ECKE.includes(z) && z < 900 && Math.abs(z - halb) > 1 && !(z === 4 && Math.min(r.width, r.height) <= 32)) f.push('ecke ' + v); // kleine Teile (Haekchen, Heatmap, Mini-Vorschau): 4 – 8 waere ein Kreis
          }
          for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap']) {
            const z = parseFloat(st[k]); if (Number.isFinite(z) && !AB.includes(z)) f.push(k + ' ' + z);
          }
          if (f.length) raus.push(pfad(e) + ': ' + [...new Set(f)].join(', '));
        }
        return JSON.stringify({ wo: ${JSON.stringify(wo)}, raus: [...new Set(raus)] });
      })()`);
      const ergebnis = [];
      const seite = async (wo, vorher) => { if (vorher) await js(vorher).catch((e) => console.log('MODERN js', wo, e.message)); await warte(700); await bild('m-' + wo); ergebnis.push(JSON.parse(await pruefe(wo))); };
      await js(`zeigeTerminal()`);
      await seite('leiste');
      await seite('kontext', `$('#f-kontext').click()`);
      await js(`document.body.click(); $('#kontext-pop').classList.add('versteckt')`).catch(() => {});
      await seite('tools', `$('#tool-chip').click()`); await js(`$('#tools').classList.add('versteckt'); $('#tool-chip').classList.remove('offen')`).catch(() => {});
      await seite('modelle', `$('#modell-chip').click()`); await js(`$('#modelle').classList.add('versteckt'); $('#modell-chip').classList.remove('offen')`).catch(() => {});
      await seite('verlauf', `verlaufZeigen(true)`); await js(`verlaufZeigen(false)`).catch(() => {});
      for (const t of ['allgemein', 'agenten', 'clis', 'apps', 'system', 'meine', 'laden', 'downloads', 'cowork', 'konten', 'stats'])
        await seite('s-' + t, ['allgemein', 'agenten', 'clis', 'apps', 'system'].includes(t) ? `oeffneEinstellungen('${t}')` : `oeffneBib('${t}')`);
      await js(`schliesseBib()`);
      await seite('chat', `zeigeWorkspace('chat')`);
      await seite('studio', `zeigeStudio(Object.keys(BEREICHE)[0])`);
      await js(`zeigeTerminal()`);
      for (const b of ['video', 'upscale', 'stimme', 'film']) await seite('studio-' + b, `zeigeStudio('${b}')`);
      await seite('cowork', `zeigeWorkspace('auto')`);
      await js(`zeigeTerminal()`);
      await seite('agentmenue', `oeffneAgentMenue()`); await js(`schliesseMenues(); 1`);
      await seite('hoeren', `hoerenPopAuf()`); await js(`hoerenPopZu(); 1`).catch(() => {});
      await seite('agents', `(async () => { await neuerAgent({ tool: 'shell', name: 'Zweiter' }); await neuerAgent({ tool: 'shell', name: 'Dritter' }); })()`);
      await warte(1500); await bild('m-agents2');
      await seite('einrichtung', `zeigeEinrichtung()`); await js(`$('#einrichtung').classList.add('versteckt')`).catch(() => {});
      await seite('link', `zeigeLink()`); await js(`$('#link').classList.add('versteckt')`).catch(() => {});
      await seite('update', `updatePopup({ version: '9.9.9', notizen: '### Test\\n- eins' }, true)`); await js(`updatePopupZu()`).catch(() => {});
      await js(`cfg.design = 'classic'; designAnwenden('classic')`); await warte(600); await bild('m-classic-leiste');
      await js(`$('#f-kontext').click()`); await warte(600); await bild('m-classic-kontext'); await js(`$('#kontext-pop').classList.add('versteckt'); cfg.design = 'modern'; designAnwenden('modern')`);
      const lage = JSON.parse(await js(`(async () => { const o = []; for (const [k, m] of [['#tool-chip', '#tools'], ['#modell-chip', '#modelle']]) { schliesseMenues(); $(k).click(); await new Promise((f) => setTimeout(f, 400)); const c = $(k).getBoundingClientRect(), b = $(m).getBoundingClientRect(); o.push({ k, mitte: Math.round((b.left + b.width / 2) - (c.left + c.width / 2)), rand: b.left >= 15 && b.right <= innerWidth - 15, buendig: Math.round(innerWidth - b.right - (innerWidth - $('#einst-chip').getBoundingClientRect().right)), l: Math.round(b.left), r: Math.round(b.right), w: innerWidth, ueber: Math.round(c.top - b.bottom) }); } schliesseMenues(); return JSON.stringify(o); })()`));
      console.log('MENUE UEBER KNOPF', lage.every((l) => l.rand && l.ueber >= 4 && l.ueber <= 12 && (Math.abs(l.mitte) <= 2 || l.k === '#modell-chip')) ? 'ok' : 'FEHLT', JSON.stringify(lage));
      await js(`zeigeTerminal(); hinweis('Could not start the LM Studio server – open LM Studio → Developer → Start Server', 8000); 1`); await warte(600); await bild('m-hinweis');
      const hw = JSON.parse(await js(`JSON.stringify((() => { const h = $('#hinweis').getBoundingClientRect(), l = $('#leiste').getBoundingClientRect(); return { rechts: Math.round(innerWidth - h.right), ueber: Math.round(l.top - h.bottom), sicht: getComputedStyle($('#hinweis')).opacity }; })())`));
      console.log('HINWEIS PLATZ', hw.rechts === 16 && hw.ueber >= 8 && hw.ueber <= 16 && hw.sicht === '1' ? 'ok' : 'FEHLT', JSON.stringify(hw));
      fs.writeFileSync(path.join(process.env.GLOWLINE_TEST, 'modern.json'), JSON.stringify(ergebnis, null, 1));
      const alleF = ergebnis.reduce((n, s) => n + s.raus.length, 0);
      console.log('MODERN', alleF ? 'FEHLT' : 'ok', alleF + ' Abweichungen auf ' + ergebnis.length + ' Seiten', ergebnis.map((s) => s.wo + ':' + s.raus.length).join(' '));
    }
    if (was.includes('artexmessen')) {
      // ARTEX-Profile auf den Mess-Proxy umbiegen und beim Beenden zurueck – mit einer WEGWERF-Datenbank
      // (ARTEX' eigenes portables Postgres als Programm, eigener Datenordner + Port), nie die echte ARTEX-DB
      const { execFileSync } = require('child_process');
      const pgsql = path.join(process.env.USERPROFILE, 'Projekte', 'ARTEX', 'pg', 'pgsql');
      if (!fs.existsSync(path.join(pgsql, 'bin', 'initdb.exe'))) console.log('ARTEX MESSEN uebersprungen (kein portables Postgres)');
      else {
        const wo = path.join(process.env.GLOWLINE_TEST, 'artexfake');
        const bin = (x) => path.join(pgsql, 'bin', x);
        const dbPort = 54000 + Math.floor(Math.random() * 900);
        fs.mkdirSync(path.join(wo, 'pg'), { recursive: true });
        execFileSync('cmd', ['/c', 'mklink', '/J', path.join(wo, 'pg', 'pgsql'), pgsql], { windowsHide: true });
        fs.mkdirSync(path.join(wo, 'app', 'artex-9.9.9'), { recursive: true });
        fs.writeFileSync(path.join(wo, 'app', 'artex-9.9.9', 'artex.exe'), '');
        fs.writeFileSync(path.join(wo, 'app', 'artex-9.9.9', 'config.json'), JSON.stringify({ database: { host: '127.0.0.1', port: dbPort, user: 'artex', password: '', dbname: 'artex' } }));
        const daten = path.join(wo, 'pg', 'data');
        execFileSync(bin('initdb.exe'), ['-D', daten, '-U', 'artex', '-A', 'trust', '-E', 'UTF8'], { windowsHide: true, stdio: 'ignore' });
        execFileSync(bin('pg_ctl.exe'), ['-D', daten, '-o', '-p ' + dbPort, '-l', path.join(wo, 'pg', 'pg.log'), '-w', 'start'], { windowsHide: true, stdio: 'ignore' });
        const psql = (befehl, db = 'artex') => execFileSync(bin('psql.exe'), ['-h', '127.0.0.1', '-p', String(dbPort), '-U', 'artex', '-d', db, '-At', '-F', '|', '-c', befehl], { windowsHide: true }).toString().trim();
        try {
          psql('CREATE DATABASE artex', 'postgres');
          psql("CREATE TABLE llm_profiles (id bigserial PRIMARY KEY, name text, format text, base_url text, model text, is_default boolean NOT NULL DEFAULT false); INSERT INTO llm_profiles (name, format, base_url, model, is_default) VALUES ('Ollama', 'ollama', NULL, 'gemma-x', false), ('LM-Studio', 'openai', 'http://127.0.0.1:1235/v1', 'qwen-test', true), ('Cloud', 'openai', 'https://api.openai.com/v1', 'gpt-x', false)");
          const vorOrdner = cfg.artexOrdner, vorBasis = cfg.artexBasis;
          cfg.artexOrdner = wo; cfg.artexBasis = {};
          const bk = { lmstudio: 'http://127.0.0.1:1235', ollama: 'http://127.0.0.1:11434' };
          const r1 = await artex.messenEinrichten(cfg.port, bk);
          const nach = psql('SELECT id, coalesce(base_url, \'-\') FROM llm_profiles ORDER BY id');
          const r2 = await artex.messenEinrichten(cfg.port, bk);
          const basis = JSON.stringify(cfg.artexBasis);
          const zurueck = artex.messenZurueck(cfg.port);
          const danach = psql('SELECT id, coalesce(base_url, \'-\') FROM llm_profiles ORDER BY id');
          const g = 'http://127.0.0.1:' + cfg.port + '/s/artex/';
          const soll = `1|${g}ollama/v1\n2|${g}lmstudio/v1\n3|https://api.openai.com/v1`;
          // Leiste in der ARTEX-Ansicht: Modell aus dem Standard-Profil, bevor ARTEX etwas fragt
          const leiste = await js(`(() => { const a = ansicht, s = stats.get('artex'); stats.delete('artex'); artexProfil = ${JSON.stringify(r1.profil)}; ansicht = 'artex'; zeichneLeiste(); const n = $('#modell-name').textContent + '|' + $('#tool-name').textContent; ansicht = a; artexProfil = null; if (s) stats.set('artex', s); zeichneLeiste(); return n; })()`);
          console.log('ARTEX MESSEN', r1.ok && r1.geaendert === 2 && nach.replace(/\r/g, '') === soll && r2.geaendert === 0 && basis === JSON.stringify({ 1: '', 2: 'http://127.0.0.1:1235/v1' })
            && zurueck && danach.replace(/\r/g, '') === '1|-\n2|http://127.0.0.1:1235/v1\n3|https://api.openai.com/v1' && JSON.stringify(cfg.artexBasis) === '{}'
            && r1.profil && r1.profil.model === 'qwen-test' && r1.profil.backend === 'lmstudio' && /^qwen-test\|ARTEX$/.test(leiste) ? 'ok' : 'FEHLT',
            JSON.stringify({ r1, r2, nach, basis, zurueck, danach, leiste }));
          cfg.artexOrdner = vorOrdner; cfg.artexBasis = vorBasis;
        } finally {
          try { execFileSync(bin('pg_ctl.exe'), ['-D', daten, '-m', 'immediate', '-w', 'stop'], { windowsHide: true, stdio: 'ignore' }); } catch {}
          try { execFileSync('cmd', ['/c', 'rmdir', path.join(wo, 'pg', 'pgsql')], { windowsHide: true }); } catch {}
        }
      }
    }
    if (was.includes('system')) {
      // Settings → System: Helligkeit, Version/Updates, Release Notes, versteckte Startwerte (10× Tab)
      await js(`oeffneEinstellungen('system')`); await warte(1500);
      const sys = JSON.parse(await js(`JSON.stringify({ nav: !!document.querySelector('.bib-tabs button[data-tab="system"]'), gruppen: [...document.querySelectorAll('#einst .m-gruppe')].map((g) => g.textContent), regler: !!document.querySelector('#einst .helligkeit-regler input'), notizen: (document.querySelector('#einst .einst-notizen') || {}).innerText || '' })`));
      console.log('SYSTEM SEITE', sys.nav && sys.regler && /^Display\|Version & updates\|What’s new in \d+\.\d+\.\d+$/.test(sys.gruppen.join('|')) && /Settings has a System page/.test(sys.notizen) && /tokens per second/.test(sys.notizen) ? 'ok' : 'FEHLT', JSON.stringify(sys));
      await bild('sys-1-seite');
      await js(`zeigeTab('allgemein')`); await warte(500);
      const allg = await js(`[...document.querySelectorAll('#einst .m-gruppe')].map((g) => g.textContent).join('|')`);
      console.log('SYSTEM UPDATES UMGEZOGEN', !/Updates|Version/.test(allg) ? 'ok' : 'FEHLT', allg);
      await js(`zeigeTab('system')`); await warte(700);
      const hell = await js(`(() => { const r = document.querySelector('#einst .helligkeit-regler input'); r.value = 120; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); const a = document.documentElement.style.filter + '|' + cfg.helligkeit + '|' + document.querySelector('#einst .helligkeit-regler .durchsicht-zahl').textContent; r.value = 100; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); return a + '|' + (document.documentElement.style.filter || 'leer'); })()`);
      console.log('SYSTEM HELLIGKEIT', hell === 'brightness(1.2)|120|120 %|leer' ? 'ok' : 'FEHLT', hell);
      // 9× Tab: noch nichts, 10×: Startwerte sichtbar
      const tab = (n) => js(`(() => { for (let i = 0; i < ${n}; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return !!document.querySelector('#einst .einst-start'); })()`);
      const neun = await tab(9); await warte(1700);
      const nachPause = await tab(9); await warte(100);
      const zehn = await tab(1); await warte(400);
      console.log('SYSTEM GEHEIM', !neun && !nachPause && zehn ? 'ok' : 'FEHLT', JSON.stringify({ neun, nachPause, zehn }));
      await bild('sys-2-geheim');
      const vorher = +(await js(`gespartJetzt()`));
      const tokVorher = await js(`(zeigeTab('stats'), new Promise((r) => setTimeout(() => r([...document.querySelectorAll('.stats-karte')].slice(0, 3).map((k) => k.querySelector('b').textContent).join('|')), 900)))`);
      await js(`zeigeTab('system')`); await warte(600);
      // nach Seitenwechsel bleibt es offen (erst beim Schliessen der Settings wieder weg)
      const nochDa = await js(`!!document.querySelector('#einst .einst-start')`);
      const setze = async (f, v) => { await js(`(() => { const e = document.querySelector('#einst .start-feld[data-feld="${f}"]'); e.value = '${v}'; e.dispatchEvent(new Event('change')); })()`); await warte(500); };
      const feldWert = (f) => js(`document.querySelector('#einst .start-feld[data-feld="${f}"]').value`);
      // 1) nur Tokens: Saved + Requests rechnen sich selbst aus, Vorgeschichte entsteht
      const aktivVorher = await js(`(zeigeTab('stats'), new Promise((r) => setTimeout(() => r(document.querySelectorAll('.stats-heat i.s1, .stats-heat i.s2, .stats-heat i.s3, .stats-heat i.s4').length), 900)))`);
      await js(`zeigeTab('system')`); await warte(600);
      await setze('tokens', 2000000);
      const auto = { ...cfg.startWerte, felder: [await feldWert('dollar'), await feldWert('anfragen')] };
      const er = statistik.stand().erfunden, ew = Object.values(er);
      const summe = (f) => ew.reduce((x, t) => x + f(t), 0);
      const vor = Object.keys(er).every((k) => !Object.keys(statistik.stand().tage).some((e) => e <= k && statistik.stand().tage[e].anfragen > 0));
      const modellSumme = ew.every((t) => Object.values(t.modelle).reduce((x, n) => x + n, 0) === t.tokens);
      const gleich = JSON.stringify(er) === JSON.stringify(statistik.stand().erfunden);
      const bereiche = +(await js(`Object.keys(START_ANTEIL).reduce((a, k) => a + startAnteil(k).dollar, 0)`));
      const seite = JSON.parse(await js(`(zeigeTab('stats'), new Promise((r) => setTimeout(() => r(JSON.stringify({ aktiv: document.querySelectorAll('.stats-heat i.s1, .stats-heat i.s2, .stats-heat i.s3, .stats-heat i.s4').length, modelle: document.querySelectorAll('.stats-modell').length, karten: [...document.querySelectorAll('.stats-karte')].map((k) => k.querySelector('b').textContent) })), 900)))`));
      await bild('sys-3-vorgeschichte');
      await js(`zeigeTab('system')`); await warte(600);
      console.log('SYSTEM STARTWERTE AUTO', auto.tokens === 2e6 && auto.dollar > 0 && auto.anfragen > 0 && !(auto.eigen || {}).dollar && auto.felder[0] === auto.dollar.toFixed(2) && auto.felder[1] === String(auto.anfragen)
        && ew.length >= 3 && summe((t) => t.tokens) === 2e6 && summe((t) => t.anfragen) === auto.anfragen && Math.abs(summe((t) => t.dollar) - auto.dollar) < 1e-6 && vor && modellSumme && gleich
        && Math.abs(bereiche - auto.dollar) < 1e-6 && seite.aktiv >= aktivVorher + Math.min(ew.length, 3) && seite.modelle >= 1 ? 'ok' : 'FEHLT',
        JSON.stringify({ auto, tage: ew.length, sT: summe((t) => t.tokens), sA: summe((t) => t.anfragen), sD: summe((t) => t.dollar), vor, modellSumme, gleich, bereiche, aktivVorher, seite }));
      // 2) eigener Betrag bleibt, Requests rechnen weiter mit; Feld leeren = wieder automatisch
      await setze('dollar', 1000);
      await setze('tokens', 4000000);
      const eigen = { ...cfg.startWerte };
      await setze('dollar', '');
      const wiederAuto = { ...cfg.startWerte };
      console.log('SYSTEM STARTWERTE EIGEN', eigen.dollar === 1000 && eigen.eigen.dollar && eigen.anfragen > auto.anfragen && !wiederAuto.eigen.dollar && wiederAuto.dollar > 0 && wiederAuto.dollar !== 1000 ? 'ok' : 'FEHLT', JSON.stringify({ eigen, wiederAuto }));
      await setze('dollar', 1000); await setze('tokens', 2000000); await setze('anfragen', 50);
      const nachher = +(await js(`gespartJetzt()`));
      const leiste = await js(`document.querySelector('#gespart').textContent`);
      const tokNach = await js(`(zeigeTab('stats'), new Promise((r) => setTimeout(() => r([...document.querySelectorAll('.stats-karte')].slice(0, 3).map((k) => k.querySelector('b').textContent).join('|')), 900)))`);
      const st = statistik.stand().start;
      console.log('SYSTEM STARTWERTE', nochDa && Math.abs(nachher - vorher - 1000) < 0.001 && /1[\d.,]*\d\s?\$/.test(leiste) && tokNach !== tokVorher && st.dollar === 1000 && st.tokens === 2e6 && st.anfragen === 50 ? 'ok' : 'FEHLT', JSON.stringify({ nochDa, vorher, nachher, leiste, tokVorher, tokNach, st }));
      await js(`zeigeTab('system')`); await warte(600);
      await js(`[...document.querySelectorAll('#einst .einst-start .anp-knopf')].pop().click()`); await warte(300);
      const zurueck = +(await js(`gespartJetzt()`));
      await js(`schliesseBib()`); await warte(300);
      await js(`oeffneEinstellungen('system')`); await warte(800);
      const wiederZu = await js(`!document.querySelector('#einst .einst-start')`);
      console.log('SYSTEM ZURUECK', Math.abs(zurueck - vorher) < 0.001 && !cfg.startWerte && wiederZu && !Object.keys(statistik.stand().erfunden).length ? 'ok' : 'FEHLT', JSON.stringify({ zurueck, vorher, wiederZu }));
      await js(`schliesseBib()`);

      // Apps: eigener Glowline-Port als Ollama-Adresse, gemessen wie die Coding-Werkzeuge
      const http = require('http');
      const altOllama = cfg.backends.ollama;
      const fake = http.createServer((q, r) => {
        let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
          if (q.url === '/api/tags') { r.setHeader('content-type', 'application/json'); return r.end('{"models":[{"name":"gemma-test:4b"}]}'); }
          const j = JSON.parse(b || '{}');
          if (q.url === '/api/chat' && j.stream !== false) {
            r.setHeader('content-type', 'application/x-ndjson');
            let i = 0;
            const t = setInterval(() => {
              if (i < 20) { r.write(JSON.stringify({ model: j.model, message: { role: 'assistant', content: 'w' + i + ' ' }, done: false }) + '\n'); i++; return; }
              clearInterval(t);
              r.end(JSON.stringify({ model: j.model, message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 321, eval_count: 40, eval_duration: 800000000 }) + '\n');
            }, 25);
            return;
          }
          if (q.url === '/api/chat') { r.setHeader('content-type', 'application/json; charset=utf-8'); return r.end(JSON.stringify({ model: j.model, message: { content: 'ok' }, done: true, prompt_eval_count: 100, eval_count: 10, eval_duration: 250000000 })); }
          r.statusCode = 404; r.end();
        });
      });
      await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
      cfg.backends.ollama = 'http://127.0.0.1:' + fake.address().port;
      const enden = [];
      const hoer = (x) => { if (x.tab === 'app~systest' && x.phase === 'ende') enden.push(x); };
      proxy.on('stat', hoer);
      const tor = await proxy.appTor('app~systest');
      const umg = await apps.llmUmgebung('systest');
      const kostenVorher = await js(`JSON.stringify(kostenBereich('apps').tokens)`);
      const tags = await fetch('http://127.0.0.1:' + tor + '/api/tags').then((r) => r.json()).catch((e) => ({ fehler: e.message }));
      const strom = await fetch('http://127.0.0.1:' + tor + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gemma-test:4b', messages: [{ role: 'user', content: 'hi' }] }) }).then((r) => r.text());
      const ganz = await fetch('http://127.0.0.1:' + tor + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gemma-test:4b', stream: false, messages: [{ role: 'user', content: 'hi' }] }) }).then((r) => r.json());
      await warte(500);
      const e1 = enden[0] || {}, e2 = enden[1] || {};
      console.log('APPS PORT MISST', tags.models && strom.split('\n').filter(Boolean).length === 21 && ganz.message && ganz.message.content === 'ok'
        && e1.status === 'ok' && e1.eingabe === 321 && e1.ausgabe === 40 && Math.abs(e1.tps - 50) < 0.01 && e1.model === 'gemma-test:4b' && e1.backend === 'ollama'
        && e2.eingabe === 100 && e2.ausgabe === 10 && Math.abs(e2.tps - 40) < 0.01
        && umg.OLLAMA_HOST === 'http://127.0.0.1:' + tor && umg.LASTLOOK_OLLAMA === umg.OLLAMA_HOST && umg.GLOWLINE_LLM_URL === umg.OLLAMA_HOST + '/v1' && (await proxy.appTor('app~systest')) === tor ? 'ok' : 'FEHLT',
        JSON.stringify({ tor, tags, zeilen: strom.split('\n').filter(Boolean).length, e1, e2, umg: umg.OLLAMA_HOST }));
      // Leiste in der App-Ansicht zeigt die Werte der App, "Saved" zaehlt im Bereich Apps
      const app1 = JSON.parse(await js(`(() => { const a = ansicht, b = appAktiv; ansicht = 'apps'; appAktiv = 'systest'; zeichneLeiste(); const r = { tps: $('#tps').textContent, info: $('#modell-info').textContent, werkzeug: $('#tool-name').textContent, kosten: kostenBereich('apps').tokens, bereich: kostenBereichFuer({ tab: 'app~x' }) + '/' + kostenBereichFuer({ tab: 'artex' }) }; ansicht = a; appAktiv = b; zeichneLeiste(); return JSON.stringify(r); })()`));
      const kv = JSON.parse(kostenVorher);
      console.log('APPS LEISTE', /^40(.0)?$/.test(app1.tps) && /gemma-test:4b/.test(app1.info) && app1.werkzeug === 'Apps' && app1.kosten.ausgabe === kv.ausgabe + 50 && app1.bereich === 'apps/apps' ? 'ok' : 'FEHLT', JSON.stringify(app1), kostenVorher);
      proxy.off('stat', hoer);
      cfg.backends.ollama = altOllama;
      fake.close();
    }
    if (was.includes('apps')) {
      // Erraten womit ein Projekt startet (Node/Python/Go/statisch) + GitHub-Link pruefen
      const mk = (name, dateien) => { const d = path.join(process.env.GLOWLINE_TEST, 'repo-' + name); fs.mkdirSync(d, { recursive: true }); for (const [f, inhalt] of Object.entries(dateien)) fs.writeFileSync(path.join(d, f), inhalt); return d; };
      const node = apps.analysiere(mk('node', { 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }), 'README.md': 'runs on http://localhost:5173' }));
      const py = apps.analysiere(mk('py', { 'requirements.txt': 'flask', 'app.py': 'x' }));
      const go = apps.analysiere(mk('go', { 'go.mod': 'module x' }));
      const stat = apps.analysiere(mk('stat', { 'index.html': '<h1>hi' }));
      const pnpm = apps.analysiere(mk('pnpm', { 'package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '5' } }), 'pnpm-lock.yaml': '' }));
      const yarn = apps.analysiere(mk('yarn', { 'package.json': JSON.stringify({ scripts: { start: 'node s.js' } }), 'yarn.lock': '' }));
      const next = apps.analysiere(mk('next', { 'package.json': JSON.stringify({ scripts: { dev: 'next dev' } }) }));
      const pmOk = pnpm.install === 'pnpm install' && pnpm.start === 'pnpm run dev' && pnpm.port === 5173 && yarn.install === 'yarn install' && yarn.start === 'yarn start' && next.start === 'npm run dev' && next.port === 3000;
      const gh = apps.githubTeile('https://github.com/BaaRai/ARTEX'), ghBad = apps.githubTeile('https://evil.example/repo');
      // Praepariertes Repo (".."/".") darf nie aus dem apps-Ordner herausfuehren
      const bose = ['..', '.', '...'].every((r) => apps.sichererName(r) === 'app') && ['..', '.', 'x/../..'].every((r) => apps.imOrdner(apps.freierOrdner(r)));
      // Eine App mit echtem Mini-Server starten, Status, stoppen, entfernen (Ordner unter apps/ wird geloescht)
      const port = 39871;
      const appDir = path.join(app.getPath('userData'), 'apps', 'testapp');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(path.join(appDir, 'server.js'), `require('http').createServer((q,r)=>r.end('ok')).listen(${port},'127.0.0.1')`);
      const eintrag = apps.speichere({ name: 'Testapp', ordner: appDir, install: '', start: 'node server.js', port });
      // Start-Befehl, der sofort abstuerzt: muss schnell scheitern statt 30 s zu warten
      const kaputt = apps.speichere({ name: 'Kaputt', ordner: appDir, install: '', start: 'node gibtsnicht.js', port: 39873 });
      const t0 = Date.now(); const kaputtR = await apps.start(kaputt.id); const kaputtMs = Date.now() - t0;
      await apps.entfernen(kaputt.id);
      fs.mkdirSync(appDir, { recursive: true }); fs.writeFileSync(path.join(appDir, 'server.js'), `require('http').createServer((q,r)=>r.end('ok')).listen(${port},'127.0.0.1')`);
      const schnellOk = !kaputtR.ok && kaputtR.grund === 'kein-port' && kaputtMs < 10000;
      const viele = [1, 2, 3, 4, 5].map((n) => apps.speichere({ name: 'Id' + n, ordner: appDir, start: 'x', port: 1 }).id);
      const idsOk = new Set(viele).size === 5 && apps.hol(eintrag.id).name === 'Testapp';
      for (const v of viele) { const l = apps.liste().filter((a) => a.id !== v); const c = cfg; c.apps = l; }
      const startR = await apps.start(eintrag.id);
      const stLauf = await apps.status(eintrag.id);
      await apps.stop(eintrag.id); await warte(800);
      const stAus = await apps.status(eintrag.id);
      // Bearbeiten: Name + Port einer gespeicherten App aendern (gleiche id, ein Eintrag, Werte uebernommen)
      const port2 = 39872;
      const eintrag2 = apps.speichere({ id: eintrag.id, name: 'Testapp2', ordner: appDir, install: '', start: 'node server.js', port: port2 });
      const editOk = eintrag2.id === eintrag.id && apps.liste().filter((a) => a.id === eintrag.id).length === 1 && apps.hol(eintrag.id).name === 'Testapp2' && apps.hol(eintrag.id).port === port2;
      // Oberflaeche: Ansicht wechseln, Liste enthaelt die App, Edit zeigt das vorbefuellte Formular, "+ Add app" das leere
      // zeigeApps() ohne App oeffnet die Uebersicht in den Settings (kein eigener Apps-Bereich mehr)
      await js(`zeigeTerminal(); zeigeApps()`); await warte(900);
      const inSettings = await js(`bibOffen() && bibTab === 'apps' && document.body.dataset.ansicht !== 'apps'`);
      // Uebersicht: Empfehlung ARTEX + eigene App als Karte + "Add app"
      const startseite = inSettings && await js(`!!document.querySelector('#bib-apps-inhalt [data-empf="artex"]') && !!document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"]') && !!document.querySelector('#bib-apps-inhalt .app-karte-neu')`);
      await bild('apps-start');
      // Werkzeug-Menue: standardmaessig keine App (auch kein ARTEX); "Show in tool menu" holt sie rein, Klick oeffnet sie
      const vorherMenue = await js(`(document.querySelector('#tool-chip').click(), new Promise((r) => setTimeout(() => { r(document.querySelectorAll('#tools [data-app-menue]').length); schliesseMenues(); }, 400)))`);
      await js(`document.querySelector('#bib-apps-inhalt [data-empf="artex"] .app-pin').click(); document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"] .app-pin').click()`);
      const pinText = await js(`document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"] .app-pin').textContent`);
      await js(`schliesseBib()`);
      const imMenueJetzt = await js(`(document.querySelector('#tool-chip').click(), new Promise((r) => setTimeout(() => r([...document.querySelectorAll('#tools [data-app-menue]')].map((b) => b.querySelector('b').textContent).join(',')), 600)))`);
      await bild('apps-menue');
      await js(`document.querySelector('#tools [data-app-menue="${eintrag.id}"]').click()`); await warte(800);
      const ausMenue = await js(`document.body.dataset.ansicht === 'apps' && appAktiv === '${eintrag.id}'`);
      const gespeichert = JSON.stringify(cfg.menueApps);
      await js(`setzeImMenue('artex', false); setzeImMenue('${eintrag.id}', false); oeffneEinstellungen('apps')`); await warte(900);
      const pinOk = vorherMenue === 0 && pinText.indexOf('In tool menu') > 0 && imMenueJetzt === 'ARTEX,Testapp2' && ausMenue && gespeichert === JSON.stringify(['artex', eintrag.id]);
      console.log('APPS MENUE', pinOk ? 'ok' : 'FEHLT ' + JSON.stringify({ vorherMenue, pinText, imMenueJetzt, ausMenue, gespeichert }));
      // Karte → Open: Settings zu, die App laeuft in ihrer Ansicht; Liste oben enthaelt sie
      await js(`document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"] button').click()`); await warte(900);
      const geoeffnet = await js(`!bibOffen() && document.body.dataset.ansicht === 'apps' && appAktiv === '${eintrag.id}'`);
      const ansichtApps = await js(`document.body.dataset.ansicht`);
      const inListe = await js(`[...document.querySelectorAll('#apps-wahl option')].some((o) => o.textContent === 'Testapp2')`);
      // Edit oeffnet das Formular in den Settings
      await js(`document.querySelector('#apps-edit').click()`); await warte(1200);
      const editForm = await js(`bibOffen() && bibTab === 'apps' && !!document.querySelector('#bib-apps-inhalt .app-form-titel') && document.querySelector('#bib-apps-inhalt .app-form-titel').textContent.indexOf('Edit') === 0 && [...document.querySelectorAll('#bib-apps-inhalt .app-feld input')].some((x) => x.value === '${port2}')`);
      await bild('apps-edit');
      // "+ Add app" auf der Uebersicht
      await js(`zeigeTab('apps')`); await warte(800);
      await js(`document.querySelector('#bib-apps-inhalt .app-karte-neu').click()`); await warte(300);
      const formular = await js(`!!document.querySelector('#bib-apps-inhalt .app-form .app-ein')`);
      // Warnung "auf eigene Gefahr": Knopf erst nach Haken frei
      const risiko = await js(`(() => { const k = document.querySelector('#bib-apps-inhalt .app-haken input'), b = document.querySelector('#bib-apps-inhalt .ax-knopf');
        if (!k || !b || !document.querySelector('#bib-apps-inhalt .app-risiko') || !b.disabled) return false;
        k.click(); const frei = !b.disabled; k.click(); return frei && b.disabled; })()`);
      await bild('apps');
      await js(`schliesseBib(); zeigeTerminal()`); await warte(300);
      const wegTerminal = await js(`document.querySelector('#apps').classList.contains('versteckt')`);
      await js(`zeigeApps('${eintrag.id}')`); await warte(300); await js(`zeigeWorkspace('auto')`); await warte(300);
      const wegCowork = await js(`document.querySelector('#apps').classList.contains('versteckt')`);
      await js(`zeigeTerminal()`); await warte(200);
      // Deinstallieren ueber den Knopf auf der Karte (Rueckfrage abbrechen = bleibt, bestaetigen = Ordner + Karte weg)
      await js(`oeffneEinstellungen('apps')`); await warte(900);
      const abbrechen = await js(`(() => { const alt = window.confirm; window.confirm = () => false; document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"] .app-weg').click(); window.confirm = alt; return 1; })()`);
      await warte(500);
      const bleibt = abbrechen && apps.hol(eintrag.id) && fs.existsSync(appDir);
      await js(`(() => { const alt = window.confirm; window.confirm = () => true; document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"] .app-weg').click(); setTimeout(() => { window.confirm = alt; }, 50); return 1; })()`);
      await warte(1500);
      const karteWeg = await js(`bibOffen() && !document.querySelector('#bib-apps-inhalt [data-app="${eintrag.id}"]') && !!document.querySelector('#bib-apps-inhalt .app-karte-neu')`);
      await bild('apps-deinstalliert');
      const weg = { ok: !!bleibt && karteWeg && !apps.hol(eintrag.id) };
      console.log('APPS DEINSTALLIEREN', weg.ok && !fs.existsSync(appDir) ? 'ok' : 'FEHLT ' + JSON.stringify({ bleibt, karteWeg, eintrag: !!apps.hol(eintrag.id), ordner: fs.existsSync(appDir) }));
      // pnpm/yarn fehlen: ueber npx holen (sonst scheitert z. B. IT-Tools mit "pnpm not found"); npm bleibt wie es ist
      const pmErw = (b, exe) => (apps.hatProgramm(exe) ? b : 'npx --yes ' + b);
      const pmFall = apps.mitPm('pnpm install') === pmErw('pnpm install', 'pnpm') && apps.mitPm('yarn run dev') === pmErw('yarn run dev', 'yarn') && apps.mitPm('npm start') === 'npm start' && apps.mitPm('pnpmx a') === 'pnpmx a';
      console.log('APPS PM', pmFall ? 'ok' : 'FEHLT', apps.mitPm('pnpm install'));
      // Port nur aus dem Startskript (IT-Tools: dev = vite, daneben "preview --port 5050"); README-Docker-Port zaehlt bei Vite nicht
      const itt = apps.analysiere(mk('itt', { 'package.json': JSON.stringify({ scripts: { dev: 'vite', preview: 'vite preview --port 5050' }, devDependencies: { vite: '4' } }), 'pnpm-lock.yaml': '', 'README.md': 'docker run -p 8080:80 x · open http://localhost:8080' }));
      const vcfg = apps.analysiere(mk('vcfg', { 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }), 'vite.config.ts': 'export default { server: { port: 3333 } }' }));
      const nodeReadme = apps.analysiere(mk('nrd', { 'package.json': JSON.stringify({ scripts: { start: 'node s.js' } }), 'README.md': 'open http://localhost:4000' }));
      const portOk = itt.port === 5173 && vcfg.port === 3333 && nodeReadme.port === 4000;
      console.log('APPS PORT', portOk ? 'ok' : 'FEHLT ' + JSON.stringify({ itt: itt.port, vcfg: vcfg.port, nodeReadme: nodeReadme.port }));
      // Server, der nur auf IPv6 (::1) lauscht – so wie Vite mit "localhost" unter neuem Node – muss als laufend gelten
      const v6 = require('http').createServer((q, r) => r.end('ok'));
      const v6da = await new Promise((x) => { v6.once('error', () => x(false)); v6.listen(39877, '::1', () => x(true)); });
      const v6e = apps.speichere({ name: 'V6', ordner: mk('v6', {}), install: '', start: 'x', port: 39877 });
      const v6Ok = v6da ? (await apps.status(v6e.id)).laeuft : 'kein-ipv6';
      v6.close(); await apps.entfernen(v6e.id);
      console.log('APPS IPV6', v6Ok === true || v6Ok === 'kein-ipv6' ? 'ok' : 'FEHLT', v6Ok);
      // Install scheitert: verstaendliche Zeile aus der Ausgabe zurueckgeben (nach einem zweiten Versuch)
      const instDir = mk('inst', { 'x.txt': '' });
      const inst = apps.speichere({ name: 'Inst', ordner: instDir, install: 'node -e "console.log(\'lade\');console.error(\'ERR_PNPM_FETCH_404 paket fehlt\');process.exit(1)"', start: 'node s.js', port: 39879 });
      const instR = await apps.start(inst.id);
      await apps.entfernen(inst.id);
      console.log('APPS INSTALL FEHLER', !instR.ok && instR.grund === 'install-fehler' && /ERR_PNPM_FETCH_404 paket fehlt/.test(instR.fehler || '') ? 'ok' : 'FEHLT ' + JSON.stringify(instR));
      // Add-ons: Spec-Kit-Karte zeigt den Stand des Arbeitsordners; Entfernen laesst eigene Inhalte (specs/, bearbeitete Verfassung) liegen
      const specOrdner = (name, { integrationen = [], verfassung = 'VORLAGE' } = {}) => {
        const d = mk(name, {});
        const w = (rel, inhalt) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), inhalt); };
        w('.specify/integration.json', JSON.stringify({ installed_integrations: integrationen, version: '1.4.8' }));
        w('.specify/init-options.json', '{}'); w('.specify/scripts/powershell/x.ps1', ''); w('.specify/templates/constitution-template.md', 'VORLAGE');
        w('.specify/memory/constitution.md', verfassung); w('.claude/settings.json', '{}'); fs.mkdirSync(path.join(d, '.claude', 'skills'), { recursive: true });
        return d;
      };
      const sk1 = specOrdner('spec-eigen', { verfassung: '# Unsere Regeln' });
      fs.mkdirSync(path.join(sk1, 'specs', '001-x'), { recursive: true }); fs.writeFileSync(path.join(sk1, 'specs', '001-x', 'spec.md'), 'x');
      const ent1 = await addons.speckitEntfernen(sk1);
      const ent1Ok = ent1.ok && ent1.behalten.join() === '.specify/memory/constitution.md,specs/' && !fs.existsSync(path.join(sk1, '.specify', 'scripts')) && !fs.existsSync(path.join(sk1, '.specify', 'templates'))
        && fs.existsSync(path.join(sk1, '.specify', 'memory', 'constitution.md')) && fs.existsSync(path.join(sk1, '.claude', 'settings.json')) && !fs.existsSync(path.join(sk1, '.claude', 'skills'));
      const sk2 = specOrdner('spec-leer');
      const ent2 = await addons.speckitEntfernen(sk2);
      const ent2Ok = ent2.ok && !ent2.behalten.length && !fs.existsSync(path.join(sk2, '.specify'));
      const sk3 = specOrdner('spec-da', { integrationen: ['claude', 'codex'] });
      const stDa = addons.speckitStatus(sk3), stNein = addons.speckitStatus(sk2);
      const specKarte = async (d) => { await js(`window.__arbAlt = window.__arbAlt || arbeitsOrdner; arbeitsOrdner = () => ${JSON.stringify(d)}; appsStartseite()`); await warte(700);
        return js(`(() => { const k = document.querySelector('#bib-apps-inhalt [data-addon="speckit"]'); return k ? [k.querySelector('.app-marke').textContent, k.querySelector('.ax-knopf').textContent, !!k.querySelector('.app-weg')].join('|') : 'keine'; })()`); };
      await js(`oeffneEinstellungen('apps')`); await warte(900);
      const kDa = await specKarte(sk3); await bild('apps-addons'); const kNein = await specKarte(sk2);
      const teilDa = await js(`[...document.querySelectorAll('#bib-apps-inhalt .apps-teil b')].map((b) => b.textContent).join(',')`);
      await js(`arbeitsOrdner = window.__arbAlt; 1`);
      const addonsOk = ent1Ok && ent2Ok && stDa.da && stDa.integrationen.join() === 'claude,codex' && !stNein.da && kDa === 'set up|How to use|true' && kNein === 'not set up|Set up|false' && teilDa === 'Recommended,Add-ons,My apps';
      console.log('ADDONS SPECKIT', addonsOk ? 'ok' : 'FEHLT ' + JSON.stringify({ ent1, ent1Ok, ent2, ent2Ok, stDa, stNein, kDa, kNein, teilDa }));
      await js(`schliesseBib()`);
      console.log('APPS', node.start === 'npm run dev' && node.port === 5173 && node.install === 'npm install' && py.start === 'python app.py' && py.install === 'pip install -r requirements.txt'
        && go.start === 'go run .' && stat.start.includes('serve') && gh && gh.repo === 'ARTEX' && !ghBad && bose && editOk && editForm && pmOk && schnellOk && wegTerminal && wegCowork && risiko && idsOk
        && startR.ok && stLauf.laeuft && stLauf.unser && !stAus.laeuft && ansichtApps === 'apps' && inListe && inSettings && startseite && geoeffnet && formular && weg.ok && !fs.existsSync(appDir)
        ? 'ok' : 'FEHLT ' + JSON.stringify({ node, py: py.start, go: go.start, stat: stat.start, gh: !!gh, ghBad: !!ghBad, bose, editOk, editForm, pmOk, pnpm, yarn: yarn.start, next, schnellOk, kaputtR, kaputtMs, wegTerminal, wegCowork, risiko, idsOk, startR, stLauf, stAus: stAus.laeuft, ansichtApps, inListe, inSettings, startseite, geoeffnet, formular, weg: weg.ok, ordnerWeg: !fs.existsSync(appDir) }));
    }
    if (was.includes('loeschen')) {
      // "Sure?" bleibt stehen, waehrend nebenbei ein Modell laedt (Video-Bereich, Karte nicht sichtbar)
      await js(`zeigeStudio('bild')`);
      await warte(1200);
      await js(`sz.auswahl = { datei: sz.galerie.find((g) => /\.png$/.test(g.datei)).datei }; zeichneStudio(); [...document.querySelectorAll('.s-buehne .m-knopf')].find((b) => b.textContent === 'Delete').click()`);
      for (const pr of [11, 12, 13]) { win.webContents.send('studio', { vorgang: 'modell:z-image', prozent: pr }); await warte(300); }
      const a1 = await js(`[...document.querySelectorAll('.s-buehne .m-knopf')].map((b) => b.textContent).join(',')`);
      await js(`zeichneStudio()`);
      const a2 = await js(`[...document.querySelectorAll('.s-buehne .m-knopf')].map((b) => b.textContent).join(',')`);
      await warte(4500);
      const a3 = await js(`[...document.querySelectorAll('.s-buehne .m-knopf')].map((b) => b.textContent).join(',')`);
      console.log('LOESCHEN', a1, '|', a2, '|', a3);
      // Laengen-Regler im Video-Bereich: Download-Fortschritt darf ihn nicht neu bauen
      await js(`zeigeStudio('video')`);
      await warte(1200);
      await js(`document.querySelector('#studio-links input[type=range]').merker = 1`);
      for (const pr of [14, 15, 16]) { win.webContents.send('studio', { vorgang: 'modell:z-image', prozent: pr }); await warte(300); }
      console.log('REGLER', await js(`document.querySelector('#studio-links input[type=range]').merker === 1 ? 'bleibt' : 'NEU GEBAUT'`));
      win.webContents.send('studio', { vorgang: 'modell:z-image', fertig: true, fehler: 'cancelled' });
      await warte(500);
    }
    if (was.includes('sicher')) {
      // Cancel braucht zwei Klicks (gespielter Auftrag, nichts laeuft wirklich)
      await js(`zeigeStudio('bild')`);
      await warte(1200);
      console.log('STANDARD', await js(`document.querySelector('.s-formate .an').textContent`));
      await js(`window.__abgebrochen = []; const alt = window.api.studioAbbrechen; window.api.studioAbbrechen = (v) => window.__abgebrochen.push(v); window.__altAbbrechen = alt; sz.auftraege.set('auftrag:spiel', { vorgang: 'auftrag:spiel', art: 'bild', text: 'Generating', prozent: 30, start: Date.now() }); sz.auswahl = { vorgang: 'auftrag:spiel' }; zeichneStudio()`).catch((e) => console.log('ERR', e.message));
      const klick = () => js(`(() => { const b = document.querySelector('.s-lauf .m-knopf'); b.click(); return b.textContent + '/' + window.__abgebrochen.length; })()`);
      const k1 = await klick();
      await bild('s-cancel-sicher');
      const k2 = await klick();
      console.log('CANCEL', k1, k2);
      await js(`sz.auftraege.delete('auftrag:spiel'); sz.auswahl = null; zeichneStudio()`);
    }
    if (was.includes('expressknopf')) {
      await js(`oeffneBib('meine')`);
      await warte(1500);
      await bild('k-bib');
      await js(`document.querySelector('#bib-express').click()`);
      await warte(2500);
      const sicht = () => js(`[!document.querySelector('#bib').classList.contains('versteckt'), !document.querySelector('#einrichtung').classList.contains('versteckt'), cfg.einrichtung || '-'].join(',')`);
      console.log('KNOPF offen', await sicht());
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      await warte(800);
      console.log('KNOPF esc', await sicht());
    }
    if (was.includes('ohneollama')) {
      await js(`zeigeEinrichtung()`);
      await warte(2500);
      console.log('OHNE START', await js(`[...document.querySelectorAll('.ein-chip')].map((c) => c.textContent).join(' / ')`));
      await js(`document.querySelector('.ein-wahl .ein-karte').click()`);
      await warte(2500);
      for (const t of ['bild', 'video', 'stimme', 'upscale']) { await js(`document.querySelector('[data-teil=${t}]').click()`); await warte(700); }
      console.log('OHNE ZEILEN', await js(`[...document.querySelectorAll('#ein-inhalt .ein-zeile')].map((z) => z.querySelector('b').textContent + ' = ' + z.querySelector('.ein-gb').textContent).join(' | ') + ' || ' + document.querySelector('.ein-summe').textContent`));
      await bild('o-express');
      await js(`document.querySelector('#ein-los').click()`);
      for (let i = 0; i < 60; i++) { await warte(1000); if (await js(`!!(ein.stand && ein.stand.fertig)`)) break; }
      console.log('OHNE FERTIG', await js(`JSON.stringify(ein.stand.schritte.map((x) => x.titel + ':' + x.status + (x.fehler ? '(' + x.fehler + ')' : ''))) + ' | ' + document.querySelector('#ein-lauf-summe').textContent + ' | retry=' + !document.querySelector('#ein-nochmal').classList.contains('versteckt') + ' | cfg=' + cfg.einrichtung + ',' + cfg.defaultModel`));
      console.log('OHNE INSTALLER', await js(`[...document.querySelectorAll('#ein-inhalt .inst')].map((z) => z.textContent).join(' | ') || 'keiner'`));
      await bild('o-fertig');
    }
    if (was.includes('befehlecht')) {
      await js(`zeigeWorkspace('auto'); chat.verlaeufe.auto = []; chat.fest = ''; zeichneChat()`);
      for (const t of ['/code what is 2+2? answer in one line', 'frag lfm3: sag hallo in einem wort']) {
        await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`);
        for (let i = 0; i < 240 && (await js('!!chat.laeuft')); i++) await warte(500);
        console.log('ECHT', t, '->', await js(`JSON.stringify((() => { const n = verlauf().slice(-1)[0]; return { rolle: n.rolle || '', modell: n.modell, text: String(n.content || n.fehler).slice(0, 80) }; })())`), '| user:', await js(`verlauf().slice(-2)[0].content`));
      }
    }
    if (was.includes('kosten')) {
      // Saved costs: Tabs je Bereich, Studio-Zaehler kommen vom Hauptprozess
      await js(`zeigeTerminal(); cfg.kosten = { coding: { modell: 'sonnet', preis: { name: 'Claude Sonnet', eingabe: 3, cache: 0.3, ausgabe: 15 }, tokens: { neu: 1000000, cache: 0, ausgabe: 100000 } } }; zeichneLeiste()`);
      win.webContents.send('kosten', { bild: 5, videoSek: 20, zeichen: 3000 });
      await warte(400);
      await js(`document.querySelector('#f-gespart').click()`);
      await warte(400);
      console.log('KOSTEN TABS', await js(`[...document.querySelectorAll('#p-tabs button')].map((b) => b.textContent).join(',')`), '| gesamt', await js(`document.querySelector('#p-gesamt').textContent`));
      for (const t of ['coding', 'denken', 'chat', 'bild', 'video', 'stimme']) {
        await js(`kostenTab = '${t}'; zeichnePreise()`);
        await warte(200);
        if (t === 'bild') await bild('kosten-bild');
        console.log('KOSTEN', t, await js(`document.querySelector('#p-titel').textContent + ' | ' + [...document.querySelectorAll('#p-liste b')].map((b) => b.textContent).join(',') + ' | ' + document.querySelector('#p-summe').textContent`));
      }
      // eigener Preis fuer Video
      await js(`kostenTab = 'video'; zeichnePreise(); const i = document.querySelector('#p-je'); i.value = '0.5'; i.dispatchEvent(new Event('input'))`);
      console.log('KOSTEN EIGEN', await js(`document.querySelector('#p-summe').textContent + ' | ' + document.querySelector('#p-gesamt').textContent + ' | leiste ' + document.querySelector('#gespart').textContent`));
      await bild('kosten-video');
    }
    if (was.includes('cowork')) {
      // Cowork = ein Knopf, Ordner in der Leiste, Rollen im Modellfenster, festes/genanntes Modell
      await js(`zeigeTerminal(); zeichneLeiste()`);
      await warte(500);
      console.log('CW ORDNER', await js(`(document.querySelector('#ordner-chip') ? 'KNOPF NOCH DA' : 'kein Ordner-Knopf') + ' | zahnrad ' + getComputedStyle(document.querySelector('#einst-chip')).display`));
      await js(`document.querySelector('#tool-chip').click()`);
      await warte(500);
      await bild('cw-menue');
      console.log('CW MENUE', await js(`[...document.querySelectorAll('#tools > button:not(.unter):not(.aus) b, #tools > .klapp b')].map((b) => b.textContent).join(' | ')`));
      await js(`document.querySelector('#tools [data-modus]').click()`);
      await warte(800);
      console.log('CW CHAT', await js(`'modi=' + document.querySelector('#chat-modi').classList.contains('versteckt') + ' rollen=' + document.querySelector('#chat-rollen').classList.contains('versteckt') + ' zahnrad=' + getComputedStyle(document.querySelector('#einst-chip')).display + ' titel=' + document.querySelector('#titel-text').textContent`));
      await bild('cw-chat');
      await js(`document.querySelector('#chat-modelle').click()`);
      await warte(2500);
      await bild('cw-modelle');
      console.log('CW ROLLEN', await js(`[...document.querySelectorAll('#auto-rollen .rolle')].map((r) => r.querySelector('b').textContent + '=' + r.querySelector('select').selectedOptions[0].textContent).join(' | ')`));
      console.log('CW GENANNT', await js(`['frag gemma: was ist 2+2', 'ask kat-coder to fix this', 'mach das mit dem Bild', 'mit python', 'hallo'].map((t) => t + ' -> ' + (genanntesModell(t) || '-')).join(' | ')`));
      await js(`schliesseBib(); setzeChatModell(${JSON.stringify(process.env.GLOWLINE_TEST_MODELL || 'lfm3:1.7b')})`);
      await warte(500);
      await bild('cw-fest');
      console.log('CW FEST', await js(`document.querySelector('#chat-rollen').textContent + ' | ' + document.querySelector('#chat-text').placeholder`));
      await js(`[...document.querySelectorAll('#chat-rollen button')][0].click()`);
      await warte(300);
      console.log('CW ZURUECK', await js(`chat.fest + '|' + document.querySelector('#chat-rollen').classList.contains('versteckt')`));
      // Befehle
      const tippe = (t) => js(`(() => { const x = document.querySelector('#chat-text'); x.focus(); x.value = ${JSON.stringify('X')}.replace('X', ${JSON.stringify(t)}); x.dispatchEvent(new Event('input')); })()`);
      await tippe('/');
      await warte(300);
      console.log('CW VORSCHLAG /', await js(`document.querySelectorAll('#chat-befehle button').length + ' sichtbar=' + !document.querySelector('#chat-befehle').classList.contains('versteckt')`));
      await tippe('/th');
      await warte(300);
      await bild('cw-befehle');
      console.log('CW VORSCHLAG /th', await js(`[...document.querySelectorAll('#chat-befehle b')].map((b) => b.textContent).join(',')`));
      for (const t of ['/help', '/goal learn Python basics', '/thinking on', '/model gemma', '/auto', '/xyz']) {
        await tippe(t);
        await js(`sendeChat()`);
        await warte(400);
        console.log('CW BEFEHL', t, '->', await js(`(document.querySelector('#chat-rollen').textContent || '-') + ' | fest=' + chat.fest + ' denken=' + chat.immerDenken + ' ziel=' + chat.ziel + ' | letzte=' + ((verlauf().slice(-1)[0] || {}).content || '').slice(0, 60).split(String.fromCharCode(10)).join(' ')`));
      }
      await bild('cw-status');
      await js(`document.querySelector('#chat-modelle').click()`);
      await warte(3500);
      await bild('cw-empfehlung');
      console.log('CW EMPF', await js(`document.querySelector('.rollen-pc') ? document.querySelector('.rollen-pc').textContent : '-'`), '||', await js(`[...document.querySelectorAll('#auto-rollen .rolle')].map((r) => r.querySelector('b').textContent + ': ' + ((r.querySelector('.rolle-empf') || {}).textContent || '-') + ' ' + ((r.querySelector('.rolle-empf-name') || {}).textContent || '')).join(' | ')`));
    }
    if (was.includes('profi')) {
      // Advanced-Modus: Schalter, Felder je Bereich, Werte landen im Auftrag (Auftrag wird nur abgefangen)
      await js(`zeigeStudio('video'); cfg.studioProfi = false; zeichneStudio()`);
      await warte(800);
      console.log('PROFI AUS', await js(`!!document.querySelector('.s-profi') + ' felder=' + document.querySelectorAll('.s-profi-felder input').length`));
      await js(`document.querySelector('.s-profi input').click()`);
      await warte(500);
      await bild('p-video');
      console.log('PROFI VIDEO', await js(`[...document.querySelectorAll('.s-profi-felder label')].map((l) => l.querySelector('span').textContent + '=' + l.querySelector('input').placeholder).join(' | ')`));
      for (const b of ['bild', 'upscale', 'stimme']) {
        await js(`zeigeStudio('${b}')`);
        await warte(600);
        console.log('PROFI', b, await js(`[...document.querySelectorAll('.s-profi-felder label span')].map((x) => x.textContent).join(', ') || 'keine'`));
      }
      await bild('p-upscale');
      // Werte eintragen und den Auftrag ansehen statt starten
      const echtAuftrag = studio.auftrag;
      let gefangen = null;
      studio.auftrag = (x) => { gefangen = x; return Promise.resolve({ fehler: 'cancelled' }); };
      await js(`zeigeStudio('video'); sz.felder.video.prompt = 'test'; zeichneStudio(); const s = (k, v) => { const i = document.querySelector('[data-k="profi-' + k + '"]'); i.value = v; i.dispatchEvent(new Event('input')); }; s('sekunden', 8); s('schritte', 99); s('fps', 16); document.querySelector('#studio-los').click()`);
      await warte(500);
      studio.auftrag = echtAuftrag;
      console.log('PROFI AUFTRAG', JSON.stringify(gefangen));
      console.log('PROFI WF', JSON.stringify((() => { const wf = studio.workflowTest({ modell: 'wan22-5b', prompt: 'x', breite: 1280, hoehe: 704, sekunden: 8, schritte: 99, fps: 16, cfg: 'abc' }); return { length: wf[6].inputs.length, steps: wf[8].inputs.steps, cfg: wf[8].inputs.cfg, fps: wf[10].inputs.fps }; })()));
    }
    if (was.includes('videoupscale')) {
      // echtes Video aus der Galerie hochskalieren (Grafikkarte!)
      const v = process.env.GLOWLINE_TEST_VIDEO ? { datei: process.env.GLOWLINE_TEST_VIDEO } : studio.galerie().find((x) => /\.mp4$/i.test(x.datei) && !/[\\/]upscale[\\/]/.test(x.datei));
      if (process.env.GLOWLINE_TEST_VIDEO) freigegeben.add(path.resolve(v.datei));
      console.log('VUP QUELLE', v && v.datei.split(/[\\/]/).pop());
      await js(`zeigeStudio('video'); sz.auswahl = { datei: ${JSON.stringify(v ? v.datei : '')} }; zeichneStudio()`);
      await warte(1200);
      console.log('VUP KNOEPFE', await js(`[...document.querySelectorAll('.s-aktionen button')].map((b) => b.textContent).join(',')`));
      await js(`[...document.querySelectorAll('.s-aktionen button')].find((b) => b.textContent === 'Upscale →').click()`);
      await warte(1200);
      await bild('v-upscale-feld');
      console.log('VUP FELD', await js(`document.querySelector('.s-datei video') ? 'video da' : 'kein video'`), await js(`(document.querySelector('#studio-los') || {}).textContent`));
      const t0 = Date.now();
      const r = await studio.auftrag({ id: 'vup' + Date.now(), modell: 'esrgan-x4', bildDatei: v.datei }, vramFrei);
      console.log('VUP ERGEBNIS', JSON.stringify(r), ((Date.now() - t0) / 1000).toFixed(0) + 's');
    }
    if (was.includes('anpassen')) {
      // Werkzeug-Menue anpassen: nur Codex + Claude Code, Codex zuerst; ueberlebt einen Neustart
      const sichtbar = () => js(`[...document.querySelectorAll('#tools > button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.querySelector('b').textContent).join(' | ')`);
      await js(`zeigeTerminal(); document.querySelector('#tool-chip').click()`);
      await warte(500);
      console.log('ANP START', await sichtbar());
      await js(`document.querySelector('#tools-einst-knopf').click()`);
      await warte(600);
      await bild('t-anpassen');
      console.log('ANP LISTE', await js(`[...document.querySelectorAll('#einst .einst-liste span')].map((x) => x.textContent).join(' | ')`));
      for (const name of ['OpenCode', 'Antigravity', 'More agents', 'Cowork', 'Studio']) await js(`[...document.querySelectorAll('#einst .einst-liste')].find((z) => z.querySelector('span').textContent === ${JSON.stringify(name)}).querySelector('input').click()`);
      await js(`[...document.querySelectorAll('#einst .einst-liste')].find((z) => z.querySelector('span').textContent === 'Codex').querySelectorAll('button')[0].click()`);
      await warte(300);
      await bild('t-angepasst');
      await js(`schliesseMenues(); document.querySelector('#tool-chip').click()`);
      await warte(300);
      console.log('ANP DANACH', await sichtbar());
      await bild('t-menue-neu');
      await js('location.reload()');
      await warte(4000);
      await js(`document.querySelector('#tool-chip').click()`);
      await warte(500);
      console.log('ANP NEUSTART', await sichtbar());
      await js(`oeffneEinstellungen('agenten'); [...document.querySelectorAll('#einst .tools-fuss button')].find((b) => b.textContent === 'Reset list').click(); schliesseBib(); document.querySelector('#tool-chip').click()`);
      console.log('ANP RESET', await sichtbar());
      await js(`schliesseMenues()`);
    }
    if (was.includes('auto')) {
      // Auto-Chat: Rollen anzeigen, je Nachricht das passende Modell (Studio wird mit GLOWLINE_TEST_ATTRAPPE vorgespielt)
      const letzte = () => js(`(() => { const v = verlauf(); const n = v[v.length - 1]; return JSON.stringify({ rolle: n.rolle, modell: n.modell, text: String(n.fehler || n.content || '').replace(/[ \\n]+/g, ' ').slice(0, 110), denken: !!n.denken, art: n.medien && n.medien.art }); })()`);
      const fertig = async () => { for (let i = 0; i < 240; i++) { await warte(500); if (await js('!chat.laeuft')) break; } await warte(300); return letzte(); };
      const sag = async (t) => { await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`); return fertig(); };
      console.log('AUTO SELBST', JSON.stringify(Object.fromEntries(Object.entries(await autoChat.rollen(true)).map(([k, v]) => [k, v.id]))));
      await js(`zeigeWorkspace('auto')`);
      await warte(2500);
      console.log('AUTO LEISTE', await js(`[...document.querySelectorAll('#chat-rollen .rolle')].map((r) => r.querySelector('span').textContent + '=' + r.querySelector('select').selectedOptions[0].textContent).join(' | ')`));
      console.log('AUTO MENUE', await js(`(document.querySelector('#tool-chip').click(), [...document.querySelectorAll('#tools [data-modus] b, #tools [data-studio] b')].map((x) => x.textContent).join(' | '))`));
      await js(`schliesseMenues()`);
      await bild('a-leer');
      console.log('AUTO HALLO', await sag('Hi, wie geht es dir?'));
      console.log('AUTO CSS', await sag('Wie mache ich in CSS ein div mittig?'));
      console.log('AUTO NACHFRAGE', await sag('und wenn es nur waagerecht sein soll?'));
      console.log('AUTO MATHE', await sag('Löse: 2x + 7 = 3x - 5'));
      console.log('AUTO DANKE', await sag('danke!'));
      await bild('a-text');
      await js(`chat.anhang = ${JSON.stringify((studio.galerie().find((x) => /\.png$/i.test(x.datei)) || {}).datei || '')}; zeichneAnhang()`);
      console.log('AUTO SEHEN', await sag('Was ist auf dem Bild?'));
      console.log('AUTO SEHEN2', await sag('Welche Farben kommen darin vor?'));
      console.log('AUTO BILD', await sag('Erstelle ein Bild von einem Hund am Strand'));
      await bild('a-ende');
      console.log('AUTO LEISTE MODELL', await js(`document.querySelector('#modell-name').textContent`));
      const vorher = await js('verlauf().length');
      await js('location.reload()');
      await warte(4000);
      console.log('AUTO NACH NEUSTART', await js(`chat.modus + ' ' + (chat.verlaeufe.auto || []).length`), 'vorher', vorher);
      await js(`zeigeWorkspace()`);
      await warte(1500);
      await bild('a-neustart');
    }
    if (was.includes('datei')) {
      // Cowork legt Dateien an (gegen den Ollama-Nachbau, config.json im Testordner zeigt auf ihn)
      const ziel = process.env.GLOWLINE_TEST_DATEIORDNER;
      const letzte = () => js(`(() => { const n = verlauf()[verlauf().length - 1]; return JSON.stringify({ rolle: n.rolle, text: String(n.fehler || n.content || '').slice(0, 90), datei: n.datei && { ordner: n.datei.ordner, geaendert: n.datei.geaendert, dateien: (n.datei.dateien || []).map((f) => f.name + ' ' + f.groesse) } }); })()`);
      const sag = async (t, befehl) => {
        await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`);
        let zwischen = null;
        for (let i = 0; i < 120; i++) { await warte(100); if (!zwischen) zwischen = await js(`(() => { const n = chat.antwort; return n && n.datei && n.datei.status ? n.datei.status : null; })()`); if (await js('!chat.laeuft')) break; }
        await warte(300);
        return (zwischen ? '[unterwegs: ' + zwischen + '] ' : '') + (await letzte());
      };
      await js(`zeigeWorkspace('auto')`);
      await warte(2500);
      console.log('DATEI FRAGE', await sag('Was ist eine HTML-Datei?'));
      console.log('DATEI NEU', await sag(`Erstelle in ${ziel} eine HTML-Datei mit einem kleinen Hüpfspiel`));
      console.log('DATEI INHALT', fs.readFileSync(path.join(ziel, 'hopser-spiel.html'), 'utf8').includes('background:black'));
      await bild('d-neu');
      console.log('DATEI AENDERN', await sag('mach den Hintergrund blau'));
      console.log('DATEI INHALT2', fs.readFileSync(path.join(ziel, 'hopser-spiel.html'), 'utf8').includes('background:blue'), fs.readdirSync(ziel).join(','));
      console.log('DATEI BEFEHL', await sag(`/file zwei dateien in ${ziel}`));
      console.log('DATEI ORDNER', fs.readdirSync(ziel).join(','), fs.existsSync(path.join(ziel, 'notizen', 'liste.md')));
      console.log('DATEI KNOEPFE', await js(`[...document.querySelectorAll('.datei-zeile')].map((z) => z.querySelector('b').textContent + ':' + [...z.querySelectorAll('button')].map((b) => b.textContent).join('/')).join(' | ')`));
      console.log('DATEI MODELL SIEHT', await js(`JSON.stringify(verlauf().filter((n) => !n.lokal).map(fuerModell).slice(-1)[0].content.slice(0, 120))`));
      // fremde Datei wird nie ueberschrieben, Oeffnen nur fuer eigene
      console.log('DATEI EIGENE', JSON.stringify(cfg.erstellteDateien.map((p) => path.basename(p))), eigeneDatei(path.join(ziel, 'hopser-spiel.html')) ? 'eigen' : 'fremd', eigeneDatei('C:\\Windows\\win.ini') ? 'FEHLER' : 'win.ini fremd');
      await bild('d-ende');
    }
    if (was.includes('durchsicht')) {
      // Einstellung "Window transparency": Flaechen durchscheinend, Menues deckend; Clear braucht ein so gestartetes Fenster
      const e = {};
      const alpha = () => { const bm = win.letztesBild; if (!bm) return -1; const { width: b, height: h } = bm.getSize(); const px = bm.toBitmap(); const i = (Math.round(h * 0.4) * b + Math.round(b * 0.6)) * 4; return px[i + 3]; };
      // Standard fuer neue Installationen: 15 % mit weichgezeichnetem Look – danach von "Off"/Clear aus pruefen
      e.standard = STANDARD.durchsicht === 15 && STANDARD.durchsichtArt === 'blur';
      await js(`cfg.durchsicht = 0; cfg.durchsichtArt = 'klar'; window.api.setConfig({ durchsicht: 0, durchsichtArt: 'klar' }).then(() => durchsichtAnwenden())`); await warte(600);
      await js(`zeigeTerminal(); 1`);
      e.klar = await js(`document.body.classList.contains('fenster-klar')`) === !!process.env.GLOWLINE_TEST_DURCHSICHT;
      await js(`oeffneEinstellungen('allgemein')`); await warte(600);
      await bild('t-einst');
      e.zeilen = await js(`!!document.querySelector('.einst-durchsicht input[type=range]') && document.querySelectorAll('.einst-durchsicht .durchsicht-art button').length === 2 && $('.durchsicht-zahl').textContent`);
      await js(`(() => { const w = document.querySelector('.einst-durchsicht input[type=range]'); w.value = 35; w.dispatchEvent(new Event('input')); w.dispatchEvent(new Event('change')); })(); 1`); await warte(300);
      e.zahl = await js(`$('.durchsicht-zahl').textContent + '|' + $('.einst-durchsicht input[type=range]').style.getPropertyValue('--wert')`);
      await bild('t-einst-an');
      e.hinweis = await js(`$('#hinweis').textContent`);
      e.cfg = cfg.durchsicht;
      await js(`schliesseBib(); zeigeTerminal(); 1`); await warte(600);
      e.an = await js(`document.body.classList.contains('durchsicht') + '|' + getComputedStyle(document.body).backgroundColor + '|' + term.options.allowTransparency + '|' + term.options.theme.background + '|' + getComputedStyle($('#leiste')).backgroundColor`);
      await js(`(() => { const E = String.fromCharCode(27); term.write(E + '[1mGlowline' + E + '[0m text stays readable ' + E + '[32mgreen' + E + '[0m ' + E + '[44m blue cell ' + E + '[0m'); term.write('\\r\\n\\u276f\\u00a0' + E + '[2mTry "refactor <filepath>"' + E + '[22m' + E + '[K'); return 1; })()`); await warte(400);
      await bild('t-durchsicht');
      e.alphaAn = alpha();
      // grauer (dim) Text darf keinen schwarzen Block bekommen (Fehler im WebGL-Addon, build/xterm-flicken.js):
      // Pixel im Leerzeichen hinter "Try" muss so hell sein wie der freie Hintergrund daneben
      {
        const [x, y, x2, iw] = await js(`(() => { const r = term.element.querySelector('.xterm-screen').getBoundingClientRect(), d = term._core._renderService.dimensions.css.cell; return [r.left + d.width * 5.5, r.top + d.height * 1.5, r.left + d.width * 60, innerWidth]; })()`);
        const bm = win.letztesBild;
        if (bm) {
          const { width: b } = bm.getSize(), px = bm.toBitmap(), s = b / iw;
          const hell = (cx) => { const i = (Math.round(y * s) * b + Math.round(cx * s)) * 4; return px[i + 3]; }; // Deckkraft: der Block war voll deckend
          e.dim = Math.abs(hell(x) - hell(x2)) < 30 ? 'ok' : hell(x) + '/' + hell(x2);
        } else e.dim = 'kein Bild';
      }
      // Menue darueber bleibt deckend
      await js(`document.querySelector('#modell-chip').click()`); await warte(400);
      e.menue = await js(`getComputedStyle(document.querySelector('#modelle')).backgroundColor`);
      await js(`schliesseMenues(); 1`);
      await js(`oeffneEinstellungen('allgemein')`); await warte(500);
      await js(`document.querySelector('.durchsicht-art [data-art="blur"]').click(); 1`); await warte(300);
      e.blur = cfg.durchsichtArt === 'blur' && (await js(`durchsichtHinweis() + '|' + $('#hinweis').textContent`)) === '|Transparency look: blurred';
      await js(`schliesseBib(); 1`);
      await js(`cfg.durchsicht = 0; cfg.durchsichtArt = 'klar'; window.api.setConfig({ durchsicht: 0, durchsichtArt: 'klar' }).then(() => durchsichtAnwenden())`); await warte(600);
      e.aus = await js(`document.body.classList.contains('durchsicht') + '|' + getComputedStyle(document.body).backgroundColor + '|' + term.options.allowTransparency + '|' + term.options.theme.background`);
      await bild('t-durchsicht-aus');
      e.alphaAus = alpha();
      const klarTest = !!process.env.GLOWLINE_TEST_DURCHSICHT;
      const ok = e.standard && e.klar && e.zeilen && e.zeilen === 'Off' && e.zahl === '35 %|43.75%' && (klarTest ? e.hinweis === 'Transparency: 35 %' : /^Transparency: 35 % – restart Glowline/.test(e.hinweis)) && e.cfg === 35
        && e.an === 'true|rgba(14, 14, 14, 0.65)|true|#00000000|rgba(0, 0, 0, 0)' && !/rgba\(.*0\.\d+\)/.test(e.menue) && e.blur
        && e.aus === 'false|rgb(14, 14, 14)|false|#0e0e0e' && (klarTest ? e.alphaAn > 160 && e.alphaAn < 170 && e.alphaAus === 255 && e.dim === 'ok' : true);
      console.log('DURCHSICHT', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('verlauf')) {
      // Seitenleiste "History": erfundene Chats aller CLIs in einem Test-Home (die echten Speicher bleiben unberuehrt)
      const e = {};
      const home = path.join(ordner, 'vl-home');
      fs.rmSync(home, { recursive: true, force: true });
      const da = path.join(ordner, 'vl-projekt'); fs.mkdirSync(da, { recursive: true });
      const weg = path.join(ordner, 'vl-gibts-nicht');
      const schreib = (rel, zeilen, alterTage) => {
        const d = path.join(home, rel); fs.mkdirSync(path.dirname(d), { recursive: true });
        fs.writeFileSync(d, zeilen.map((z) => JSON.stringify(z)).join('\n') + '\n');
        const t = (Date.now() - alterTage * 86400000) / 1000; fs.utimesSync(d, t, t);
      };
      schreib('.claude/projects/C--p/c1-aaaa.jsonl', [{ type: 'user', cwd: da, message: { role: 'user', content: '<command-name>/clear</command-name>' } }, { type: 'user', cwd: da, message: { role: 'user', content: [{ type: 'text', text: 'Fix the login bug in auth.js' }] } }, { type: 'ai-title', aiTitle: 'Login bug fix' }], 0);
      schreib('.claude/projects/C--p/c2-leer.jsonl', [{ type: 'user', isMeta: true, cwd: da, message: { role: 'user', content: 'meta' } }], 0);
      schreib('.claude/projects/C--q/c3-weg.jsonl', [{ type: 'user', cwd: weg, message: { role: 'user', content: 'Old project that was deleted' } }], 40);
      schreib('.codex/sessions/2026/12/05/rollout-2026-12-05-x.jsonl', [{ type: 'session_meta', payload: { id: '019a-codex-1', cwd: da } }, { type: 'event_msg', payload: { type: 'user_message', message: 'Build a snake game in one HTML file' } }], 1);
      // Local / Cloud: Chat mit Cloud-Modell; Test-Chat in einem "Temp"-Ordner wird nie gezeigt
      const vlTemp = path.join(ordner, 'vl-temp'); fs.mkdirSync(vlTemp, { recursive: true });
      schreib('.claude/projects/C--w/c4-wolke.jsonl', [{ type: 'user', cwd: da, message: { role: 'user', content: 'Plan the cloud release' } }, { type: 'assistant', cwd: da, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'ok' }] } }], 2);
      schreib('.claude/projects/C--t/c5-test.jsonl', [{ type: 'user', cwd: vlTemp, message: { role: 'user', content: 'Selbsttest chat' } }, { type: 'assistant', cwd: vlTemp, message: { role: 'assistant', model: 'qwen4-35b-a3b', content: [{ type: 'text', text: 'ok' }] } }], 0);
      schreib('.codex/sessions/2026/12/06/rollout-2026-12-06-l.jsonl', [{ type: 'session_meta', payload: { id: '019a-codex-lokal', cwd: da } }, { type: 'turn_context', payload: { model: 'gemma4:31b-cloud' } }, { type: 'event_msg', payload: { type: 'user_message', message: 'Ollama cloud chat' } }], 5);
      schreib('.qwen/projects/p/chats/q-1.jsonl', [{ type: 'user', cwd: da, provenance: 'real_user', message: { parts: [{ text: 'Explain what this repo does' }] } }], 3);
      {
        const { DatabaseSync } = require('node:sqlite');
        const dbp = path.join(home, '.local', 'share', 'opencode', 'opencode.db'); fs.mkdirSync(path.dirname(dbp), { recursive: true });
        const db = new DatabaseSync(dbp);
        db.exec('CREATE TABLE session (id TEXT, title TEXT, directory TEXT, time_updated INTEGER, tokens_input INTEGER, parent_id TEXT, time_archived INTEGER)');
        const ins = db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?)');
        ins.run('ses_oc1', 'Refactor the parser', da.replace(/\\/g, '/'), Date.now() - 2 * 3600000, 500, null, null);
        ins.run('ses_oc2', 'New session - 2026-12-06', da, Date.now(), 0, null, null);
        ins.run('ses_oc3', 'Sub task', da, Date.now(), 10, 'ses_oc1', null);
        db.close();
      }
      // Glowline-Code-Sitzungen frueherer Testgruppen kurz beiseite, damit die Liste genau bekannt ist
      const gls = path.join(app.getPath('userData'), 'gl-sitzungen');
      if (fs.existsSync(gls)) fs.renameSync(gls, gls + '-beiseite');
      // nur Chats aus Glowline-Tabs: Laeufe im Projektordner (und im geloeschten Ordner), ein Chat von aussen bleibt weg
      const extern = path.join(ordner, 'vl-extern'); fs.mkdirSync(extern, { recursive: true });
      schreib('.claude/projects/C--x/c6-extern.jsonl', [{ type: 'user', cwd: extern, message: { role: 'user', content: 'Started outside Glowline' } }, { type: 'assistant', cwd: extern, message: { role: 'assistant', model: 'qwen4-35b-a3b', content: [{ type: 'text', text: 'ok' }] } }], 0);
      const laeufeVorher = laeufeLaden().slice();
      for (const tool of ['claude', 'codex', 'qwen', 'opencode']) laeufe.push({ tool, cwd: da, von: Date.now() - 3 * 3600000, bis: Date.now() + 60000 }); // OpenCode-Sitzung ist 2 h alt
      laeufe.push({ tool: 'shell', cwd: weg, von: Date.now() - 60000, bis: null });
      laeufe.push({ tool: 'claude', cwd: vlTemp, von: Date.now() - 60000, bis: null });
      verlaufHome = home; verlaufTemp = [vlTemp];
      await js(`cfg.verlauf = { ...vlCfg(), ort: 'lokal', filter: 'alle' }; zeigeTerminal(); verlaufZeigen(true); 1`);
      for (let i = 0; i < 20 && !(await js(`document.querySelectorAll('#vl-liste .vl-zeile').length`)); i++) await warte(300);
      const zeilen = () => js(`[...document.querySelectorAll('#vl-liste .vl-zeile')].map((z) => z.dataset.id).join(',')`);
      const gruppen = () => js(`[...document.querySelectorAll('#vl-liste .vl-gruppe')].map((z) => z.textContent).join(',')`);
      e.liste = await zeilen();
      e.gruppen = await gruppen();
      e.chips = await js(`[...document.querySelectorAll('#vl-filter button')].map((b) => b.textContent).join(',')`);
      e.titel = await js(`$('#vl-liste .vl-zeile b').textContent`);
      e.platz = await js(`(() => { const v = $('#verlauf').getBoundingClientRect(), t = $('#terms').getBoundingClientRect(); return Math.round(v.width) + '|' + (t.left >= v.right - 1) + '|' + $('#verlauf-knopf').classList.contains('an'); })()`);
      await bild('v-verlauf');
      await js(`$('#vl-filter [data-cli="codex"]').click(); 1`); await warte(300);
      e.filter = await zeilen();
      await js(`$('#vl-filter [data-cli="alle"]').click(); $('#vl-suche').value = 'snake'; $('#vl-suche').dispatchEvent(new Event('input')); 1`); await warte(300);
      e.suche = await zeilen();
      await js(`$('#vl-suche').value = ''; $('#vl-suche').dispatchEvent(new Event('input')); 1`);
      await js(`$('#vl-ort [data-ort="wolke"]').click(); 1`); await warte(300);
      e.wolke = await zeilen() + '|' + (await js(`[...document.querySelectorAll('#vl-filter button')].map((b) => b.textContent).join(',')`)) + '|' + cfg.verlauf.ort;
      await bild('v-verlauf-cloud');
      await js(`$('#vl-ort [data-ort="alle"]').click(); 1`); await warte(300);
      e.alleOrt = await zeilen();
      await js(`$('#vl-ort [data-ort="lokal"]').click(); 1`); await warte(300);
      await warte(400); e.ortZeiger = await js(`$('#vl-ort').classList.contains('seg-bereit') && $('#vl-ort button.an').dataset.ort`);
      // Klick: startet das richtige Werkzeug mit der Sitzungs-ID im Ordner des Chats (hier abgefangen, nichts wird wirklich gestartet)
      e.klick = await js(`(() => { const alt = starteSitzung; let n = null; starteSitzung = (x) => { n = x; }; $('#vl-liste [data-id="019a-codex-1"]').click(); starteSitzung = alt; return JSON.stringify(n); })()`);
      e.wegKlick = await js(`(() => { const alt = starteSitzung; let n = 'nichts'; starteSitzung = (x) => { n = x; }; $('#vl-liste [data-id="c3-weg"]').click(); starteSitzung = alt; return n + '|' + $('#hinweis').textContent; })()`);
      // Strg+Shift+H schliesst und oeffnet die Leiste, die Wahl bleibt gespeichert
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'H', ctrlKey: true, shiftKey: true, bubbles: true })); 1`); await warte(200);
      e.taste = (await js(`$('#verlauf').classList.contains('versteckt') + '|' + cfg.verlauf.offen`)) + '|' + (cfg.verlauf || {}).offen;
      await js(`verlaufUmschalten(); 1`); await warte(300);
      e.tasteAuf = await js(`!$('#verlauf').classList.contains('versteckt')`);
      // Befehlszeilen zum Fortsetzen – eine ID mit Sonderzeichen wird nie angehaengt
      const arg = async (tool, id) => { const x = await baueBefehl(tool, 'lmstudio,test/m', 'vltest', null, id); return x.args.join(' '); };
      e.cmdClaude = /--resume 'c1-aaaa'/.test(await arg('claude', 'c1-aaaa'));
      e.cmdCodex = /codex\.exe' resume '019a-codex-1' /.test(await arg('codex', '019a-codex-1'));
      e.cmdQwen = /--resume 'q-1'/.test(await arg('qwen', 'q-1'));
      e.cmdOpen = /--session 'ses_oc1'/.test(await arg('opencode', 'ses_oc1'));
      e.cmdGl = / --fortsetzen gl-1$/.test(await arg('glowline', 'gl-1'));
      e.cmdBoese = !/resume|evil/.test(await arg('claude', 'x"; evil')) && !/evil/.test(await arg('codex', 'a&evil'));
      // leere History: kein ewiges "Loading…", sondern ein klarer Hinweis
      laeufe = []; await js(`verlaufZeigen(false); verlaufZeigen(true); 1`); await warte(1500);
      e.leer = await js(`$('#vl-liste').textContent`);
      verlaufHome = undefined; verlaufTemp = undefined; laeufe = laeufeVorher;
      e.ohneTab = !(await js(`!!$('#vl-art')`));
      // echter Tab-Lauf wird gemerkt (von/bis) und beim Schliessen beendet
      { const ende = laufBeginn('claude', da, 'abc-1'); const l = laeufe[laeufe.length - 1]; const offen = l.bis === null; ende();
        e.lauf = offen && l.bis >= l.von && l.id === 'abc-1' && JSON.parse(fs.readFileSync(laeufeDatei(), 'utf8')).some((x) => x.id === 'abc-1'); laeufe = laeufeVorher; laeufeSpeichern(); }
      if (fs.existsSync(gls + '-beiseite')) fs.renameSync(gls + '-beiseite', gls);
      await js(`verlaufZeigen(false); 1`);
      const ok = e.liste === 'c1-aaaa,ses_oc1,019a-codex-1,q-1,c3-weg' && e.gruppen === 'Today,Yesterday,Previous 7 days,Older'
        && e.chips === 'All5,Claude Code2,OpenCode1,Codex1,Qwen Code1' && e.titel === 'Login bug fix' && e.platz === '280|true|true'
        && e.ohneTab && e.lauf && e.leer === 'No local chats yet. Chats you start in Glowline show up here.' && e.filter === '019a-codex-1' && e.suche === '019a-codex-1'
        && e.klick === JSON.stringify({ tool: 'codex', cwd: da, fortsetzen: '019a-codex-1' }) && /^nichts\|The folder of this chat is gone/.test(e.wegKlick)
        && e.wolke === 'c4-wolke,019a-codex-lokal|All2,Claude Code1,Codex1|wolke' && e.alleOrt === 'c1-aaaa,ses_oc1,019a-codex-1,c4-wolke,q-1,019a-codex-lokal,c3-weg' && e.ortZeiger === 'lokal'
        && e.taste === 'true|false|false' && e.tasteAuf && e.cmdClaude && e.cmdCodex && e.cmdQwen && e.cmdOpen && e.cmdGl && e.cmdBoese;
      console.log('VERLAUF', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('agenten')) {
      // Mehrere Agents: jeder mit eigenem Terminal + Programm, Raster, Zoom, Wechsel per Taste, Schliessen, Menue "New agent", Local/Cloud
      const e = {};
      const textVon = (i) => js(`(() => { const b = agenten[${i}].term.buffer.active; let t = ''; for (let y = 0; y < b.length; y++) t += b.getLine(y).translateToString(true) + '\\n'; return t; })()`);
      await js(`zeigeTerminal(); starteSitzung({ tool: 'shell' }); 1`); await warte(2500);
      e.eins = await js(`agenten.length + '|' + el.classList.contains('mehrere') + '|' + getComputedStyle(aktiv.kopf).display`);
      await js(`neuerAgent({ tool: 'shell' }).then(() => 1)`); await warte(2500);
      e.zwei = await js(`agenten.length + '|' + el.classList.contains('mehrere') + '|' + (aktiv === agenten[1]) + '|' + (sitzung === agenten[1].sitzung) + '|' + (agenten[0].sitzung.id !== agenten[1].sitzung.id) + '|' + agenten.map((a) => a.name).join(',')`);
      // beim zweiten Agent geht die Leiste einmal von selbst auf: oben "Agents", darunter der Verlauf
      e.leisteAuf = await js(`!$('#verlauf').classList.contains('versteckt') + '|' + !$('#ag-leiste').classList.contains('versteckt') + '|' + $('#ag-liste').querySelectorAll('.ag-karte').length + '|' + $('#ag-zahl').textContent`);
      await bild('ag-leiste-zwei');
      await js(`verlaufZeigen(false); 1`); await warte(300);
      await js(`window.api.write(agenten[0].sitzung.id, 'echo ERSTER-' + 'AGENT\\r'); window.api.write(agenten[1].sitzung.id, 'echo ZWEITER-' + 'AGENT\\r'); 1`); await warte(2500);
      const t0 = await textVon(0), t1 = await textVon(1);
      e.getrennt = /ERSTER-AGENT/.test(t0) && !/ZWEITER-AGENT/.test(t0) && /ZWEITER-AGENT/.test(t1) && !/ERSTER-AGENT/.test(t1);
      e.raster = await js(`(() => { const [a, b] = agenten.map((x) => x.box.getBoundingClientRect()); return el.style.getPropertyValue('--spalten') + '|' + (b.top > a.top + 50) + '|' + (agenten[0].term.cols > 40 && agenten[1].term.rows > 5) + '|' + getComputedStyle(agenten[0].kopf).display; })()`);
      // Klick ins erste Terminal macht es aktiv (Leiste/Titel gelten dann fuer es)
      await js(`agenten[0].box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); 1`); await warte(200);
      e.klick = await js(`(aktiv === agenten[0]) + '|' + (sitzung === agenten[0].sitzung) + '|' + agenten[0].box.classList.contains('aktiv') + '|' + $('#titel-text').textContent.startsWith(agenten[0].name)`);
      await bild('ag-zwei');
      // Menue: 6 weitere PowerShell-Agents auf einmal
      await js(`oeffneAgentMenue(); 1`); await warte(600);
      await js(`amMenue.querySelector('.am-tool[data-tool="shell"]').click(); 1`); await warte(200);
      e.menue = await js(`!amMenue.classList.contains('versteckt') + '|' + amMenue.querySelectorAll('.am-tool').length + '|' + amMenue.querySelector('.am-tool.an').dataset.tool + '|' + /needs no model/.test(amMenue.textContent)`);
      for (let i = 0; i < 20; i++) await js(`(() => { const p = amMenue.querySelectorAll('.am-anzahl button')[1]; if (!p.disabled) p.click(); return 1; })()`);
      e.max = await js(`amMenue.querySelector('.am-anzahl b').textContent + '|' + amMenue.querySelectorAll('.am-anzahl button')[1].disabled`);
      for (let i = 0; i < 20; i++) await js(`(() => { const m = amMenue.querySelectorAll('.am-anzahl button')[0]; if (!m.disabled) m.click(); return 1; })()`);
      for (let i = 0; i < 5; i++) await js(`(() => { amMenue.querySelectorAll('.am-anzahl button')[1].click(); return 1; })()`);
      e.los = await js(`amMenue.querySelector('.am-los').textContent`);
      // Menue bleibt ganz im Fenster – auch mit den Punkten rechts (Knopf + sitzt dann links)
      const imFenster = `(() => { const r = amMenue.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0; })()`;
      e.platz = await js(imFenster);
      await js(`ampelSeite('rechts'); schliesseMenues(); oeffneAgentMenue(); 1`); await warte(400);
      e.platzRechts = await js(imFenster);
      await bild('ag-menue-rechts');
      await js(`ampelSeite(cfg.ampelSeite); schliesseMenues(); oeffneAgentMenue(); amMenue.querySelector('.am-tool[data-tool="shell"]').click(); for (let i = 0; i < 20; i++) { const m = amMenue.querySelectorAll('.am-anzahl button')[0]; if (!m.disabled) m.click(); } for (let i = 0; i < 5; i++) amMenue.querySelectorAll('.am-anzahl button')[1].click(); 1`); await warte(300);
      await bild('ag-menue');
      await js(`amMenue.querySelector('.am-los').click(); 1`);
      for (let i = 0; i < 40 && (await js('agenten.filter((a) => a.sitzung && a.sitzung.id).length')) < 8; i++) await warte(500);
      await warte(1500);
      e.acht = await js(`agenten.length + '|' + el.style.getPropertyValue('--spalten') + '|' + new Set(agenten.map((a) => a.sitzung && a.sitzung.id)).size + '|' + agenten.every((a) => a.term.cols > 20) + '|' + new Set(agenten.map((a) => a.name)).size + '|' + amMenue.classList.contains('versteckt')`);
      await js(`window.api.write(agenten[6].sitzung.id, 'echo SIEBTER-' + 'AGENT\\r'); 1`); await warte(1500);
      e.siebter = /SIEBTER-AGENT/.test(await textVon(6)) && !/SIEBTER-AGENT/.test(await textVon(5));
      await bild('ag-acht');
      // Braucht dich: Freigabe-Frage am Bildschirm (wie bei Claude Code) -> Rahmen blinkt, Karte oben mit Allow/Deny, Punkt am Knopf
      const kennung = async (i) => js(`agenten[${i}].sitzung.kennung`);
      const k2 = await kennung(2);
      blase.werkzeug(k2, 'claude');
      blase.schirm(k2, '\x1b[2J\x1b[1;1H Bash command\r\n\r\n   npm test\r\n\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n');
      await warte(1300);
      e.frage = await js(`agenten[2].box.dataset.zustand + '|' + agenten[2].kopf.querySelector('.agent-status').textContent + '|' + $('#verlauf-knopf').classList.contains('ruft')`);
      await js(`verlaufZeigen(true); 1`); await warte(300);
      e.frageKarte = await js(`(() => { const k = $('#ag-liste .ag-karte'); return $('#ag-liste .ag-gruppe').dataset.art + '|' + k.dataset.nr + '|' + [...k.querySelectorAll('.ag-wahl button')].map((b) => b.textContent).join(',') + '|' + /proceed/.test(k.textContent) + '|' + $('#verlauf-knopf').classList.contains('ruft'); })()`);
      await bild('ag-braucht-dich');
      await js(`$('#ag-liste .ag-wahl button.ja').click(); 1`); await warte(1200);
      e.erlaubt = (blase.letzteAntwort && blase.letzteAntwort.tab === k2 && blase.letzteAntwort.taste === '\r') + '|' + await js(`agenten[2].box.dataset.zustand`);
      blase.werkzeug(k2, 'shell');
      // Arbeitet (laufende Ausgabe ohne Proxy) -> Zeit im Kopf; danach "Done", bis man hinschaut
      await js(`window.api.write(agenten[4].sitzung.id, '1..45 | % { Start-Sleep -Milliseconds 100; "zeile $_" }\\r'); 1`);
      await warte(2600);
      e.arbeitet = await js(`agenten[4].box.dataset.zustand + '|' + /^\\d+:\\d\\d/.test(agenten[4].kopf.querySelector('.agent-status').textContent) + '|' + [...$('#ag-liste').querySelectorAll('.ag-gruppe')].map((g) => g.dataset.art).join(',')`);
      await bild('ag-arbeitet');
      await warte(5000);
      e.fertig = await js(`agenten[4].box.dataset.zustand + '|' + agenten[4].ungelesen + '|' + [...$('#ag-liste').querySelectorAll('.ag-gruppe')].map((g) => g.dataset.art).join(',')`);
      await js(`$('#ag-liste .ag-karte[data-zustand="fertig"]').click(); 1`); await warte(400);
      e.gesehen = await js(`(aktiv === agenten[4]) + '|' + agenten[4].ungelesen + '|' + agenten[4].box.dataset.zustand`);
      // Tasten: Strg+5 wechselt; AltGr (= Strg+Alt) tippt weiter { [ ] } und wird nie abgefangen; Strg+9 gibt es nicht -> geht durch
      const druck = (o) => js(`(() => { const ev = new KeyboardEvent('keydown', { ...${JSON.stringify(o)}, bubbles: true, cancelable: true }); document.dispatchEvent(ev); return ev.defaultPrevented; })()`);
      e.strg5 = (await druck({ key: '5', code: 'Digit5', ctrlKey: true })) + '|' + await js(`aktiv === agenten[4]`);
      e.altgr = [await druck({ key: '{', code: 'Digit7', ctrlKey: true, altKey: true }), await druck({ key: '7', code: 'Digit7', ctrlKey: true, altKey: true }), await druck({ key: '9', code: 'Digit9', ctrlKey: true })].join('|') + '|' + await js(`aktiv === agenten[4]`);
      // Bridge: Agents sehen sich, schicken sich Nachrichten (Schlange, solange das Ziel beschaeftigt ist), lesen den Bildschirm
      const k0 = await kennung(0), k1 = await kennung(1);
      const ruf = async (tab, name, args) => { const r = await fetch(agenten.urlBruecke(tab), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }); const j = await r.json(); return (j.result.isError ? 'FEHLER ' : '') + j.result.content[0].text; };
      const init = await (await fetch(agenten.urlBruecke(k0), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) })).json();
      const namen = JSON.parse(await js(`JSON.stringify(agenten.map((a) => a.name))`));
      e.bInit = init.result.serverInfo.name;
      const liste = await ruf(k0, 'list_agents', {});
      e.bListe = liste.startsWith('You are ' + namen[0]) && namen.slice(1).every((n) => liste.includes('- ' + n + ':'));
      e.bSelbst = /^FEHLER That is you/.test(await ruf(k0, 'send_message', { agent: namen[0], message: 'x' }));
      e.bFalsch = /^FEHLER No agent/.test(await ruf(k0, 'send_message', { agent: 'Niemand', message: 'x' }));
      e.bFremd = (await fetch(agenten.urlBruecke('t99999').replace(/\/agents\/.*/, '/agents/x1'), { method: 'POST', body: '{}' })).status;
      const erste = await ruf(k0, 'send_message', { agent: namen[1].toLowerCase(), message: 'ERSTE-NACHRICHT\nzweite Zeile' });
      await warte(3500);
      e.bErste = /^(Delivered|.*waits)/.test(erste) && /Message from agent .*ERSTE-NACHRICHT/.test((await ruf(k0, 'read_agent', { agent: namen[1], lines: 40 })).replace(/\s+/g, ' '));
      // Ziel wartet auf eine Freigabe: Nachricht wartet (Kopf zeigt ✉ 1), kommt nach der Antwort
      blase.werkzeug(k1, 'claude');
      blase.schirm(k1, ' Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n');
      await warte(900);
      e.bWartet = /waiting for the user/.test(await ruf(k0, 'send_message', { agent: '2', message: 'ZWEITE-NACHRICHT' }));
      await warte(800);
      e.bKopf = await js(`agenten[1].kopf.querySelector('.agent-status').textContent`);
      blase.antworte(k1, '\x1b');
      blase.werkzeug(k1, 'shell');
      const tWarte = Date.now();
      const fertigText = await ruf(k0, 'wait_for_agent', { agent: namen[1], timeout_seconds: 30 });
      e.bWarten = /is done/.test(fertigText) && /ZWEITE-NACHRICHT/.test(fertigText.replace(/\s+/g, ' ')) && Date.now() - tWarte < 25000;
      e.bLeer = await js(`agenten[1].kopf.querySelector('.agent-status').textContent`);
      // Dateien je Agent: zwei Agents, die gleichzeitig starten, bekommen je ihre eigene MCP-Liste (eigenes Gedaechtnis, eigene Bridge-Adresse)
      {
        const st = studio.status, ob = cfg.obsidian, ag = cfg.arbeitsgedaechtnis;
        studio.status = () => ({ ...st(), eingerichtet: false }); cfg.obsidian = 'aus'; cfg.arbeitsgedaechtnis = '256k';
        const idA = require('crypto').randomBytes(16).toString('hex'), idB = require('crypto').randomBytes(16).toString('hex');
        const z = (x) => x.args[x.args.length - 1];
        const [ba, bb] = await Promise.all([baueBefehl('claude', 'ollama/test:1b', 't998', idA), baueBefehl('claude', 'ollama/test:1b', 't999', idB)]);
        const ma = JSON.parse(fs.readFileSync(tabDatei('t998', 'claude-mcp.json'), 'utf8')), mb = JSON.parse(fs.readFileSync(tabDatei('t999', 'claude-mcp.json'), 'utf8'));
        const cx = await baueBefehl('codex', 'ollama/test:1b', 't997', idA);
        await baueBefehl('qwen', 'ollama/test:1b', 't996', idA);
        const qm = JSON.parse(fs.readFileSync(tabDatei('t996', 'qwen-mcp.json'), 'utf8'));
        cfg.bruecke = 'aus';
        const ohne = await baueBefehl('claude', 'ollama/test:1b', 't995', idA);
        delete cfg.bruecke;
        studio.status = st; cfg.obsidian = ob; cfg.arbeitsgedaechtnis = ag;
        e.jeAgent = ma.mcpServers['glowline-memory'].url.endsWith(idA) && mb.mcpServers['glowline-memory'].url.endsWith(idB)
          && ma.mcpServers['glowline-agents'].url.endsWith('/agents/t998') && mb.mcpServers['glowline-agents'].url.endsWith('/agents/t999')
          && z(ba).includes(tabDatei('t998', 'claude-mcp.json')) && z(bb).includes(tabDatei('t999', 'claude-mcp.json')) && /--allowedTools=[^ ]*mcp__glowline-agents/.test(z(ba))
          && /glowline_agents\.url=.*\/agents\/t997/.test(z(cx)) && qm.mcpServers['glowline-agents'].trust === true && !/glowline-agents/.test(fs.readFileSync(tabDatei('t995', 'claude-mcp.json'), 'utf8')) && !/glowline-agents/.test(z(ohne));
        tabDateienWeg('t998');
        e.jeAgentWeg = !fs.existsSync(tabDatei('t998', 'claude-mcp.json')) && fs.existsSync(tabDatei('t999', 'claude-mcp.json'));
        for (const t of ['t999', 't997', 't996', 't995']) tabDateienWeg(t);
      }
      await js(`verlaufZeigen(false); 1`); await warte(300);
      // Zoom: nur einer gross, oben Reiter; Strg+4 wechselt zu Agent 4
      await js(`agentZoomen(agenten[2]); 1`); await warte(500);
      e.zoom = await js(`agenten.filter((a) => getComputedStyle(a.box).display !== 'none').length + '|' + agentReiter.querySelectorAll('.agent-tab').length + '|' + (aktiv === agenten[2]) + '|' + (agenten[2].term.cols > agenten[0].term.cols)`);
      await bild('ag-zoom');
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '4', code: 'Digit4', ctrlKey: true, bubbles: true, cancelable: true })); 1`); await warte(400);
      e.taste = await js(`(aktiv === agenten[3]) + '|' + (agentZoom === agenten[3]) + '|' + agentReiter.querySelector('.agent-tab.an').textContent`);
      await js(`agentZoomen(null); 1`); await warte(400);
      e.unzoom = await js(`agenten.filter((a) => getComputedStyle(a.box).display !== 'none').length`);
      // Umbenennen per Doppelklick
      await js(`(() => { agenten[1].kopf.querySelector('.agent-name').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); const i = agenten[1].kopf.querySelector('input'); i.value = 'Tester'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; })()`); await warte(200);
      e.name = await js(`agenten[1].name + '|' + agenten[1].kopf.querySelector('.agent-name').textContent`);
      // Schliessen: Prozesse weg, am Ende wieder ein einzelnes Terminal ohne Kopf
      const ids = JSON.parse(await js(`JSON.stringify(agenten.slice(1).map((a) => a.sitzung.id))`));
      await js(`(() => { for (const a of agenten.slice(1)) a.kopf.querySelector('.agent-zu').click(); return 1; })()`); await warte(1500);
      e.zu = await js(`agenten.length + '|' + el.classList.contains('mehrere') + '|' + (aktiv === agenten[0]) + '|' + el.querySelectorAll('.ag-feld').length`) + '|' + ids.every((id) => !ptys.has(id));
      // Modell-Menue: Local | Cloud
      await js(`document.querySelector('#modell-chip').click(); 1`); await warte(500);
      e.seiten = await js(`document.querySelectorAll('#m-seite button').length + '|' + document.querySelector('#m-seite button.an').dataset.seite + '|' + document.querySelector('#m-kette').classList.contains('versteckt')`);
      await js(`document.querySelector('#m-seite [data-seite="wolke"]').click(); 1`); await warte(300);
      e.wolke = await js(`mSeite + '|' + !document.querySelector('#m-kette').classList.contains('versteckt') + '|' + !document.querySelector('#modelle').classList.contains('versteckt')`);
      await bild('ag-modelle-cloud');
      await js(`schliesseMenues(); oeffneBib('meine'); 1`); await warte(800);
      e.meine = await js(`document.querySelectorAll('#b-seite button').length + '|' + [...document.querySelectorAll('#b-liste .m-gruppe')].map((g) => g.textContent.split(' ')[0]).join(',')`);
      await bild('ag-meine');
      await js(`schliesseBib(); 1`);
      const ok = e.eins === '1|false|none' && /^2\|true\|true\|true\|true\|Nova,Ember$/.test(e.zwei) && e.getrennt && /^(1\|true|2\|false)\|true\|flex$/.test(e.raster)
        && e.klick === 'true|true|true|true' && e.menue === 'true|11|shell|true' && e.max === '× 14|true' && e.los === 'Start 6 agents' && e.platz && e.platzRechts
        && /^8\|3\|8\|true\|8\|true$/.test(e.acht) && e.siebter && e.zoom === '1|9|true|true' && e.taste.startsWith('true|true|')
        && e.unzoom === 8 && e.name === 'Tester|Tester' && e.leisteAuf === 'true|true|2|2 running'
        && e.frage === 'frage|needs you|true' && e.frageKarte === 'frage|3|Allow,Deny|true|false' && e.erlaubt === 'true|ruhe'
        && e.arbeitet === 'arbeitet|true|arbeitet,ruhe' && e.fertig === 'fertig|true|fertig,ruhe' && e.gesehen === 'true|false|ruhe'
        && e.strg5 === 'true|true' && e.altgr === 'false|false|false|true'
        && e.bInit === 'glowline-agents' && e.bListe && e.bSelbst && e.bFalsch && e.bFremd === 404 && e.bErste && e.bWartet && /✉ 1/.test(e.bKopf) && e.bWarten && !/✉/.test(e.bLeer)
        && e.jeAgent && e.jeAgentWeg && e.zu === '1|false|true|1|true' && e.seiten === '2|lokal|true' && e.wolke === 'wolke|true|true' && /^2\|(Ollama|LM)/.test(e.meine);
      console.log('AGENTEN', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
    }
    if (was.includes('ansicht')) {
      // Einheitliche Knoepfe: auf jeder Settings-Seite jeden sichtbaren Knopf des Knopf-Systems ausmessen
      const knopfMass = [];
      for (const tab of ['allgemein', 'agenten', 'clis', 'apps', 'meine', 'laden', 'downloads', 'cowork', 'konten', 'stats']) {
        await js(`oeffneBib('${tab}')`); await warte(700);
        knopfMass.push(await js(`(() => {
          const regel = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } })
            .find((r) => r.selectorText && r.style && r.style.getPropertyValue('height').includes('--k-hoehe') && r.selectorText.startsWith(':is('));
          if (!regel) return { tab: '${tab}', fehlt: 'Regel' };
          const knoepfe = [...document.querySelectorAll('#bib button')].filter((b) => b.matches(regel.selectorText) && b.offsetParent && b.getClientRects().length);
          const falsch = knoepfe.map((b) => { const r = b.getBoundingClientRect(), c = getComputedStyle(b); return { t: (b.textContent || b.title || b.className).trim().slice(0, 20), h: Math.round(r.height), rund: c.borderTopLeftRadius, s: c.fontSize }; })
            .filter((x) => x.h !== 30 || x.rund !== '8px' || !['12px', '14px'].includes(x.s));
          return { tab: '${tab}', zahl: knoepfe.length, falsch };
        })()`));
      }
      // Bedienelemente: Umschalter-Zeiger gleitet, Regler gefuellt, Haekchen/Schalter/Ausklapp-Feld im eigenen Design
      await js(`oeffneBib('allgemein')`); await warte(700);
      const seg = await js(`(() => {
        const box = [...document.querySelectorAll('#bib .durchsicht-art')].find((b) => b.offsetParent);
        if (!box) return { fehlt: 'umschalter' };
        const an = box.querySelector('button.an'), anderer = [...box.querySelectorAll('button')].find((b) => b !== an);
        return { bereit: box.classList.contains('seg-bereit'), passt: parseFloat(box.style.getPropertyValue('--zx')) === an.offsetLeft && parseFloat(box.style.getPropertyValue('--zb')) === an.offsetWidth, ziel: anderer.textContent };
      })()`);
      if (seg.ziel) {
        await js(`[...document.querySelectorAll('#bib .durchsicht-art button')].find((b) => b.textContent === ${JSON.stringify(seg.ziel)}).click(); 1`); await warte(700);
        seg.nachKlick = await js(`(() => { const box = [...document.querySelectorAll('#bib .durchsicht-art')].find((b) => b.offsetParent); const an = box.querySelector('button.an');
          return an.textContent + '|' + (parseFloat(box.style.getPropertyValue('--zx')) === an.offsetLeft) + '|' + box.classList.contains('seg-bereit'); })()`);
      }
      const teile = await js(`(() => {
        const r = [...document.querySelectorAll('#bib input[type=range]')].find((x) => x.offsetParent);
        const box = document.createElement('div'); document.querySelector('#bib .bib-fenster').appendChild(box);
        box.innerHTML = '<input type="checkbox" checked><label class="schalter"><input type="checkbox" checked><span></span></label><div class="kette-lokal"><select><option>a</option></select></div>';
        const [h, s, w] = [box.children[0], box.querySelector('.schalter span'), box.querySelector('select')];
        const e = { regler: r ? r.style.getPropertyValue('--wert') : 'kein', haken: getComputedStyle(h).appearance + '|' + getComputedStyle(h).backgroundColor,
          schalter: getComputedStyle(s, '::after').transform, ausklapp: getComputedStyle(w).appearance };
        box.remove(); return e;
      })()`);
      const bedienOk = seg.bereit && seg.passt && seg.nachKlick && seg.nachKlick.startsWith(seg.ziel + '|true|true') && /%$/.test(teile.regler)
        && teile.haken.startsWith('none|rgb(232, 230, 227)') && /matrix\(1, 0, 0, 1, 16, 0\)/.test(teile.schalter) && teile.ausklapp === 'base-select';
      console.log('BEDIENELEMENTE', bedienOk ? 'ok' : 'FEHLT', JSON.stringify({ seg, teile }));
      await js(`schliesseBib && schliesseBib(); 1`).catch(() => {});
      const knopfFalsch = knopfMass.filter((m) => m.fehlt || m.falsch.length);
      console.log('KNOEPFE EINHEITLICH', !knopfFalsch.length && knopfMass.reduce((n, m) => n + m.zahl, 0) > 20 ? 'ok ' + knopfMass.map((m) => m.tab + ':' + m.zahl).join(' ') : 'FEHLT ' + JSON.stringify(knopfFalsch));
      // alle Ansichten fotografieren (Groessen-Check)
      await js(`zeigeTerminal()`); await warte(800); await bild('a-terminal');
      await js(`document.querySelector('#tool-chip').click()`); await warte(500); await bild('a-tools'); await js(`schliesseMenues()`);
      await js(`document.querySelector('#modell-chip').click()`); await warte(500); await bild('a-modelle');
      // Ampel oben links: so sieht sie beim Drueberfahren / nach dem ersten Tipp aus
      await js(`document.body.classList.remove('ohne-fokus'); $('#ampel').classList.add('offen'); 1`); await warte(400);
      console.log('AMPEL', await js(`[...document.querySelectorAll('#ampel .ampel')].map((b) => b.dataset.fenster + ':' + Math.round(b.getBoundingClientRect().width) + ':' + getComputedStyle(b).backgroundColor).join(' ') + ' titel=' + getComputedStyle($('#titel-text')).display`));
      await bild('a-ampel');
      await js(`$('#ampel').classList.remove('offen'); 1`);
      {
        // Ampel genau mittig in der Leiste: gleich viel Luft oben wie unten und wie zur Fensterkante – links und rechts
        const mitte = {};
        for (const seite of ['links', 'rechts']) {
          await js(`ampelSeite('${seite}'); 1`); await warte(500);
          mitte[seite] = await js(`(() => { const t = $('#titel').getBoundingClientRect(); const p = [...document.querySelectorAll('#ampel .ampel')].filter((e) => e.offsetWidth > 0).map((e) => e.getBoundingClientRect());
            const oben = Math.min(...p.map((r) => r.top - t.top)), unten = Math.min(...p.map((r) => t.bottom - r.bottom));
            const seite = '${seite}' === 'links' ? Math.min(...p.map((r) => r.left - t.left)) : Math.min(...p.map((r) => t.right - r.right));
            return Math.round(oben * 10) / 10 + '|' + Math.round(unten * 10) / 10 + '|' + Math.round(seite * 10) / 10; })()`);
        }
        await js(`ampelSeite('links'); 1`);
        const passt = Object.values(mitte).every((v) => { const [o, u, r] = v.split('|').map(Number); return Math.abs(o - u) <= 0.5 && Math.abs(o - r) <= 1; });
        console.log('AMPEL MITTIG', passt ? 'ok' : 'FEHLT', JSON.stringify(mitte));
      }
      {
        // Glowline steuern (MCP): aus = nicht erreichbar; an = Zustand, Foto, Klick per Text und Foto-Punkt, Taste, Terminal-Text
        const e = {};
        const info0 = await js(`window.api.steuerungInfo()`);
        const post = async (m) => { try { const r = await fetch(info0.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...m }) }); return r.status === 200 ? (await r.json()).result : r.status; } catch { return 'zu'; } };
        const ruf = (name, args) => post({ method: 'tools/call', params: { name, arguments: args || {} } });
        e.ausZu = (await post({ method: 'tools/list' })) === 'zu' && !info0.an;
        await js(`window.api.setConfig({ steuerung: 'an' }).then((c) => Object.assign(cfg, c))`); await warte(300);
        const info = await js(`window.api.steuerungInfo()`);
        e.befehl = info.an && /^claude mcp add --transport http --scope user glowline http:\/\/127\.0\.0\.1:3468\/mcp\/[0-9a-f]{40}$/.test(info.befehl);
        e.fremd = (await fetch(info.url.replace(/[0-9a-f]{40}$/, 'falsch'), { method: 'POST', body: '{}' })).status === 404
          && (await fetch(info.url, { method: 'POST', headers: { origin: 'https://boese.example' }, body: '{}' })).status === 404;
        e.tools = (await post({ method: 'tools/list' })).tools.map((t) => t.name).join(',');
        const zust = JSON.parse((await ruf('glowline_state')).content[0].text);
        e.zustand = zust.window && typeof zust.bar === 'string' && Array.isArray(zust.openMenus);
        const foto = await ruf('glowline_screenshot');
        e.foto = foto.content[0].type === 'image' && foto.content[0].data.length > 1000 && /Screenshot \d+×\d+/.test(foto.content[1].text);
        await js(`schliesseMenues(); 1`); await warte(200);
        // liegt etwas ueber dem Knopf (z. B. das grosse Modell-Fenster), meldet der Klick das statt "Clicked"
        await js(`const d = document.createElement('div'); d.id = 'deckel'; d.style.cssText = 'position:fixed;inset:0;z-index:9999'; document.body.appendChild(d); 1`);
        const kd = await ruf('glowline_click', { selector: '#modell-chip' });
        e.verdeckt = kd.isError && /div#deckel lies on top/.test(kd.content[0].text);
        await js(`$('#deckel').remove(); if (typeof schliesseBib === 'function') schliesseBib(); schliesseMenues(); 1`); await warte(300);
        const k1 = await ruf('glowline_click', { selector: '#modell-chip' }); await warte(600);
        e.k1 = k1.content[0].text; e.klickSel = /Clicked button#modell-chip/.test(k1.content[0].text) && await js(`!$('#modelle').classList.contains('versteckt')`);
        await ruf('glowline_key', { key: 'Escape' }); await js(`schliesseMenues(); 1`); await warte(300);
        // Klick ueber Foto-Koordinaten: Mitte des Modell-Knopfs im Foto
        const r = await js(`(() => { const b = $('#modell-chip').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
        const [bw] = win.getContentSize(); const z = win.webContents.getZoomFactor();
        const fotoB = Math.min(1600, Math.round(bw * (win.letztesBild ? win.letztesBild.getSize().width / bw : 1)));
        await ruf('glowline_click', { x: r.x * z * fotoB / bw, y: r.y * z * fotoB / bw }); await warte(600);
        e.klickXY = await js(`!$('#modelle').classList.contains('versteckt')`);
        await js(`schliesseMenues(); 1`);
        const zuText = await ruf('glowline_click', { text: 'gibt es nicht 123' });
        e.fehltText = zuText.isError && /Nothing visible/.test(zuText.content[0].text);
        e.terminal = !(await ruf('glowline_terminal_text', { lines: 5 })).isError;
        // echtes Drueberbleiben ueber das MCP: gruener Knopf 2 s -> vierter Punkt ploppt auf -> Klick darauf = Vollbild
        await ruf('glowline_hover', { selector: '#ampel .max', ms: 2000 });
        const vierterDa = await js(`$('#ampel').classList.contains('vierter')`) && !win.isFullScreen();
        await ruf('glowline_click', { selector: '#ampel .ganz' }); await warte(1500);
        e.hoverVoll = vierterDa && win.isFullScreen();
        await ruf('glowline_hover', { x: 800, y: 500, ms: 0 });
        if (win.isFullScreen()) { await js(`window.api.fenster('voll'); 1`); await warte(1200); }
        await js(`window.api.setConfig({ steuerung: 'aus' }).then((c) => Object.assign(cfg, c))`); await warte(300);
        e.wiederZu = (await post({ method: 'tools/list' })) === 'zu';
        const ok = e.ausZu && e.befehl && e.fremd && e.verdeckt && e.tools === 'glowline_screenshot,glowline_state,glowline_terminal_text,glowline_click,glowline_hover,glowline_scroll,glowline_type,glowline_key' && e.zustand && e.foto && e.klickSel && e.klickXY && e.fehltText && e.terminal && e.hoverVoll && e.wiederZu;
        console.log('STEUERUNG MCP', ok ? 'ok' : 'FEHLT', JSON.stringify(e));
      }
      {
        // gruener Knopf: drauf bleiben -> Ring, nach 1,5 s ploppt der vierte (blaue) Punkt auf; Klick darauf = Vollbild
        const gr = (typ, art = 'mouse', wo = '#ampel .max') => js(`$('${wo}').dispatchEvent(new PointerEvent('${typ}', { pointerType: '${art}' })); 1`);
        const vierter = () => js(`$('#ampel').classList.contains('vierter')`);
        // Rest vom Steuerungs-Test weg (blauer Punkt bleibt sonst noch 5 s stehen)
        await js(`clearTimeout(ampelWeg); $('#ampel').classList.remove('vierter'); 1`);
        await gr('pointerenter'); await warte(800);
        const halb = win.isFullScreen() + '|' + await js(`$('#ampel .max').classList.contains('lang')`) + '|' + await vierter();
        await warte(1000);
        const auf = win.isFullScreen() + '|' + await vierter() + '|' + await js(`Math.round($('#ampel .ganz').getBoundingClientRect().width) > 8`);
        await gr('pointerleave');
        await js(`$('#ampel .ganz').click(); 1`); await warte(1500);
        // im Vollbild sind die Knoepfe ganz weg (raus nur mit F11)
        const voll = win.isFullScreen() + '|' + await js(`document.body.classList.contains('vollbild') + '|' + getComputedStyle($('#titel')).display + '|' + $('#ampel .max').title + '|' + $('#ampel .ganz').title`);
        await js(`$('#ampel').classList.add('offen'); 1`); await warte(300);
        await bild('a-ampel-vollbild');
        await js(`$('#ampel').classList.remove('offen'); window.api.fenster('voll'); 1`); await warte(1500);
        const raus = win.isFullScreen() + '|' + await js(`document.body.classList.contains('vollbild')`);
        // der vierte Punkt bleibt noch 5 s, nachdem die Maus die Ampel verlassen hat
        await gr('pointerenter'); await warte(1800); await gr('pointerleave'); await gr('pointerleave', 'mouse', '#ampel');
        await warte(3500); const nach3 = await vierter();
        await warte(2000); const nach55 = await vierter();
        const nachlauf = nach3 && !nach55;
        // F11-Ersatz aus der Seite (falls die Taste nicht bis zum Fenster kommt) – kurz drueber fahren loest nichts aus
        await js(`window.api.fenster('voll'); 1`); await warte(1200);
        const f11 = win.isFullScreen();
        await js(`window.api.fenster('voll'); 1`); await warte(1200);
        await gr('pointerenter'); await warte(800); await gr('pointerleave'); await warte(1500);
        const kurz = win.isFullScreen() || await vierter();
        // Tipp am Touchscreen (Ersatz-Zeigerereignis "touch") startet keinen Zeitgeber
        await gr('pointerenter', 'touch'); await warte(2000);
        const touch = win.isFullScreen() || await vierter();
        // F11 mit Fokus im Terminal: die Seite faengt die Taste vor dem Terminal ab
        await js(`document.querySelector('.xterm-helper-textarea').focus(); document.querySelector('.xterm-helper-textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', bubbles: true })); 1`); await warte(1200);
        const f11Term = win.isFullScreen();
        if (f11Term) { await js(`window.api.fenster('voll'); 1`); await warte(1200); }
        // Einstellung "Full-screen button" aus: drauf bleiben zeigt keinen Ring und keinen vierten Punkt, im Vollbild ist er auch weg
        await js(`vierterPunktAn(false); 1`);
        await gr('pointerenter'); await warte(1900);
        const ausHalten = await js(`$('#ampel .max').classList.contains('lang')`) || await vierter();
        await gr('pointerleave');
        await js(`window.api.fenster('voll'); 1`); await warte(1200);
        const ausVoll = win.isFullScreen() && await js(`Math.round($('#ampel .ganz').getBoundingClientRect().width)`) === 0;
        await js(`window.api.fenster('voll'); 1`); await warte(1200);
        await js(`vierterPunktAn(true); 1`);
        const einstAus = !ausHalten && ausVoll;
        // Einstellung "Window buttons" oben rechts: wie Windows gelb · gruen · rot, rot ganz aussen rechts in der Ecke
        const altReihe = cfg.ampelReihe, altAus = cfg.ampelAus;
        await js(`cfg.ampelReihe = null; cfg.ampelAus = []; ampelSeite('rechts'); 1`); await warte(300);
        const folge = `(() => { const l = (k) => $('#ampel .' + k).getBoundingClientRect().left; return ['zu', 'min', 'max'].filter((k) => getComputedStyle($('#ampel .' + k)).display !== 'none').sort((a, b) => l(a) - l(b)).join(','); })()`;
        const rechts = await js(`innerWidth - $('#ampel .zu').getBoundingClientRect().right < 30`) && await js(folge) === 'min,max,zu';
        await bild('a-ampel-rechts');
        // Settings → Button order: Vorlage Mac, Pfeil, Minimieren ausblenden, ziehen – wirkt sofort und wird gespeichert
        await js(`oeffneEinstellungen('allgemein')`); await warte(600);
        const reihe = {};
        reihe.da = await js(`document.querySelectorAll('.einst-ampelreihe .ae-punkt').length + '|' + [...document.querySelectorAll('.einst-ampelreihe .ae-punkt')].map((c) => c.dataset.k).join(',')`);
        await js(`[...document.querySelectorAll('.einst-ampelreihe .ae-vorlagen button')].find((b) => b.textContent === 'Mac').click(); 1`); await warte(200);
        reihe.mac = await js(folge) + '|' + JSON.stringify(cfg.ampelReihe);
        await js(`document.querySelector('.einst-ampelreihe .ae-punkt[data-k="zu"] button:last-of-type').click(); 1`); await warte(200);
        reihe.pfeil = await js(folge);
        await js(`document.querySelector('.einst-ampelreihe .ae-punkt[data-k="min"] span').click(); 1`); await warte(200);
        reihe.weg = await js(folge) + '|' + JSON.stringify(cfg.ampelAus) + '|' + await js(`getComputedStyle($('#ampel .ganz')).order === String(ampelReihe().indexOf('max') * 2 + 1)`);
        await js(`(() => { const ziel = document.querySelector('.einst-ampelreihe .ae-punkt[data-k="max"]'), von = document.querySelector('.einst-ampelreihe .ae-punkt[data-k="zu"]'); const dt = new DataTransfer(); von.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true })); ziel.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); ziel.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); von.dispatchEvent(new DragEvent('dragend', { bubbles: true })); })(); 1`); await warte(200);
        reihe.ziehen = JSON.stringify(cfg.ampelReihe);
        await bild('a-ampel-reihe');
        await js(`schliesseBib(); 1`);
        const reiheOk = reihe.da === '3|min,max,zu' && reihe.mac === 'zu,min,max|["zu","min","max"]' && reihe.pfeil === 'min,zu,max' && reihe.weg === 'zu,max|["min"]|true' && reihe.ziehen === '["min","max","zu"]';
        cfg.ampelReihe = altReihe; cfg.ampelAus = altAus;
        await js(`cfg.ampelReihe = ${JSON.stringify(altReihe || null)}; cfg.ampelAus = ${JSON.stringify(altAus || [])}; ampelSeite('links'); 1`); await warte(300);
        const links = await js(`$('#ampel .zu').getBoundingClientRect().left < 30`) && await js(folge) === 'zu,min,max';
        const seite = rechts && links && reiheOk;
        const ok = halb === 'false|true|false' && auf === 'false|true|true' && voll === 'true|true|none|Exit full screen|Exit full screen' && raus === 'false|false' && nachlauf && f11 && !kurz && !touch && f11Term && einstAus && seite;
        console.log('AMPEL VOLLBILD', ok ? 'ok' : 'FEHLT', JSON.stringify({ halb, auf, voll, raus, nachlauf, f11, kurz, touch, f11Term, einstAus, rechts, links, reihe }));
      } await js(`schliesseMenues()`);
      await js(`starteSitzung({ modus: 'auto' })`).catch(() => {}); await warte(1500); await bild('a-chat');
      for (const t of ['meine', 'laden', 'konten', 'cowork']) { await js(`oeffneBib('${t}')`).catch((e) => console.log('BIB', e.message)); await warte(1000); await bild('a-bib-' + t); }
      await js(`schliesseBib()`).catch(() => {});
      // Downloads-Tab mit nachgestellten Eintraegen
      await js(`downloads.set('ollama|test/Qwen3-8B-GGUF|Q4_K_M', { ziel: 'ollama', repo: 'test/Qwen3-8B-GGUF', quant: 'Q4_K_M', status: 'pulling', completed: 2.1e9, total: 5.0e9 });
        sz.laden.set('modell:test', { prozent: 37, text: 'model.safetensors' });
        ein.stand = { fertig: false, schritte: [{ titel: 'Claude Code', info: 'Anthropic coding agent', status: 'fertig' }, { titel: 'Codex', info: 'OpenAI coding agent', status: 'laeuft', text: 'added 12 packages', prozent: 0 }, { titel: 'Coder', info: 'qwen3.5:9b', status: 'wartet', gb: 6.6 }] };
        dlAktualisieren(); oeffneBib('downloads'); 1`);
      await warte(1500); await bild('a-bib-downloads');
      console.log('DL', await js(`[...document.querySelectorAll('.dl-zeile')].map((z) => z.querySelector('b').textContent + ' [' + z.querySelector('.dl-stand').textContent + ']').join(' | ') + ' | chip: ' + document.querySelector('#dl-chip-text').textContent`));
      await js(`downloads.clear(); sz.laden.clear(); ein.stand = null; schliesseBib(); dlAktualisieren(); 1`);
      await warte(1000);
      console.log('DL NACHHER', await js(`document.querySelector('#dl-chip').className`));
      // Leiste: kommen Download- und Update-Knopf dazu, bleibt der Modell-Knopf ganz zu sehen (dafuer fallen Werte weg)
      {
        win.unmaximize();
        const [b0, h0] = win.getSize();
        const erg = [];
        for (const b of [1900, 1300, 1000, 700]) {
          win.setSize(b, h0); await warte(b === 1900 ? 1500 : 500); // erster Schritt kommt direkt aus maximiert: Leiste braucht etwas laenger
          await js(`$('#update-chip').classList.remove('versteckt'); $('#update-text').textContent = 'Update 45%'; $('#dl-chip').classList.remove('versteckt'); $('#dl-chip-text').textContent = '2 downloads · 45%'; 1`);
          await warte(400);
          erg.push(b + ':' + await js(`(() => { const w = $('#leiste .werte').getBoundingClientRect(), m = $('#modell-chip').getBoundingClientRect(), z = $('#einst-chip').getBoundingClientRect(); return (z.right <= w.right + 1 && m.width > 60 ? 'ok' : 'ab' + Math.round(m.right - w.right)) + '/' + document.querySelectorAll('#leiste .eng-weg').length; })()`));
          if (b === 1300) await bild('a-leiste-eng');
          if (b === 1900) {
            // Update/Downloads sitzen wie Werkzeug/Modell: gleicher Abstand (8px), gleiche Hoehe, gleiche Schrift
            const c = await js(`(() => { const k = ['#update-chip', '#dl-chip', '#tool-chip', '#modell-chip'].map((s) => $(s)).filter((e) => e.offsetWidth > 0), r = k.map((e) => e.getBoundingClientRect()); const f = (s) => getComputedStyle($(s)).fontSize + getComputedStyle($(s)).color; return [r.slice(1).map((x, i) => Math.round(x.left - r[i].right)).join('/'), [...new Set([...r, $('#einst-chip').getBoundingClientRect()].map((x) => x.height.toFixed(1)))].length, f('#update-text') === f('#tool-name'), k[0].id].join(','); })()`);
            await bild('a-leiste-chips');
            if (process.env.GLOWLINE_TEST_MESSEN) console.log('CHIP MASSE', await js(`(() => { $('#update-text').textContent = 'Update 31%'; return ['#update-chip', '#dl-chip', '#tool-chip', '#modell-chip', '#einst-chip'].map((s) => { const e = $(s), r = e.getBoundingClientRect(), c = getComputedStyle(e); return s + ' h=' + r.height.toFixed(2) + ' top=' + r.top.toFixed(2) + ' w=' + r.width.toFixed(1) + ' pad=' + c.padding + ' bw=' + c.borderTopWidth + ' font=' + c.fontSize + '/' + c.lineHeight + ' ' + c.fontFamily.slice(0, 20) + ' kids=' + [...e.children].map((k) => k.tagName + ':' + k.getBoundingClientRect().height.toFixed(2)).join(','); }).join(' || '); })()`));
            const nurUpd = await js(`(() => { $('#dl-chip').classList.add('versteckt'); const g = Math.round($('#tool-chip').getBoundingClientRect().left - $('#update-chip').getBoundingClientRect().right); $('#update-chip').classList.add('versteckt'); const ohne = Math.round($('#tool-chip').getBoundingClientRect().left - $('#f-gespart').getBoundingClientRect().right); $('#update-chip').classList.remove('versteckt'); $('#dl-chip').classList.remove('versteckt'); return g + '|' + (ohne >= 26); })()`);
            console.log('ANSICHT CHIPS', /^8(\/8)+,1,true,update-chip$/.test(c) && nurUpd === '8|true' ? 'ok' : 'FEHLT', c, nurUpd);
          }
        }
        await js(`$('#update-chip').classList.add('versteckt'); $('#dl-chip').classList.add('versteckt'); 1`);
        win.setSize(b0, h0); await warte(600);
        const zurueck = await js(`document.querySelectorAll('#leiste .eng-weg').length`);
        console.log('ANSICHT LEISTE', erg.every((x) => x.includes(':ok')) && zurueck === 0 ? 'ok' : 'FEHLT', erg.join(' '), 'danach weg=' + zurueck);
      }
      await js(`zeigeEinrichtung()`); await warte(5000); await bild('a-ein-start');
      await js(`ein.seite = 'express'; zeichneEinrichtung()`); await warte(800); await bild('a-ein-express');
      await js(`document.querySelector('#ein-inhalt').scrollTop = 9999`); await warte(300); await bild('a-ein-express2');
      await js(`schliesseEinrichtung()`);
      console.log('ANSICHT fertig', await js(`window.innerWidth + 'x' + window.innerHeight`));
    }
    if (was.includes('start')) {
      // Start-App + Vollbild-Schalter
      for (const st of ['cowork', 'studio', 'codex', '']) {
        await js(`cfg.startMit = '${st}'; startAnsicht(); 1`); await warte(1500);
        console.log('START', st || 'zuletzt', '->', await js(`ansicht + ' ' + (sitzung ? sitzung.tool : '-')`));
      }
      // Claude Code: eigene Statuszeile des Nutzers ausblenden (disableAllHooks), sonst nichts abschalten
      {
        const alt = process.env.CLAUDE_CONFIG_DIR, ordner = path.join(app.getPath('userData'), 'cc-test');
        fs.mkdirSync(ordner, { recursive: true });
        process.env.CLAUDE_CONFIG_DIR = ordner;
        const datei = path.join(app.getPath('userData'), 'claude-settings.json');
        const liesEinst = async () => { fs.rmSync(datei, { force: true }); const b = await baueBefehl('claude', 'ollama,fake-coder:7b', 'tx'); return b.fehlt || !fs.existsSync(datei) ? null : JSON.parse(fs.readFileSync(datei, 'utf8')); };
        fs.writeFileSync(path.join(ordner, 'settings.json'), JSON.stringify({ statusLine: { type: 'command', command: 'echo x' } }));
        const mit = await liesEinst();
        fs.writeFileSync(path.join(ordner, 'settings.json'), '{}');
        const ohne = await liesEinst();
        if (alt === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = alt;
        console.log('START CLAUDE STATUSZEILE', !mit ? 'kein claude' : mit.disableAllHooks === true && !mit.statusLine && ohne.disableAllHooks === undefined ? 'ok' : 'FEHLT ' + JSON.stringify([mit, ohne]));
      }
      // letzte Terminal-Zeile immer gleich weit ueber der Leiste, egal wie hoch das Fenster ist
      win.unmaximize();
      for (const h of [700, 733, 761, 790]) {
        win.setSize(1100, h); await warte(600);
        console.log('START ABSTAND', h, await js(`(() => { const s = term.element.querySelector('.xterm-screen').getBoundingClientRect(), t = $('#terms').getBoundingClientRect(); return 'unten ' + Math.round(t.bottom - s.bottom) + 'px | Zelle ' + term._core._renderService.dimensions.css.cell.height.toFixed(1) + ' | oben ' + term.element.style.paddingTop + ' | Zeilen ' + term.rows; })()`));
      }
      await bild('start-terminal');
      await js(`zeigeTerminal(); oeffneEinstellungen(); 1`); await warte(600); await bild('start-anpassen');
      console.log('START MENUE', await js(`[...document.querySelectorAll('#einst .einst-zeile .einst-text b')].slice(0, 3).map((x) => x.textContent).join(' | ') + ' | fenster=' + document.querySelectorAll('#einst select')[1].value + ' | schliessen=' + document.querySelectorAll('#einst select')[2].value`));
      await js(`schliesseMenues()`);
    }
    if (was.includes('stats')) {
      await js(`oeffneBib('stats')`); await warte(1500); await bild('st-stats');
      console.log('STATS', await js(`[...document.querySelectorAll('.stats-karte')].map((k) => k.children[0].textContent + '=' + k.children[1].textContent).join(' | ')`));
      console.log('STATS HEAT', await js(`document.querySelectorAll('.stats-heat i').length + ' Felder, ' + document.querySelectorAll('.stats-heat i.s4').length + ' s4, monate ' + [...document.querySelectorAll('.stats-monate span')].filter((x) => x.textContent).length`));
      await js(`schliesseBib()`);
    }
    if (was.includes('terminal')) {
      // Terminal-Version (gl): Server + echtes Terminal im eingebauten Fenster, Tasten werden getippt
      const tj = path.join(app.getPath('userData'), 'terminal.json');
      const k = fs.existsSync(tj) ? JSON.parse(fs.readFileSync(tj, 'utf8')) : null;
      console.log('TERMINAL JSON', k ? Object.keys(k).join(',') : 'fehlt');
      const ohne = await fetch(`http://127.0.0.1:${k.port}/info`).then((r) => r.status).catch((e) => e.message);
      const mit = await fetch(`http://127.0.0.1:${k.port}/info`, { headers: { 'x-glowline': k.schluessel } }).then((r) => r.json()).catch((e) => ({ fehler: e.message }));
      console.log('TERMINAL API', 'ohne Schluessel=' + ohne, '| version=' + mit.version, '| modelle=' + (mit.modelle || []).length);
      console.log('TERMINAL CMD', JSON.stringify(terminal.cmdDatei('C:/Pro gramm/Glowline.exe', 'C:/x/cli.js', 'C:/a%b/terminal.json')));
      await js(`zeigeTerminal(); starteSitzung({ tool: 'shell', cwd: ${JSON.stringify(ordner)} })`); await warte(3000);
      const id = await js('sitzung.id');
      const p = ptys.get(id);
      let roh = '', gesamt = '';
      p.onData((x) => { roh += x; gesamt += x; });
      const tippe = async (t, ms = 600) => { p.write(t); await warte(ms); };
      const sauber = () => roh.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
      const cli = cliPfad();
      console.log('TERMINAL CLI DA', fs.existsSync(cli));
      // wie nach der Installation: gl.cmd im bin-Ordner (GLOWLINE_TEST_CLI_DIREKT=1: ohne cmd dazwischen)
      fs.writeFileSync(path.join(ordner, 'gl.cmd'), terminal.cmdDatei(process.execPath, cli, tj));
      const start = process.env.GLOWLINE_TEST_CLI_DIREKT ? `$env:ELECTRON_RUN_AS_NODE=1; & '${process.execPath}' '${cli}' --api '${tj}'` : `& '${path.join(ordner, 'gl.cmd')}'`;
      await tippe(`$env:GLOWLINE_CLI_LOG='${path.join(ordner, 'cli.log')}'; ${start}\r`, 5000);
      await bild('t-start');
      console.log('TERMINAL KOPF', /╭─/.test(sauber()) && /Glowline Code \d/.test(sauber()) && !/Glow-/.test(sauber()) && /\/help/.test(sauber()) && /Esc stops/.test(sauber()) ? 'ok' : 'FEHLT', '| eingabe=' + /Ask anything/.test(sauber()));
      // ganz schmal: Kopf ohne Glim und Rahmen, danach wieder mit Glim
      {
        const [c0, r0] = [p.cols, p.rows];
        roh = '';
        p.resize(40, 24); await warte(2500); await bild('t-schmal');
        // nur der Neuaufbau in der schmalen Breite zaehlt (davor wiederholt Windows kurz das alte Bild)
        const schmal = sauber().slice(Math.max(0, sauber().lastIndexOf('Glowline Code ')));
        roh = '';
        p.resize(c0, r0); await warte(2500);
        console.log('TERMINAL SCHMAL', /Glowline Code \d/.test(schmal) && !/[▀▄]/.test(schmal) && /[▀▄]/.test(sauber()) ? 'ok' : 'FEHLT: ' + [/Glowline Code \d/.test(schmal), !/[▀▄]/.test(schmal), /[▀▄]/.test(sauber())].join(' ') + ' ' + (schmal.match(/.{0,40}[▀▄].{0,40}/) || [''])[0]);
      }
      // Leertaste halten = sprechen: Glowline nimmt auf (im Test ein Testton), der erkannte Text landet in der Eingabe
      {
        const altText = process.env.GLOWLINE_TEST_HOEREN_TEXT;
        process.env.GLOWLINE_TEST_HOEREN_TEXT = 'Hallo aus dem Mikrofon';
        // wie Windows: ein Leerzeichen, nach einer halben Sekunde ~30 pro Sekunde, bis die Taste oben ist
        const halten = async (n, mitte) => { p.write(' '); await warte(500); for (let i = 0; i < n; i++) { p.write(' '); await warte(33); if (i === 20 && mitte) await mitte(); } };
        roh = '';
        await tippe('Hi', 300);
        let hoert = false;
        await halten(40, async () => { hoert = /Listening/.test(sauber()); await bild('t-sprechen'); });
        await warte(2500); await bild('t-sprechen2');
        const nach = sauber();
        console.log('TERMINAL SPRECHEN', hoert && /Hi Hallo aus dem Mikrofon/.test(nach) && !/Hi {2,}/.test(nach.slice(nach.lastIndexOf('Hi Hallo'))) ? 'ok' : 'FEHLT: hoert=' + hoert + ' ' + nach.replace(/\s+/g, ' ').slice(-300));
        // normal getippte Leerzeichen bleiben Leerzeichen
        await tippe('\x15', 300);
        roh = '';
        for (const z of ['a', ' ', 'b', ' ', 'c', ' ', ' ', 'd']) { p.write(z); await warte(90); }
        await warte(800);
        console.log('TERMINAL LEERZEICHEN', /a b c  d/.test(sauber()) && !/Listening|Starting the microphone/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-200));
        // Esc beim Sprechen: nichts eintragen, bis zum Loslassen keine neue Aufnahme
        await tippe('\x15', 300);
        roh = '';
        await halten(40, async () => { p.write('\x1b'); await warte(150); });
        await warte(1500);
        const weg = sauber();
        console.log('TERMINAL SPRECHEN ESC', /Recording cancelled/.test(weg) && !/Hallo aus dem Mikrofon/.test(weg) ? 'ok' : 'FEHLT: ' + weg.replace(/\s+/g, ' ').slice(-200));
        await tippe('\x15', 300);
        if (altText === undefined) delete process.env.GLOWLINE_TEST_HOEREN_TEXT; else process.env.GLOWLINE_TEST_HOEREN_TEXT = altText;
      }
      await tippe('Hallo, wer bist du?', 400); await bild('t-tippen');
      await tippe('\r', 7000); await bild('t-antwort');
      console.log('TERMINAL ANTWORT', /●/.test(sauber()) ? 'ok' : 'FEHLT', '| stat=' + /⎿/.test(sauber()));
      // Leiste unten: Werte wie im Fenster (Antwort kommt vom echten Ollama: abwarten, bis der Turn fertig ist)
      for (let i = 0; i < 60 && !/\d+ tok/.test(sauber()); i++) await warte(500);
      console.log('TERMINAL LEISTE', ['First token', 'Prefill', 'Context', 'Output', 'Turn', 'GPU power', 'VRAM', 'Saved costs', ' on Ollama'].every((x) => sauber().includes(x)) && /\d+\.\ds/.test(sauber()) && /\d+ tok/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-300));
      await tippe('/', 700); await bild('t-befehle');
      console.log('TERMINAL BEFEHLE', /\/help/.test(sauber()) && /\/think/.test(sauber()) ? 'ok' : 'FEHLT');
      await tippe('im', 500); await bild('t-befehle2');
      console.log('TERMINAL BEFEHLE GEFILTERT', /\/image/.test(sauber()) ? 'ok' : 'FEHLT');
      await tippe('\x7f\x7f\x7f', 300);
      await tippe('Zeig mir Markdown\r', 2500); await bild('t-markdown');
      console.log('TERMINAL MARKDOWN', ['Überschrift', '•', '╭─ python', '│ def hallo', 'Zitat'].map((x) => x + '=' + sauber().includes(x)).join(' '));
      roh = '';
      await tippe('/image a lighthouse at sunset\r', 9000); await bild('t-bild');
      console.log('TERMINAL BILD', /Image ready/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-300), '| vorschau=' + (roh.match(/▀/g) || []).length);
      roh = '';
      await tippe('/model\r', 2000); await bild('t-modelle');
      console.log('TERMINAL MODELLE', /Models/.test(sauber()) ? 'ok' : 'FEHLT');
      // /usage, /stats, /effort (mit ein paar gezaehlten Werten)
      statistik.zaehle({ tokens: 12000, ausgabe: 3000, dollar: 0.42, model: 'ollama,fake-coder:7b' });
      statistik.medien('bild', 2);
      roh = '';
      await tippe('/usage\r', 1200); await bild('t-usage');
      console.log('TERMINAL USAGE', /Usage/.test(sauber()) && /This chat/.test(sauber()) && /0\.42 \$/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-200));
      roh = '';
      await tippe('/stats\r', 1200); await bild('t-stats');
      console.log('TERMINAL STATS', /Stats/.test(sauber()) && /■/.test(sauber()) && /Favourite models .*fake-coder:7b \d+%/.test(sauber()) && /Studio \d+ images?/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-200));
      roh = '';
      await tippe('/effort high\r', 800);
      await tippe('/effort\r', 800);
      console.log('TERMINAL EFFORT', /› high/.test(sauber()) && /Effort high – every message goes to the reasoning model/.test(sauber()) ? 'ok' : 'FEHLT: high=' + /› high/.test(sauber()) + ' denken=' + /always thinking/.test(sauber()) + ' ' + sauber().replace(/[─\s]+/g, ' ').slice(-400));
      await tippe('/effort medium\r', 600);
      console.log('TERMINAL GESPART', /Saved costs/.test(gesamt.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')) ? 'ok' : 'FEHLT');
      roh = '';
      await tippe('/autostart on\r', 1200); await bild('t-autostart');
      console.log('TERMINAL AUTOSTART', /starts with Windows/.test(sauber()) && cfg.testAutostart === true ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-200));
      await tippe('/autostart off\r', 1000);
      console.log('TERMINAL AUTOSTART AUS', cfg.testAutostart === false ? 'ok' : 'FEHLT');
      // Fenster kleiner ziehen: das Terminal-Programm muss es selbst merken (Electron meldet es nicht zuverlaessig)
      const logDatei = path.join(ordner, 'cli.log');
      const alt = [p.cols, p.rows];
      p.resize(100, 24); await warte(2500); await bild('t-klein');
      const logText = fs.existsSync(logDatei) ? fs.readFileSync(logDatei, 'utf8') : '';
      console.log('TERMINAL GROESSE', /neuAufbauen 100 24/.test(logText) ? 'ok' : 'FEHLT', '| start=' + ((/fenster (\d+ \d+)/.exec(logText) || [])[1]) + ' pty=' + alt.join('x'));
      p.resize(alt[0], alt[1]); await warte(2000);
      await tippe('/help\r', 1200); await bild('t-hilfe');
      roh = '';
      await tippe('Schreib eine sehr lange Geschichte\r', 2500); await bild('t-strom'); await tippe('\x1b', 1500); await bild('t-stopp');
      console.log('TERMINAL STOP', /Stopped|⎿/.test(sauber()) ? 'ok' : 'FEHLT', /Stopped/.test(sauber()) ? '(gestoppt)' : '(war schon fertig)');
      roh = '';
      await tippe('\x03', 300); await tippe('\x03', 1500); await bild('t-ende');
      console.log('TERMINAL ENDE', /Bye/.test(sauber()) ? 'ok' : 'FEHLT');
      // /update und /update now gegen ein nachgebautes GitHub (gl schliesst sich danach)
      {
        const inhalt = Buffer.alloc(2e6, 5), sha = require('crypto').createHash('sha256').update(inhalt).digest('hex');
        const srv = require('http').createServer((q, r) => {
          if (q.url === '/latest') return r.end(JSON.stringify({ tag_name: 'v9.9.9', body: '# Glowline 9.9.9\n\n## Neue Sachen\n\n- x\n\n## Download', assets: [{ name: 'Glowline-Setup-9.9.9.exe', size: inhalt.length, digest: 'sha256:' + sha, browser_download_url: `http://127.0.0.1:${srv.address().port}/dl` }] }));
          if (q.url === '/dl') { r.setHeader('content-length', inhalt.length); return r.end(inhalt); }
          r.statusCode = 404; r.end();
        });
        await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
        const vorher = process.env.GLOWLINE_TEST_UPDATE;
        process.env.GLOWLINE_TEST_UPDATE = `http://127.0.0.1:${srv.address().port}`;
        roh = '';
        await tippe(`${start}\r`, 6000); await bild('t-update-hinweis');
        console.log('TERMINAL UPDATE HINWEIS', /New update available: 9\.9\.9/.test(sauber()) ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-300));
        roh = '';
        await tippe('/update\r', 5000); await bild('t-update');
        console.log('TERMINAL UPDATE', /Updating to Glowline 9\.9\.9/.test(sauber()) && /Neue Sachen/.test(sauber()) && /Installing Glowline 9\.9\.9/.test(sauber()) && /type gl again/.test(sauber()) && update.stand().bereit ? 'ok' : 'FEHLT: ' + sauber().replace(/\s+/g, ' ').slice(-300));
        await warte(2000);
        if (vorher === undefined) delete process.env.GLOWLINE_TEST_UPDATE; else process.env.GLOWLINE_TEST_UPDATE = vorher;
        srv.close();
      }
      fs.writeFileSync(path.join(ordner, 'terminal.txt'), roh);
    }
    if (was.includes('sprache')) {
      // Spracheingabe: Einrichten (Fake-Server GLOWLINE_TEST_HOEREN_URL), Aufnahme (Testton statt Mikrofon), Text landet im Ziel
      await js(`zeigeWorkspace('auto')`); await warte(1200);
      console.log('SPRACHE STAND', JSON.stringify(await js(`window.api.hoerenStand()`)));
      await js(`document.querySelector('#chat-mic').click()`); await warte(700); await bild('h-einrichten');
      console.log('SPRACHE POPUP', await js(`document.querySelector('#hoeren-pop').classList.contains('versteckt') ? 'zu' : document.querySelector('#hoeren-pop').innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`));
      await js(`document.querySelector('.hp-karte[data-id="parakeet"]').click()`); await warte(4000); await bild('h-geladen');
      console.log('SPRACHE NACH LADEN', JSON.stringify(await js(`window.api.hoerenStand()`)), '|', await js(`document.querySelector('#hoeren-pop').classList.contains('versteckt') ? 'pop zu' : 'pop offen'`));
      await js(`document.querySelector('#chat-text').value = 'Hallo,'; document.querySelector('#chat-mic').click()`); await warte(1600); await bild('h-aufnahme');
      console.log('SPRACHE AUFNAHME', await js(`document.querySelector('#chat-mic').className + ' | pegel=' + (hz.aufnahme ? hz.aufnahme.pegel.toFixed(3) : '-')`));
      await js(`document.querySelector('#chat-mic').click()`); await warte(1500);
      console.log('SPRACHE TEXT', JSON.stringify(await js(`document.querySelector('#chat-text').value`)), '|', await js(`document.querySelector('#chat-mic').className`));
      // Strg+Shift+Leertaste startet, Esc bricht ab
      await js(`document.querySelector('#chat-text').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, bubbles: true })); 1`); await warte(1000);
      console.log('SPRACHE TASTE', await js(`hz.aufnahme ? 'nimmt auf' : 'aus'`));
      await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1`); await warte(500);
      console.log('SPRACHE ESC', await js(`(hz.aufnahme ? 'nimmt noch' : 'abgebrochen') + ' | ' + JSON.stringify(document.querySelector('#chat-text').value)`));
      console.log('SPRACHE ANDERSWO', await js(`zeigeTerminal(); 1`) && await warte(800) || await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, bubbles: true })); hz.aufnahme ? 'nimmt (falsch)' : 'nichts (richtig)'`), await js(`document.querySelectorAll('.mic').length + ' Mikro-Knopf'`));
      // Menue-Zeile + Sprache
      await js(`zeigeTerminal(); oeffneEinstellungen(); 1`); await warte(600); await bild('h-menue');
      console.log('SPRACHE MENUE', await js(`[...document.querySelectorAll('#einst .einst-zeile')].map((z) => z.innerText.split(String.fromCharCode(10)).join(' ')).filter((t) => /Voice|Speech/.test(t)).join(' | ')`));
      await js(`schliesseMenues()`);
      console.log('SPRACHE ZU KURZ', JSON.stringify(await js(`window.api.hoerenSchreiben(new Uint8Array(10))`)));
      // Ersteinrichtung laedt die Spracheingabe mit (hier nur sie, vom Test-Server)
      {
        hoeren.entfernen();
        const aus = { teile: { coder: false, denker: false, helfer: false, bild: false, video: false, stimme: false, upscale: false }, werkzeuge: { claude: false, codex: false, opencode: false } };
        const plan1 = await einrichtung.plan(aus);
        await einrichtung.starten(aus);
        for (let i = 0; i < 60 && !einrichtung.stand().fertig; i++) await warte(500);
        const st = einrichtung.stand();
        console.log('SPRACHE EINRICHTUNG', plan1.schritte.map((s) => s.titel + ':' + s.gb).join(',') === 'Voice input:0.68' && st.schritte.every((s) => s.status === 'fertig') && hoeren.stand().bereit ? 'ok' : 'FEHLT ' + JSON.stringify([plan1.schritte.map((s) => s.titel), st.schritte.map((s) => s.titel + ':' + s.status + (s.fehler || ''))]));
      }
    }
    if (was.includes('nacht')) {
      await js(`zeigeStudio('bild')`); await warte(1500);
      await js(`sz.felder.bild.prompt = 'a tree at night'; zeichneStudio(); document.querySelector('#studio-nacht').click()`); await warte(800);
      await js(`sz.felder.bild.prompt = 'a cat on the moon'; zeichneStudio(); document.querySelector('#studio-nacht').click()`); await warte(800);
      await bild('n-nacht');
      console.log('NACHT', await js(`document.querySelector('#s-nacht').innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`));
      await js(`[...document.querySelectorAll('.s-nacht-fuss button')].find((b) => b.textContent === 'Start now').click()`); await warte(6000);
      await bild('n-nacht-fertig');
      console.log('NACHT FERTIG', await js(`document.querySelector('#s-nacht').innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`));
      const st = JSON.parse(await js(`JSON.stringify(nachtStand.liste.map((e) => e.status))`));
      console.log('NACHT STATUS', st.join(','));
      await js(`[...document.querySelectorAll('.s-nacht-fuss button')].find((b) => b.textContent === 'Clear done').click()`); await warte(500);
      console.log('NACHT LEER', await js(`document.querySelector('#s-nacht').children.length`));
    }
    if (was.includes('film')) {
      // Filmemacher mit Attrappe: Drehbuch (GLOWLINE_TEST_FILM_ANTWORT), Szenen bearbeiten, Film machen, Abbruch, Nacht, Loeschen
      const zeile = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).innerText ? document.querySelector(${JSON.stringify(sel)}).innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ').slice(0, 400) : '-'`);
      await js(`zeigeStudio('film')`); await warte(1500); await bild('f-leer');
      console.log('FILM TABS', await js(`[...document.querySelectorAll('#studio-tabs button')].map((b) => b.textContent + (b.classList.contains('an') ? '*' : '')).join(',')`));
      console.log('FILM LEER', await zeile('#studio-links'));
      await js(`(() => { const t = document.querySelector('[data-k="f-thema"]'); t.value = 'Ein Hamster baut eine Rakete, weil der Mond wie Käse aussieht'; t.dispatchEvent(new Event('input')); })()`);
      await js(`[...document.querySelectorAll('#studio-links .s-formate button')].find((b) => b.textContent === '30 s').click()`); await warte(300);
      await js(`document.querySelector('#film-planen').click()`); await warte(2500); await bild('f-plan');
      const id = await js(`fz.film && fz.film.id`);
      console.log('FILM PLAN', id, await js(`fz.film ? fz.film.titel + ' | ' + fz.film.szenen.length + ' Szenen | figur=' + fz.film.figur.slice(0, 40) + ' | bedarf=' + fz.bedarf.join(',') : 'kein Film'`));
      console.log('FILM LINKS', await zeile('#studio-links'));
      // Bild der Hauptfigur: braucht FLUX.2 klein, geht als Referenz an jedes Szenenbild
      const ref = studio.galerie().map((x) => x.datei).find((x) => /\.png$/i.test(x));
      film.aendern(id, { figurBild: ref });
      await js(`ladeFilme()`); await warte(800); await bild('f-referenz');
      console.log('FILM REFERENZ', !!film.lade(id).figurBild, 'bedarf=' + film.bedarf(id).join(','), 'feld=' + await js(`!!document.querySelector('#studio-links .s-datei.voll img')`));
      // Szene 1: Sprechertext aendern (wird nach 0,6 s gespeichert)
      await js(`(() => { const t = document.querySelector('[data-k^="f-text-"]'); t.focus(); t.value = 'Neuer Text für Szene eins.'; t.dispatchEvent(new Event('input')); })()`); await warte(1200);
      console.log('FILM GESPEICHERT', JSON.stringify(film.lade(id).szenen[0].text), 'fokus=' + await js(`document.activeElement && document.activeElement.dataset.k`));
      // Szene 2 nach oben, letzte weg, eine dazu
      await js(`document.querySelectorAll('.f-szene')[1].querySelector('.f-mini').click()`); await warte(800);
      console.log('FILM HOCH', film.lade(id).szenen.map((x) => x.text.slice(0, 12)).join(' / '));
      await js(`[...document.querySelectorAll('.f-szene')].pop().querySelectorAll('.f-mini')[2].click()`); await warte(800);
      await js(`document.querySelector('.f-plus').click()`); await warte(800);
      console.log('FILM ANZAHL', film.lade(id).szenen.length, 'leer=' + film.lade(id).szenen.filter((x) => !x.bild).length);
      // leere neue Szene wieder weg (ohne Bildtext geht kein Bild)
      await js(`[...document.querySelectorAll('.f-szene')].pop().querySelectorAll('.f-mini')[2].click()`); await warte(800);
      // Film machen
      const fertig = async (max) => { for (let i = 0; i < max; i++) { const f = film.lade(id); if (f.status !== 'laeuft') return f; await warte(1000); } return film.lade(id); };
      await js(`document.querySelector('#film-los').click()`); await warte(2500); await bild('f-lauf');
      console.log('FILM LAUF', await zeile('.f-lauf'));
      let f = await fertig(240);
      await warte(1500); await bild('f-fertig');
      console.log('FILM FERTIG', f.status, f.fehler || '', f.datei && fs.existsSync(f.datei) ? path.basename(f.datei) + ' ' + Math.round(fs.statSync(f.datei).size / 1024) + ' KB' : 'keine Datei', '| srt=' + (f.datei && fs.existsSync(f.datei.replace(/\.mp4$/, '.srt'))));
      console.log('FILM SZENEN', f.szenen.map((x) => [x.bildDatei, x.videoDatei, x.sprachDatei].map((y) => (y && fs.existsSync(y) ? 'x' : '-')).join('')).join(' '));
      console.log('FILM RECHTS', await js(`!!document.querySelector('.f-ergebnis video') + ' knopf=' + (document.querySelector('#film-los') || {}).textContent`));
      // Aufs Handy: QR-Fenster, Seite und Video ueber das Heimnetz-Tor
      const handyDatei = path.join(studio.P().ausgabe, 'Filme', 'handytest.mp4');
      fs.mkdirSync(path.dirname(handyDatei), { recursive: true }); fs.copyFileSync(f.datei, handyDatei);
      await js(`(async () => { handyFenster(await window.api.handyTeilen(${JSON.stringify(handyDatei)}, 'Hamster')); })()`); await warte(500); await bild('f-handy');
      const hu = await js(`document.querySelector('#handy-fenster code').textContent`);
      const hol = (u, kopf = {}) => new Promise((ok) => require('http').get(u.replace(/\/\/[^:/]+:/, '//127.0.0.1:'), { headers: kopf }, (r) => { let n = 0; r.on('data', (x) => { n += x.length; }); r.on('end', () => ok(r.statusCode + ':' + n)); }).on('error', (e) => ok(e.code)));
      console.log('FILM HANDY', /^http:\/\/[\d.]+:3472\/h\/[0-9a-f]{32}$/.test(hu), 'qr=' + await js(`!!document.querySelector('#handy-fenster svg')`), 'knopf=' + await js(`[...document.querySelectorAll('.f-ergebnis button')].some((b) => b.textContent === 'Send to phone')`),
        'seite=' + await hol(hu), 'video=' + await hol(hu + '/datei', { range: 'bytes=0-99' }));
      await js(`[...document.querySelectorAll('#handy-fenster button')].find((b) => b.textContent === 'Stop sharing').click()`); await warte(500);
      console.log('FILM HANDY STOPP', await hol(hu), 'fenster=' + await js(`!!document.querySelector('#handy-fenster')`));
      fs.rmSync(handyDatei, { force: true });
      // Text aendern: nur dieser Sprecher wird neu gemacht
      await js(`(() => { const t = document.querySelectorAll('[data-k^="f-text-"]')[2]; t.value = 'Ein ganz neuer Satz.'; t.dispatchEvent(new Event('input')); })()`); await warte(1200);
      console.log('FILM UNGUELTIG', film.lade(id).szenen.map((x) => (x.sprachDatei ? 'x' : '-')).join(''), film.lade(id).status);
      // Abbruch mitten drin – vorher Text tippen und SOFORT starten: der Text darf nicht verloren gehen
      await js(`(() => { const t = document.querySelectorAll('[data-k^="f-text-"]')[1]; t.value = 'Gleich gestartet.'; t.dispatchEvent(new Event('input')); document.querySelector('#film-los').click(); })()`); await warte(800);
      console.log('FILM SOFORT', JSON.stringify(film.lade(id).szenen[1].text));
      await js(`(() => { const b = document.querySelector('.f-lauf .m-knopf'); b.click(); b.click(); })()`); await warte(2500);
      f = film.lade(id);
      console.log('FILM ABBRUCH', f.status, f.fehler || '-', 'laeuft=' + await js(`filmLaeuft(fz.film)`));
      // Nacht-Warteschlange
      await js(`[...document.querySelectorAll('.s-nacht-dazu')].pop().click()`); await warte(800);
      console.log('FILM NACHT', JSON.stringify(nacht.stand().liste.map((e) => e.art + ':' + e.status + ':' + e.prompt)));
      await js(`[...document.querySelectorAll('.s-nacht-fuss button')].find((b) => b.textContent === 'Start now').click()`); await warte(1500);
      for (let i = 0; i < 120 && nacht.stand().laeuft; i++) await warte(1000);
      f = film.lade(id);
      console.log('FILM NACHT FERTIG', JSON.stringify(nacht.stand().liste.map((e) => e.art + ':' + e.status)), f.status, f.szenen.map((x) => (x.sprachDatei ? 'x' : '-')).join(''));
      // schon fertiger Film nochmal in die Nacht: kein neuer Schnitt, gleiche Datei
      const vorher = fs.statSync(f.datei).mtimeMs;
      nacht.aufraeumen(); nacht.dazu({ film: id }, { titel: f.titel }); nacht.jetztStarten();
      for (let i = 0; i < 30 && (nacht.stand().laeuft || nacht.stand().liste.some((e) => e.status === 'wartet')); i++) await warte(500);
      console.log('FILM NACHT DOPPELT', JSON.stringify(nacht.stand().liste.map((e) => e.art + ':' + e.status)), fs.statSync(film.lade(id).datei).mtimeMs === vorher ? 'gleiche Datei' : 'NEU GESCHNITTEN');
      // Chat-Knopf
      console.log('FILM CHAT', await js(`chatMedienElem({ medien: { art: 'film', film: ${JSON.stringify(id)} } }).innerText`));
      // Format wechseln macht alle Bilder ungueltig
      await js(`[...document.querySelectorAll('#studio-links .s-formate button')].find((b) => b.textContent.startsWith('9:16')).click()`); await warte(1000); await bild('f-hoch');
      console.log('FILM HOCHFORMAT', film.lade(id).format, film.lade(id).szenen.map((x) => (x.bildDatei ? 'x' : '-') + (x.videoDatei ? 'x' : '-')).join(' '));
      // Loeschen
      await js(`(() => { const b = [...document.querySelectorAll('.f-leiste .m-knopf')].find((x) => x.textContent === 'Delete film'); b.click(); b.click(); })()`); await warte(1200);
      console.log('FILM GELOESCHT', !fs.existsSync(path.join(process.env.GLOWLINE_TEST, 'filme', id)), await js(`fz.film === null`), await js(`fz.liste.length`));
    }
    if (was.includes('filmchat')) {
      // Cowork: "erstelle einen 30 Sekunden Film ueber …" schreibt das Drehbuch (Ollama-Nachbau), Lieblingsfilm-Frage bleibt Chat
      const letzte = () => js(`(() => { const n = verlauf()[verlauf().length - 1]; return JSON.stringify({ text: String(n.fehler || n.content || '').split(String.fromCharCode(10)).join(' / ').slice(0, 260), medien: n.medien || null }); })()`);
      const sag = async (t) => {
        await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`);
        for (let i = 0; i < 150; i++) { await warte(100); if (await js('!chat.laeuft')) break; }
        await warte(300);
        return letzte();
      };
      await js(`zeigeWorkspace('auto')`); await warte(2500);
      console.log('FILMCHAT FRAGE', await sag('Was ist dein Lieblingsfilm?'));
      console.log('FILMCHAT FILM', await sag('Erstelle einen 30 Sekunden Film über einen Hamster, der zum Mond fliegt'));
      await bild('fc-chat');
      console.log('FILMCHAT KNOPF', await js(`[...document.querySelectorAll('#chat-verlauf .n-medien button')].map((b) => b.textContent).join(',')`));
      await js(`[...document.querySelectorAll('#chat-verlauf .n-medien button')].pop().click()`); await warte(2000); await bild('fc-studio');
      console.log('FILMCHAT STUDIO', await js(`ansicht + ' ' + sz.bereich + ' ' + (fz.film ? fz.film.titel + ' ' + fz.film.szenen.length + ' ' + fz.film.sprache + ' ' + fz.film.laenge : '-')`));
    }
    if (was.includes('update')) {
      // Fake-GitHub (GLOWLINE_TEST_UPDATE): pruefen, Chip, laden + Pruefsumme, "installieren"
      const p = await update.pruefen().catch((e) => ({ fehler: e.message }));
      console.log('UPDATE PRUEFEN', 'neu=' + p.neu, 'version=' + p.version, 'fehler=' + p.fehler);
      await warte(400);
      console.log('UPDATE CHIP', await js(`(document.querySelector('#update-chip').classList.contains('versteckt') ? 'versteckt' : 'da') + ' | ' + document.querySelector('#update-text').textContent`));
      await bild('u-popup');
      console.log('UPDATE POPUP', await js(`(document.querySelector('#update-pop').classList.contains('versteckt') ? 'zu' : 'offen') + ' | ' + document.querySelector('#up-titel').textContent`));
      await js(`document.querySelector('#up-spaeter').click()`);
      const l = await update.laden();
      console.log('UPDATE LADEN', 'bereit=' + l.bereit, 'geladen=' + l.geladen + '/' + l.gesamt, 'fehler=' + l.fehler);
      // Fortschritt nur einmal unten: im Update-Knopf, nicht zusaetzlich als "1 download" (im Downloads-Tab steht es trotzdem)
      win.webContents.send('installer', { id: 'update', geladen: 50, gesamt: 100, laeuft: true }); await warte(900);
      const dlChip = await js(`document.querySelector('#dl-chip').classList.contains('versteckt') && alleDownloads().some((x) => x.key === 'i:update')`);
      win.webContents.send('installer', { id: 'update', geladen: 100, gesamt: 100, laeuft: false }); await warte(300);
      console.log('UPDATE EINMAL', dlChip ? 'ok' : 'FEHLT Downloads-Knopf zeigt das Update nochmal');
      await warte(400);
      console.log('UPDATE CHIP2', await js(`document.querySelector('#update-text').textContent`));
      // Neustart nach dem Update: Fensterzustand gemerkt und beim naechsten Start genau einmal benutzt
      if (l.bereit) {
        await update.jetzt();
        const nu = cfg.nachUpdate && cfg.nachUpdate.art, a1 = startFenster(), a2 = startFenster();
        cfg.nachUpdate = { zeit: 0, art: 'tray' };
        const alt = startFenster();
        console.log('UPDATE FENSTER', nu && a1 === nu && a2 === alt && !cfg.nachUpdate && alt !== 'tray' ? 'ok' : 'FEHLT', nu, a1, a2, alt);
        delete startFenster.grenzen;
      }
      console.log('UPDATE VERGLEICH', update.neuer('4.5.10', '4.5.9'), update.neuer('4.5.2', '4.5.2'), update.neuer('v4.6.0', '4.5.9'), update.neuer('4.4.9', '4.5.0'));
      update.beimBeenden();
    }
    if (was.includes('fenster')) {
      // X-Knopf: minimieren bzw. in den Infobereich (ohne Sprechblase)
      cfg.trayHinweis = true;
      cfg.beimSchliessen = 'minimieren'; win.close(); await warte(800);
      console.log('FENSTER minimieren', 'zerstoert=' + win.isDestroyed(), 'minimiert=' + win.isMinimized());
      zeigeFenster(); await warte(800);
      cfg.beimSchliessen = 'tray'; win.close(); await warte(800);
      console.log('FENSTER tray', 'zerstoert=' + win.isDestroyed(), 'sichtbar=' + win.isVisible(), 'tray=' + !!tray);
      zeigeFenster(); await warte(800);
      console.log('FENSTER zurueck', 'sichtbar=' + win.isVisible(), 'minimiert=' + win.isMinimized());
      // im Infobereich gestartet (gl / Autostart): erstes Oeffnen nimmt die eingestellte Startart statt der Rohgroesse
      {
        const vorher = win.getBounds(), alt = cfg.startFenster;
        delete cfg.nachUpdate; // der Update-Test merkt sich sonst einen Fensterzustand
        if (win.isMaximized()) { win.unmaximize(); await warte(500); }
        win.hide(); win.gezeigt = false; cfg.startFenster = 'normal';
        zeigeFenster(); await warte(600);
        const b = win.getBounds(), n = normalGroesse();
        console.log('FENSTER AUS TRAY', win.gezeigt && win.isVisible() && b.width === n.width && b.height === n.height ? 'ok' : 'FEHLT ' + JSON.stringify(b) + ' soll ' + JSON.stringify(n));
        cfg.startFenster = alt; win.setBounds(vorher); await warte(300);
      }
      cfg.beimSchliessen = 'beenden';
      console.log('FENSTER start', startFenster(), JSON.stringify(normalGroesse()));
      if (tray) { tray.destroy(); tray = null; }
    }
    if (was.includes('link')) {
      // Glowline Link: am PC teilen (Code), in der Link-App mit diesem PC koppeln (GLOWLINE_TEST_LINKAPP=1)
      if (!LINK_APP) {
        await js(`zeigeLink()`); await warte(800); await bild('l-pc-aus');
        await js(`document.querySelector('#link-teilen').click()`); await warte(1500); await bild('l-pc-an');
        console.log('LINK PC', await js(`JSON.stringify(lk.stand)`), await js(`document.querySelector('.link-code b').textContent`));
        if (process.env.GLOWLINE_TEST_LINK_AUS) { await js(`document.querySelector('#link-teilen').click()`); await warte(800); }
        console.log('LINK PC AUTOSTART', await js(`!!document.querySelector('#link-autostart')`), await js(`window.api.linkAutostart(true)`), await js(`window.api.linkAutostart(false)`));
        console.log('LINK PC ENDE', await js(`String(lk.stand.teilen)`));
        if (process.env.GLOWLINE_TEST_LINK_WARTE) { await warte(+process.env.GLOWLINE_TEST_LINK_WARTE * 1000); await js(`zeigeLink()`); await warte(1000); await bild('l-pc-gekoppelt'); console.log('LINK PC GERAETE', await js(`JSON.stringify(lk.stand.geraete)`)); }
        await js(`schliesseLink()`);
      } else {
        console.log('LINK APP', await js(`document.body.classList.contains('link-app') + ' ' + getComputedStyle(document.querySelector('#bib-express')).display + ' ' + document.title`));
        await js(`zeigeLink()`); await warte(3500); await bild('l-app-suche');
        console.log('LINK FUNDE', await js(`JSON.stringify(lk.funde)`));
        await js(`document.querySelector('#link-code').value = '000000'; document.querySelector('#link-los').click(); 1`); await warte(1500);
        console.log('LINK FALSCH', await js(`String(lk.fehler)`)); await bild('l-app-falsch');
        await js(`document.querySelector('#link-host').value = '127.0.0.1'; document.querySelector('#link-code').value = ${JSON.stringify(process.env.GLOWLINE_TEST_LINKCODE || '')}; document.querySelector('#link-los').click(); 1`);
        await warte(3000); await bild('l-app-verbunden');
        console.log('LINK OK', await js(`JSON.stringify(lk.stand)`), await js(`cfg.backends.ollama.replace(/[0-9a-f]{48}/, '<s>') + ' | ' + alleModelle().map((m) => m.id).join(',') + ' | ' + cfg.defaultModel`));
        await js(`schliesseLink()`); await warte(2500);
        console.log('LINK FERN-GPU', JSON.stringify(await link.fernGpu()));
        console.log('LINK GPU', await js(`document.querySelector('#vram').textContent`));
        await bild('l-app-haupt');
        // Studio vom PC: Status, Auftrag ueber das Tor (PC laeuft mit Attrappe)
        await js(`zeigeStudio('bild')`); await warte(2500); await bild('l-app-studio');
        console.log('LINK STUDIO', await js(`JSON.stringify({ fern: sz.st.fern, offline: sz.st.offline, eingerichtet: sz.st.eingerichtet, modelle: Object.values(sz.st.modelle).filter((m) => m.da).length })`));
        const r = await studio.auftrag({ id: 'lt' + Date.now(), modell: 'z-image', prompt: 'test tree' });
        console.log('LINK STUDIO AUFTRAG', r.fehler || r.dateien.map((f) => path.relative(studio.P().ausgabe, f)).join(','));
        await js(`zeigeLink()`); await warte(1500); await bild('l-app-wecken');
        console.log('LINK WECKEN', await js(`String(lk.stand.wecken) + ' ' + !!document.querySelector('#link-wecken')`));
        await js(`schliesseLink()`);
      }
    }
    if (was.includes('installieren')) {
      // fehlendes Werkzeug selbst installieren – in einem Sandkasten (eigene LOCALAPPDATA/APPDATA/USERPROFILE, ohne Node.js im PATH)
      // mit dem kleinen npm-Paket "cowsay" als Platzhalter-Werkzeug
      const kiste = path.join(ordner, 'kiste');
      for (const [k, u] of [['LOCALAPPDATA', 'local'], ['APPDATA', 'roaming'], ['USERPROFILE', 'profil']]) { process.env[k] = path.join(kiste, u); fs.mkdirSync(process.env[k], { recursive: true }); }
      INSTALL.cowsay = { name: 'Cowsay', npm: 'cowsay', konto: true };
      console.log('INST VORHER', !!(await findeProgramm('npm', await frischerPfad())), 'npm im Sandkasten-PATH');
      await js(`WERKZEUG_NAME.cowsay = 'Cowsay'; zeigeTerminal(); starteSitzung({ tool: 'cowsay' })`);
      const start = Date.now();
      let neu = null;
      for (let i = 0; i < 600; i++) {
        await warte(1000);
        neu = await js(`sitzung && sitzung.tool + ' ' + sitzung.id`);
        if (i === 20) await bild('i-laeuft');
        const text = await js(`(() => { const b = term.buffer.active; let t = ''; for (let i = 0; i < b.length; i++) t += b.getLine(i).translateToString(true) + ' '; return t.replace(/ +/g, ' '); })()`);
        if (i % 15 === 0) console.log('  ...', text.slice(-160));
        if (/did not finish|Could not download/.test(text)) { console.log('INST FEHLER', text.slice(-600)); break; }
        if (await js(`!!window.cowsayNeu`)) break;
        if (i === 0) await js(`window.cowsayErst = sitzung.id; window.api.onWerkzeugInstalliert(() => { window.cowsayNeu = true; }); 1`);
      }
      await warte(3000);
      console.log('INST DAUER', Math.round((Date.now() - start) / 1000), 's | sitzung', neu, '->', await js(`sitzung.tool + ' ' + sitzung.id + ' neu=' + (sitzung.id !== window.cowsayErst)`));
      console.log('INST NODE', fs.existsSync(path.join(NODE_ORDNER(), 'node.exe')), fs.existsSync(path.join(NODE_ORDNER(), 'cowsay.cmd')), await findeProgramm('cowsay', await frischerPfad()));
      await bild('i-ende');
      // dasselbe unsichtbar wie in der Express-Einrichtung
      const meldungen = [];
      const t2 = Date.now();
      try { await werkzeugInstallieren('cowsay', new AbortController(), (t) => meldungen.push(t)); console.log('INST STILL ok', Math.round((Date.now() - t2) / 1000), 's |', meldungen.slice(-3).join(' / ')); } catch (e) { console.log('INST STILL FEHLER', e.message, meldungen.slice(-5)); }
      INSTALL.kaputt = { name: 'Kaputt', npm: 'glowline-gibt-es-nicht-xyz-123' };
      try { await werkzeugInstallieren('kaputt', new AbortController(), () => {}); console.log('INST KAPUTT ok?!'); } catch (e) { console.log('INST KAPUTT Fehler wie erwartet:', e.message); }
    }
    if (was.includes('dateiecht')) {
      // echtes Coder-Modell schreibt ein Spiel auf den Desktop, danach eine Aenderung; Datei unsichtbar laden und auf JS-Fehler pruefen
      const sag = async (t) => {
        const start = Date.now();
        await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`);
        for (let i = 0; i < 1200; i++) { await warte(1000); if (i % 30 === 0) console.log('  ...', await js(`(() => { const n = chat.antwort; return n ? (n.rolle || '') + ' ' + (n.datei ? n.datei.status : '') : 'fertig'; })()`)); if (await js('!chat.laeuft')) break; }
        await warte(500);
        return Math.round((Date.now() - start) / 1000) + ' s ' + (await js(`(() => { const n = verlauf()[verlauf().length - 1]; return JSON.stringify({ rolle: n.rolle, modell: n.modell, text: String(n.fehler || n.content || '').slice(0, 200), datei: n.datei && (n.datei.dateien || []).map((f) => f.pfad + ' ' + f.groesse) }); })()`));
      };
      const pruefeSeite = async (datei) => {
        const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { offscreen: true } });
        const fehler = [];
        w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) fehler.push(String(e.message).slice(0, 150)); });
        let bildDa = null;
        w.webContents.on('paint', (_e, _d, b) => { bildDa = b; });
        await w.loadFile(datei).catch((e) => fehler.push('laden: ' + e.message));
        await warte(2500);
        await w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
        await w.webContents.sendInputEvent({ type: 'mouseDown', x: 450, y: 350, button: 'left', clickCount: 1 });
        await warte(1500);
        if (bildDa) fs.writeFileSync(path.join(ordner, 'spiel-' + path.basename(datei) + '.png'), bildDa.toPNG());
        w.destroy();
        return fehler.length ? 'JS-FEHLER: ' + fehler.join(' || ') : 'keine JS-Fehler';
      };
      await js(`zeigeWorkspace('auto')`);
      await warte(2500);
      const neu = await sag('Erstelle auf meinem Desktop eine HTML-Datei mit einem kleinen Spiel: ein Ball hüpft mit Leertaste oder Klick durch Lücken zwischen Wänden, mit Punktezähler und Neustart.');
      console.log('ECHT NEU', neu);
      const p1 = (/"([A-Z]:\\\\[^"]+?\.html) \d+/.exec(neu) || [])[1];
      const pfad = p1 && p1.replace(/\\\\/g, '\\');
      if (pfad && fs.existsSync(pfad)) {
        console.log('ECHT SEITE', await pruefeSeite(pfad));
        await bild('de-neu');
        console.log('ECHT AENDERN', await sag('mach den Ball rot und das Spiel etwas langsamer'));
        console.log('ECHT SEITE2', await pruefeSeite(pfad), fs.statSync(pfad).size, 'Bytes');
      }
      await bild('de-ende');
    }
    if (was.includes('chatecht') || was.includes('chatohnestudio')) {
      // echter Studio-Auftrag aus dem Chat (bzw. Studio nicht eingerichtet: GLOWLINE_STUDIO = leerer Ordner)
      await js(`zeigeWorkspace('chat'); cfg.chatModel = 'ollama,lfm3:1.7b'; zeichneChat(); document.querySelector('#chat-text').value = 'Erstelle mir ein Bild von einem Leuchtturm bei Sonnenuntergang'; sendeChat()`);
      for (let i = 0; i < 240; i++) { await warte(1000); if (i === 12) await bild('e-laeuft'); if (await js('!chat.laeuft')) break; }
      await warte(1500);
      console.log('ECHT', await js(`(() => { const v = verlauf(); const n = v[v.length - 1]; return JSON.stringify({ text: n.fehler || n.content, medien: n.medien && { ...n.medien, prompt: String(n.medien.prompt || '').slice(0, 100) } }); })()`));
      console.log('ECHT BILD', await js(`(() => { const i = document.querySelector('#chat-verlauf .n-medien img'); return i ? i.naturalWidth + 'x' + i.naturalHeight : 'kein Bild'; })()`));
      await bild('e-ergebnis');
      if (was.includes('chatohnestudio')) {
        await js(`document.querySelector('#chat-verlauf .n-medien .m-knopf').click()`);
        await warte(2500);
        console.log('ECHT STUDIOSEITE', await js(`document.querySelector('#studio').innerText.replace(/\s+/g, ' ').slice(0, 300)`));
        await bild('e-studioseite');
      }
    }
    if (was.includes('chatstudio')) {
      // "Chat fuer alles": echtes kleines Sprachmodell entscheidet, Studio wird vorgespielt (GLOWLINE_TEST_ATTRAPPE)
      const letzte = () => js(`(() => { const v = verlauf(); const n = v[v.length - 1]; const m = n.medien || {}; return JSON.stringify({ text: String(n.fehler || n.content || '').slice(0, 90), art: m.art, prompt: String(m.prompt || '').slice(0, 120), datei: m.dateien && m.dateien[0] ? m.dateien[0].split(/[\\\\/]/).pop() : undefined, fehlt: m.fehlt, quelle: m.quelle ? m.quelle.split(/[\\\\/]/).pop() : undefined }); })()`);
      const fertig = async () => { for (let i = 0; i < 120; i++) { await warte(500); if (await js('!chat.laeuft')) break; } await warte(300); return letzte(); };
      const sag = async (t) => { await js(`document.querySelector('#chat-text').value = ${JSON.stringify(t)}; sendeChat()`); return fertig(); };
      const knopf = async (name) => { await js(`[...document.querySelectorAll('#chat-verlauf .n-fuss button')].filter((b) => b.textContent === ${JSON.stringify(name)}).pop().click()`); return fertig(); };
      await js(`zeigeWorkspace('chat'); cfg.chatModel = ${JSON.stringify(process.env.GLOWLINE_TEST_CHATMODELL || 'ollama,lfm3:1.7b')}; zeichneChat()`);
      await warte(800);
      await bild('c-leer');
      if (process.env.GLOWLINE_TEST_ATTRAPPE === 'ohnevideo') {
        console.log('CS OHNEVIDEO', await sag('Mach ein Video von Wellen am Strand'), '| knopf:', await js(`(document.querySelector('#chat-verlauf .n-medien .m-knopf') || {}).textContent`));
        await bild('c-ohnevideo');
      } else {
        await js(`document.querySelector('#chat-text').value = 'Erstelle mir ein Bild von einem Baum im Herbst'; sendeChat()`);
        await warte(2200);
        await bild('c-laeuft');
        console.log('CS BILD', await fertig());
        await bild('c-bild');
        console.log('CS FOLGE', await sag('mach den Himmel lila'));
        console.log('CS GROESSER', await sag('mach den Baum größer'));
        console.log('CS WITZ', await sag('Erzähl mir einen Witz'));
        console.log('CS FRAGE', await sag('Was ist ein gutes Bildformat für Instagram?'));
        console.log('CS ANIMIEREN', await knopf('Animate'));
        console.log('CS STIMME', await sag('Lies mir vor: Guten Morgen, heute wird ein schöner Tag'));
        console.log('CS TIKTOK', await sag('Mach ein TikTok Video von einer tanzenden Katze'));
        console.log('CS UPSCALE', await knopf('Upscale 4×'));
        // angehaengtes Bild hochskalieren
        await js(`chat.anhang = ${JSON.stringify((studio.galerie().find((x) => /\.png$/i.test(x.datei)) || {}).datei || '')}; zeichneAnhang()`);
        await warte(400);
        await bild('c-anhang');
        console.log('CS ANHANG', await sag('skalier das bitte hoch'));
        await bild('c-ende');
        console.log('CS ATTRAPPE-LOG oben, Nachrichten:', await js('verlauf().length'));
      }
    }
    if (was.includes('installer')) {
      // Installer-Knoepfe im Modellfenster (Ollama + LM Studio "fehlen", Nachbau-Server liefert die Dateien)
      const zeile = (id) => js(`(document.querySelector('#b-liste [data-inst=${id}]') || {}).textContent || 'kein Knopf'`);
      const klick = (id, n) => js(`document.querySelectorAll('#b-liste [data-inst=${id}] button')[${n}].click()`);
      await js(`oeffneBib('meine')`);
      await warte(3000);
      console.log('INST START', await zeile('ollama'), '||', await zeile('lmstudio'));
      await bild('i-start');
      await klick('ollama', 0);
      await warte(1500);
      console.log('INST LAEUFT', await zeile('ollama'));
      await bild('i-laeuft');
      await klick('ollama', 1);
      await warte(1000);
      console.log('INST ABBRUCH', await zeile('ollama'), '| reste:', fs.readdirSync(ordner).filter((f) => /setup|\.part/i.test(f)).join(',') || '-');
      await klick('ollama', 0);
      await klick('lmstudio', 0);
      for (let i = 0; i < 60; i++) { await warte(1000); if (await js(`document.querySelectorAll('#b-liste .inst button:not(.versteckt)').length === 4 && ![...document.querySelectorAll('#b-liste .inst button')].some((b) => b.disabled)`)) break; }
      // Liste neu zeichnen: der Stand muss erhalten bleiben
      await js(`zeichneMeine()`);
      await warte(800);
      console.log('INST FERTIG', await zeile('ollama'), '||', await zeile('lmstudio'), '| dateien:', fs.readdirSync(ordner).filter((f) => /\.exe|\.part/i.test(f)).map((f) => f + '=' + fs.statSync(path.join(ordner, f)).size).join(','));
      await bild('i-fertig');
      // nochmal holen: liegt schon da, darf nicht neu laden
      const vorher = fs.statSync(path.join(ordner, 'OllamaSetup.exe')).mtimeMs;
      console.log('INST NOCHMAL', JSON.stringify(await js(`window.api.installerHolen('ollama')`)), 'neu geladen:', fs.statSync(path.join(ordner, 'OllamaSetup.exe')).mtimeMs !== vorher);
    }
    if (was.includes('einrichtung')) {
      // Einrichtungs-Assistent gegen den Ollama-Nachbau (config.json im Testordner zeigt auf ihn)
      const ein = (code) => js(code);
      const zeilen = () => ein(`[...document.querySelectorAll('#ein-inhalt .ein-zeile')].map((z) => (z.querySelector('input') ? (z.querySelector('input').checked ? '[x] ' : '[ ] ') : '') + z.querySelector('b').textContent + ' ' + z.querySelector('small').textContent + ' = ' + z.querySelector('.ein-gb').textContent).join(' | ')`);
      const summe = () => ein(`(document.querySelector('.ein-summe') || {}).textContent + ' | los=' + (document.querySelector('#ein-los') ? (document.querySelector('#ein-los').disabled ? 'aus' : 'an') : '-')`);
      await ein(`zeigeEinrichtung()`);
      await warte(2500);
      console.log('EIN START', await ein(`document.querySelector('#ein-titel').textContent + ' | ' + [...document.querySelectorAll('.ein-chip')].map((c) => c.textContent).join(' / ') + ' | karten=' + document.querySelectorAll('.ein-karte').length`));
      await bild('e-start');
      await ein(`document.querySelector('.ein-wahl .ein-karte').click()`);
      await warte(2500);
      console.log('EIN STUFE', await ein(`[...document.querySelectorAll('.ein-stufe')].map((k) => (k.classList.contains('an') ? '*' : '') + k.querySelector('b').textContent + (k.querySelector('em') ? '(empf)' : '')).join(' | ')`));
      console.log('EIN ZEILEN', await zeilen());
      console.log('EIN SUMME', await summe());
      await bild('e-express');
      for (const st of ['schnell', 'stark']) {
        await ein(`document.querySelector('[data-stufe=${st}]').click()`);
        await warte(1500);
        console.log('EIN', st.toUpperCase(), await summe(), '||', await zeilen());
      }
      await ein(`document.querySelector('.ein-frei input').click()`);
      await warte(1500);
      console.log('EIN FREI', await zeilen());
      await ein(`document.querySelector('.ein-frei input').click(); document.querySelector('[data-stufe=mittel]').click()`);
      await warte(1500);
      // fuer den Testlauf: nur Sprachmodelle + Upscaling (klein, echter Download)
      for (const t of ['bild', 'video', 'stimme']) { await ein(`document.querySelector('[data-teil=${t}]').click()`); await warte(700); }
      console.log('EIN AUSWAHL', await summe(), '||', await zeilen());
      await bild('e-auswahl');
      await ein(`document.querySelector('#ein-los').click()`);
      for (let i = 0; i < 120; i++) {
        await warte(1000);
        const st = await ein(`JSON.stringify(ein.stand && { f: ein.stand.fertig, s: ein.stand.schritte.map((x) => x.titel + ':' + x.status + (x.fehler ? '(' + x.fehler + ')' : '')) })`);
        if (i === 2) { console.log('EIN LAUF', st); await bild('e-lauf'); }
        if (JSON.parse(st).f) { console.log('EIN FERTIG', st); break; }
      }
      await bild('e-fertig');
      console.log('EIN CFG', await ein(`cfg.defaultModel + ' | ' + cfg.chatModel + ' | ' + cfg.einrichtung + ' | ' + document.querySelector('#ein-lauf-summe').textContent`));
      console.log('EIN NOCHMAL', await ein(`(async () => { document.querySelector('#ein-fertig').click(); await zeigeEinrichtung(); await new Promise((ok) => setTimeout(ok, 2000)); document.querySelector('.ein-wahl .ein-karte').click(); await new Promise((ok) => setTimeout(ok, 2000)); return document.querySelector('.ein-summe').textContent + ' | los=' + document.querySelector('#ein-los').textContent; })()`));
      // Abbruch: Denker neu (frei-Variante), Nachbau laedt langsam (GLOWLINE_TEST_LANGSAM)
      if (process.env.GLOWLINE_TEST_ABBRUCH) {
        await ein(`document.querySelector('.ein-frei input').click()`);
        await warte(1500);
        await ein(`document.querySelector('#ein-los').click()`);
        await warte(3000);
        await ein(`document.querySelector('#ein-abbrechen').click()`);
        console.log('EIN SICHER', await ein(`document.querySelector('#ein-abbrechen').textContent`));
        await warte(600);
        await ein(`document.querySelector('#ein-abbrechen').click()`);
        await warte(2500);
        console.log('EIN ABBRUCH', await ein(`JSON.stringify({ f: ein.stand.fertig, a: ein.stand.abgebrochen, s: ein.stand.schritte.map((x) => x.titel + ':' + x.status) }) + ' | ' + document.querySelector('#ein-lauf-summe').textContent + ' | retry=' + !document.querySelector('#ein-nochmal').classList.contains('versteckt')`));
      }
    }
    if (was.includes('werkzeuge')) {
      // jedes Werkzeug einmal starten (leerer Testordner) und den Terminal-Text lesen
      const ziel = path.join(process.env.GLOWLINE_TEST, 'ordner');
      fs.mkdirSync(ziel, { recursive: true });
      for (const t of (process.env.GLOWLINE_TEST_TOOLS || 'antigravity,gemini,qwen,copilot,droid,cline').split(',')) {
        await js(`zeigeTerminal(); starteSitzung({ tool: '${t}', cwd: ${JSON.stringify(ziel)} })`);
        await warte(9000);
        const text = await js(`(() => { const b = term.buffer.active, z = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i).translateToString(true).trim(); if (l) z.push(l); } return z.slice(-6).join(' / ').slice(0, 300); })()`);
        console.log('TOOL', t, '|', await js(`document.querySelector('#modell-name').textContent + ' | ' + document.querySelector('#modell-info').textContent`), '|', text);
        await bild('t-' + t);
      }
      await js(`if (sitzung && !sitzung.beendet) window.api.kill(sitzung.id)`);
      await js(`document.querySelector('#tool-chip').click()`);
      await warte(1500);
      await js(`document.querySelector('[data-klapp=agenten]').click()`);
      await warte(500);
      console.log('MENUE3', await js(`[...document.querySelectorAll('#tools > button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => (b.querySelector('b') || b).textContent + (b.classList.contains('fehlt') ? '(fehlt)' : '')).join(' | ')`));
      await bild('t-menue');
    }
    if (was.includes('higgs')) {
      // Cloud-Video gegen den Higgsfield-Nachbau (GLOWLINE_TEST_HIGGS)
      await js(`window.api.kontoSetzen('higgsfield', 'testid:testsecret')`);
      await js(`zeigeStudio('video')`);
      await warte(1500);
      console.log('HIGGS KARTEN', await js(`[...document.querySelectorAll('#studio-links .s-modell')].map((k) => k.querySelector('b').textContent + ': ' + (k.querySelector('.s-m-status, .m-knopf') || {}).textContent).join(' | ')`));
      const lauf = async (modell, prompt, mitBild, sek) => {
        await js(`sz.felder.video.modell = '${modell}'; sz.felder.video.prompt = ${JSON.stringify(prompt)}; sz.felder.video.bild = ${mitBild ? `sz.galerie.find((g) => /png$/.test(g.datei)).datei` : 'null'}; sz.felder.video.sekunden = ${sek}; sz.felder.video.format = 1; zeichneStudio(); starte()`);
        await warte(300);
        const gpu = studio.beschaeftigt();
        const r = await warteAuftrag(90);
        return `gpu=${gpu.gpu} alle=${gpu.auftraege} -> ` + JSON.stringify({ e: r.e, d: r.d && r.d[0].split(/[\\/]/).slice(-2).join('/'), t: r.t });
      };
      console.log('HIGGS UI', await js(`(() => { sz.felder.video.modell = 'hf-wan3'; zeichneStudio(); const r = document.querySelector('#studio-links input[type=range]'); return [document.querySelector('#studio-los').textContent, 'range ' + r.min + '-' + r.max, 'avoid=' + !!document.querySelector('[data-k=negativ]'), 'ton=' + !!document.querySelector('.s-erlaubt input'), 'verbessern=' + !document.querySelector('.s-verbessern').disabled].join(' | '); })()`));
      await bild('s-higgs-felder');
      console.log('HIGGS T2V', await lauf('hf-wan3', 'A fox in the snow', false, 20));
      await bild('s-higgs-fertig');
      console.log('HIGGS I2V', await lauf('hf-seedance2', 'The neon sign flickers', true, 1));
      console.log('HIGGS FAIL', await lauf('hf-wan3', 'please fail', false, 5));
      console.log('HIGGS NSFW', await lauf('hf-wan3', 'nsfw thing', false, 5));
      console.log('HIGGS GELD', await lauf('hf-wan3', 'broke', false, 5));
      // Abbruch in der Warteschlange
      await js(`sz.felder.video.modell = 'hf-wan3'; sz.felder.video.prompt = 'cancel me'; sz.felder.video.bild = null; zeichneStudio(); starte()`);
      await warte(1200);
      await js(`(() => { const b = document.querySelector('.s-lauf .m-knopf'); b.click(); b.click(); })()`);
      const ab = await warteAuftrag(30);
      console.log('HIGGS CANCEL', JSON.stringify({ e: ab.e }));
      await js(`window.api.kontoSetzen('higgsfield', 'falsch:schluessel')`);
      console.log('HIGGS KEY', await lauf('hf-wan3', 'A fox', false, 5));
      await js(`window.api.kontoSetzen('higgsfield', '')`);
      await js(`ladeStudio()`);
      await warte(1500);
      console.log('HIGGS OHNE KEY', await js(`[...document.querySelectorAll('#studio-links .s-modell')].map((k) => k.querySelector('b').textContent + ': ' + (k.querySelector('.s-m-status, .m-knopf') || {}).textContent).join(' | ') + ' | gewaehlt=' + aktivesModell('video').id`));
    }
    if (was.includes('vorschau')) {
      // waehrend ein (gespielter) Auftrag laeuft, ein fertiges Bild ansehen: die Vorschau darf nicht neu gebaut werden
      await js(`zeigeStudio('bild')`);
      await warte(1200);
      await js(`sz.auftraege.set('auftrag:spiel2', { vorgang: 'auftrag:spiel2', art: 'bild', text: 'Generating', prozent: 10, start: Date.now() }); sz.auswahl = { datei: sz.galerie.find((g) => /png$/.test(g.datei)).datei }; zeichneStudio(); document.querySelector('#studio-rechts .s-buehne img').merker = 1`);
      for (const pr of [20, 30, 40]) { win.webContents.send('studio', { vorgang: 'auftrag:spiel2', art: 'bild', text: 'Generating', prozent: pr }); await warte(300); }
      console.log('VORSCHAU', await js(`(() => { const i = document.querySelector('#studio-rechts .s-buehne img'); const t = document.querySelector('#studio-rechts .s-kachel.lauf span'); return (i && i.merker === 1 ? 'bleibt' : 'NEU GEBAUT') + ' kachel=' + (t && t.textContent); })()`));
      win.webContents.send('studio', { vorgang: 'auftrag:spiel3', art: 'bild', text: 'Waiting', wartet: true });
      await warte(400);
      console.log('NEUE KACHEL', await js(`document.querySelectorAll('#studio-rechts .s-kachel.lauf').length`));
      await js(`sz.auftraege.delete('auftrag:spiel2'); sz.auftraege.delete('auftrag:spiel3'); sz.auswahl = null; zeichneStudio()`);
    }
    if (was.includes('navi')) {
      await js(`location.href = 'https://example.com/'; window.open('https://example.com/')`).catch(() => {});
      await warte(1500);
      console.log('NAVI', await js(`location.protocol + ' ' + !!document.querySelector('#studio')`));
    }
    if (was.includes('zimage')) {
      const t0 = Date.now();
      await js(`zeigeStudio('bild'); sz.felder.bild.modell = 'z-image'; sz.felder.bild.prompt = 'A neon sign that says GLOWLINE on a rainy brick wall at night, photo'; sz.felder.bild.format = 1; zeichneStudio(); starte()`);
      console.log('ZIMAGE', JSON.stringify(await warteAuftrag(600)), Math.round((Date.now() - t0) / 1000) + 's');
      await warte(1500);
      await bild('s-zimage');
      await js(`sz.felder.bild.modell = ''`);
    }
    if (was.includes('animieren')) {
      // Bild zu Video: neuestes Bild als Startbild, kurz und klein
      const t0 = Date.now();
      await js(`(() => { const g = sz.galerie.find((x) => x.datei.includes(String.fromCharCode(92) + 'bild' + String.fromCharCode(92))); sz.felder.video.bild = g.datei; window.api.studioFreigeben(g.datei); })(); zeigeStudio('video'); sz.felder.video.prompt = 'Rain falls, the neon sign flickers, slow camera push in'; sz.felder.video.format = 3; sz.felder.video.sekunden = 2; zeichneStudio(); starte()`);
      await warte(4000);
      await bild('s-animieren-laeuft');
      console.log('ANIMIEREN', JSON.stringify(await warteAuftrag(1200)), Math.round((Date.now() - t0) / 1000) + 's');
      await warte(2000);
      await bild('s-animieren');
    }
    if (was.includes('klonen')) {
      // Stimme klonen: die zuletzt erzeugte Sprachaufnahme dient als Probe
      const t0 = Date.now();
      await js(`(() => { const g = sz.galerie.find((x) => /\\.wav$/i.test(x.datei)); sz.felder.stimme.probe = g.datei; sz.felder.stimme.erlaubt = true; })(); zeigeStudio('stimme'); sz.felder.stimme.prompt = 'Und jetzt spricht die geklonte Stimme einen zweiten Satz.'; zeichneStudio(); starte()`);
      console.log('KLONEN', JSON.stringify(await warteAuftrag(1200)), Math.round((Date.now() - t0) / 1000) + 's');
      await warte(1500);
      await bild('s-klonen');
    }
    if (was.includes('laden')) {
      // gespielter Download: Karte zeigt Fortschritt, Eingabefelder werden dabei nicht neu gebaut
      await js(`zeigeStudio('bild')`);
      await warte(1200);
      await js(`sz.laden.set('modell:z-image', { prozent: 0 }); zeichneStudio(); document.querySelector('#studio-links textarea').merker = 1`);
      for (const pr of [10, 42]) { win.webContents.send('studio', { vorgang: 'modell:z-image', prozent: pr }); await warte(400); }
      console.log('LADEN', await js(`JSON.stringify({ balken: document.querySelector('.s-modell[data-m="z-image"] .s-balken i').style.width, text: document.querySelector('.s-modell[data-m="z-image"] .s-m-laden small').textContent, feldBleibt: document.querySelector('#studio-links textarea').merker === 1 })`));
      await bild('s-laden');
      win.webContents.send('studio', { vorgang: 'modell:z-image', fertig: true, fehler: 'cancelled' });
      await warte(800);
    }
    if (was.includes('abbruch')) {
      // 1) Abbrechen, waehrend der Motor startet  2) Abbrechen mitten im Generieren
      studio.stoppen();
      await js(`zeigeStudio('video'); sz.felder.video.prompt = 'A paper boat on a rainy street, close-up'; sz.felder.video.format = 3; sz.felder.video.sekunden = 2; zeichneStudio(); starte()`);
      await warte(2500);
      const t0 = Date.now();
      await js(`document.querySelector('.s-lauf .m-knopf').click(); document.querySelector('.s-lauf .m-knopf').click()`);
      await warte(150);
      await bild('s-abbruch-knopf');
      console.log('ABBRUCH-START', JSON.stringify(await warteAuftrag(30)), (Date.now() - t0) + 'ms');
      await warte(800);
      await bild('s-abbruch-start');
      await js(`starte()`);
      for (let i = 0; i < 600 && !(await js('(laufenderAuftrag() || {}).prozent > 0')); i++) await warte(500);
      const t1 = Date.now();
      await js(`document.querySelector('.s-lauf .m-knopf').click(); document.querySelector('.s-lauf .m-knopf').click()`);
      console.log('ABBRUCH-GENERIEREN', JSON.stringify(await warteAuftrag(60)), (Date.now() - t1) + 'ms');
      for (let i = 0; i < 20; i++) {
        const q = await fetch('http://127.0.0.1:8189/queue').then((r) => r.json()).catch(() => null);
        if (q && !q.queue_running.length && !q.queue_pending.length) { console.log('ENGINE-LEER nach', i * 500, 'ms'); break; }
        await warte(500);
      }
      await bild('s-abbruch-generieren');
    }
    console.log('GALERIE', await js('sz.galerie.length'));
    app.quit();
    return;
  }
  if (process.env.GLOWLINE_TEST_NUR === 'workspace') {
    const fertig = async () => { for (let i = 0; i < 180 && (await js('!!chat.laeuft')); i++) await warte(500); };
    const letzte = () => js(`(() => { const v = verlauf(); const a = v[v.length - 1]; return (a.fehler ? 'FEHLER ' + a.fehler : a.content).slice(0, 260).split(String.fromCharCode(10)).join(' / '); })()`);
    await js(`zeigeWorkspace('chat'); setzeChatModell(${JSON.stringify(process.env.GLOWLINE_TEST_MODELL || '')})`);
    await js(`document.querySelector('#chat-text').value = 'Answer in exactly five words: what is Glowline good for?'; sendeChat()`);
    await warte(1500);
    await bild('w1-chat-laeuft');
    await fertig();
    console.log('CHAT', await letzte(), '|', await js(`document.querySelector('#tps').textContent + ' tok/s | ' + document.querySelector('#tool-name').textContent + ' | ' + document.querySelector('#modell-name').textContent`));
    await bild('w2-chat');
    await js(`chat.modus = 'video'; zeichneChat(); document.querySelector('#chat-text').value = 'ein Fuchs rennt bei Sonnenuntergang durch den Schnee'; sendeChat()`);
    await fertig();
    console.log('VIDEO', await letzte());
    console.log('CODE', await js(`!!document.querySelector('#chat-verlauf .code pre')`));
    await bild('w3-video');
    await js(`setzeChatModell('abo,sonnet'); chat.modus = 'chat'; zeichneChat(); document.querySelector('#chat-text').value = 'hi'; sendeChat()`);
    await fertig();
    console.log('ABO IM CHAT', await letzte());
    await js(`document.querySelector('#tool-chip').click()`);
    await warte(1500);
    await bild('w4-menue');
    console.log('MENUE', await js(`[...document.querySelectorAll('#tools .m-gruppe, #tools button b')].map((x) => x.textContent).join(' | ')`));
    await js(`schliesseMenues(); oeffneBib('konten')`);
    await warte(3000);
    await bild('w5-konten');
    console.log('KONTEN', await js(`[...document.querySelectorAll('.konto')].map((k) => k.querySelector('b').textContent + ': ' + k.querySelector('.k-status').textContent).join(' | ')`));
    await js(`zeigeTab('meine')`);
    await warte(4000);
    await bild('w6-meine');
    console.log('GRUPPEN', await js(`[...document.querySelectorAll('#b-liste .m-gruppe')].map((g) => g.textContent).join(' | ')`));
    await js(`schliesseBib(); zeigeWorkspace('chat'); setzeChatModell(${JSON.stringify(process.env.GLOWLINE_TEST_MODELL || '')}); document.querySelector('#modell-chip').click()`);
    await warte(1500);
    await bild('w7-chat-modell');
    app.quit();
    return;
  }
  if (process.env.GLOWLINE_TEST_NUR === 'einst') {
    // GLOWLINE_TEST_OBSIDIAN_FEHLT=1: Obsidian gilt als nicht installiert (der Test laedt und installiert nichts)
    await js(`starteSitzung({ tool: 'opencode', model: 'ollama,lfm3:1.7b', cwd: ${JSON.stringify(ordner)} })`);
    await warte(4000);
    console.log('LEISTE', await js(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const z = r('#einst-chip'), t = r('#tool-chip'), m = r('#modell-chip');
      return (document.querySelector('#ordner-chip') ? 'ORDNER-KNOPF NOCH DA' : 'kein Ordner-Knopf') + ' | Reihenfolge ' + (t.right <= m.left && m.right <= z.left ? 'Werkzeug Modell Zahnrad ok' : 'FALSCH') + ' | Abstaende ' + Math.round(m.left - t.right) + '/' + Math.round(z.left - m.right) + ' | rechts ' + Math.round(innerWidth - z.right); })()`));
    await bild('e1-leiste');
    await js(`document.querySelector('#einst-chip').click()`);
    await warte(1500);
    await bild('e2-einstellungen');
    console.log('FENSTER', await js(`(bibOffen() ? 'grosses Fenster offen' : 'ZU') + ' | Seite ' + bibTab + ' | Titel ' + document.querySelector('.bib-kopf').innerText.split(String.fromCharCode(10))[0] + ' ' + document.querySelector('#bib-bereich').textContent + ' | Leiste ' + [...document.querySelectorAll('.bib-tabs > *')].map((b) => (b.tagName === 'BUTTON' ? '' : '#') + b.textContent).filter((t) => t !== '#').join(', ')`));
    const seite = async (tab) => { await js(`zeigeTab('${tab}')`); await warte(900); return js(`[...document.querySelectorAll('#einst .m-gruppe')].map((g) => g.textContent).join(' | ') + ' || ' + [...document.querySelectorAll('#einst .einst-zeile')].map((z) => z.innerText.split(String.fromCharCode(10)).join(' ').trim()).join(' || ')`); };
    console.log('EINST allgemein', await seite('allgemein'));
    console.log('EINST agenten', (await seite('agenten')).slice(0, 400));
    await bild('e2b-agenten');
    console.log('EINST apps', await js(`(zeigeTab('apps'), new Promise((r) => setTimeout(() => r([...document.querySelectorAll('#bib-apps-inhalt .apps-teil b, #bib-apps-inhalt .app-karte b')].map((x) => x.textContent).join(' | ')), 900)))`));
    await bild('e2c-apps');
    await js(`zeigeTab('agenten')`);
    await warte(600);
    const brain = path.join(ordner, 'Glowline Brain');
    console.log('GEHIRN ANGELEGT', fs.existsSync(path.join(brain, '.obsidian')) && fs.existsSync(path.join(brain, 'Start here.md')) && !fs.existsSync(path.join(os.homedir(), 'Glowline Brain', '.glowline-test')) ? 'ok' : 'FEHLT');
    // Ordner wechseln geht jetzt in den Einstellungen
    console.log('ORDNER ZEILE', await js(`document.querySelector('#einst .einst-pfad').textContent + ' | Knopf ' + [...document.querySelectorAll('#einst .anp-knopf')].map((b) => b.textContent).join(',')`));
    // Gehirn aus und wieder an: an startet die Obsidian-Installation, wenn Obsidian fehlt
    await js(`zeigeTab('agenten')`); await warte(600);
    await js(`(() => { const s = document.querySelector('#einst .einst-gehirn select'); s.value = 'aus'; s.dispatchEvent(new Event('change')); })()`);
    await warte(800);
    console.log('GEHIRN AUS', cfg.obsidian, gehirn.aktiv() === null ? 'ok' : 'FEHLT');
    await js(`(() => { const s = document.querySelector('#einst .einst-gehirn select'); s.value = 'an'; s.dispatchEvent(new Event('change')); })()`);
    await warte(4000);
    console.log('GEHIRN AN', cfg.obsidian, gehirn.aktiv() ? 'ok' : 'FEHLT', JSON.stringify(gehirn.obsidianStand()));
    await bild('e3-gehirn');
    await js(`document.querySelector('#einst-chip').click()`);
    await warte(400);
    console.log('ZAHNRAD SCHLIESST', await js(`!bibOffen()`));
    await js(`document.querySelector('#tool-chip').click()`);
    await warte(500);
    console.log('TOOLS FUSS', await js(`document.querySelector('#tools .tools-fuss').innerText.split(String.fromCharCode(10)).join(' | ')`));
    await js(`document.querySelector('#tools-einst-knopf').click()`);
    await warte(800);
    console.log('LISTE AUS MENUE', await js(`bibTab + ' ' + (!document.querySelector('#einst').classList.contains('versteckt') && document.querySelectorAll('#einst .einst-liste').length) + ' Zeilen, unten gescrollt ' + (document.querySelector('#einst-inhalt').scrollTop > 0)`));
    await bild('e4-liste');
    // schmales Fenster: Leiste passt noch
    win.setContentSize(1100, 700); await warte(1200);
    await bild('e5-fenster-schmal');
    await js(`schliesseBib()`); await warte(300);
    console.log('SCHMAL', await js(`(() => { const w = document.querySelector('#leiste .werte'); return 'zu breit ' + (w.scrollWidth > w.clientWidth + 1) + ' | zahnrad rechts ' + Math.round(innerWidth - document.querySelector('#einst-chip').getBoundingClientRect().right); })()`));
    await bild('e5-schmal');
    app.quit();
    return;
  }
  if (process.env.GLOWLINE_TEST_NUR === 'agenten') {
    // Subagents in Cowork: Erkennung, Einstellungen (Models → Cowork), ein echter Lauf mit einem kleinen lokalen Modell
    const klein = process.env.GLOWLINE_TEST_MODELL || 'ollama,lfm3:1.7b';
    for (const t of ['starte 2 Subagents und bau mir ein Snake-Spiel', 'launch three agents to plan my trip', 'Was ist der Unterschied zwischen zwei Agents?', 'Wie funktionieren Subagents?'])
      console.log('WUNSCH', subagenten.wunsch(t), '|', t);
    cfg.subagenten = { modell: klein, leiter: klein, anzahl: 2 };
    await js(`cfg.subagenten = ${JSON.stringify(cfg.subagenten)}; oeffneBib('cowork')`);
    await warte(3500);
    await bild('g1-einstellungen');
    console.log('ZEILEN', await js(`[...document.querySelectorAll('#auto-rollen [data-subagent]')].map((z) => z.querySelector('b').textContent + ' = ' + z.querySelector('select').selectedOptions[0].textContent).join(' | ') + ' | Anzahl ' + [...document.querySelectorAll('.anzahl-knoepfe button')].map((b) => b.textContent + (b.classList.contains('an') ? '*' : '')).join(' ')`));
    await js(`document.querySelector('.anzahl-knoepfe button[data-anzahl="3"]').click()`);
    await warte(1500);
    console.log('ANZAHL 3', cfg.subagenten.anzahl, await js(`[...document.querySelectorAll('.anzahl-knoepfe button.an')].map((b) => b.textContent).join()`));
    await js(`document.querySelector('.anzahl-knoepfe button[data-anzahl="2"]').click()`);
    await warte(1000);
    await js(`schliesseBib(); zeigeWorkspace('auto'); chat.fest = ''; document.querySelector('#chat-text').value = '/agents'; sendeChat()`);
    await warte(500);
    console.log('LEER', await js(`!chat.laeuft`));
    await js(`document.querySelector('#chat-text').value = 'Starte 2 Subagents: einer schreibt ein kurzes Gedicht über Katzen, der andere eine Python-Funktion, die Katzen in einer Liste zählt.'; sendeChat()`);
    let mitte = false;
    for (let i = 0; i < 480 && (await js('!!chat.laeuft')); i++) {
      if (!mitte && (await js(`chat.antwort && chat.antwort.phase === 'arbeit'`))) { mitte = true; await warte(1500); await bild('g2-arbeit'); }
      await warte(500);
    }
    console.log('ERGEBNIS', await js(`(() => { const v = verlauf(); const a = v[v.length - 1]; return (a.fehler ? 'FEHLER ' + a.fehler : 'phase ' + a.phase + ' | agents ' + (a.agenten || []).map((x) => x.nr + ' ' + x.name + ' [' + x.rolle + ', ' + x.status + ', ' + (x.text || '').length + ' Zeichen]').join(' ; ') + ' | Antwort ' + (a.content || '').length + ' Zeichen: ' + (a.content || '').slice(0, 200).split(String.fromCharCode(10)).join(' / ')); })()`));
    console.log('KARTEN', await js(`document.querySelectorAll('#chat-verlauf .agent').length + ' Karten | Kopf: ' + (document.querySelector('#chat-verlauf .agenten-kopf') || {}).textContent`));
    await js(`document.querySelector('#chat-verlauf .agent').open = true`);
    await warte(500);
    await bild('g3-fertig');
    await modellLaden(klein, false).catch(() => {});
    app.quit();
    return;
  }
  if (process.env.GLOWLINE_TEST_NUR === 'laden') {
    // "Load" im Modellfenster stellt das Modell auch im laufenden Werkzeug ein (vorher lief OpenCode mit dem alten weiter)
    const alt = 'ollama,lfm3:1.7b', neu = 'ollama,lfm2.5:230m';
    await js(`starteSitzung({ tool: 'opencode', model: ${JSON.stringify(alt)}, cwd: ${JSON.stringify(ordner)} })`);
    await warte(4000);
    console.log('VORHER', await js(`sitzung.tool + ' ' + sitzung.model + ' ' + sitzung.id`));
    await js(`oeffneBib('meine')`);
    await warte(3000);
    const klick = await js(`(() => { const z = [...document.querySelectorAll('.m-zeile')].find((z) => z.title.split(String.fromCharCode(10))[0] === ${JSON.stringify(neu)}); if (!z) return 'ZEILE FEHLT'; const k = z.querySelector('.m-knopf'); const t = k.textContent; k.click(); return t; })()`);
    console.log('KNOPF', klick);
    for (let i = 0; i < 60 && (await js(`sitzung.model`)) !== neu; i++) await warte(500);
    await warte(3000);
    console.log('NACHHER', await js(`sitzung.tool + ' ' + sitzung.model + ' ' + sitzung.id + ' bib offen: ' + bibOffen() + ' leiste: ' + document.querySelector('#modell-name').textContent`));
    await bild('l-nachher');
    await modellLaden(neu, false);
    app.quit();
    return;
  }
  if (process.env.GLOWLINE_TEST_NUR === 'installation') {
    await js(`starteSitzung({ cwd: ${JSON.stringify(ordner)} })`);
    await warte(4000);
    console.log('OHNE SERVER', await js('sitzung && sitzung.beendet'));
    await bild('2-ohne-server');
    await js(`document.querySelector('#tool-chip').click()`);
    await warte(2500);
    console.log('MENUE', await js(`[...document.querySelectorAll('#tools [data-tool]')].map((b) => b.dataset.tool + ': ' + b.querySelector('small').textContent).join(' | ')`));
    await bild('3-werkzeuge');
    await js(`schliesseMenues(); starteSitzung({ tool: 'opencode', cwd: ${JSON.stringify(ordner)} })`);
    await warte(5000);
    await bild('4-fehlt');
    await js(`oeffneBib('laden')`);
    await warte(2500);
    console.log('ZIELE', await js(`[...document.querySelectorAll('.ziel small')].map((x) => x.textContent).join(' | ')`));
    await bild('5-ziele');
    app.quit();
    return;
  }
  const modell = process.env.GLOWLINE_TEST_MODELL || null; // null = Standardmodell
  await js(`starteSitzung({ tool: 'claude', model: ${JSON.stringify(modell)}, cwd: ${JSON.stringify(ordner)} })`);
  await warte(12000);
  await bild('2-claude');
  const tippe = (t) => js(`window.api.write(sitzung.id, ${JSON.stringify(t)})`);
  await tippe('\x1b[B'); // Ordner vertrauen (falls gefragt)
  await warte(400);
  await tippe('\r');
  await warte(8000);
  await tippe('Schreib ein kurzes Gedicht ueber Grafikkarten, 8 Zeilen.');
  await warte(600);
  await tippe('\r');
  await warte(+(process.env.GLOWLINE_TEST_WARTEN || 6000));
  await bild('3-laeuft');
  await warte(30000);
  await bild('4-fertig');
  await js(`document.querySelector('#modell-chip').click()`);
  await warte(1500);
  await bild('5-modelle');
  await js(`document.querySelector('#tool-chip').click()`);
  await warte(800);
  await bild('6-werkzeuge');
  await js(`document.querySelector('#tool-chip').click()`);
  win.setFullScreen(true);
  await warte(1500);
  await bild('7-vollbild');
  win.setFullScreen(false);
  // Gleichzeitige Anfragen nachstellen: Hauptantwort laeuft weiter, kleine Nebenanfrage endet vorher
  const tab = await js('sitzung.kennung');
  const t0 = Date.now();
  const st = (o) => sende('stat', { tab, backend: 'ollama', model: 'test', ...o });
  st({ phase: 'start', id: 900001, t0 });
  st({ phase: 'start', id: 900002, t0: t0 + 50 });
  await warte(300);
  st({ phase: 'erstes', id: 900001, ttft: 0.3 });
  st({ phase: 'lauf', id: 900001, tokens: 120, tps: 77.7 });
  st({ phase: 'ende', id: 900002, status: 'ok', eingabe: 500, ausgabe: 3, ttft: 0.2, tps: null, neu: 500, prefill: 2500 });
  await warte(600);
  await bild('8-parallel');
  console.log('PARALLEL', await js(`document.querySelector('#tps').textContent + ' | ' + document.querySelector('#leiste').className`));
  st({ phase: 'ende', id: 900001, status: 'ok', eingabe: 48000, ausgabe: 400, ttft: 0.3, tps: 77.7, neu: 1200, prefill: 4000 });
  await warte(600);
  console.log('ENDE', await js(`document.querySelector('#tps').textContent + ' | ' + document.querySelector('#runde').textContent + ' | ' + document.querySelector('#spitze-text').textContent`));
  // Vergleichsmodell fuer "Saved": Opus waehlen, dann eigene Preise
  const gesp = () => js(`document.querySelector('#l-gespart').textContent + ' = ' + document.querySelector('#gespart').textContent + ' (' + document.querySelector('#f-gespart').title.slice(0, 70) + ')'`);
  console.log('PREIS SONNET', await gesp());
  await js(`document.querySelector('#f-gespart').click()`);
  await warte(500);
  await js(`[...document.querySelectorAll('.p-modell')].find((b) => b.textContent.startsWith('Claude Opus')).click()`);
  await warte(300);
  await bild('8b-preise');
  console.log('PREIS OPUS', await gesp(), '|', await js(`document.querySelector('#p-summe').textContent`));
  await js(`(() => { const n = document.querySelector('#p-name'); n.value = 'Mein Modell'; n.dispatchEvent(new Event('input'));
    const a = document.querySelector('#p-ausgabe'); a.value = '100'; a.dispatchEvent(new Event('input')); })()`);
  await warte(300);
  console.log('PREIS EIGEN', await gesp(), '|', await js(`[...document.querySelectorAll('.p-modell.an')].map((b) => b.textContent).join()`));
  await js(`[...document.querySelectorAll('.p-modell')][0].click(); schliesseMenues()`);
  // Modellfenster: Favorit setzen, Favoriten-Menue, Download nach LM Studio (Testordner) und Ollama (abbrechen)
  await js(`oeffneBib('meine')`);
  await warte(2500);
  await js(`document.querySelector('#b-liste .m-zeile .m-stern').click()`);
  await warte(300);
  await js(`(() => { const z = [...document.querySelectorAll('#b-liste .m-zeile')].find((x) => x.title.startsWith('lmstudio,')); if (z) z.querySelector('.m-stern').click(); })()`);
  await warte(500);
  await bild('9-alle-modelle');
  await js(`schliesseBib(); document.querySelector('#modell-chip').click()`);
  await warte(1500);
  console.log('FAVORITEN', await js(`document.querySelectorAll('#m-liste .m-zeile').length + ' | ' + [...document.querySelectorAll('#m-liste .m-gruppe')].map((g) => g.textContent).join(', ')`));
  await bild('10-favoriten');
  const lmTest = path.join(ordner, 'lmstudio-models');
  await js(`window.api.setConfig({ lmstudioModelsDir: ${JSON.stringify(lmTest)} }).then((c) => Object.assign(cfg, c))`);
  await js(`oeffneBib('laden')`);
  await warte(2000);
  await js(`[...document.querySelectorAll('.ziel')].find((b) => b.textContent.startsWith('LM Studio')).click()`);
  await js(`const i = document.querySelector('#hf-suche'); i.value = 'qwen3 0.6b'; i.dispatchEvent(new Event('input'))`);
  await warte(5000);
  await js(`[...document.querySelectorAll('#hf-treffer .m-zeile')].find((z) => z.querySelector('.m-name').textContent === 'unsloth/Qwen3-0.6B-GGUF').click()`);
  await warte(4000);
  await bild('11-download-lmstudio');
  await js(`document.querySelector('#hf-details .quant .m-knopf:not(:disabled)').click()`);
  await warte(3000);
  await bild('12-laeuft');
  for (let i = 0; i < 120 && (await js('downloads.size')); i++) await warte(1000);
  const lmDateien = fs.existsSync(lmTest) ? fs.readdirSync(lmTest, { recursive: true }).join(', ') : 'nichts';
  console.log('LMSTUDIO', lmDateien, '|', await js(`document.querySelector('#hinweis').textContent + ' | ' + document.querySelector('#hf-details .quant .m-knopf').textContent`));
  await bild('13-lmstudio-fertig');
  await js(`[...document.querySelectorAll('.ziel')].find((b) => b.textContent.startsWith('Ollama')).click()`);
  await warte(500);
  await js(`[...document.querySelectorAll('#hf-details .quant')].find((z) => z.querySelector('b').textContent === 'Q4_K_M').querySelector('.m-knopf').click()`);
  await warte(6000);
  console.log('OLLAMA', await js(`[...document.querySelectorAll('.dl .m-info')].map((x) => x.textContent).join(' | ')`));
  await bild('14-ollama');
  await js(`document.querySelector('.dl .m-knopf').click()`);
  await warte(2000);
  console.log('NACH ABBRUCH', await js(`downloads.size + ' | ' + document.querySelector('#hinweis').textContent`));
  app.quit();
}

// ---------- Terminal (gl / glowline) ----------
// kleine Vorschau fuer das Terminal: Bild (oder Video-Vorschaubild von Windows) auf hoechstens b x h Pixel
async function terminalVorschau(f, b, h) {
  let bild = null;
  try {
    bild = /\.(png|jpe?g|webp)$/i.test(f) ? nativeImage.createFromPath(f)
      : /\.(mp4|webm)$/i.test(f) ? await nativeImage.createThumbnailFromPath(f, { width: 512, height: 512 }) : null;
  } catch { bild = null; }
  if (!bild || bild.isEmpty()) return null;
  const g = bild.getSize();
  const s = Math.min(b / g.width, h / g.height, 1);
  const k = bild.resize({ width: Math.max(1, Math.round(g.width * s)), height: Math.max(1, Math.round(g.height * s)), quality: 'good' });
  const kg = k.getSize();
  const bgra = k.toBitmap();
  const rgb = Buffer.alloc(kg.width * kg.height * 3);
  for (let i = 0, j = 0; i < bgra.length; i += 4, j += 3) { rgb[j] = bgra[i + 2]; rgb[j + 1] = bgra[i + 1]; rgb[j + 2] = bgra[i]; }
  return { b: kg.width, h: kg.height, px: rgb.toString('base64') };
}
// das Terminal-Programm liegt ausserhalb von app.asar (asarUnpack), damit es jedes Programm lesen kann
const cliPfad = () => path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'), 'cli', 'glowline-cli.js');
const terminalErlaubt = (f) => typeof f === 'string' && !!f && (studio.inAusgabe(f) || freigegeben.has(path.resolve(f))) && fs.existsSync(f);
function terminalStarten() {
  terminal.init({
    chatSenden: (a, aus) => messTab.run(/^t\d+$/.test(String(a.tab || '')) ? a.tab : 'chat', () => chatSenden(a, aus)), chatStopp: (id) => { const ac = chats.get(id); if (ac) ac.abort(); },
    hoerer: sendeHoerer, proxy: () => proxy, gpu: () => gpu(), modelle: () => modellListe(true), cfg: () => cfg,
    erlaubt: terminalErlaubt, freigeben: (f) => freigegeben.add(path.resolve(f)), vorschau: terminalVorschau,
    kopieren: (t) => clipboard.writeText(t), autostart, statistik: () => statistik.stand(),
    geladen: () => statusSchleife.geladen || [], update,
    // Code im Glowline-Fenster ausfuehren (Spracheingabe fuer gl: das Fenster hat das Mikrofon), zeigen = Fenster nach vorn
    fensterJs: async (code) => {
      if (!win || win.isDestroyed()) return { fehler: 'The Glowline window is not ready yet' };
      try { return await win.webContents.executeJavaScript(code, true); } catch (e) { return { fehler: String((e && e.message) || e).slice(0, 200) }; }
    },
    zeigen: zeigeFenster,
    // "Saved costs" genau wie unten im Fenster; ohne Fenster die Summe der Stats-Seite
    gespart: async () => {
      try { if (win && !win.isDestroyed()) return +(await win.webContents.executeJavaScript('gespartJetzt()')) || 0; } catch {}
      return statistik.start().dollar + Object.values(statistik.stand().tage || {}).reduce((a, t) => a + (t.dollar || 0), 0);
    },
    frage: (tab, f) => { if (/^t\d+$/.test(tab)) blase.frage(tab, f); },
    // gl im Tab hat ein Modell festgelegt (/model, /auto oder unten rechts): merken + Knopf im Fenster nachziehen
    glModell: (tab, m) => {
      if (!/^t\d+$/.test(tab)) return;
      m = typeof m === 'string' && /^[a-z]+,\S+$/.test(m) ? m : '';
      if ((cfg.glModell || '') !== m) { cfg.glModell = m; speichereConfig(); }
      sende('gl-modell', { tab, model: m });
    },
    setzeDesign: (id) => {
      if (designs.GL[id]) { cfg.clis = mische(cfg.clis || {}, { glowline: { design: id } }); speichereConfig(); sende('config', cfg); }
      return cfg.clis.glowline.design;
    },
    oeffnen: (f, zeigen) => {
      const p = terminalErlaubt(f) ? path.resolve(f) : eigeneDatei(f);
      if (!p) return false;
      if (zeigen) shell.showItemInFolder(p);
      else if (terminalErlaubt(f) || dateien.ANSEHEN.test(p)) shell.openPath(p); // Skripte nie ausfuehren
      else shell.showItemInFolder(p);
      return true;
    },
    version: app.getVersion(), datei: path.join(app.getPath('userData'), 'terminal.json'), test: !!process.env.GLOWLINE_TEST,
  });
  terminal.starte().catch((e) => console.error('terminal', e));
  // gl / glowline einrichten: nur die installierte App (nicht beim Entwickeln, nie im Test)
  if (!app.isPackaged || process.env.GLOWLINE_TEST) return;
  setTimeout(() => {
    terminal.installiere({
      bin: path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Glowline', 'bin'),
      exe: process.execPath,
      cli: cliPfad(),
      dokumente: app.getPath('documents'),
    }).catch((e) => console.error('terminal install', e));
  }, 8000);
}

// Testmodus: eigener Datenordner, damit er weder die offene Glowline noch die config.json beruehrt
if (process.env.GLOWLINE_TEST) app.setPath('userData', path.join(process.env.GLOWLINE_TEST, 'daten'));

if (!process.env.GLOWLINE_TEST && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => zeigeFenster());
  app.on('before-quit', () => { wirklichBeenden = true; });
  // fertig geladenes Update beim Beenden still installieren (Einstellung "auto")
  app.on('will-quit', () => { statistik.jetztSpeichern(); gedaechtnis.alleLoeschen(); update.beimBeenden(); terminal.stoppe(); handy.alleStopp(); if (!process.env.GLOWLINE_TEST) { try { artex.messenZurueck(cfg.port); } catch {} } artex.beimBeenden(); apps.beimBeenden(); });
  app.setAppUserModelId('Glowline');
  app.whenReady().then(async () => {
    try { fs.rmSync(tabOrdner(), { recursive: true, force: true }); } catch {} // Dateien je Agent vom letzten Mal
    ladeConfig();
    statistik.init(path.dirname(cfgPfad));
    statistik.setzeStart(() => cfg.startWerte);
    statistik.setzeErsatz(() => [cfg.defaultModel].map((m) => String(m || '').replace(/^[a-z]+,/, '')));
    update.init({
      version: app.getVersion(), link: LINK_APP, cfg: () => cfg, sende, ladeDatei: studio.ladeDatei, test: !!process.env.GLOWLINE_TEST,
      ordner: process.env.GLOWLINE_TEST ? path.join(process.env.GLOWLINE_TEST, 'update') : path.join(app.getPath('userData'), 'update'),
      beenden: () => { wirklichBeenden = true; app.quit(); }, vorNeustart: merkeFensterFuerUpdate,
    });
    hoeren.init({
      cfg: () => cfg, sende, ladeDatei: studio.ladeDatei, test: !!process.env.GLOWLINE_TEST,
      ordner: process.env.GLOWLINE_TEST ? path.join(process.env.GLOWLINE_TEST, 'hoeren') : path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Glowline', 'hoeren'),
    });
    link.init({ cfg: () => cfg, speichere: speichereConfig, version: app.getVersion(), gpu: () => gpu(), sende, vramFrei });
    handy.init({ heimnetz: link.heimnetz, adressen: link.adressen });
    if (LINK_APP) link.umleiten();
    else if (cfg.link && cfg.link.teilen) link.teilen(true);
    proxy = new StatsProxy(cfg);
    proxy.wolke = konten.ziel;
    proxy.on('stat', (s) => { sende('stat', s); kontextMerken(s); });
    proxy.sicht = new Agentsicht((z) => sende('agenten', z)); // Subagents in jedem CLI im Tab sichtbar machen
    proxy.sicht.ereignis = (tab, x) => blase.agent(tab, x);
    proxy.blase = blase;
    proxy.kette = kette;
    proxy.vorLm = lmBereit; // LM-Studio-Modelle vor jeder Anfrage mit genug Kontext geladen halten
    setTimeout(artexMessen, 4000); setInterval(artexMessen, 120000); // ARTEX laeuft oft schon (Autostart) oder kommt spaeter
    kette.melden = (x) => sende('kette', x);
    try { await proxy.listen(cfg.port); } catch (e) {
      if (process.env.GLOWLINE_TEST) console.log('TEST PORT BELEGT', cfg.port, e.code);
      else dialog.showErrorBox('Glowline', `Port ${cfg.port} is already in use (${e.code}). Set a different "port" in config.json.`);
    }
    studio.init(process.env.GLOWLINE_STUDIO || cfg.studioOrdner || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Glowline', 'studio'),
      (k, x) => { sende(k, x); if (k === 'studio') einrichtung.studioEreignis(x); }, (id) => konten.schluessel(id));
    // PC: Link-Laptops duerfen das Studio benutzen; Laptop (Glowline Link): Studio-Auftraege gehen an den PC
    link.setzeStudio(process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_ATTRAPPE ? chatStudioAttrappe() : studio);
    if (LINK_APP) require('./fernstudio')(studio, link, sende);
    else {
      const attrappe = !!(process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_ATTRAPPE);
      const studioFuerFilm = attrappe ? chatStudioAttrappe() : studio;
      film.init({
        ordner: process.env.GLOWLINE_TEST ? path.join(process.env.GLOWLINE_TEST, 'filme') : path.join(studio.P().basis, 'filme'),
        ausgabe: () => studio.P().ausgabe, python: () => (process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_PY) || studio.P().py,
        studio: studioFuerFilm, vramFrei, sende, cfg: () => cfg, test: !!process.env.GLOWLINE_TEST, verschieben: !attrappe,
        frage: (m, sys, msgs, max, signal) => erstellen.frage(m, sys, msgs, max, signal), rollen: () => autoChat.rollen(),
        erlaubt: (f) => typeof f === 'string' && (studio.inAusgabe(f) || freigegeben.has(path.resolve(f))) && fs.existsSync(f),
      });
      nacht.init({ cfg: () => cfg, speichere: speichereConfig, studio: studioFuerFilm, film, vramFrei, sende, test: !!process.env.GLOWLINE_TEST });
    }
    erstellen.init({
      cfg: () => cfg, teileModell, konten, vramFrei,
      studio: process.env.GLOWLINE_TEST && process.env.GLOWLINE_TEST_ATTRAPPE ? chatStudioAttrappe() : studio,
      erlaubt: (f) => typeof f === 'string' && (studio.inAusgabe(f) || freigegeben.has(path.resolve(f))) && fs.existsSync(f),
      film: LINK_APP ? null : film,
    });
    autoChat.init({ cfg: () => cfg });
    einrichtung.init({
      cfg: () => cfg, sende, studio, ollamaHolen, ollamaInstalliert,
      werkzeugeInstalliert, werkzeugInstallieren, werkzeugName: (t) => (INSTALL[t] || {}).name,
      ollamaStillInstallieren, hoeren,
      setzeConfig: (neu) => { Object.assign(cfg, neu); speichereConfig(); sende('config', cfg); },
    });
    dateien.init((art) => app.getPath(art));
    // Selbsttest: eigenes Gehirn und eigene obsidian.json im Testordner – nie die echten anfassen
    const gt = process.env.GLOWLINE_TEST;
    gehirn.init({
      cfg: () => cfg, userData: app.getPath('userData'), sende, ladeDatei: studio.ladeDatei, test: !!gt,
      ...(gt ? { ordner: path.join(gt, 'Glowline Brain'), obsidianJson: path.join(gt, 'obsidian.json') } : {}),
    });
    // Gehirn an, aber kein Obsidian: einmal am Tag still nachinstallieren (nicht in Glowline Link)
    if (!LINK_APP && !gt && cfg.obsidian !== 'aus' && !gehirn.obsidianExe() && !(Date.now() - (cfg.obsidianVersuch || 0) < 864e5)) {
      setTimeout(() => { cfg.obsidianVersuch = Date.now(); speichereConfig(); gehirn.obsidianInstallieren(); }, 15000);
    }
    artex.init({ cfg: () => cfg, setCfg: speichereConfig, userData: app.getPath('userData') });
    apps.init({ cfg: () => cfg, setCfg: speichereConfig, userData: app.getPath('userData'), tor: (id) => proxy && proxy.appTor('app~' + id) });
    addons.init({ userData: app.getPath('userData') });
    // Einmal am Tag still nachsehen, ob eigene Apps eine neue Version auf GitHub haben – nur Hinweis, nichts wird geaendert
    if (!gt) setTimeout(() => apps.pruefeAlle(20 * 3600e3).then((l) => { if (l.length) sende('apps-updates', l.map((a) => a.name)); }).catch(() => {}), 45000);
    gedaechtnis.init(app.getPath('userData'), (id, text, archiv) => sende('gedaechtnis', { id, text, archiv }), () => {
      const v = cfg.arbeitsgedaechtnis; // aus | notiz | 256k | 512k | 1m | 1.5m (alt: true/an = 256k)
      return v === 'notiz' || v === 'aus' || v === false ? 0 : gedaechtnis.GROESSEN[v] || 256000;
    });
    dateiProtokoll();
    terminalStarten();
    if (!LINK_APP) agenten.starten(studio, vramFrei, app.getVersion(), gehirn, gedaechtnis);
    fenster();
    if (!LINK_APP) {
      steuerung = require('./steuerung').erstellen({ fenster: () => win, cfg: () => cfg, speichereConfig, version: app.getVersion() });
      if (cfg.steuerung === 'an' && !process.env.GLOWLINE_TEST) steuerung.an();
    }
    statusSchleife();
    if (process.env.GLOWLINE_TEST) {
      win.webContents.on('console-message', (_e, lvl, msg, zeile, quelle) => { if (lvl >= 2) console.log('RENDERER', msg, path.basename(String(quelle)) + ':' + zeile); });
      testLauf(process.env.GLOWLINE_TEST);
    }
  });
  // auch bei app.quit() (dann kommt kein window-all-closed): Studio-Motor nicht weiterlaufen lassen
  app.on('will-quit', () => { for (const p of ptys.values()) ptyWeg(p); ptys.clear(); film.stoppen(); studio.stoppen(); });
  app.on('window-all-closed', () => {
    for (const p of ptys.values()) ptyWeg(p);
    ptys.clear();
    if (gpuProzess) try { gpuProzess.kill(); } catch {}
    studio.stoppen();
    app.quit();
  });
}
