'use strict';
// Glowline: ein Terminal + die Leiste. Werkzeug/Modell/Ordner wechseln startet die Sitzung neu.
const $ = (s) => document.querySelector(s);
const zahl = (n, d = 0) => (n == null || !isFinite(n) ? '–' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const kurz = (n) => (n == null ? '–' : n >= 8192 && n % 1024 === 0 ? zahl(n / 1024, 0) + 'k' : n >= 1000 ? zahl(n / 1000, n >= 10000 ? 0 : 1) + 'k' : String(n));
const WERKZEUG_NAME = {
  glowline: 'Glowline Code', claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity',
  gemini: 'Gemini CLI', qwen: 'Qwen Code', copilot: 'GitHub Copilot', droid: 'Droid', cline: 'Cline', shell: 'PowerShell',
};
// Werkzeuge mit eigenem Konto: waehlen ihr Modell selbst (Glowline startet sie nur im Ordner)
const KONTO = { antigravity: 'Google account', gemini: 'Google account', copilot: 'GitHub account', droid: 'Factory account', cline: 'Cline account' };
const MEHR_AGENTEN = ['gemini', 'qwen', 'copilot', 'droid', 'cline'];
const TESTMODUS = new URLSearchParams(location.search).has('test');

// Lesbarer Modellname: "hf.co/mradermacher/Foo-8B-abliterated-i1-GGUF:i1-Q4_K_M" -> "Foo-8B-abliterated" + Ersteller "mradermacher".
// Die Quantisierung steht ohnehin in der Info daneben, der volle Name im Tooltip.
const QUANT_TAG = /^(i1-)?(UD-)?(I?Q\d[\w]*|F16|BF16|F32)$|^latest$/i;
function anzeigeName(voll) {
  let n = String(voll || '').replace(/^(ollama|lmstudio|abo|chatgpt|google|googleapi|anthropic|openai|openrouter|gemini|deepseek|groq|mistral|xai),/, ''), quelle = '', tag = '';
  const hf = /^hf\.co\/([^/]+)\/(.+)$/i.exec(n);
  if (hf) [, quelle, n] = hf;
  const i = n.lastIndexOf(':');
  if (i > 0) { tag = n.slice(i + 1); n = n.slice(0, i); }
  if (!hf) { const ns = /^(.+)\/([^/]+)$/.exec(n); if (ns) [, quelle, n] = ns; }
  n = n.replace(/\.gguf$/i, '').replace(/[-_.]gguf$/i, '').replace(/[-_.]i1$/i, '');
  if (tag && !QUANT_TAG.test(tag)) n += ':' + tag;
  return { name: n || voll, quelle };
}

let cfg = {};
let ansicht = 'terminal'; // terminal | chat | studio
// ARTEX freigegeben (25.11. vom Nutzer getestet). Auf false = wieder gesperrt, Shift+Klick oeffnet es trotzdem.
const ARTEX_FREI = true;
const imChat = () => ansicht === 'chat' || ansicht === 'studio'; // Studio nutzt das Chat-Modell fuer den Prompt-Helfer
const BACKEND_NAME = { kette: 'Cloud chain', ollama: 'Ollama', lmstudio: 'LM Studio', abo: 'Claude subscription', chatgpt: 'ChatGPT account', google: 'Google account', googleapi: 'Gemini API', anthropic: 'Anthropic API', openai: 'OpenAI API', openrouter: 'OpenRouter', gemini: 'Google Gemini', deepseek: 'DeepSeek', groq: 'Groq', mistral: 'Mistral', xai: 'xAI' };
const backendVon = (id) => (/^([a-z]+),/.exec(id || '') || [])[1] || 'ollama';
const istWolkeId = (id) => /^(kette|abo|chatgpt|google|googleapi|anthropic|openai|openrouter|gemini|deepseek|groq|mistral|xai),/.test(id || '');
// Apps (Lastlook & Co.) und ARTEX haben eigene Messwerte: ihre Anfragen laufen unter "app~<id>" bzw. "artex" durch den Proxy
const appKennung = () => (ansicht === 'apps' && appAktiv ? 'app~' + appAktiv : ansicht === 'artex' ? 'artex' : null);
const aktiveKennung = () => appKennung() || (imChat() ? 'chat' : sitzung && sitzung.kennung);
let liste = null; // Modell-Liste
let status = { loaded: [] };
let sitzung = null; // { id, kennung, tool, model, cwd, beendet }
let aufgabe = null; // Arbeitsgedaechtnis: Kennung der Aufgabe (gleich bei Modellwechsel, neu bei neuem Ordner)
const neueEingabe = new Set(); // Kennungen, in denen Enter gedrueckt wurde -> naechste Anfrage dort startet einen neuen Turn
const stats = new Map(); // Kennung -> Messwerte

const THEMA = {
  background: '#0e0e0e', foreground: '#e8e6e3', cursor: '#ffffff', cursorAccent: '#0e0e0e',
  selectionBackground: '#ffffff33',
  black: '#1f1f1e', red: '#ef5f58', green: '#5fd39a', yellow: '#e8b04a', blue: '#6aa5f8', magenta: '#c792ea', cyan: '#5fc9d6', white: '#e6e7e9',
  brightBlack: '#6b6f76', brightRed: '#ff8178', brightGreen: '#7fe3b2', brightYellow: '#f5c870', brightBlue: '#8fbcff', brightMagenta: '#ddb0ff', brightCyan: '#8be0ea', brightWhite: '#ffffff',
};

// ---------------- Agents: jeder hat sein eigenes Terminal und sein eigenes Programm ----------------
// term / fit / sitzung / aufgabe zeigen immer auf den aktiven Agent (den man gerade bedient). So bleibt der restliche
// Code wie bei einem einzigen Terminal; was fuer einen bestimmten Agent passiert (Ausgabe, Neustart), geht ueber dessen Objekt.
const AGENT_MAX = 16; // Chromium haelt nur ~16 WebGL-Flaechen gleichzeitig
const AGENT_WEBGL = 12; // darueber zeichnen neue Terminals ohne Grafikkarte (sonst verliert das aelteste seine Flaeche)
const AGENT_NAMEN = ['Nova', 'Ember', 'Pulse', 'Flare', 'Halo', 'Prism', 'Orbit', 'Comet', 'Spark', 'Quartz', 'Jade', 'Onyx', 'Echo', 'Aurora', 'Zephyr', 'Cinder'];
const AGENT_FARBEN = ['#6aa5f8', '#e8b04a', '#5fd39a', '#c792ea', '#ef8a5f', '#5fc9d6', '#f5a3c7', '#b5d36a'];
const agenten = [];
// Programme, die bei aktivem Mausmodus den Rechtsklick selbst als Einfuegen nehmen
const selbstEinfuegen = (a) => !!(a.sitzung && !a.sitzung.beendet && a.sitzung.tool === 'claude' && a.term.modes.mouseTrackingMode !== 'none');
let aktiv = null;
let term = null, fit = null;
let agentZoom = null; // Agent, der gerade allein gross gezeigt wird (null = alle im Raster)
let agentZaehler = 0;
const el = document.createElement('div'); // Flaeche fuer alle Agents
el.className = 'term raster';
$('#terms').appendChild(el);
const agentReiter = document.createElement('div'); // nur im Zoom: alle Agents als Reiter oben
agentReiter.className = 'agent-reiter';
el.appendChild(agentReiter);
const agentMit = (id) => agenten.find((a) => a.sitzung && a.sitzung.id === id);
const agentMitKennung = (k) => agenten.find((a) => a.sitzung && a.sitzung.kennung === k);
const agentGroesse = new ResizeObserver((eintraege) => {
  for (const e of eintraege) { const a = agenten.find((x) => x.xbox === e.target); if (a) try { a.fit.fit(); } catch {} }
});
function fitAlle() { for (const a of agenten) try { a.fit.fit(); } catch {} }

function neuesTerminal() {
  const nr = ++agentZaehler;
  const frei = AGENT_NAMEN.find((n) => !agenten.some((a) => a.name === n));
  const a = { nr, name: frei || 'Agent ' + nr, farbe: AGENT_FARBEN[(nr - 1) % AGENT_FARBEN.length], sitzung: null, aufgabe: null };
  a.box = document.createElement('div');
  a.box.className = 'ag-feld';
  a.box.style.setProperty('--agent', a.farbe);
  a.kopf = document.createElement('div');
  a.kopf.className = 'agent-kopf';
  a.xbox = document.createElement('div');
  a.xbox.className = 'agent-term';
  a.box.append(a.kopf, a.xbox);
  el.appendChild(a.box);
  const durch = typeof cfg !== 'undefined' && +cfg.durchsicht > 0;
  a.term = new Terminal({
    fontFamily: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace",
    fontSize: (typeof cfg !== 'undefined' && cfg.fontSize) || 14, lineHeight: 1.15, cursorBlink: true, allowProposedApi: true,
    scrollback: 20000, theme: durch ? { ...THEMA, background: '#00000000' } : THEMA, allowTransparency: durch, windowsPty: { backend: 'conpty' },
  });
  a.fit = new FitAddon.FitAddon();
  a.term.loadAddon(a.fit);
  a.term.loadAddon(new Unicode11Addon.Unicode11Addon());
  a.term.unicode.activeVersion = '11';
  a.term.open(a.xbox);
  if (agenten.length < AGENT_WEBGL) try { const gl = new WebglAddon.WebglAddon(); gl.onContextLoss(() => gl.dispose()); a.term.loadAddon(gl); } catch {}
  // Die letzte Zeile sitzt immer gleich weit ueber der Leiste: den Rest (Hoehe passt nie genau auf Zeilen)
  // nach oben schieben statt unten frei zu lassen. Unten bleibt eine halbe Zeile, so weit wie Eingabe-Linie -> Modus-Zeile.
  const fitRoh = a.fit.fit.bind(a.fit);
  a.fit.fit = () => {
    // Abstaende als Padding am .xterm-Element – das zieht das Fit-Addon selbst ab
    const x = a.term.element, zelle = a.term._core?._renderService?.dimensions?.css?.cell?.height || 0;
    if (!x || !a.xbox.clientHeight) return;
    const unten = zelle ? Math.max(0, Math.round(zelle / 2) - 6) : 0;
    x.style.paddingTop = '0px';
    x.style.paddingBottom = unten + 'px';
    fitRoh();
    const schirm = x.querySelector('.xterm-screen');
    if (!schirm || !zelle) return;
    const rest = a.xbox.clientHeight - unten - schirm.getBoundingClientRect().height;
    x.style.paddingTop = Math.max(0, Math.floor(rest)) + 'px';
  };
  requestAnimationFrame(() => { try { a.fit.fit(); } catch {} }); // nochmal, sobald die Zeilenhoehe gemessen ist
  a.term.onData((d) => {
    const s = a.sitzung;
    if (!s) return;
    if (s.beendet) { if (d === '\r') starteSitzung({}, a); return; }
    if (d.includes('\r')) { neueEingabe.add(s.kennung); saEingabe.set(s.kennung, Date.now()); }
    window.api.write(s.id, d);
  });
  a.term.onResize(({ cols, rows }) => { const s = a.sitzung; if (s && !s.beendet && s.id) window.api.resize(s.id, cols, rows); });
  a.term.attachCustomKeyEventHandler((e) => terminalTaste(e, a));
  a.xbox.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    if (a.term.hasSelection()) { window.api.clipWrite(a.term.getSelection()); a.term.clearSelection(); }
    // Claude Code faengt Mausklicks selbst ab und fuegt auf Windows beim Rechtsklick selbst ein – sonst kaeme der Text doppelt
    else if (selbstEinfuegen(a)) return;
    else { const t = await window.api.clipRead(); if (t) a.term.paste(t); }
  });
  // wer angeklickt oder fokussiert wird, ist der aktive Agent (Leiste, Modell-Menue, Werkzeug gelten fuer ihn)
  a.term.textarea.addEventListener('focus', () => waehleAgent(a));
  a.box.addEventListener('mousedown', () => waehleAgent(a), true);
  agentGroesse.observe(a.xbox);
  agenten.push(a);
  return a;
}

function waehleAgent(a, fokussieren) {
  if (!a || !agenten.includes(a)) return;
  if (a.ungelesen && typeof agentGesehen === 'function') agentGesehen(a);
  if (aktiv !== a) {
    aktiv = a;
    term = a.term; fit = a.fit; sitzung = a.sitzung; aufgabe = a.aufgabe;
    if (agentZoom && agentZoom !== a) agentZoom = a;
    if (window.glowlineBereit) {
      zeichneAgenten();
      titelZeigen();
      zeichneLeiste();
      zeichneSa();
      if (aufgabe) window.api.gedaechtnisLesen(aufgabe).then((g) => { if (aufgabe === a.aufgabe) zeigeGedaechtnis(g.text, g.archiv); }).catch(() => {});
      else zeigeGedaechtnis('');
    }
  }
  if (fokussieren) a.term.focus();
}
// der Agent hat eine neue Sitzung: globale Zeiger nachziehen, falls er gerade aktiv ist
function agentGeaendert(a) {
  if (a === aktiv) { sitzung = a.sitzung; aufgabe = a.aufgabe; }
  if (window.glowlineBereit) zeichneAgenten();
}
function titelZeigen() {
  if (!sitzung || ansicht !== 'terminal') return;
  $('#titel-text').innerHTML = '';
  const b = document.createElement('b');
  b.textContent = WERKZEUG_NAME[sitzung.tool];
  $('#titel-text').append(...(agenten.length > 1 ? [aktiv.name + '  ·  '] : []), b, '  ·  ' + String(sitzung.cwd || '').replace(/^C:\\Users\\[^\\]+/i, '~'));
  window.api.setTitle(`Glowline · ${agenten.length > 1 ? aktiv.name + ' · ' : ''}${WERKZEUG_NAME[sitzung.tool]} · ${sitzung.cwd || ''}`);
}

// Raster: Spalten so, dass jedes Terminal etwa doppelt so breit wie hoch ist (Terminals sind breit), wenig leere Felder
function agentSpalten(n, b, h) {
  let beste = 1, wert = Infinity;
  for (let s = 1; s <= n; s++) {
    const z = Math.ceil(n / s), leer = s * z - n;
    const w = Math.abs(Math.log((b / s) / (h / z) / 2)) + leer * 0.35;
    if (w < wert) { wert = w; beste = s; }
  }
  return beste;
}
function agentRaster() {
  const n = agenten.length, zoom = n > 1 && agentZoom && agenten.includes(agentZoom);
  const spalten = zoom ? 1 : agentSpalten(n, el.clientWidth || 1200, el.clientHeight || 700);
  el.style.setProperty('--spalten', spalten);
  el.style.setProperty('--zeilen', zoom ? 1 : Math.ceil(n / spalten));
}
new ResizeObserver(() => agentRaster()).observe(el);

function zeichneAgenten() {
  const n = agenten.length;
  if (agentZoom && (!agenten.includes(agentZoom) || n < 2)) agentZoom = null;
  el.classList.toggle('mehrere', n > 1);
  el.classList.toggle('gezoomt', !!agentZoom);
  agentRaster();
  for (const a of agenten) {
    a.box.classList.toggle('aktiv', a === aktiv && n > 1);
    a.box.classList.toggle('weg', !!agentZoom && a !== agentZoom);
    const s = a.sitzung;
    a.kopf.innerHTML = '';
    const name = elem('b', 'agent-name', a.name);
    name.title = 'Double-click to rename';
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); agentUmbenennen(a, name); });
    const was = s ? WERKZEUG_NAME[s.tool] + (s.model && s.tool !== 'shell' ? ' · ' + modellAnzeige(s.model) : '') : 'starting…';
    const ort = s && s.cwd ? ordnerName(s.cwd) : '';
    const knoepfe = elem('span', 'agent-knoepfe');
    const zoom = elem('button', 'agent-zoom', agentZoom === a ? '⊞' : '⤢');
    zoom.title = agentZoom === a ? 'Show all agents' : 'Show only this agent';
    zoom.addEventListener('click', (e) => { e.stopPropagation(); agentZoomen(agentZoom === a ? null : a); });
    const zu = elem('button', 'agent-zu', '✕');
    zu.title = 'Close this agent';
    zu.addEventListener('click', (e) => {
      e.stopPropagation();
      const arbeitet = a.zustand && a.zustand.art !== 'ruhe' && a.sitzung && !a.sitzung.beendet;
      if (!arbeitet || zu.classList.contains('sicher')) { schliesseAgent(a); return; }
      zu.classList.add('sicher');
      zu.textContent = 'Close?';
      zu.title = a.name + ' is still working – click again to stop and close it';
      setTimeout(() => { if (zu.isConnected) { zu.classList.remove('sicher'); zu.textContent = '✕'; zu.title = 'Close this agent'; } }, 3000);
    });
    knoepfe.append(zoom, zu);
    a.kopf.append(elem('i', 'agent-punkt'), name, elem('span', 'agent-was', was), ...(ort ? [elem('span', 'agent-ort', ort)] : []), elem('span', 'agent-status'), knoepfe);
    a.kopf.ondblclick = (e) => { if (!e.target.closest('button, .agent-name, input')) agentZoomen(agentZoom === a ? null : a); };
  }
  // Reiter im Zoom: alle Agents, Klick wechselt
  agentReiter.innerHTML = '';
  if (agentZoom) {
    for (const a of agenten) {
      const r = elem('button', 'agent-tab' + (a === agentZoom ? ' an' : ''));
      r.style.setProperty('--agent', a.farbe);
      a.reiter = r;
      r.append(elem('i', 'agent-punkt'), elem('span', null, a.name));
      r.title = a.sitzung ? WERKZEUG_NAME[a.sitzung.tool] + ' · ' + (a.sitzung.cwd || '') : a.name;
      r.addEventListener('click', () => { agentZoom = a; waehleAgent(a, true); zeichneAgenten(); });
      agentReiter.append(r);
    }
    const alle = elem('button', 'agent-tab alle', '⊞ All');
    alle.title = 'Show all agents side by side';
    alle.addEventListener('click', () => agentZoomen(null));
    agentReiter.append(alle);
  }
  if (window.glowlineBereit && typeof ansicht !== 'undefined') titelZeigen();
  if (typeof agentenGeaendert === 'function') agentenGeaendert(); // Agent-Leiste, Zustand, Bridge-Liste (agentleiste.js)
  const nk = document.querySelector('#agent-neu');
  if (nk) nk.title = n >= AGENT_MAX ? `That’s the maximum of ${AGENT_MAX} agents` : 'New agent (Ctrl+Shift+N)';
}
function agentZoomen(a) {
  agentZoom = a;
  if (a) waehleAgent(a);
  zeichneAgenten();
  requestAnimationFrame(() => { fitAlle(); if (aktiv) aktiv.term.focus(); });
}
function agentUmbenennen(a, nameEl) {
  const ein = document.createElement('input');
  ein.className = 'agent-name-ein';
  ein.value = a.name;
  ein.maxLength = 24;
  ein.spellcheck = false;
  nameEl.replaceWith(ein);
  ein.focus(); ein.select();
  let fertig = false;
  const ende = (ok) => {
    if (fertig) return;
    fertig = true;
    const n = ein.value.trim();
    if (ok && n) a.name = n;
    zeichneAgenten();
    a.term.focus();
  };
  ein.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ende(true); else if (e.key === 'Escape') ende(false); });
  ein.addEventListener('blur', () => ende(true));
}

// neuen Agent starten (eigenes Terminal + Programm); die anderen laufen weiter
async function neuerAgent(o = {}) {
  if (agenten.length >= AGENT_MAX) { hinweis(`That’s the maximum of ${AGENT_MAX} agents – close one first`); return null; }
  const a = neuesTerminal();
  if (o.name) a.name = String(o.name).slice(0, 24);
  waehleAgent(a);
  zeichneAgenten();
  await new Promise((ok) => requestAnimationFrame(ok));
  fitAlle();
  await starteSitzung({ tool: o.tool, model: o.model, cwd: o.cwd, fortsetzen: o.fortsetzen }, a);
  return a;
}
function schliesseAgent(a) {
  if (!agenten.includes(a) || agenten.length < 2) return;
  if (a.sitzung && !a.sitzung.beendet && a.sitzung.id) window.api.kill(a.sitzung.id);
  if (a.aufgabe) window.api.gedaechtnisLoeschen(a.aufgabe);
  const i = agenten.indexOf(a);
  agenten.splice(i, 1);
  agentGroesse.unobserve(a.xbox);
  try { a.term.dispose(); } catch {}
  a.box.remove();
  if (agentZoom === a) agentZoom = null;
  if (aktiv === a) { aktiv = null; waehleAgent(agenten[Math.min(i, agenten.length - 1)]); }
  zeichneAgenten();
  requestAnimationFrame(() => { fitAlle(); if (aktiv && ansicht === 'terminal') aktiv.term.focus(); });
}
window.neuerAgent = neuerAgent;

waehleAgent(neuesTerminal());
new ResizeObserver(() => fitAlle()).observe($('#terms'));

window.api.onData((id, d) => { const a = agentMit(id); if (a) a.term.write(d); });
// fehlendes Werkzeug ist fertig installiert: gleich damit weitermachen
window.api.onWerkzeugInstalliert((id, tool) => {
  const a = agentMit(id);
  if (!a) return;
  hinweis(WERKZEUG_NAME[tool] + ' is installed – starting it');
  starteSitzung({ tool }, a);
});
window.api.onExit((id, code) => {
  const a = agentMit(id);
  if (!a) return;
  a.sitzung.beendet = true;
  a.term.write(`\r\n\x1b[90m[${WERKZEUG_NAME[a.sitzung.tool]} exited${code ? ' (code ' + code + ')' : ''} – press Enter to restart]\x1b[0m\r\n`);
  zeichneAgenten();
});

async function starteSitzung(neu, a = aktiv) {
  const lauf = a.startNr = (a.startNr || 0) + 1; // nur der neueste Start zaehlt (z. B. zweimal Enter im beendeten Terminal)
  const alt = a.sitzung;
  const tool = neu.tool || (alt && alt.tool) || cfg.defaultTool || 'claude';
  const ohneModell = tool === 'shell' || tool === 'glowline' || !!KONTO[tool];
  let model = ohneModell ? null : neu.model || (alt && alt.model) || cfg.defaultModel || (await standardModell());
  // Glowline Code: ohne Wahl entscheidet Cowork (Auto); ein festgelegtes Modell (z. B. Cloud chain) bleibt gespeichert
  if (tool === 'glowline') {
    const gl = neu.model || (alt && alt.tool === 'glowline' ? alt.model : null) || cfg.glModell || null;
    model = gl && (!liste || alleModelle().some((m) => m.id === gl)) ? gl : null;
  }
  const cwd = neu.cwd || (alt && alt.cwd) || cfg.lastDir;
  // ohne Modell: Hinweis zum Modell-Server - ausser das Werkzeug fehlt, dann zeigt das Terminal die Installationshilfe
  const fehltWerkzeug = !model && !ohneModell && (await window.api.tools().catch(() => ({})))[tool] === false;
  if (lauf !== a.startNr || !agenten.includes(a)) return; // inzwischen neu gestartet oder geschlossen
  if (!model && !ohneModell && !fehltWerkzeug) {
    if (alt && !alt.beendet && alt.id) window.api.kill(alt.id);
    a.sitzung = { id: null, kennung: null, tool, model: null, cwd, beendet: true };
    agentGeaendert(a);
    a.term.reset();
    a.term.write(keinModellText());
    if (a === aktiv) zeichneLeiste();
    return;
  }
  if (alt && !alt.beendet && alt.id) window.api.kill(alt.id);
  a.sitzung = null; // waehrend des Starts: Ende der alten Sitzung und Tastendruecke gehen ins Leere
  // Arbeitsgedaechtnis: gleiche Aufgabe, solange der Ordner bleibt (Modell- oder Werkzeugwechsel, Neustart) – neuer Ordner = neue Aufgabe
  if (!a.aufgabe || !alt || cwd !== alt.cwd) {
    if (a.aufgabe) window.api.gedaechtnisLoeschen(a.aufgabe);
    a.aufgabe = crypto.randomUUID().replace(/-/g, '');
    if (a === aktiv) zeigeGedaechtnis('');
  }
  agentGeaendert(a);
  a.term.reset();
  try { a.fit.fit(); } catch {}
  const fortsetzen = neu.fortsetzen || null; // Chat aus dem Verlauf weiterfuehren
  const r = await window.api.spawn({ tool, model, cwd, cols: a.term.cols, rows: a.term.rows, aufgabe: a.aufgabe, fortsetzen });
  if (!agenten.includes(a) || lauf !== a.startNr) { window.api.kill(r.id); return; } // inzwischen geschlossen oder neu gestartet
  a.sitzung = { id: r.id, kennung: r.tab, tool, model, cwd: r.cwd, beendet: false, fortsetzen };
  agentGeaendert(a);
  if (r.fehlt) hinweis('Installing ' + WERKZEUG_NAME[r.fehlt] + ' – it starts by itself when done');
  else if (model) warneKlein(model, tool);
  if (tool !== 'shell') { cfg.defaultTool = tool; if (model) cfg.defaultModel = model; }
  if (tool === 'glowline') cfg.glModell = model || '';
  cfg.lastDir = r.cwd;
  if (a === aktiv) {
    titelZeigen();
    a.term.focus();
    zeichneLeiste();
  }
  zeichneVerlauf();
}
window.starteSitzung = starteSitzung;

// ---------------- Verlauf (Seitenleiste links) ----------------
// Chats aller CLIs aus deren eigenen Speichern (main: verlauf.js, nur lesen). Klick = Chat im Terminal fortsetzen.
const vl = { eintraege: [], laedt: null };
const vlCfg = () => ({ offen: false, filter: 'alle', ort: 'lokal', ...(cfg.verlauf || {}) });
// Nur Chats aus Glowline-Tabs (verlauf.js: app), Local / Cloud / All am Modell; Test-Chats aus Temp-Ordnern nie
const vlOrt = (e, ort) => e.app && !e.test && (ort === 'alle' || (ort === 'lokal' ? e.lokal !== false : e.lokal === false));
const vlOffen = () => !$('#verlauf').classList.contains('versteckt');
function vlSpeichern(patch) { cfg.verlauf = { ...vlCfg(), ...patch }; window.api.setConfig({ verlauf: cfg.verlauf }); }
function ladeVerlauf() {
  if (!vl.laedt) {
    // erst "fertig" setzen, dann zeichnen – sonst bleibt "Loading…" stehen, wenn die Liste leer ist
    vl.laedt = window.api.verlaufListe().then((l) => { vl.eintraege = Array.isArray(l) ? l : []; })
      .catch(() => {}).finally(() => { vl.laedt = null; zeichneVerlauf(); });
  }
  return vl.laedt;
}
const ordnerName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
function vlZeit(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd';
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function vlZeitGruppe(ms) {
  const heute = new Date(); heute.setHours(0, 0, 0, 0);
  const t = heute.getTime(), tag = 86400000;
  if (ms >= t) return 'Today';
  if (ms >= t - tag) return 'Yesterday';
  if (ms >= t - 6 * tag) return 'Previous 7 days';
  if (ms >= t - 29 * tag) return 'Previous 30 days';
  return 'Older';
}
function zeichneVerlauf() {
  if (!vlOffen()) return;
  const c = vlCfg();
  const ort = ['lokal', 'wolke', 'alle'].includes(c.ort) ? c.ort : 'lokal';
  for (const b of document.querySelectorAll('#vl-ort button')) {
    b.classList.toggle('an', b.dataset.ort === ort);
    const n = vl.eintraege.filter((e) => vlOrt(e, b.dataset.ort)).length;
    b.title = n + (n === 1 ? ' chat' : ' chats') + (b.dataset.ort === 'lokal' ? ' with local models' : b.dataset.ort === 'wolke' ? ' with cloud models (Claude, GPT, Gemini …)' : '');
  }
  const sichtbar = vl.eintraege.filter((e) => vlOrt(e, ort));
  // Filter-Chips: "All" + nur die CLIs, von denen es Chats gibt (meiste zuerst)
  const anzahl = {};
  for (const e of sichtbar) anzahl[e.cli] = (anzahl[e.cli] || 0) + 1;
  const filter = anzahl[c.filter] ? c.filter : 'alle';
  const f = $('#vl-filter');
  f.innerHTML = '';
  for (const [id, name, n] of [['alle', 'All', sichtbar.length], ...Object.keys(anzahl).sort((a, b) => anzahl[b] - anzahl[a]).map((k) => [k, WERKZEUG_NAME[k] || k, anzahl[k]])]) {
    const b = elem('button', id === filter ? 'an' : '', name);
    b.dataset.cli = id;
    b.append(elem('i', null, String(n)));
    b.onclick = () => { vlSpeichern({ filter: id }); zeichneVerlauf(); };
    f.append(b);
  }
  const such = $('#vl-suche').value.trim().toLowerCase();
  const l = sichtbar.filter((e) => (filter === 'alle' || e.cli === filter) && (!such || (e.titel + ' ' + e.cwd).toLowerCase().includes(such)));
  const ziel = $('#vl-liste');
  const oben = ziel.scrollTop;
  ziel.innerHTML = '';
  if (!l.length) {
    ziel.append(elem('div', 'vl-leer', such ? 'No chat matches your search.' : vl.laedt ? 'Loading…' : (ort === 'wolke' ? 'No cloud chats yet.' : ort === 'lokal' ? 'No local chats yet.' : 'No history yet.') + ' Chats you start in Glowline show up here.'));
    return;
  }
  // Gruppen nach Datum oder nach CLI; die Liste ist schon nach Zeit sortiert, also stehen die zuletzt benutzten CLIs oben
  const gruppen = new Map();
  for (const e of l) {
    const g = vlZeitGruppe(e.zeit);
    if (!gruppen.has(g)) gruppen.set(g, []);
    gruppen.get(g).push(e);
  }
  for (const [g, es] of gruppen) {
    ziel.append(elem('div', 'vl-gruppe', g));
    for (const e of es) {
      const z = elem('button', 'vl-zeile' + (e.ordnerFehlt ? ' fehlt' : '') + (agenten.some((a) => a.sitzung && a.sitzung.fortsetzen === e.id) ? ' aktuell' : ''));
      z.dataset.id = e.id;
      z.title = e.titel + '\n' + (e.cwd || '') + (e.ordnerFehlt ? '\n(this folder is gone)' : '');
      const info = elem('span');
      info.append(elem('em', null, WERKZEUG_NAME[e.cli] || e.cli));
      info.append(elem('u', null, ordnerName(e.cwd)), elem('s', null, vlZeit(e.zeit)));
      z.append(elem('b', null, e.titel), info);
      z.onclick = () => setzeChatFort(e);
      ziel.append(z);
    }
  }
  ziel.scrollTop = oben;
}
function setzeChatFort(e) {
  if (e.ordnerFehlt) { hinweis('The folder of this chat is gone'); return; }
  if (ansicht !== 'terminal') zeigeTerminal();
  // laeuft der Chat schon in einem Agent: dorthin wechseln
  const da = agenten.find((a) => a.sitzung && a.sitzung.fortsetzen === e.id && !a.sitzung.beendet);
  if (da) { if (agentZoom) agentZoom = da; waehleAgent(da, true); zeichneAgenten(); return; }
  const beschaeftigt = aktiv && aktiv.zustand && aktiv.zustand.art !== 'ruhe' && aktiv.sitzung && !aktiv.sitzung.beendet;
  if (beschaeftigt && agenten.length < AGENT_MAX) { neuerAgent({ tool: e.cli, cwd: e.cwd, fortsetzen: e.id }); return; }
  starteSitzung({ tool: e.cli, cwd: e.cwd, fortsetzen: e.id });
}
function verlaufZeigen(an) {
  $('#verlauf').classList.toggle('versteckt', !an);
  $('#verlauf-knopf').classList.toggle('an', an);
  if (an) { zeichneVerlauf(); ladeVerlauf(); }
  if (typeof zeichneAgentZustand === 'function') zeichneAgentZustand(); // Punkt am Knopf nur bei geschlossener Leiste
}
function verlaufUmschalten() { const an = !vlOffen(); vlSpeichern({ offen: an }); verlaufZeigen(an); if (!an) fokus(); }
$('#verlauf-knopf').addEventListener('click', verlaufUmschalten);
for (const b of document.querySelectorAll('#vl-ort button')) b.addEventListener('click', () => { vlSpeichern({ ort: b.dataset.ort, filter: 'alle' }); zeichneVerlauf(); });
$('#vl-suche').addEventListener('input', zeichneVerlauf);
$('#vl-suche').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); if (e.target.value) { e.target.value = ''; zeichneVerlauf(); } else fokus(); }
  else if (e.key === 'Enter') { const z = $('#vl-liste .vl-zeile'); if (z) z.click(); }
});
// Strg+Shift+H blendet den Verlauf ein/aus (auch aus dem Terminal heraus)
// Settings → System: 10× Tab hintereinander (hoechstens 1,5 s Pause) zeigt die versteckten Startwerte
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || !einstOffen() || bibTab !== 'system' || geheimOffen) return;
  const jetzt = Date.now();
  tabZaehler = jetzt - tabZeit < 1500 ? tabZaehler + 1 : 1;
  tabZeit = jetzt;
  if (tabZaehler < 10) return;
  e.preventDefault();
  tabZaehler = 0;
  geheimOffen = true;
  zeichneEinstellungen();
  const g = document.querySelector('#einst .einst-start');
  if (g) g.scrollIntoView({ behavior: 'smooth', block: 'center' });
  hinweis('Starting balance unlocked', 3000);
}, true);
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') { e.preventDefault(); verlaufUmschalten(); }
  // Strg+Shift+N: neuer Agent · Strg+1–9: zu Agent 1–9 wechseln. Nicht Strg+Alt: das ist AltGr – damit tippt man
  // auf deutscher Tastatur { [ ] } und @. Nur abfangen, wenn es den Agent gibt, sonst geht die Taste normal weiter.
  else if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); oeffneAgentMenue(); }
  else if (agentTaste(e)) {
    const a = agenten[+e.key - 1];
    e.preventDefault();
    if (agentZoom) agentZoom = a;
    waehleAgent(a, true);
    zeichneAgenten();
  }
}, true);
// neue Chats tauchen auf: beim Zurueckkommen ins Fenster und alle 20 s, solange die Leiste offen ist
window.addEventListener('focus', () => { if (vlOffen()) ladeVerlauf(); });
setInterval(() => { if (vlOffen() && !document.hidden) ladeVerlauf(); }, 20000);

// Erklaerung, warum kein Modell da ist: nichts installiert, nicht gestartet oder noch keine Modelle
function keinModellText() {
  const o = (liste && liste.ollama) || {}, l = (liste && liste.lmstudio) || {};
  const grau = (t) => '\x1b[90m' + t + '\x1b[0m\r\n', gelb = (t) => '\x1b[33m' + t + '\x1b[0m\r\n';
  if (o.online || l.online) {
    return gelb('No models yet.') + grau(`${o.online ? 'Ollama' : 'LM Studio'} is running but has no models. Click the model button (bottom right) →`)
      + grau('“All models & downloads” → Download to get one (or Express setup for a ready-made set), then press Enter here.');
  }
  if (o.installiert || l.installiert) {
    const name = o.installiert ? 'Ollama' : 'LM Studio';
    return gelb(`${name} is installed but not running.`)
      + grau(name === 'LM Studio'
        ? 'Click the model button (bottom right) → “All models & downloads” → “Start LM Studio server”, then press Enter here.'
        : 'Start Ollama, then press Enter here.');
  }
  return gelb('Glowline needs a local model server, and none is installed.')
    + grau('Easiest: Models (bottom right) → “All models & downloads” → Express setup installs everything for you.')
    + grau('Or install one of these yourself (both are free), start it, then press Enter here:')
    + grau('  • Ollama     https://ollama.com/download')
    + grau('  • LM Studio  https://lmstudio.ai')
    + grau('PowerShell works without one: pick it in the tool menu (bottom right).');
}

// Erstes geladenes Modell, sonst das erste verfuegbare
async function standardModell() {
  liste = await window.api.models().catch(() => liste);
  if (!liste) return null;
  const alle = [...liste.ollama.models, ...liste.lmstudio.models];
  const m = alle.find((x) => x.loaded) || alle[0];
  return m ? m.id : null;
}

// Kurze Meldung: unten rechts ueber der Leiste (buendig mit ihrem Rand), gleitet rein und blendet aus –
// nicht mehr mitten ueber dem Terminal. Liegt ein Update-/Sprach-Fenster dort, sitzt sie darueber.
function hinweis(text, ms) {
  const h = $('#hinweis');
  h.textContent = text;
  h.classList.remove('versteckt');
  const pop = [...document.querySelectorAll('#update-pop, #hoeren-pop')].find((p) => !p.classList.contains('versteckt') && p.offsetHeight);
  h.style.bottom = pop ? Math.round(h.offsetParent ? h.offsetParent.getBoundingClientRect().bottom - pop.getBoundingClientRect().top + 8 : 16) + 'px' : '';
  requestAnimationFrame(() => h.classList.add('zeigt'));
  clearTimeout(hinweis.t);
  hinweis.t = setTimeout(() => h.classList.remove('zeigt'), ms || 2600);
}

// ---------------- Tastatur ----------------
const agentTaste = (e) => e.type === 'keydown' && e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && /^[1-9]$/.test(e.key)
  && !e.getModifierState('AltGraph') && agenten.length > 1 && !!agenten[+e.key - 1] && ansicht === 'terminal';
function terminalTaste(e, a) {
  if (e.type !== 'keydown') return true;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
    cfg.fontSize = e.key === '0' ? 14 : Math.min(28, Math.max(9, (cfg.fontSize || 14) + (e.key === '-' ? -1 : 1)));
    for (const x of agenten) x.term.options.fontSize = cfg.fontSize;
    fitAlle();
    window.api.setConfig({ fontSize: cfg.fontSize });
    return false;
  }
  // Kopieren: Strg+C mit Markierung oder Strg+Shift+C
  if (e.ctrlKey && k === 'c' && (e.shiftKey || a.term.hasSelection())) {
    if (a.term.hasSelection()) { window.api.clipWrite(a.term.getSelection()); a.term.clearSelection(); }
    e.preventDefault();
    return false;
  }
  // Einfuegen: Text direkt, sonst (z. B. Bild) Strg+V an das Programm weitergeben
  if (e.ctrlKey && k === 'v') {
    e.preventDefault();
    window.api.clipRead().then((t) => { if (t) a.term.paste(t); else if (a.sitzung && a.sitzung.id) window.api.write(a.sitzung.id, '\x16'); });
    return false;
  }
  if (e.ctrlKey && e.shiftKey && (k === 'h' || k === 'n')) return false; // Verlauf / neuer Agent (siehe document-keydown)
  if (agentTaste(e)) return false; // Agent wechseln (siehe document-keydown)
  // Shift+Enter = neue Zeile in Claude Code / Codex
  if (e.shiftKey && e.key === 'Enter') { if (a.sitzung && !a.sitzung.beendet) window.api.write(a.sitzung.id, '\x1b\r'); e.preventDefault(); return false; }
  return true;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#link').classList.contains('versteckt')) { schliesseLink(); e.preventDefault(); }
  else if (!$('#einrichtung').classList.contains('versteckt')) { if (ein.seite === 'lauf') $('#ein-fertig').click(); else schliesseEinrichtung(); e.preventDefault(); }
  else if (document.querySelector('.menue:not(.versteckt)')) { schliesseMenues(); e.preventDefault(); }
  else if (!$('#bib').classList.contains('versteckt')) { schliesseBib(); e.preventDefault(); }
});

// ---------------- Menues ----------------
// Popover am Feld "Context" in der Leiste: Context (LM Studio) · Autocompact · Effort (je CLI) · ⚡ Ultra Code (Claude Code)
const KP_STUFEN = [32768, 65536, 98304, 131072, 196608, 262144];
const AC_STUFEN = ['50', '60', '70', '80', 'max'];
const EFF_STUFEN = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['minimal', 'low', 'medium', 'high', 'xhigh'] };
const EFF_NAMEN = { minimal: 'Min', low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };
const EFF_STANDARD = { claude: 'high', codex: 'medium' };
const BLITZ = '<svg class="blitz" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2z" fill="currentColor"/></svg>';
const kpWert = () => (KP_STUFEN.includes(+cfg.lmKontext) ? +cfg.lmKontext : 131072);
const acWert = () => (AC_STUFEN.includes(String(cfg.autocompact)) ? String(cfg.autocompact) : 'max');
// Effort gilt fuer das CLI im offenen Tab; ohne Tab fuer Claude Code (neue Sitzungen)
const kpTool = () => (sitzung && !sitzung.beendet ? sitzung.tool : 'claude');
const effWert = (tool) => { const w = (cfg.effort || {})[tool]; return EFF_STUFEN[tool].includes(w) ? w : EFF_STANDARD[tool]; };

// Stufenregler: Punkte auf der Spur, Beschriftung genau darunter, Knopf "ploppt" beim Einrasten
function stufenZeichne(regler, stufenBox, namen, i, klick) {
  const box = regler.parentElement, n = namen.length;
  if (box.querySelectorAll('i').length !== n) box.replaceChildren(regler, ...namen.map(() => document.createElement('i')));
  [...box.querySelectorAll('i')].forEach((d, j) => { d.style.left = `calc(var(--kh) + (100% - 2 * var(--kh)) * ${j / (n - 1)})`; d.className = j < i ? 'an' : j === i ? 'hier' : ''; });
  if (+regler.value !== i) regler.value = String(i);
  stufenBox.replaceChildren(...namen.map((t, j) => {
    const s = elem('span', j === i ? 'an' : null, t);
    s.style.left = `calc(var(--kh) + (100% - 2 * var(--kh)) * ${j / (n - 1)})`;
    s.addEventListener('click', () => klick(j));
    return s;
  }));
  window.bedienAuffrischen && window.bedienAuffrischen();
}
function ploppen(regler) { regler.classList.remove('pop'); void regler.offsetWidth; regler.classList.add('pop'); }

function kpZeichne(wert) {
  stufenZeichne($('#kp-regler'), $('#kp-stufen'), KP_STUFEN.map(kurz), KP_STUFEN.indexOf(wert), (j) => { ploppen($('#kp-regler')); kpSetzen(KP_STUFEN[j]); });
  $('#kp-w-ctx').textContent = kurz(wert);
  acZeichne();
}
function acZeichne(w = acWert()) {
  stufenZeichne($('#kp-ac'), $('#kp-ac-stufen'), ['50%', '60%', '70%', '80%', 'Max'], AC_STUFEN.indexOf(w), (j) => { ploppen($('#kp-ac')); acSetzen(AC_STUFEN[j]); });
  // Claude Code fasst spaetestens bei Kontext − 33k zusammen (Platz fuer Antwort + Puffer) – das zeigen, nicht mehr versprechen
  const cl = kpTool() === 'claude', c = cl ? Math.floor(kpWert() / 1024) * 1000 : kpWert(), spaet = cl ? c - 33000 : c;
  $('#kp-w-ac').textContent = w === 'max' ? `Max · at ${kurz(spaet)}` : `${w} % · at ${kurz(Math.min(spaet, Math.round(c * +w / 100)))}`;
}
function effZeichne() {
  const tool = kpTool(), stufen = EFF_STUFEN[tool];
  $('#kp-r-eff').classList.toggle('versteckt', !stufen);
  $('#kp-ultra').classList.toggle('versteckt', tool !== 'claude');
  $('#kp-r-ac').classList.toggle('versteckt', !['claude', 'codex'].includes(tool));
  if (!stufen) return;
  const w = effWert(tool), ultra = tool === 'claude' && !!cfg.ultracode;
  $('#kp-eff-name').textContent = 'Effort' + (tool === 'codex' ? ' · Codex' : '');
  stufenZeichne($('#kp-eff'), $('#kp-eff-stufen'), stufen.map((x) => EFF_NAMEN[x]), ultra ? stufen.length - 1 : stufen.indexOf(w), (j) => { ploppen($('#kp-eff')); effSetzen(stufen[j]); });
  $('#kp-eff-regler').classList.toggle('amb', ultra);
  if (ultra) $('#kp-w-eff').innerHTML = BLITZ + 'Ultra'; else $('#kp-w-eff').textContent = EFF_NAMEN[w];
  $('#kp-w-eff').classList.toggle('amb', ultra);
  $('#kp-ultra').classList.toggle('an', ultra);
  $('#kontext-pop').classList.toggle('ultra', ultra);
  $('#kp-mini').innerHTML = ultra ? BLITZ : '';
}
function kpInfo() {
  const tool = kpTool(), offen = sitzung && !sitzung.beendet;
  $('#kp-info').textContent = !offen ? 'Applies to new sessions'
    : tool === 'claude' ? 'Effort switches in this tab when it’s idle · Context and Autocompact apply to new sessions'
      : 'Applies to new sessions';
}
// Menue genau ueber seinem Knopf in der Leiste (mittig, am Fensterrand gehalten)
function menueUeber(menue, chip) {
  const r = chip.getBoundingClientRect();
  if (!r.width || r.top <= 0) { menue.style.left = ''; menue.style.right = ''; menue.style.bottom = ''; return; }
  const b = menue.offsetWidth;
  menue.style.right = 'auto';
  const rand = 16; // wie der Innenrand der Leiste: Menue schliesst buendig mit dem aeussersten Knopf ab
  menue.style.left = Math.round(Math.max(rand, Math.min(r.left + r.width / 2 - b / 2, window.innerWidth - b - rand))) + 'px';
  menue.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px';
  menue.style.transformOrigin = 'bottom center';
}
function kontextRegler() {
  const pop = $('#kontext-pop');
  if (!pop.classList.contains('versteckt')) { schliesseMenues(); return; }
  schliesseMenues();
  const r = $('#f-kontext').getBoundingClientRect();
  const da = r.width > 0 && r.top > 0; // Feld ausgeblendet (enge Leiste): ueber der Leiste links
  pop.style.left = (da ? Math.max(12, Math.min(r.left - 12, window.innerWidth - 332)) : 16) + 'px';
  pop.style.bottom = (da ? Math.round(window.innerHeight - r.top + 10) : 104) + 'px';
  pop.classList.remove('versteckt');
  kpZeichne(kpWert());
  effZeichne();
  kpInfo();
  const lm = (status.loaded || []).length || (liste && liste.lmstudio && (liste.lmstudio.models || []).some((m) => m.loaded));
  $('#kp-stand').textContent = cfg.backends && cfg.backends.lmstudio === null ? 'LM Studio is not set up' : lm ? '' : 'Applies when a model loads';
  $('#kp-stand').className = 'kp-stand';
}
let kpNr = 0;
async function kpSetzen(wert) {
  if (!KP_STUFEN.includes(wert)) return;
  const nr = ++kpNr;
  cfg.lmKontext = String(wert);
  kpZeichne(wert);
  const st = $('#kp-stand');
  st.textContent = 'Reloading with ' + kurz(wert) + ' …'; st.className = 'kp-stand laedt';
  const r = await window.api.lmKontext(wert).catch(() => null);
  if (nr !== kpNr) return; // inzwischen schon wieder verstellt
  if (!r || !r.ok) { st.textContent = 'Could not change it'; st.className = 'kp-stand fehler'; return; }
  const m = r.modelle || [];
  const kurzName = (x) => x.model.replace(/^.*\//, '');
  if (!m.length) { st.textContent = 'No model loaded – applies when one loads'; st.className = 'kp-stand'; }
  else {
    const passt = m.filter((x) => x.ctx === Math.min(wert, x.max || wert));
    const klein = m.filter((x) => x.ctx && x.ctx < Math.min(wert, x.max || wert));
    const weg = m.filter((x) => !x.ctx);
    st.textContent = [passt.length ? kurzName(passt[0]) + (passt.length > 1 ? ' +' + (passt.length - 1) : '') + ' now has ' + kurz(passt[0].ctx) : '',
      ...klein.map((x) => kurzName(x) + ': ' + kurz(wert) + ' did not fit – loaded with ' + kurz(x.ctx)),
      ...weg.map((x) => kurzName(x) + ' could not be loaded')].filter(Boolean).join(' · ');
    st.className = 'kp-stand' + (weg.length ? ' fehler' : klein.length ? ' warn' : ' ok');
  }
  liste = await window.api.models().catch(() => liste);
}
function acSetzen(w) {
  if (!AC_STUFEN.includes(w)) return;
  cfg.autocompact = w;
  window.api.setConfig({ autocompact: w });
  acZeichne(w);
}
// Effort live: im offenen, ruhigen Claude-Code-Tab per /effort (main wartet, bis niemand tippt)
function effLive(text) {
  if (sitzung && !sitzung.beendet && sitzung.tool === 'claude' && sitzung.kennung) window.api.tabBefehl(sitzung.kennung, text);
}
function effSetzen(w) {
  const tool = kpTool();
  if (!EFF_STUFEN[tool] || !EFF_STUFEN[tool].includes(w)) return;
  const warUltra = tool === 'claude' && cfg.ultracode;
  cfg.effort = { ...(cfg.effort || {}), [tool]: w };
  const patch = { effort: cfg.effort };
  if (warUltra) { cfg.ultracode = false; patch.ultracode = false; }
  window.api.setConfig(patch);
  effZeichne();
  if (warUltra) effLive('/effort ultracode off');
  effLive('/effort ' + w);
}
function ultraSetzen(an) {
  cfg.ultracode = !!an;
  window.api.setConfig({ ultracode: cfg.ultracode });
  if (an) ultraPixel();
  effZeichne();
  ploppen($('#kp-eff'));
  effLive('/effort ultracode ' + (an ? 'on' : 'off'));
}
// Pixel-Welle: aus der Mitte des Knopfs waechst ein Kreis aus kleinen weissen Quadraten, dann laufen drei Ringe
// nacheinander nach aussen und verblassen (wie bei Claude Code). Laeuft einmal.
function ultraPixel(festP) { // festP (0–1): nur dieses eine Bild zeichnen (Test)
  const knopf = $('#kp-ultra'), box = $('#kp-ultra .kp-pixel');
  if (festP == null && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = knopf.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const w = Math.round(r.width) || 288, h = Math.round(r.height) || 32;
  const c = document.createElement('canvas');
  c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px';
  box.replaceChildren(c);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const ox = w / 2, oy = h / 2, Z = 4; // Zelle 4 px (3 px Quadrat + 1 px Fuge)
  const weit = Math.hypot(w / 2, h / 2) + 10, dauer = 1300, t0 = performance.now();
  const RINGE = [0, 0.16, 0.32]; // Start der Ringe (Anteil der Zeit)
  const LAUF = 0.62; // so lange braucht ein Ring bis zum Rand
  cancelAnimationFrame(ultraPixel.f);
  const bild = (t) => {
    const p = festP != null ? festP : Math.min(1, (t - t0) / dauer);
    g.clearRect(0, 0, w, h);
    // Radius und Staerke jedes Rings: langsam aus der Mitte (der Kreis ist zu sehen), dann schneller
    const ringe = RINGE.map((s, k) => {
      const q = Math.max(0, Math.min(1, (p - s) / LAUF));
      return { an: p >= s && q < 1, rad: Math.pow(q, 1.7) * weit, kante: 7, schweif: 16 + q * 26, kraft: (1 - k * 0.22) * (1 - Math.pow(q, 2.5)) };
    }).filter((x) => x.an);
    for (let y = (oy % Z) - Z; y < h; y += Z) {
      for (let x = (ox % Z) - Z; x < w; x += Z) {
        const d = Math.hypot(x + Z / 2 - ox, y + Z / 2 - oy);
        let a = 0;
        for (const ri of ringe) {
          const hinter = ri.rad - d;
          if (hinter < 0) continue;
          const v = hinter < ri.kante ? 1 : Math.max(0, 0.5 * (1 - (hinter - ri.kante) / ri.schweif));
          a = Math.max(a, v * ri.kraft);
        }
        if (a <= 0.03) continue;
        g.fillStyle = `rgba(255, 255, 255, ${(a * 0.8).toFixed(3)})`;
        g.fillRect(x + 1, y + 1, Z - 1, Z - 1);
      }
    }
    if (festP != null) return;
    if (p < 1) ultraPixel.f = requestAnimationFrame(bild); else box.replaceChildren();
  };
  ultraPixel.f = requestAnimationFrame(bild);
}
$('#f-kontext').addEventListener('click', kontextRegler);
$('#kp-regler').addEventListener('input', () => { const w = KP_STUFEN[+$('#kp-regler').value]; $('#kp-w-ctx').textContent = kurz(w); });
$('#kp-regler').addEventListener('change', () => { ploppen($('#kp-regler')); kpSetzen(KP_STUFEN[+$('#kp-regler').value]); });
$('#kp-ac').addEventListener('input', () => { const w = AC_STUFEN[+$('#kp-ac').value]; $('#kp-w-ac').textContent = w === 'max' ? 'Max' : w + ' %'; });
$('#kp-ac').addEventListener('change', () => { ploppen($('#kp-ac')); acSetzen(AC_STUFEN[+$('#kp-ac').value]); });
$('#kp-eff').addEventListener('input', () => { const st = EFF_STUFEN[kpTool()]; if (st) $('#kp-w-eff').textContent = EFF_NAMEN[st[+$('#kp-eff').value]]; });
$('#kp-eff').addEventListener('change', () => { const st = EFF_STUFEN[kpTool()]; if (st) { ploppen($('#kp-eff')); effSetzen(st[+$('#kp-eff').value]); } });
$('#kp-ultra').addEventListener('click', () => ultraSetzen(!cfg.ultracode));

function schliesseMenues() {
  for (const m of document.querySelectorAll('.menue')) m.classList.add('versteckt');
  $('#agent-neu').classList.remove('an');
  for (const c of document.querySelectorAll('.chip')) c.classList.remove('offen');
  fokus();
}
function fokus() { if (ansicht === 'chat') $('#chat-text').focus(); else if (ansicht === 'terminal') term.focus(); }
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.menue') && !e.target.closest('.chip') && !e.target.closest('#f-gespart') && !e.target.closest('#f-kontext') && !e.target.closest('#agent-neu')) {
    if (document.querySelector('.menue:not(.versteckt)')) schliesseMenues();
  }
});

// Werkzeug-Menue anpassen: Reihenfolge und welche Eintraege man sieht (cfg.menue)
const MENUE_TEILE = {
  glowline: '#tools > [data-tool="glowline"]', claude: '#tools > [data-tool="claude"]', codex: '#tools > [data-tool="codex"]', opencode: '#tools > [data-tool="opencode"]',
  antigravity: '#tools > [data-tool="antigravity"]', mehr: '#tools > [data-klapp="agenten"], #tools > [data-g="agenten"]',
  cowork: '#tools > [data-modus]', studio: '#tools > [data-studio]',
};
const MENUE_NAME = { glowline: 'Glowline Code', claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity', mehr: 'More agents', cowork: 'Cowork', studio: 'Studio' };
function menueReihenfolge() {
  const r = ((cfg.menue && cfg.menue.reihenfolge) || []).filter((id, i, a) => MENUE_TEILE[id] && a.indexOf(id) === i);
  for (const id of Object.keys(MENUE_TEILE)) if (!r.includes(id)) { if (id === 'glowline') r.unshift(id); else r.push(id); }
  return r;
}
function ordneMenue() {
  const tools = $('#tools'), anker = $('#tools .tools-fuss');
  const aus = new Set((cfg.menue && cfg.menue.aus) || []);
  for (const id of menueReihenfolge()) {
    for (const e of [...document.querySelectorAll(MENUE_TEILE[id])]) { tools.insertBefore(e, anker); e.classList.toggle('aus', aus.has(id)); }
  }
}
function setzeMenue(neu) {
  cfg.menue = { reihenfolge: menueReihenfolge(), aus: (cfg.menue && cfg.menue.aus) || [], ...neu };
  window.api.setConfig({ menue: cfg.menue });
  ordneMenue();
  if (einstOffen()) zeichneEinstellungen();
}
// Was beim Start aufgeht (cfg.startMit) – '' = das zuletzt benutzte Werkzeug
const START_WAHL = [['', 'Last used'], ['claude', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'], ['antigravity', 'Antigravity'], ['cowork', 'Cowork'], ['studio', 'Studio']];
function startAnsicht() {
  const s = cfg.startMit || '';
  if (s === 'cowork') return zeigeWorkspace('auto');
  if (s === 'studio') return zeigeStudio();
  if (s === 'artex' && ARTEX_FREI) return zeigeArtex();
  if (ansicht !== 'terminal') zeigeTerminal();
  return starteSitzung(WERKZEUG_NAME[s] ? { tool: s } : {});
}
// ---------------- Einstellungen (Zahnrad unten rechts, vor Werkzeug und Modell) ----------------
// Alles an einem Ort: Start, Ordner, Gedaechtnis, Glowline-Gehirn, Spracheingabe, Updates, Werkzeug-Liste
let gehirnStand = null; // { aktiv, notizen, obsidian: { installiert, laeuft, prozent, fehler } }
// langer Pfad: Anfang weg, die letzten Ordner bleiben lesbar (~\…\Projekte\Glowline)
function kurzPfad(p, max = 40) {
  const t = String(p || '').replace(/^C:\\Users\\[^\\]+/i, '~').split('\\');
  let aus = t.pop() || '';
  while (t.length > 1 && aus.length + t[t.length - 1].length + 1 <= max) aus = t.pop() + '\\' + aus;
  return (t.length > 1 ? t[0] + '\\…\\' : t.length ? t[0] + '\\' : '') + aus;
}
let notizStand = null; // Release Notes der installierten Version (Settings → System)
let geheimOffen = false, tabZaehler = 0, tabZeit = 0; // 10× Tab auf Settings → System: Startwerte zeigen
// Einstellungs-Seiten im grossen Fenster (Seitenleiste: General, Agents & tools, Glowline Brain)
const EINST_SEITEN = { allgemein: 'General', agenten: 'Agents & tools', clis: 'CLIs', system: 'System' };
const EINST_INFO = {
  allgemein: 'How Glowline starts, how its window looks and closes, the bubble and voice input.',
  system: 'How bright Glowline is, which version you have, what changed in it and where to update.',
  agenten: 'Where the agents work, what they remember, the Glowline Brain and what the tool menu shows.',
  clis: 'How each coding tool looks in its Glowline tab. Themes only apply inside Glowline – your own settings in the tools stay as they are.',
};
function zeichneEinstellungen() {
  const teil = EINST_SEITEN[bibTab] ? bibTab : 'allgemein';
  const box = $('#einst-inhalt');
  const oben = box.dataset.teil === teil ? box.scrollTop : 0;
  box.dataset.teil = teil;
  box.innerHTML = '';
  box.appendChild(elem('p', 'cowork-info', EINST_INFO[teil]));
  // Jede Gruppe ist eine Karte, darin Zeilen: links Name + kurze Erklaerung, rechts der Regler
  let karte = null;
  const gruppe = (t) => { box.appendChild(elem('div', 'm-gruppe', t)); karte = box.appendChild(elem('div', 'einst-karte')); return karte; };
  const zeile = (titel, unter, ...rechts) => {
    const z = elem('div', 'einst-zeile');
    const l = elem('div', 'einst-text');
    l.append(elem('b', null, titel));
    if (unter) { const u = elem('small', null, unter); u.title = unter; l.append(u); }
    z.append(l, ...rechts.filter(Boolean));
    karte.appendChild(z);
    return z;
  };
  const auswahl = (schluessel, optionen, jetzt, info, nachher) => {
    const w = elem('select');
    for (const [id, name] of optionen) { const o = elem('option', null, name); o.value = id; w.appendChild(o); }
    w.value = jetzt;
    w.addEventListener('change', () => {
      cfg[schluessel] = w.value; window.api.setConfig({ [schluessel]: w.value }); hinweis(info(optionen.find((x) => x[0] === w.value)[1]));
      if (nachher) nachher(w.value);
    });
    return w;
  };
  const knopf = (text, titel, f) => { const k = elem('button', 'anp-knopf', text); if (titel) k.title = titel; k.addEventListener('click', f); return k; };

  if (teil === 'allgemein') {
    gruppe('Start');
    zeile('Open at start', 'What Glowline shows when it starts', auswahl('startMit', START_WAHL, cfg.startMit || '', (n) => 'On start: ' + n));
    zeile('Window size', 'Window size at start · F11 switches full screen', auswahl('startFenster', [['vollbild', 'Full screen'], ['gross', 'Maximized'], ['normal', 'Window'], ['minimiert', 'Minimized']],
      ['vollbild', 'gross', 'normal', 'minimiert'].includes(cfg.startFenster) ? cfg.startFenster : cfg.startVollbild === false ? 'gross' : 'vollbild',
      (n) => 'Glowline starts: ' + n + ' (F11 switches full screen)'));
    zeile('Close button (X)', 'What happens when you close the window', auswahl('beimSchliessen', [['beenden', 'Quit'], ['minimieren', 'Minimize'], ['tray', 'Keep running in tray']], cfg.beimSchliessen || 'beenden',
      (n) => 'Close button: ' + n));
    // Aussehen des Fensters: eigene Gruppe (vorher alles unter "Start")
    gruppe('Window');
    zeile('Window buttons', 'Colored dots top left or top right, or the normal Windows buttons. Switching to or from the Windows buttons needs a restart of Glowline',
      auswahl('ampelSeite', [['links', 'Dots top left'], ['rechts', 'Dots top right'], ['windows', 'Windows buttons']], ['rechts', 'windows'].includes(cfg.ampelSeite) ? cfg.ampelSeite : 'links',
        (n) => 'Window buttons: ' + n.toLowerCase() + ((n === 'Windows buttons') !== document.body.classList.contains('win-knoepfe') && (n === 'Windows buttons' || document.body.classList.contains('win-knoepfe')) ? ' – restart Glowline to switch' : ''),
        (v) => { ampelSeite(v); zeichneEinstellungen(); })).classList.add('einst-ampelseite');
    if (cfg.ampelSeite !== 'windows') {
      zeile('Button order', 'Order of the dots from left to right – use the arrows or drag them. Minimize and maximize can be hidden, close always stays', ampelEditor()).classList.add('einst-ampelreihe');
    }
    zeile('Full-screen button', 'Keep the mouse on the green button and a blue fourth button pops out for full screen. Off: green only maximizes, F11 still switches full screen',
      auswahl('vollbildPunkt', [['an', 'On'], ['aus', 'Off']], cfg.vollbildPunkt === 'aus' ? 'aus' : 'an',
        (n) => n === 'On' ? 'Keep the mouse on green to get the full-screen button' : 'No full-screen button – F11 still works', (v) => vierterPunktAn(v !== 'aus'))).classList.add('einst-vollbildpunkt');
    zeile('Window transparency', 'Let the desktop shine through. Clear keeps it sharp (needs one restart after turning it on), Blurred is the frosted look of Windows',
      durchsichtRegler()).classList.add('einst-durchsicht');

    gruppe('Bubble');
    zeile('Bubble outside Glowline', 'When you’re in another app, a small drop at the top of the screen shows what the agent is doing – and asks you when it needs your OK',
      auswahl('blase', [['immer', 'Always'], ['fragen', 'Questions and done'], ['nurfragen', 'Only questions'], ['aus', 'Off']], cfg.blase || 'immer', (n) => 'Bubble: ' + n));
    zeile('Bubble design', 'Island grows out of the top edge of the screen · Drop falls down from the top and floats', blaseStile());


    gruppe('Voice');
    hoerenMenueZeile(zeile);

  }

  if (teil === 'system') {
    gruppe('Display');
    zeile('Design', 'Modern: rounder, calmer, one set of sizes for everything · Classic: the original Glowline look',
      auswahl('design', [['modern', 'Modern'], ['classic', 'Classic']], cfg.design === 'classic' ? 'classic' : 'modern', (n) => 'Design: ' + n,
        (v) => { designAnwenden(v); zeichneEinstellungen(); })).classList.add('einst-design');
    zeile('Brightness', 'Makes the whole Glowline window brighter or darker – only Glowline, your screen stays as it is', helligkeitRegler()).classList.add('einst-helligkeit');

    gruppe('Version & updates');
    zeile('Updates', 'Automatic: downloads in the background – Glowline always asks before it restarts',
      auswahl('updates', [['auto', 'Automatic'], ['fragen', 'Just tell me'], ['aus', 'Off']], cfg.updates || 'auto',
        (n) => 'Updates: ' + n + (n === 'Automatic' ? ' – downloads in the background, asks before installing' : '')));
    const v = updStand ? updStand.version : '…';
    const neuText = updStand && updStand.neu ? (updStand.bereit ? `${updStand.neu} is downloaded and ready` : `${updStand.neu} is available`) : 'You have the newest version';
    const updK = knopf('Check now', 'Look for a new Glowline version on GitHub', async () => {
      updK.disabled = true; updK.textContent = 'Checking…';
      const st = await window.api.updatePruefen();
      updK.disabled = false; updK.textContent = 'Check now';
      zeigeUpdate(st);
      hinweis(st.fehler ? st.fehler : st.neu ? 'Glowline ' + st.neu + ' is available' : 'You have the newest version (' + st.version + ')');
      if (einstOffen()) zeichneEinstellungen();
    });
    const installK = updStand && updStand.neu ? knopf(updStand.bereit ? 'Restart & update' : 'Update', null, () => $('#update-chip').click()) : null;
    zeile('Glowline ' + v, neuText, installK, updK);

    // Was hat sich in dieser Version geaendert (Release Notes der installierten Version)
    gruppe('What’s new in ' + v).classList.add('einst-neu');
    const neuBox = elem('div', 'einst-notizen');
    karte.appendChild(neuBox);
    if (!notizStand) {
      neuBox.appendChild(elem('small', null, 'Loading the release notes…'));
      window.api.updateNotizen().then((n) => { notizStand = n; if (einstOffen() && bibTab === 'system') zeichneEinstellungen(); }).catch(() => {});
    } else if (!notizStand.punkte.length) neuBox.appendChild(elem('small', null, notizStand.fehler || 'No release notes for this version'));
    else {
      let ul = null;
      for (const p of notizStand.punkte) {
        if (/^\s+– /.test(p)) { if (!ul) ul = neuBox.appendChild(elem('ul')); ul.appendChild(elem('li', null, p.replace(/^\s+– /, ''))); }
        else { neuBox.appendChild(elem('b', null, p)); ul = null; }
      }
    }
    const ganz = knopf('All release notes', 'Open the release notes of this version on GitHub', () => window.api.updateSeite());
    neuBox.appendChild(ganz);

    // Versteckt: 10× Tab auf dieser Seite – Startwerte fuer Tokens, "Saved" und Anfragen (zaehlen ueberall zu den Gesamtzahlen dazu).
    // Tokens reicht: Saved und Requests rechnen sich aus dem eigenen Verbrauch aus, bis man selbst eine Zahl eintraegt.
    // Aus den Startwerten entsteht ausserdem eine Vorgeschichte (Heatmap, Serien, Modelle – statistik.js erfundeneTage).
    if (geheimOffen) {
      gruppe('Starting balance').classList.add('einst-start');
      const felder = {};
      const unterAuto = { dollar: 'Calculated from your tokens – type your own amount to override', anfragen: 'Calculated from your tokens – type your own number to override' };
      const unterEigen = { dollar: 'Your own amount – clear the field to calculate it from the tokens again', anfragen: 'Your own number – clear the field to calculate it from the tokens again' };
      const speichern = async (patch, titel) => {
        const alt = cfg.startWerte || {};
        const neu = { ...startWerte(), eigen: { ...(alt.eigen || {}) }, ...patch, eigen: { ...(alt.eigen || {}), ...(patch.eigen || {}) } };
        const auto = await startAuto(neu.tokens);
        for (const k of ['dollar', 'anfragen']) if (!neu.eigen[k]) neu[k] = auto[k];
        cfg.startWerte = neu;
        await window.api.setConfig({ startWerte: neu });
        for (const k of ['tokens', 'dollar', 'anfragen']) {
          if (document.activeElement !== felder[k].f) felder[k].f.value = neu[k] ? (k === 'dollar' ? neu[k].toFixed(2) : String(neu[k])) : '';
          if (felder[k].u) felder[k].u.textContent = neu.eigen[k] ? unterEigen[k] : unterAuto[k];
        }
        zeichneLeiste();
        if (typeof zeichneStats === 'function' && bibTab === 'stats') zeichneStats();
        if (titel) hinweis(titel, 3500);
      };
      const feld = (schl, titel, unter, schritt) => {
        const sw = cfg.startWerte || {};
        const f = elem('input', 'start-feld');
        Object.assign(f, { type: 'number', min: 0, step: schritt, value: +sw[schl] > 0 ? (schl === 'dollar' ? (+sw[schl]).toFixed(2) : String(sw[schl])) : '' });
        f.placeholder = schl === 'tokens' ? '0' : 'auto';
        f.dataset.feld = schl;
        f.addEventListener('change', () => {
          const n = Math.max(0, Math.min(schl === 'dollar' ? 1e7 : 1e13, +f.value || 0));
          if (schl === 'tokens') speichern({ tokens: Math.round(n) }, n ? 'Tokens start at ' + zahl(n) + ' – Saved, requests and your activity history follow automatically' : 'Starting tokens removed');
          else speichern({ [schl]: n, eigen: { [schl]: n > 0 } }, n ? titel + ' starts at ' + (schl === 'dollar' ? n.toFixed(2) + ' $' : zahl(n)) : titel + ' is calculated from the tokens again');
        });
        const z = zeile(titel, schl === 'tokens' ? unter : (sw.eigen || {})[schl] ? unterEigen[schl] : unterAuto[schl], f);
        felder[schl] = { f, u: z && z.querySelector('small') };
      };
      feld('tokens', 'Tokens', 'Starting number of tokens on your PC – that is all you need to enter', 1000);
      feld('dollar', 'Saved', '', 0.01);
      feld('anfragen', 'Requests', '', 1);
      zeile('Reset', 'Back to only what you really used', knopf('Reset', 'Set all starting values back to 0', () => {
        cfg.startWerte = null; window.api.setConfig({ startWerte: null }); zeichneLeiste(); zeichneEinstellungen(); hinweis('Starting balance reset');
      }));
    }
  }

  if (teil === 'agenten') {
    gruppe('Agents');
    {
      // Arbeitsordner der Agenten
      const voll = String((sitzung ? sitzung.cwd : cfg && cfg.lastDir) || '');
      const z = zeile('Working folder', voll ? kurzPfad(voll) : '–', knopf('Change', 'Choose the folder the agents work in (restarts the session)', async () => {
        const p = await window.api.pickDir(sitzung ? sitzung.cwd : cfg.lastDir);
        if (!p) return;
        schliesseMenues();
        if (ansicht !== 'terminal') zeigeTerminal();
        starteSitzung({ cwd: p });
      }));
      z.querySelector('small').title = voll;
      z.querySelector('small').classList.add('einst-pfad');
    }
    {
      const vergessen = geStand.text || (geStand.archiv && geStand.archiv.eintraege) ? knopf('Forget', 'Erase the memory of this task – the agent starts it from scratch', () => {
        window.api.gedaechtnisLoeschen(aufgabe);
        hinweis('Memory erased – the agent starts this task from scratch');
      }) : null;
      const z = zeile('Working memory', geZusammenfassung(), vergessen,
      auswahl('arbeitsgedaechtnis', [['256k', 'Note + 256k archive'], ['512k', 'Note + 512k archive'], ['1m', 'Note + 1M archive'], ['1.5m', 'Note + 1.5M archive'], ['notiz', 'Note only'], ['aus', 'Off']],
        geStufe(),
        (n) => n === 'Off' ? 'Working memory off (new sessions)' : n === 'Note only' ? 'Agents keep a short note for the current task (new sessions)'
          : `Agents keep a note and a searchable archive (${n.split(' ')[2]} tokens) for the current task (new sessions)`,
        () => window.api.gedaechtnisLesen(aufgabe).then((g) => zeigeGedaechtnis(g.text, g.archiv))));
      z.classList.add('einst-gedaechtnis');
      z.querySelector('small').title = 'What an agent remembers for the current task – a note (always read) plus a searchable archive (a virtual extension of its context). Only this task: gone when you change the folder or quit Glowline.'
        + (geStand.text ? '\n\nNote:\n' + geStand.text : '');
    }
    // Bridge: Agents sehen sich gegenseitig, schicken sich Nachrichten und lesen den Bildschirm der anderen (bruecke.js)
    zeile('Agents work together', 'Bridge: agents you started side by side can see each other, send each other messages and read each other’s screen – e.g. one writes code and asks another for a review',
      auswahl('bruecke', [['an', 'On'], ['aus', 'Off']], cfg.bruecke === 'aus' ? 'aus' : 'an',
        (n) => n === 'On' ? 'Agents can talk to each other (new sessions)' : 'Bridge off – agents don’t see each other (new sessions)')).classList.add('einst-bruecke');

    // Kontext fuer LM-Studio-Modelle: Glowline laedt sie mit dieser Stufe (passt sie nicht in den Speicher, eine kleiner).
    // Ab 64k mit Zwischenstufen (Stufe + Haelfte): mehr Kontext kostet auf kleinen Grafikkarten Tempo
    const LM_STUFEN = [32768, 65536, 98304, 131072, 196608, 262144];
    zeile('Context for LM Studio models', 'How much an LM Studio model can keep in mind at once – more needs more memory. Glowline reloads the model with this size; if it doesn’t fit, it takes the next smaller one',
      auswahl('lmKontext', LM_STUFEN.map((k) => [String(k), kurz(k)]), LM_STUFEN.includes(+cfg.lmKontext) ? String(cfg.lmKontext) : '131072',
        (n) => `LM Studio models get ${n} context – reloading now, new Claude Code sessions use it`)).classList.add('einst-lmkontext');
    // Zusammenfassen im Leerlauf: Glowline schickt /compact, wenn ein Claude-Code-Agent fertig ist und der Kontext fast voll
    zeile('Compact while idle', 'When a Claude Code agent is done and its context is nearly full, Glowline summarizes it right away – so your next message doesn’t wait for it',
      auswahl('leerlaufCompact', [['an', 'On'], ['aus', 'Off']], [false, 'aus'].includes(cfg.leerlaufCompact) ? 'aus' : 'an',
        (n) => n === 'On' ? 'Idle agents get compacted before you need them' : 'Agents compact only when they have to')).classList.add('einst-leerlauf');

    // Glowline steuern (MCP): Claude darf das Fenster sehen und bedienen – aus, bis man es einschaltet
    {
      const z = zeile('Let Claude use Glowline', 'Claude (or another agent) can see this window, read the terminal, click, hover and type – through a local MCP server only this PC can reach. Copy the command and run it once in a terminal to connect Claude Code',
        auswahl('steuerung', [['aus', 'Off'], ['an', 'On']], cfg.steuerung === 'an' ? 'an' : 'aus',
          (n) => n === 'On' ? 'Claude can use Glowline now – copy the command to connect it' : 'Claude can no longer use Glowline', () => zeichneEinstellungen()));
      z.classList.add('einst-steuerung');
      if (cfg.steuerung === 'an') z.appendChild(knopf('Copy command', 'claude mcp add … – run it once, then start a new Claude Code session', async () => {
        const i = await window.api.steuerungInfo();
        if (!i) return;
        window.api.clipWrite ? window.api.clipWrite(i.befehl) : navigator.clipboard.writeText(i.befehl);
        hinweis('Copied – run it once in a terminal, then start a new Claude Code session');
      }));
    }

    // Glowline Brain (Obsidian): Langzeit-Notizen fuer Cowork und Agenten
    {
      const g = gehirnStand;
      const an = !!(g && g.aktiv);
      const w = elem('select');
      for (const [id, name] of [['an', 'On'], ['aus', 'Off']]) { const o = elem('option', null, name); o.value = id; w.appendChild(o); }
      w.value = g ? (an ? 'an' : 'aus') : cfg.obsidian === 'aus' ? 'aus' : 'an';
      w.addEventListener('change', async () => {
        gehirnStand = await window.api.gehirnSetzen(w.value === 'an');
        cfg.obsidian = w.value === 'an' ? 'glowline' : 'aus';
        gehirnPruefen();
        zeigeObsidian();
        hinweis(gehirnStand.aktiv ? 'Glowline Brain on – Cowork uses fitting notes, agents can read and write it (new sessions)' : 'Glowline Brain off');
        zeichneEinstellungen();
      });
      const o = g ? g.obsidian : null;
      let unter = 'Long-term notes in Obsidian – Cowork uses fitting notes, agents can read and write them';
      let titel = '';
      if (an) {
        const obs = !o ? '' : o.laeuft ? ` · installing Obsidian… ${o.prozent || 0}%` : o.installiert ? '' : o.fehler ? ' · Obsidian install failed' : ' · Obsidian not installed';
        unter = `${kurzPfad(g.aktiv.pfad, 30)} · ${g.notizen} ${g.notizen === 1 ? 'note' : 'notes'}${obs}`;
        if (o && o.fehler) titel = o.fehler;
      }
      const inst = an && o && !o.installiert && !o.laeuft ? knopf(o.fehler ? 'Retry' : 'Install Obsidian', 'Download Obsidian from its official GitHub release and install it for this user', (e) => { e.target.disabled = true; window.api.gehirnInstallieren(); }) : null;
      const auf = an ? knopf('Open', 'Open the Glowline Brain in Obsidian', () => { schliesseMenues(); window.api.gehirnOeffnen(''); }) : null;
      const z = zeile('Glowline Brain', unter, inst, auf, w);
      z.classList.add('einst-gehirn');
      if (titel) z.querySelector('small').title = titel;
    }

    gruppe('Tool menu – show, hide and sort');
    const r = menueReihenfolge();
    const aus = new Set((cfg.menue && cfg.menue.aus) || []);
    r.forEach((id, i) => {
      const z = elem('label', 'einst-zeile einst-liste');
      const ch = elem('input');
      ch.type = 'checkbox';
      ch.checked = !aus.has(id);
      ch.addEventListener('change', () => setzeMenue({ aus: ch.checked ? [...aus].filter((x) => x !== id) : [...aus, id] }));
      const schieb = (d) => { const n = [...r]; [n[i], n[i + d]] = [n[i + d], n[i]]; setzeMenue({ reihenfolge: n }); };
      const hoch = elem('button', null, '↑');
      hoch.title = 'Move up';
      hoch.disabled = i === 0;
      hoch.addEventListener('click', (e) => { e.preventDefault(); schieb(-1); });
      const runter = elem('button', null, '↓');
      runter.title = 'Move down';
      runter.disabled = i === r.length - 1;
      runter.addEventListener('click', (e) => { e.preventDefault(); schieb(1); });
      z.append(ch, elem('span', null, MENUE_NAME[id]), hoch, runter);
      karte.appendChild(z);
    });
    const fuss = elem('div', 'm-fuss tools-fuss');
    const zurueck = elem('button', null, 'Reset list');
    zurueck.addEventListener('click', () => setzeMenue({ reihenfolge: Object.keys(MENUE_TEILE), aus: [] }));
    fuss.append(elem('span', null, 'Changes apply right away · apps you pin on ⚙ Settings → Apps show up at the end'), zurueck);
    box.appendChild(fuss);
  }
  if (teil === 'clis') zeichneClis(box);
  box.scrollTop = oben;
}

// ---------- ⚙ Settings → CLIs ----------
// Je CLI eine aufklappbare Karte: Design/Theme (nur in Glowlines Tabs) und bei Claude Code die Version fuer lokale Modelle.
let cliDesigns = null; // { gl: Designs von Glowline Code, themes: Theme-Listen der anderen CLIs }
const cliAuf = new Set(['glowline']);
const CLI_LISTE = [
  ['glowline', 'Glowline Code', 'Glowline’s own coding agent'],
  ['claude', 'Claude Code', 'Anthropic'],
  ['codex', 'Codex', 'OpenAI'],
  ['opencode', 'OpenCode', 'open source'],
  ['qwen', 'Qwen Code', 'Alibaba'],
  ['antigravity', 'Antigravity', 'Google'],
];
const cliWert = (id) => (cfg.clis && cfg.clis[id]) || {};
const modusName = (m) => ((cliDesigns && cliDesigns.modi) || []).find((x) => x[0] === m)?.[1] || '';
function setzeCli(id, patch) {
  cfg.clis = cfg.clis || {};
  cfg.clis[id] = { ...cliWert(id), ...patch };
  window.api.setConfig({ clis: { [id]: patch } });
}
const rgbText = (a) => `rgb(${a.join(',')})`;
// kleines Stueck Glowline Code im gewaehlten Design: Diff mit Wort-Markierung, Code, Statuszeile
function cliVorschau(d) {
  const box = elem('div', 'cli-vorschau');
  box.style.background = d.licht ? '#f6f6f3' : '#131313';
  const zeile = (teile, bg) => {
    const z = elem('div', 'cli-v-zeile');
    if (bg) z.style.background = rgbText(bg);
    for (const [art, t, stark] of teile) {
      const sp = elem('span', 's-' + art, t);
      sp.style.color = rgbText(d.ui[art] || d.syn[art] || d.ui.text);
      if (stark) sp.style.background = rgbText(stark);
      z.appendChild(sp);
    }
    return z;
  };
  box.append(
    zeile([['gruen', '● '], ['hell', 'Update '], ['leise', 'greet.js · +1 −1']]),
    zeile([['dunkel', '  3 - '], ['kw', 'const '], ['text', 'greet = (n) => '], ['str', '"hi "', d.diff.minusStark], ['text', ' + n;']], d.diff.minus),
    zeile([['dunkel', '  3 + '], ['kw', 'const '], ['text', 'greet = (n) => '], ['str', '"Hello, "', d.diff.plusStark], ['text', ' + n;']], d.diff.plus),
    zeile([['dunkel', '  4   '], ['kom', '// say hello to Glim']]),
    zeile([['dunkel', '  5   '], ['text', 'console.'], ['fn', 'log'], ['text', '(greet('], ['str', '"Glim"'], ['text', '), '], ['num', '42'], ['text', ');']]),
    zeile([['text', ' ']]),
    zeile([['leise', '⠋ '], ['hell', 'Writing…'], ['dunkel', ' · auto · context 12% · ☐ 1/3 tasks']]),
  );
  return box;
}
function zeichneClis(box) {
  if (!cliDesigns) {
    box.appendChild(elem('p', 'cowork-info', 'Loading…'));
    window.api.cliDesigns().then((d) => { cliDesigns = d; if (einstOffen() && bibTab === 'clis') zeichneEinstellungen(); });
    return;
  }
  const themeName = (id) => { const w = cliWert(id).theme; const t = (cliDesigns.themes[id] || []).find((x) => x[0] === w); return t ? t[1] : 'your own theme'; };
  const auswahlCli = (id, schluessel, optionen, jetzt, info) => {
    const w = elem('select');
    for (const [v, n] of optionen) { const o = elem('option', null, n); o.value = v; w.appendChild(o); }
    w.value = jetzt;
    w.addEventListener('change', () => { setzeCli(id, { [schluessel]: w.value }); hinweis(info(optionen.find((x) => x[0] === w.value)[1], w.value)); zeichneEinstellungen(); });
    return w;
  };
  for (const [id, name, von] of CLI_LISTE) {
    const k = box.appendChild(elem('div', 'cli-karte'));
    k.dataset.cli = id;
    const auf = cliAuf.has(id);
    k.classList.toggle('auf', auf);
    const kopf = elem('button', 'cli-kopf');
    const t = elem('div', 'einst-text');
    const v = cliWert(id);
    const zus = (id === 'glowline' ? (cliDesigns.gl[v.design] || cliDesigns.gl.glowline).name + ' design'
      : cliDesigns.themes[id] ? themeName(id) + (id === 'claude' && v.lokal ? ' · local tweak on' : '') : 'its own look') + (v.blase === false ? ' · no bubble' : '')
      + (v.modus && modusName(v.modus) ? ' · ' + modusName(v.modus).toLowerCase() : '');
    t.append(elem('b', null, name), elem('small', null, von + ' · ' + zus));
    kopf.append(t, elem('span', 'cli-pfeil', '›'));
    kopf.addEventListener('click', () => { if (cliAuf.has(id)) cliAuf.delete(id); else cliAuf.add(id); zeichneEinstellungen(); });
    k.appendChild(kopf);
    if (!auf) continue;
    const inhalt = k.appendChild(elem('div', 'cli-inhalt'));
    const zeile = (titel, unter, ...rechts) => {
      const z = elem('div', 'einst-zeile');
      const l = elem('div', 'einst-text');
      l.append(elem('b', null, titel));
      if (unter) { const u = elem('small', null, unter); u.title = unter; l.append(u); }
      z.append(l, ...rechts.filter(Boolean));
      inhalt.appendChild(z);
      return z;
    };
    const eigen = [['', 'Keep my own']];
    if (id === 'glowline') {
      const d = cliDesigns.gl[v.design] ? v.design : 'glowline';
      zeile('Design', cliDesigns.gl[d].info + ' · switches right away, also with /theme in Glowline Code',
        auswahlCli('glowline', 'design', Object.entries(cliDesigns.gl).map(([k2, x]) => [k2, x.name]), d, (n) => 'Glowline Code: ' + n + ' design'));
      const z = elem('div', 'cli-v-rahmen');
      z.appendChild(cliVorschau(cliDesigns.gl[d]));
      inhalt.appendChild(z);
    } else if (id === 'claude') {
      zeile('Theme', 'Same as /theme in Claude Code – only in Glowline’s tabs · applies to new tabs',
        auswahlCli('claude', 'theme', [...eigen, ...cliDesigns.themes.claude], v.theme || '', (n) => 'Claude Code theme: ' + n + ' (new tabs)'));
      const schalter = elem('label', 'schalter');
      const h = elem('input');
      h.type = 'checkbox';
      h.checked = !!v.lokal;
      h.addEventListener('change', () => {
        setzeCli('claude', { lokal: h.checked });
        hinweis(h.checked ? 'Claude Code tweaked for local models – short system prompt and core tools only (new tabs)' : 'Claude Code back to normal (new tabs)');
        zeichneEinstellungen();
      });
      schalter.append(h, elem('span'));
      const z = zeile('Tweaked for local models', 'Short system prompt and only the core tools (Bash, Read, Edit, Write, Glob, Grep) – about 13,000 fewer tokens per request, '
        + 'so more of the model’s context is left for your code. CLAUDE.md, MCP servers and your settings stay; skills and web search are off. Only used with local models.', schalter);
      z.classList.add('cli-tweak');
    } else if (cliDesigns.themes[id]) {
      const was = { codex: ['Syntax theme', 'Same as /theme in Codex – colours for code and diffs'], opencode: ['Theme', 'Same as /theme in OpenCode'], qwen: ['Theme', 'Same as /theme in Qwen Code'] }[id];
      zeile(was[0], was[1] + ' – only in Glowline’s tabs · applies to new tabs',
        auswahlCli(id, 'theme', [...eigen, ...cliDesigns.themes[id]], v.theme || '', (n) => name + ' theme: ' + n + ' (new tabs)'));
    }
    // Start-Modus: womit das CLI in Glowlines Tabs startet (z. B. ohne Fragen)
    const modi = (cliDesigns.modi || []).filter(([m]) => (cliDesigns.modusFuer[id] || ['']).includes(m));
    if (modi.length > 1) {
      const jetzt = modi.some((x) => x[0] === (v.modus || '')) ? v.modus || '' : '';
      const mz = zeile('Start mode', modi.find((x) => x[0] === jetzt)[2] + ' · applies to new tabs',
        auswahlCli(id, 'modus', modi.map((x) => [x[0], x[1]]), jetzt, (n, m) => name + ' starts ' + (m ? 'with „' + n + '“' : 'normally') + ' (new tabs)'));
      mz.classList.add('modus-zeile');
      if (jetzt === 'auto') mz.classList.add('warn');
    }
    const sa = SA_ARTEN.find((x) => x[0] === (v.subagenten || 'chip'));
    const z = zeile('Subagents', sa[2] + (id === 'codex' ? ' · Codex itself has no subagents yet' : ''), saAuswahl(id));
    z.classList.add('sa-zeile');
    // Bubble oben am Bildschirm: pro Werkzeug an/aus (die Einstellung unter General gilt fuer alle)
    const bs = elem('label', 'schalter');
    const bh = elem('input');
    bh.type = 'checkbox';
    bh.checked = v.blase !== false;
    bh.addEventListener('change', () => {
      setzeCli(id, { blase: bh.checked });
      hinweis(name + (bh.checked ? ': the bubble shows up when you’re in another app' : ': no bubble'));
      zeichneEinstellungen();
    });
    bs.append(bh, elem('span'));
    const bz = zeile('Bubble', 'When you’re in another app, a drop at the top of the screen shows what ' + name + ' is doing and asks when it needs your OK'
      + (cfg.blase === 'aus' ? ' · turned off for all tools under General' : ''), bs);
    bz.classList.add('blase-zeile');
  }
}
// /theme in Glowline Code aendert das Design auch hier
// Cloud-Kette: Bescheid geben, wenn ein anderer Anbieter antwortet (und warum)
window.api.onKette((x) => hinweis('☁ Cloud chain: ' + (x.lokal ? 'answering with your local model ' + x.model : 'now ' + x.name + ' · ' + String(x.model).replace(/:free$/, ''))
  + (x.grund ? ' – ' + x.grund : '')));
window.api.onConfig((c) => { if (c && c.clis) cfg.clis = c.clis; if (einstOffen() && bibTab === 'clis') zeichneEinstellungen(); });
const einstOffen = () => bibOffen() && !!EINST_SEITEN[bibTab];
// bereich: allgemein | agenten | gehirn (liegt auf "Agents & tools") | apps | liste (= Werkzeugliste unten auf "Agents & tools")
async function oeffneEinstellungen(bereich) {
  if (aufgabe) window.api.gedaechtnisLesen(aufgabe).then((g) => { geStand = { text: g.text || '', archiv: g.archiv || null }; }).catch(() => {});
  await oeffneBib(bereich === 'liste' || bereich === 'gehirn' ? 'agenten' : bereich === 'apps' ? 'apps' : EINST_SEITEN[bereich] ? bereich : 'allgemein');
  if (bereich === 'liste') $('#einst-inhalt').scrollTop = $('#einst-inhalt').scrollHeight;
}
window.oeffneEinstellungen = oeffneEinstellungen;
// Zahnrad ganz rechts: oeffnet das grosse Fenster, nochmal klicken schliesst es
$('#einst-chip').addEventListener('click', () => { if (bibOffen()) schliesseBib(); else oeffneEinstellungen(); });
$('#tools-einst-knopf').addEventListener('click', () => oeffneEinstellungen('liste'));
// Obsidian-Installation: Fortschritt in den Einstellungen, fertig/Fehler als Hinweis
window.api.onGehirn((o) => {
  const vorher = gehirnStand && gehirnStand.obsidian;
  if (gehirnStand) gehirnStand.obsidian = o;
  if (vorher && vorher.laeuft && !o.laeuft) hinweis(o.fehler ? 'Obsidian could not be installed: ' + o.fehler : 'Obsidian is installed – the Glowline Brain opens in it');
  else if (!vorher && o.laeuft) hinweis('Installing Obsidian for the Glowline Brain…');
  if (einstOffen()) zeichneEinstellungen();
});
ordneMenue();

$('#tool-chip').addEventListener('click', () => {
  const offen = !$('#tools').classList.contains('versteckt');
  schliesseMenues();
  if (offen) return;
  ordneMenue();
  for (const b of document.querySelectorAll('#tools [data-tool]')) b.classList.toggle('an', ansicht === 'terminal' && !!sitzung && b.dataset.tool === sitzung.tool);
  for (const b of document.querySelectorAll('#tools [data-modus]')) b.classList.toggle('an', ansicht === 'chat');
  for (const b of document.querySelectorAll('#tools [data-studio]')) b.classList.toggle('an', ansicht === 'studio' && (!b.dataset.studio || b.dataset.studio === sz.bereich));
  for (const b of document.querySelectorAll('#tools [data-apps]')) b.classList.toggle('an', ansicht === 'apps');
  // nur die Gruppe aufklappen, in der man gerade ist
  klappAuf = sitzung && MEHR_AGENTEN.includes(sitzung.tool) ? 'agenten' : null;
  zeigeKlapp();
  $('#tools').classList.remove('versteckt');
  $('#tool-chip').classList.add('offen');
  menueUeber($('#tools'), $('#tool-chip'));
  zeigeMenueApps();
  window.api.tools().then((da) => {
    for (const b of document.querySelectorAll('#tools [data-tool]')) {
      const fehlt = da[b.dataset.tool] === false;
      b.classList.toggle('fehlt', fehlt);
      const k = b.querySelector('small');
      k.dataset.text = k.dataset.text || k.textContent;
      k.textContent = fehlt ? 'not installed – click to install it automatically' : k.dataset.text;
    }
  });
});
let klappAuf = null;
function zeigeKlapp() {
  for (const k of document.querySelectorAll('#tools [data-klapp]')) {
    const g = k.dataset.klapp, auf = klappAuf === g;
    k.classList.toggle('auf', auf);
    // zugeklappt, aber man ist gerade darin: Haken an der Gruppe
    k.classList.toggle('an', !auf && !!document.querySelector(`#tools [data-g="${g}"].an`));
    for (const b of document.querySelectorAll(`#tools [data-g="${g}"]`)) b.classList.toggle('zu', !auf);
  }
}
for (const k of document.querySelectorAll('#tools [data-klapp]')) {
  k.addEventListener('click', () => { klappAuf = klappAuf === k.dataset.klapp ? null : k.dataset.klapp; zeigeKlapp(); });
}
for (const b of document.querySelectorAll('#tools [data-tool]')) {
  b.addEventListener('click', () => {
    schliesseMenues();
    const zurueck = ansicht !== 'terminal' && sitzung && !sitzung.beendet && sitzung.tool === b.dataset.tool;
    zeigeTerminal();
    if (!zurueck) starteSitzung({ tool: b.dataset.tool });
  });
}
for (const b of document.querySelectorAll('#tools [data-modus]')) {
  b.addEventListener('click', () => { schliesseMenues(); zeigeWorkspace(b.dataset.modus); });
}
for (const b of document.querySelectorAll('#tools [data-studio]')) {
  b.addEventListener('click', () => { schliesseMenues(); zeigeStudio(b.dataset.studio); });
}
// Apps im Werkzeug-Menue: nur die, bei denen man auf der Apps-Seite "Show in tool menu" angeschaltet hat (cfg.menueApps)
// ARTEX hat die ID 'artex', eigene Apps ihre App-ID. Standard: keine.
const menueApps = () => (cfg && Array.isArray(cfg.menueApps) ? cfg.menueApps : []);
const imMenue = (id) => menueApps().includes(id);
function setzeImMenue(id, an) {
  const l = menueApps().filter((x) => x !== id);
  if (an) l.push(id);
  cfg.menueApps = l;
  window.api.setConfig({ menueApps: l });
}
async function zeigeMenueApps() {
  const tools = $('#tools');
  for (const b of tools.querySelectorAll('[data-app-menue]')) b.remove();
  const ids = menueApps();
  if (!ids.length) return;
  const eigene = await window.api.appsListe().catch(() => []);
  const anker = tools.querySelector('.tools-fuss');
  for (const id of ids) {
    const a = id === 'artex' ? { name: 'ARTEX', info: 'autonomous pentest – local, your own targets' } : eigene.find((x) => x.id === id);
    if (!a) continue;
    const b = elem('button');
    b.dataset.appMenue = id;
    b.append(elem('b', null, a.name), elem('small', null, a.info || (a.quelle ? 'app · ' + kurzQuelle(a.quelle) : 'app')));
    b.classList.toggle('an', id === 'artex' ? ansicht === 'artex' : ansicht === 'apps' && appAktiv === id);
    b.addEventListener('click', () => {
      schliesseMenues();
      if (id === 'artex') return zeigeArtex();
      zeigeApps(id);
    });
    tools.insertBefore(b, anker);
  }
}

// ---------------- ARTEX (eingebettetes Pentest-Werkzeug) ----------------
// ARTEX hat eine eigene Web-Oberflaeche auf localhost:8787. Diese Ansicht bettet sie per <webview> ein,
// startet ARTEX bei Bedarf und laedt die Seite erst, wenn der Port erreichbar ist.
const AX_LEER = 'data:text/html,%3Cbody%20style%3D%22background%3A%230e0e0e%22%3E%3C%2Fbody%3E';
let artexLaedt = false;
let artexProfil = null; // { model, backend } des ARTEX-Standardprofils
window.api.onArtexProfil((p) => { artexProfil = p; if (ansicht === 'artex') zeichneLeiste(); });
window.api.artexProfil().then((p) => { if (p) artexProfil = p; }).catch(() => {});
async function zeigeArtex() {
  ansicht = 'artex';
  document.body.dataset.ansicht = ansicht;
  el.classList.add('versteckt');
  $('#chat').classList.add('versteckt');
  $('#studio').classList.add('versteckt');
  $('#apps').classList.add('versteckt');
  $('#artex').classList.remove('versteckt');
  $('#titel-text').innerHTML = '';
  $('#titel-text').append(elem('b', null, 'ARTEX'), '  ·  autonomous pentest');
  zeichneLeiste();
  await artexAktualisiere();
}
window.zeigeArtex = zeigeArtex;

function artexText(s, kind) {
  const box = $('#ax-leer');
  box.innerHTML = '';
  const t = elem('div', 'ax-leer-text');
  for (const z of s.split('\n')) t.append(elem('p', null, z));
  box.appendChild(t);
  if (kind === 'ordner') {
    const k = elem('button', 'ax-knopf', 'Select ARTEX folder…');
    k.addEventListener('click', artexOrdnerWaehlen);
    box.appendChild(k);
  }
}

async function artexAktualisiere() {
  const view = $('#ax-view'), start = $('#ax-start'), stop = $('#ax-stop'), neu = $('#ax-neu'), status = $('#ax-status');
  const st = await window.api.artexStatus().catch(() => null);
  if (ansicht !== 'artex') return;
  if (!st || !st.installiert) {
    status.textContent = 'not found';
    start.classList.add('versteckt'); stop.classList.add('versteckt'); neu.classList.add('versteckt');
    view.classList.add('versteckt'); $('#ax-leer').classList.remove('versteckt');
    try { if (view.src && view.src !== AX_LEER) view.src = AX_LEER; } catch {}
    artexText('ARTEX was not found on this PC.\nPick the folder where ARTEX is installed (it has a pg and an app folder inside).', 'ordner');
    return;
  }
  if (st.laeuft) {
    status.textContent = st.unser ? 'running' : 'running (started outside Glowline)';
    start.classList.add('versteckt'); stop.classList.toggle('versteckt', !st.unser); neu.classList.remove('versteckt');
    $('#ax-leer').classList.add('versteckt'); view.classList.remove('versteckt');
    try { if (!/8787/.test(view.src || '')) view.src = st.url; } catch {}
  } else {
    status.textContent = artexLaedt ? 'starting…' : 'stopped';
    start.classList.toggle('versteckt', artexLaedt); stop.classList.add('versteckt'); neu.classList.add('versteckt');
    view.classList.add('versteckt'); $('#ax-leer').classList.remove('versteckt');
    try { if (view.src && view.src !== AX_LEER) view.src = AX_LEER; } catch {}
    artexText(artexLaedt ? 'Starting ARTEX and PostgreSQL…\nThis can take a few seconds.' : 'ARTEX is installed but not running.\nClick Start to launch PostgreSQL and ARTEX.');
  }
}

async function artexStarten() {
  if (artexLaedt) return;
  artexLaedt = true;
  await artexAktualisiere();
  const r = await window.api.artexStart().catch(() => ({ ok: false }));
  artexLaedt = false;
  if (!r.ok && r.grund === 'nicht-gefunden') hinweis('ARTEX folder not found');
  else if (!r.ok) hinweis('ARTEX did not come up – check the ARTEX logs');
  await artexAktualisiere();
}
async function artexStoppen() {
  await window.api.artexStop().catch(() => {});
  try { $('#ax-view').src = AX_LEER; } catch {}
  await artexAktualisiere();
}
async function artexOrdnerWaehlen() {
  const r = await window.api.artexOrdner().catch(() => ({ ok: false }));
  if (r.abgebrochen) return;
  if (!r.ok) return hinweis('That folder is not an ARTEX installation (no pg/app inside)');
  hinweis('ARTEX folder set');
  await artexAktualisiere();
}
$('#ax-start').addEventListener('click', artexStarten);
$('#ax-stop').addEventListener('click', artexStoppen);
$('#ax-neu').addEventListener('click', () => { const v = $('#ax-view'); try { v.reload(); } catch { v.src = v.src; } });
$('#ax-extern').addEventListener('click', () => window.api.artexExtern());
$('#ax-zurueck').addEventListener('click', () => oeffneEinstellungen('apps'));

// ---------------- Apps (empfohlene + eigene lokale Web-Tools per GitHub-Link) ----------------
// Eigene: klonen, erraten womit es startet + Port, bestaetigen, starten, einbetten.
// Verwalten (Empfehlungen, eigene Apps, hinzufuegen, bearbeiten) passiert auf ⚙ Settings → Apps; die Ansicht #apps zeigt nur die gewaehlte App.
// Empfohlene Apps oben auf der Seite – neue Empfehlung einfach hier eintragen.
// art 'artex' = eigene ARTEX-Ansicht (Postgres + eigener Installer), sonst wird das Repo wie eine eigene App geklont.
const APPS_EMPFOHLEN = [
  { id: 'artex', name: 'ARTEX', text: 'Autonomous LLM pentest tool – runs locally, only for your own targets', quelle: 'https://github.com/BaaRai/ARTEX', art: 'artex' },
  // alt: frueherer Link (vor dem Umbenennen) – schon hinzugefuegte Apps zaehlen weiter als diese Empfehlung
  { id: 'lastlook', name: 'Lastlook', text: 'The last look before you push: finds leaked keys and private data in a project – local and read-only', quelle: 'https://github.com/Moris2255/lastlook', alt: ['https://github.com/Moris2255/repo-scanner'] },
];
const istEmpfehlung = (e, a) => !!a.quelle && [e.quelle, ...(e.alt || [])].some((q) => q.toLowerCase() === a.quelle.replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase());
let appsL = [];        // Liste der Apps
let appAktiv = null;   // aktuell gewaehlte App-ID
let appLaedt = false;  // startet oder klont gerade
async function zeigeApps(id) {
  // ohne App: die Uebersicht in den Settings oeffnen
  if (!id && !appAktiv) return oeffneEinstellungen('apps');
  if (id) appAktiv = id;
  ansicht = 'apps';
  document.body.dataset.ansicht = ansicht;
  el.classList.add('versteckt');
  $('#chat').classList.add('versteckt');
  $('#studio').classList.add('versteckt');
  $('#artex').classList.add('versteckt');
  $('#apps').classList.remove('versteckt');
  $('#titel-text').innerHTML = '';
  $('#titel-text').append(elem('b', null, 'Apps'));
  zeichneLeiste();
  await appsLaden();
}
window.zeigeApps = zeigeApps;

async function appsLaden() {
  appsL = await window.api.appsListe().catch(() => []);
  const w = $('#apps-wahl');
  w.innerHTML = '';
  for (const a of appsL) { const o = elem('option', null, a.name); o.value = a.id; w.appendChild(o); }
  w.classList.toggle('versteckt', appsL.length < 1);
  if (!appsL.some((a) => a.id === appAktiv)) appAktiv = null;
  if (appAktiv) w.value = appAktiv;
  try { $('#apps-view').src = AX_LEER; } catch {}
  await appsAktualisieren();
}
// Settings-Seite "Apps"
const appsSeite = () => $('#bib-apps-inhalt');
let appsSeiteNr = 0; // jede neue Darstellung der Seite macht eine noch ladende Uebersicht ungueltig
function seiteLeer(bauen) { appsSeiteNr++; const box = appsSeite(); box.innerHTML = ''; bauen(box); }
function seiteText(zeilen) { seiteLeer((box) => { const t = elem('div', 'ax-leer-text apps-seite-text'); for (const z of zeilen) t.append(elem('p', null, z)); box.appendChild(t); }); }
// App aus den Settings heraus oeffnen
function appAnzeigen(id) { schliesseBib(); zeigeApps(id); }
// Eine eigene App oeffnen (aus der Startseite oder der Auswahl oben)
async function appOeffnen(id) {
  appAktiv = id;
  $('#apps-wahl').value = id;
  try { $('#apps-view').src = AX_LEER; } catch {}
  await appsAktualisieren();
}

// Startseite: oben die Empfehlungen, darunter die eigenen Apps + "Add app"
const kurzQuelle = (u) => String(u || '').replace(/^https:\/\/(www\.)?github\.com\//i, '');
async function appsStartseite() {
  const nr = ++appsSeiteNr;
  const ordner = arbeitsOrdner();
  const [l, spec] = await Promise.all([window.api.appsListe().catch(() => []), window.api.speckitStatus(ordner).catch(() => ({ da: false }))]);
  if (nr !== appsSeiteNr) return;
  appsL = l;
  seiteLeer((box) => {
    box.append(elem('p', 'cowork-info', 'Local web tools that run on your PC and open right inside Glowline. Pin the ones you use to the tool menu.'));
    const teil = (titel, info) => {
      const k = elem('div', 'apps-teil'); k.append(elem('b', null, titel)); if (info) k.append(elem('small', null, info));
      const r = elem('div', 'apps-raster'); box.append(k, r); return r;
    };
    const karte = (r, { name, text, quelle, knopf, los, attr, marke, pin, app, weg }) => {
      const k = elem('div', 'app-karte');
      if (attr) k.dataset[attr[0]] = attr[1];
      const kopf = elem('div', 'app-karte-kopf'); kopf.append(elem('b', null, name));
      if (marke) kopf.append(marke);
      k.append(kopf);
      if (text) k.append(elem('p', null, text));
      if (quelle) k.append(elem('small', null, kurzQuelle(quelle)));
      const reihe = elem('div', 'app-karte-reihe');
      const b = elem('button', 'ax-knopf', knopf); b.addEventListener('click', los); reihe.append(b);
      if (pin) {
        const p = elem('button', 'app-pin');
        const zeige = () => { const an = imMenue(pin); p.textContent = an ? '★ In tool menu' : '☆ Tool menu'; p.classList.toggle('an', an); };
        p.title = 'Show this app in the tool menu at the bottom right';
        p.addEventListener('click', () => { setzeImMenue(pin, !imMenue(pin)); zeige(); });
        zeige(); reihe.append(p);
      }
      if (weg) {
        // Deinstallieren direkt auf der Karte (danach steht bei Empfehlungen wieder "Add")
        const w = elem('button', 'app-weg');
        w.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg>';
        w.title = weg.titel || 'Uninstall ' + weg.name + ' – stops it and deletes its downloaded files';
        w.setAttribute('aria-label', 'Uninstall ' + weg.name);
        w.addEventListener('click', () => weg.los ? weg.los() : appEntfernen(weg.id));
        reihe.append(w);
      }
      if (app && app.updateDa) {
        // Neue Version auf GitHub: Abzeichen oben rechts wird zum Update-Knopf (Karte bleibt gleich hoch)
        const u = elem('button', 'app-marke app-update', '↻ Update');
        u.title = 'A new version is on GitHub – click to get it' + (app.updateText ? '\n\nLatest change: ' + app.updateText : '');
        u.addEventListener('click', () => appUpdate(app, u));
        if (marke) marke.replaceWith(u); else kopf.append(u);
      }
      k.append(reihe);
      r.append(k);
      return k;
    };
    const empf = teil('Recommended', 'popular projects that Glowline users and the Glowline team use a lot');
    for (const e of APPS_EMPFOHLEN) {
      const eigen = e.art !== 'artex' && appsL.find((a) => istEmpfehlung(e, a));
      const marke = elem('span', 'app-marke');
      karte(empf, { name: e.name, text: e.text, quelle: e.quelle, attr: ['empf', e.id], marke, app: eigen || null, weg: eigen || null, pin: e.art === 'artex' ? 'artex' : eigen ? eigen.id : null,
        knopf: e.art === 'artex' || eigen ? 'Open' : 'Add',
        los: () => e.art === 'artex' ? (schliesseBib(), zeigeArtex()) : eigen ? appAnzeigen(eigen.id) : appAddPanel(e.quelle) });
      if (e.art === 'artex') window.api.artexStatus().then((st) => { marke.textContent = st.laeuft ? 'running' : st.installiert ? 'installed' : 'not installed'; marke.classList.toggle('an', !!st.installiert); }).catch(() => {});
      else if (eigen && !eigen.updateDa) { marke.textContent = 'added'; marke.classList.add('an'); }
    }
    // Add-ons: keine eigene Oberflaeche, sondern Befehle fuer die Agents im aktuellen Arbeitsordner
    const addons = teil('Add-ons', 'extras for your coding agents, set up in your working folder' + (ordner ? ' (' + kurzPfad(ordner, 32) + ')' : ''));
    {
      const marke = elem('span', 'app-marke' + (spec.da ? ' an' : ''), spec.da ? 'set up' : 'not set up');
      marke.title = ordner ? (spec.da ? 'Set up in ' : 'Not set up in ') + ordner + (spec.da && spec.integrationen.length ? '\nfor: ' + spec.integrationen.join(', ') : '') : 'No working folder chosen yet';
      karte(addons, { name: 'Spec Kit', text: 'GitHub’s spec-driven workflow: specify → plan → tasks → implement, so agents build what you meant', quelle: 'https://github.com/github/spec-kit',
        attr: ['addon', 'speckit'], marke, knopf: spec.da ? 'How to use' : 'Set up',
        los: (ev) => spec.da ? speckitAnleitung() : speckitEinrichten(ordner, ev.currentTarget),
        weg: spec.da ? { name: 'Spec Kit', titel: 'Remove Spec Kit from this folder – your specs stay', los: () => speckitEntfernen(ordner) } : null });
    }
    const meine = teil('My apps', 'your own projects from a GitHub link – at your own risk');
    for (const a of appsL) {
      if (APPS_EMPFOHLEN.some((e) => istEmpfehlung(e, a))) continue;
      karte(meine, { name: a.name, quelle: a.quelle, knopf: 'Open', attr: ['app', a.id], los: () => appAnzeigen(a.id), pin: a.id, app: a, weg: a });
    }
    const neu = elem('button', 'app-karte app-karte-neu');
    neu.append(elem('b', null, '+ Add app'), elem('small', null, 'paste a GitHub link'));
    neu.addEventListener('click', () => appAddPanel());
    meine.append(neu);
  });
  // beim Oeffnen der Seite im Hintergrund nach neuen Versionen sehen (je App hoechstens alle 10 Minuten)
  if (!appsPruefLaeuft && appsL.some((a) => Date.now() - (a.updateGeprueft || 0) > 600e3)) {
    appsPruefLaeuft = true;
    const vorher = appsL.map((a) => a.id + ':' + !!a.updateDa).join();
    window.api.appsPruefen(600e3).catch(() => {}).then(async () => {
      appsPruefLaeuft = false;
      const l = await window.api.appsListe().catch(() => []);
      // nur neu zeichnen, wenn sich etwas geaendert hat und gerade die Uebersicht zu sehen ist
      if (nr === appsSeiteNr && l.map((a) => a.id + ':' + !!a.updateDa).join() !== vorher && bibOffen() && bibTab === 'apps') appsStartseite();
    });
  }
}
let appsPruefLaeuft = false;
// ---------- Add-ons ----------
function arbeitsOrdner() { return String((sitzung ? sitzung.cwd : cfg && cfg.lastDir) || ''); }
const appsSeiteNeu = () => { if (bibOffen() && bibTab === 'apps') appsStartseite(); };
window.api.onAddonsFortschritt((t) => hinweis(t, 300000));
function speckitAnleitung() {
  hinweis('In your agent: /speckit-constitution (project rules, once) → /speckit-specify what you want → /speckit-plan → /speckit-tasks → /speckit-implement', 14000);
}
async function speckitEinrichten(ordner, knopf) {
  if (!ordner) return hinweis('Choose a working folder first (Settings → Agents)', 5000);
  if (!confirm(`Set up Spec Kit in this folder?\n\n${ordner}\n\nIt adds the /speckit-… commands for your coding agents (a .specify folder and the agents' skill folders). Your own files stay untouched. The first time, Glowline downloads the tools it needs (about 100 MB).`)) return;
  knopf.disabled = true; knopf.textContent = 'Setting up…';
  const r = await window.api.speckitEinrichten(ordner).catch((e) => ({ ok: false, fehler: e.message }));
  if (r.ok) hinweis('Spec Kit is set up – in your agent type /speckit-specify and what you want to build (start a new session if the command is missing)', 12000);
  else hinweis('Spec Kit setup failed: ' + (r.fehler || 'unknown error'), 12000);
  appsSeiteNeu();
}
async function speckitEntfernen(ordner) {
  if (!confirm(`Remove Spec Kit from this folder?\n\n${ordner}\n\nThis deletes the /speckit-… commands and Spec Kit's files in .specify. Your specs/ folder and an edited constitution stay.`)) return;
  hinweis('Removing Spec Kit …', 300000);
  const r = await window.api.speckitEntfernen(ordner).catch((e) => ({ ok: false, fehler: e.message }));
  hinweis(r.ok ? 'Spec Kit removed' + (r.behalten && r.behalten.length ? ' – kept: ' + r.behalten.join(', ') : '') : 'Could not remove Spec Kit: ' + (r.fehler || 'unknown error'), 8000);
  appsSeiteNeu();
}
// Neue Version einer App holen (Knopf auf der Karte)
async function appUpdate(a, knopf, erzwingen) {
  knopf.disabled = true; knopf.textContent = 'Updating…';
  const r = await window.api.appsAktualisieren(a.id, !!erzwingen).catch(() => ({ ok: false }));
  if (!r.ok && r.grund === 'lokale-aenderungen') {
    if (confirm(`${a.name} has ${r.dateien} changed file${r.dateien === 1 ? '' : 's'} (for example from an agent). Updating replaces them with the new version from GitHub. Update anyway?`)) return appUpdate(a, knopf, true);
    knopf.disabled = false; knopf.textContent = '↻ Update';
    return;
  }
  if (!r.ok) hinweis(r.grund === 'offline' ? 'Could not reach GitHub – check your connection' : 'Update failed');
  else hinweis(r.schon ? a.name + ' is already up to date' : a.name + ' updated' + (r.gestartet ? ' and restarted' : '') + (r.neuInstall ? ' – new parts are installed on the next start' : ''));
  if (r.ok && r.gestartet && appAktiv === a.id) { try { $('#apps-view').src = AX_LEER; } catch {} appsAktualisieren(); }
  if (bibOffen() && bibTab === 'apps') appsStartseite();
}
// Hinweis nach dem taeglichen Pruefen im Hintergrund
window.api.onAppsUpdates((namen) => { if (namen && namen.length) hinweis((namen.length === 1 ? 'Update for ' + namen[0] : namen.length + ' app updates') + ' – ⚙ Settings → Apps'); });

function appsLeer(bauen) {
  const box = $('#apps-leer');
  box.innerHTML = '';
  box.classList.remove('versteckt', 'apps-start');
  $('#apps-view').classList.add('versteckt');
  bauen(box);
}
function appText(zeilen) { appsLeer((box) => { const t = elem('div', 'ax-leer-text'); for (const z of zeilen) t.append(elem('p', null, z)); box.appendChild(t); }); }

async function appsAktualisieren() {
  const hat = !!appAktiv;
  $('#apps-weg').classList.toggle('versteckt', !hat);
  $('#apps-edit').classList.toggle('versteckt', !hat);
  $('#apps-extern').classList.toggle('versteckt', !hat);
  $('#apps-wahl').classList.toggle('versteckt', !hat || appsL.length < 2);
  if (!hat) {
    $('#apps-start').classList.add('versteckt'); $('#apps-stop').classList.add('versteckt'); $('#apps-neu').classList.add('versteckt');
    $('#apps-status').textContent = '';
    appText(['No app open.', 'Pick one in ⚙ Settings → Apps.']);
    return;
  }
  const view = $('#apps-view'), st = await window.api.appsStatus(appAktiv).catch(() => null);
  if (ansicht !== 'apps' || appAktiv !== $('#apps-wahl').value) return;
  if (st && st.laeuft) {
    $('#apps-status').textContent = st.unser ? 'running' : 'running (started outside)';
    $('#apps-start').classList.add('versteckt'); $('#apps-stop').classList.toggle('versteckt', !st.unser); $('#apps-neu').classList.remove('versteckt');
    $('#apps-leer').classList.add('versteckt'); view.classList.remove('versteckt');
    try { if (view.src !== st.url && !(view.src || '').startsWith(st.url)) view.src = st.url; } catch {}
  } else {
    $('#apps-status').textContent = appLaedt ? 'starting…' : 'stopped';
    $('#apps-start').classList.toggle('versteckt', appLaedt); $('#apps-stop').classList.add('versteckt'); $('#apps-neu').classList.add('versteckt');
    try { if (view.src && view.src !== AX_LEER) view.src = AX_LEER; } catch {}
    const a = appsL.find((x) => x.id === appAktiv);
    appText(appLaedt ? ['Starting ' + (a ? a.name : 'the app') + '…', 'This can take a moment.'] : [(a ? a.name : 'This app') + ' is not running.', 'Click Start to launch it.']);
  }
}

// + Add app: erst der Link, dann (nach dem Klonen) die erratenen Befehle zum Bestaetigen
function appAddPanel(vorgabe) {
  seiteLeer((box) => {
    const f = elem('div', 'app-form');
    f.append(elem('div', 'app-form-titel', 'Add an app from GitHub'));
    f.append(elem('p', 'app-form-info', 'Paste a GitHub link. Glowline clones it, works out how it starts and shows it to you before anything runs.'));
    const ein = elem('input'); ein.placeholder = 'https://github.com/user/repo'; ein.className = 'app-ein'; ein.spellcheck = false;
    if (typeof vorgabe === 'string') ein.value = vorgabe;
    f.append(ein);
    // Eigene Apps = fremder Code aus dem Internet: erst nach ausdruecklichem Haken auf eigene Gefahr
    const risiko = elem('div', 'app-risiko');
    risiko.append(elem('b', null, '⚠ At your own risk'));
    risiko.append(elem('p', null, 'Custom apps are downloaded from the internet and run on your PC. Glowline does not check them and is not responsible for what they do. Only add projects you trust.'));
    const haken = elem('label', 'app-haken');
    const kb = elem('input'); kb.type = 'checkbox';
    haken.append(kb, elem('span', null, 'I understand – I add this at my own risk'));
    risiko.append(haken);
    f.append(risiko);
    const reihe = elem('div', 'app-reihe');
    const los = elem('button', 'ax-knopf', 'Clone & analyze');
    los.disabled = true;
    kb.addEventListener('change', () => { los.disabled = !kb.checked; });
    const ab = elem('button', 'app-ab', 'Cancel');
    los.addEventListener('click', () => { if (kb.checked) appKlonen(ein.value.trim()); else hinweis('Please confirm the warning first'); });
    ab.addEventListener('click', () => appsStartseite());
    ein.addEventListener('keydown', (e) => { if (e.key === 'Enter') los.click(); });
    reihe.append(los, ab); f.append(reihe);
    box.appendChild(f);
    ein.focus();
  });
}

async function appKlonen(url) {
  if (!/^https:\/\/github\.com\//i.test(url)) return hinweis('Please paste a GitHub link (https://github.com/user/repo)');
  seiteText(['Cloning ' + url + ' …', 'This can take a moment.']);
  const r = await window.api.appsHinzufuegen(url).catch(() => ({ ok: false }));
  if (!r.ok) return appAddFehler(url, r.grund);
  appBestaetigen({ quelle: url, ...r });
}
function appAddFehler(url, grund) {
  seiteLeer((box) => {
    const t = elem('div', 'ax-leer-text');
    t.append(elem('p', null, grund === 'kein-github' ? 'That is not a GitHub link.' : 'Could not clone that repository.'));
    t.append(elem('p', null, grund === 'kein-github' ? 'Use https://github.com/user/repo' : 'Check the link, your internet, and that Git is installed.'));
    box.appendChild(t);
    const k = elem('button', 'ax-knopf', 'Try again');
    k.addEventListener('click', () => appAddPanel(url));
    box.appendChild(k);
  });
}

// Bestaetigen: erratene Befehle + Port, alles aenderbar. Erst auf "Run" laeuft etwas.
// Mit v.id ist es das Bearbeiten einer schon gespeicherten App (z. B. um den Port nachzutragen,
// den der Agent gefunden hat), sonst das Einrichten einer frisch geklonten App.
function appBestaetigen(v) {
  const bearbeiten = !!v.id;
  seiteLeer((box) => {
    const f = elem('div', 'app-form');
    f.append(elem('div', 'app-form-titel', (bearbeiten ? 'Edit ' : 'Set up ') + v.name));
    f.append(elem('p', 'app-form-info', bearbeiten ? 'Change the name, the commands or the port – for example the port an agent found for this app.' : 'Glowline cloned it and guessed how to run it. Check the commands – they run on your PC – then start it. You can edit anything.'));
    const feld = (label, wert, ph) => {
      const z = elem('label', 'app-feld');
      z.append(elem('span', null, label));
      const i = elem('input'); i.value = wert || ''; i.placeholder = ph || ''; i.spellcheck = false;
      z.append(i); f.append(z); return i;
    };
    const iName = feld('Name', v.name);
    const iInstall = feld('Install (once)', v.install, 'e.g. npm install – leave empty if none');
    const iStart = feld('Start', v.start, 'e.g. npm run dev');
    const iPort = feld('Port', v.port ? String(v.port) : '', 'e.g. 3000');
    const warn = elem('p', 'app-warn', '⚠ These commands run on your PC. Only run code you trust.');
    f.append(warn);
    const reihe = elem('div', 'app-reihe');
    const run = elem('button', 'ax-knopf', bearbeiten ? 'Save' : 'Save & run');
    const agent = bearbeiten ? null : elem('button', 'app-ab', 'Let an agent set it up');
    const ab = elem('button', 'app-ab', 'Cancel');
    const sammle = () => ({ id: v.id, name: iName.value.trim() || v.name, quelle: v.quelle, ordner: v.ordner, install: iInstall.value.trim(), start: iStart.value.trim(), port: parseInt(iPort.value, 10) || 0 });
    run.addEventListener('click', async () => {
      const o = sammle();
      if (!o.start || !o.port) return hinweis('Needs a start command and a port');
      const eintrag = await window.api.appsSpeichern(o);
      schliesseBib();
      await zeigeApps(eintrag.id);
      if (!bearbeiten) appStarten();
    });
    if (agent) agent.addEventListener('click', async () => {
      const eintrag = await window.api.appsSpeichern(sammle());
      appAktiv = eintrag.id;
      schliesseBib();
      appAgentEinrichten(v.ordner, eintrag.name);
    });
    ab.addEventListener('click', () => (bearbeiten ? appAnzeigen(v.id) : appsStartseite()));
    reihe.append(run, ...(agent ? [agent] : []), ab); f.append(reihe);
    box.appendChild(f);
    iName.focus();
  });
}
// Eine schon gespeicherte App bearbeiten (Name, Befehle, Port)
async function appBearbeiten() {
  const a = appsL.find((x) => x.id === appAktiv);
  if (!a) return;
  await oeffneEinstellungen('apps');
  appBestaetigen({ id: a.id, name: a.name, quelle: a.quelle, ordner: a.ordner, install: a.install, start: a.start, port: a.port });
}

// Agent-Hilfe: Ordner im Terminal mit dem Standard-Agenten oeffnen und ihm die Aufgabe geben
async function appAgentEinrichten(ordner, name) {
  const tool = (cfg && cfg.defaultTool && cfg.defaultTool !== 'shell') ? cfg.defaultTool : 'claude';
  zeigeTerminal();
  hinweis('Opening ' + (WERKZEUG_NAME[tool] || tool) + ' in the app folder – press Enter to send it the setup task');
  await starteSitzung({ tool, cwd: ordner });
  const id = sitzung && !sitzung.beendet ? sitzung.id : null;
  if (!id) return;
  // dem Werkzeug kurz Zeit zum Hochfahren geben; nur eintippen (nicht abschicken), solange es noch dieselbe Sitzung ist
  setTimeout(() => {
    if (!sitzung || sitzung.id !== id || sitzung.beendet) return;
    const text = `This folder is a project called "${name}". Please read the README, install what it needs and start its local web UI. Then tell me the exact http://localhost:<port> it serves on, so I can add it in Glowline (Apps → Edit → Port). Don't do anything unrelated.`;
    try { window.api.write(id, text); } catch {}
  }, 4000);
}

async function appStarten() {
  if (appLaedt || !appAktiv) return;
  appLaedt = true;
  await appsAktualisieren();
  const r = await window.api.appsStart(appAktiv).catch(() => ({ ok: false }));
  appLaedt = false;
  if (!r.ok && r.grund === 'install-fehler' && r.fehler) hinweis('Install failed: ' + r.fehler, 9000);
  else if (!r.ok) hinweis(r.grund === 'install-fehler' ? 'Install failed – check the command' : r.grund === 'kein-port' ? 'The app did not come up on its port' : r.grund === 'kein-start' ? 'No start command or port set' : 'Could not start the app');
  await appsAktualisieren();
}
async function appStoppen() {
  if (!appAktiv) return;
  await window.api.appsStop(appAktiv).catch(() => {});
  try { $('#apps-view').src = AX_LEER; } catch {}
  await appsAktualisieren();
}
// Deinstallieren: stoppt die App, loescht ihren Ordner unter apps/ und den Eintrag (aus der App-Ansicht oder von der Karte)
async function appEntfernen(id = appAktiv, { ohneFrage = false } = {}) {
  if (!id) return false;
  const a = appsL.find((x) => x.id === id);
  if (!ohneFrage && !confirm('Uninstall ' + (a ? a.name : 'this app') + '? It is stopped and its downloaded files are deleted. You can add it again any time.')) return false;
  // grosse Web-Apps haben ~100 000 Dateien in node_modules – das Loeschen dauert dann bis zu einer Minute
  hinweis('Uninstalling ' + (a ? a.name : 'app') + ' – deleting its files …', 120000);
  const r = await window.api.appsEntfernen(id).catch(() => null);
  if (imMenue(id)) setzeImMenue(id, false);
  const warAktiv = appAktiv === id;
  if (warAktiv) appAktiv = null;
  // Ordner liess sich nicht ganz loeschen (z. B. Datei noch offen): sagen, wo er liegt
  hinweis(r && r.ordnerOk === false ? (a ? a.name : 'App') + ' removed, but some files are still in use – delete the folder later: ' + r.ordner : (a ? a.name : 'App') + ' uninstalled', r && r.ordnerOk === false ? 8000 : undefined);
  await appsLaden();
  if (warAktiv) oeffneEinstellungen('apps'); else if (bibOffen() && bibTab === 'apps') appsStartseite();
  return true;
}
$('#apps-wahl').addEventListener('change', () => appOeffnen($('#apps-wahl').value));
$('#apps-home').addEventListener('click', () => oeffneEinstellungen('apps'));
$('#apps-start').addEventListener('click', appStarten);
$('#apps-stop').addEventListener('click', appStoppen);
$('#apps-neu').addEventListener('click', () => { const v = $('#apps-view'); try { v.reload(); } catch {} });
$('#apps-extern').addEventListener('click', () => { if (appAktiv) window.api.appsExtern(appAktiv); });
$('#apps-edit').addEventListener('click', appBearbeiten);
$('#apps-weg').addEventListener('click', () => appEntfernen());
// Arbeitsgedaechtnis der Aufgabe: eingestellt und angezeigt nur in ⚙ Settings → Agents & tools → Working memory
// (kein Knopf in der Leiste). Groessen: aus | nur Notiz | Notiz + Archiv 256k … 1.5M Tokens
const kTokens = (n) => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n < 1000 ? String(n) : Math.round(n / 1000) + 'k';
const GE_STUFEN = [['aus', 'Off'], ['notiz', 'Note'], ['256k', '256k'], ['512k', '512k'], ['1m', '1M'], ['1.5m', '1.5M']];
const geStufe = () => { const v = cfg && cfg.arbeitsgedaechtnis; return v === false || v === 'aus' ? 'aus' : GE_STUFEN.some((s) => s[0] === v) ? v : '256k'; };
let geStand = { text: '', archiv: null }; // was die aktuelle Aufgabe gerade im Gedaechtnis hat
function zeigeGedaechtnis(text, archiv) {
  geStand = { text: text || '', archiv: archiv || null };
  if (einstOffen() && bibTab === 'agenten') zeichneEinstellungen();
}
// Kurzbeschreibung fuer die Settings-Zeile
function geZusammenfassung() {
  const st = geStufe();
  if (st === 'aus') return 'Off – agents start every session without a memory';
  const { text, archiv } = geStand;
  const teile = [text ? 'note saved' : 'no note yet'];
  if (archiv && archiv.max) teile.push(`archive ${archiv.eintraege} ${archiv.eintraege === 1 ? 'entry' : 'entries'} · ${kTokens(archiv.belegt)} of ${kTokens(archiv.max)} tokens`);
  return 'This task: ' + teile.join(' · ');
}
window.api.onGedaechtnis((s) => { if (s.id === aufgabe) zeigeGedaechtnis(s.text, s.archiv); });

// Glowline-Gehirn an/aus (eingestellt unter ⚙ Settings): Cowork zeigt "Save to Obsidian" nur, wenn ein Vault aktiv ist
async function zeigeObsidian() {
  let r;
  try { r = await window.api.gehirnVaults(); } catch { return; }
  if (typeof gehirnAktiv !== 'undefined' && !!gehirnAktiv !== !!r.aktiv) {
    gehirnAktiv = r.aktiv;
    if (document.body.dataset.ansicht === 'chat') zeichneChat(); // "Save to Obsidian" ein-/ausblenden
  }
}
zeigeObsidian();
window.addEventListener('focus', zeigeObsidian); // Vault in Obsidian neu angelegt? dann taucht der Knopf auf

// Kleines Menue an der Leiste: nur Favoriten + Knopf zum grossen Modellfenster
// Ampel oben links
// Am Touchscreen wie am iPad: erster Tipp macht die Punkte gross (mit Zeichen), erst der zweite schaltet
let ampelZu = 0;
for (const b of document.querySelectorAll('#ampel .ampel')) {
  b.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || $('#ampel').classList.contains('offen')) return;
    e.preventDefault();
    b.dataset.nurOeffnen = '1';
    $('#ampel').classList.add('offen');
    clearTimeout(ampelZu);
    ampelZu = setTimeout(() => $('#ampel').classList.remove('offen'), 3000);
  });
  b.addEventListener('click', () => {
    if (b.dataset.nurOeffnen) { delete b.dataset.nurOeffnen; return; }
    $('#ampel').classList.remove('offen');
    if (b.dataset.fenster === 'voll') vierterWeg(0);
    window.api.fenster(b.dataset.fenster);
  });
}
window.api.onFensterZustand((z) => {
  document.body.classList.toggle('win-knoepfe', !!z.windows);
  document.body.classList.toggle('fenster-klar', !!z.klar);
  document.body.classList.toggle('ohne-fokus', !z.fokus);
  document.body.classList.toggle('maximiert', !!z.gross);
  ampelTitel();
});
// Gruener Knopf: Klick = gross/zurueck. Mit der Maus drauf bleiben: ein Ring laeuft voll, dann ploppt ein vierter,
// blauer Punkt aus der Kapsel – der schaltet Vollbild. Er bleibt, solange die Maus bei der Ampel ist, und noch 5 s danach.
const AMPEL_HALTEN = 1500, AMPEL_NACHLAUF = 5000;
let ampelLang = 0, ampelVierter = 0, ampelWeg = 0;
const ampelTitel = () => {
  const voll = document.body.classList.contains('vollbild');
  $('#ampel .max').title = voll ? 'Exit full screen' : (document.body.classList.contains('maximiert') ? 'Restore' : 'Maximize') + ' · keep the mouse here for full screen';
  $('#ampel .ganz').title = voll ? 'Exit full screen' : 'Full screen';
};
// Einstellung "Full-screen button": aus = kein vierter Punkt, kein Ring (F11 geht weiter)
// Einstellung "Window buttons": oben links (Mac) oder oben rechts (rot ganz aussen in der Ecke)
// Einstellung "Button order": Reihenfolge von links nach rechts und welche Punkte zu sehen sind (Schliessen bleibt immer).
// Ohne eigene Wahl: links wie am Mac (rot gelb gruen), rechts wie bei Windows (gelb gruen rot, rot aussen in der Ecke).
// Der blaue Vollbild-Punkt sitzt immer direkt rechts neben Gruen.
const AMPEL_NAMEN = { zu: 'Close', min: 'Minimize', max: 'Maximize' };
const ampelStandard = () => document.body.classList.contains('ampel-rechts') ? ['min', 'max', 'zu'] : ['zu', 'min', 'max'];
const ampelReihe = () => {
  const r = cfg.ampelReihe;
  return Array.isArray(r) && r.length === 3 && ['zu', 'min', 'max'].every((k) => r.includes(k)) ? r.slice() : ampelStandard();
};
const ampelVersteckt = () => new Set((Array.isArray(cfg.ampelAus) ? cfg.ampelAus : []).filter((k) => k === 'min' || k === 'max'));
function ampelAnwenden() {
  const reihe = ampelReihe(), aus = ampelVersteckt();
  reihe.forEach((k, i) => { const b = $('#ampel .' + k); b.style.order = String(i * 2); b.style.display = aus.has(k) ? 'none' : ''; });
  const ganz = $('#ampel .ganz');
  ganz.style.order = String(reihe.indexOf('max') * 2 + 1);
  ganz.style.display = aus.has('max') ? 'none' : '';
}
const ampelSeite = (v) => { document.body.classList.toggle('ampel-rechts', v === 'rechts'); ampelAnwenden(); };
function ampelSpeichern(reihe, aus) {
  cfg.ampelReihe = reihe; cfg.ampelAus = aus;
  window.api.setConfig({ ampelReihe: reihe, ampelAus: aus });
  ampelAnwenden();
  hinweis('Window buttons: ' + reihe.filter((k) => !aus.includes(k)).map((k) => AMPEL_NAMEN[k].toLowerCase()).join(' · '));
}
// Editor fuer Settings → General → Button order
function ampelEditor() {
  const box = elem('div', 'ampel-editor');
  let gezogen = null;
  const zeichne = () => {
    box.innerHTML = '';
    const reihe = ampelReihe(), aus = [...ampelVersteckt()];
    const setze = (r, a = aus) => { ampelSpeichern(r, a); zeichne(); };
    const leiste = elem('div', 'ae-leiste');
    reihe.forEach((k, i) => {
      const c = elem('div', 'ae-punkt' + (aus.includes(k) ? ' aus' : ''));
      c.dataset.k = k;
      c.draggable = true;
      c.title = 'Drag to move' + (k === 'zu' ? '' : ' · click the name to hide or show');
      const links = elem('button', null, '‹'); links.title = 'Move left'; links.disabled = i === 0;
      const rechts = elem('button', null, '›'); rechts.title = 'Move right'; rechts.disabled = i === reihe.length - 1;
      const schiebe = (d) => { const r = reihe.slice(); [r[i], r[i + d]] = [r[i + d], r[i]]; setze(r); };
      links.addEventListener('click', () => schiebe(-1));
      rechts.addEventListener('click', () => schiebe(1));
      const name = elem('span', null, AMPEL_NAMEN[k]);
      if (k !== 'zu') name.addEventListener('click', () => setze(reihe, aus.includes(k) ? aus.filter((x) => x !== k) : [...aus, k]));
      c.append(links, elem('i', k), name, rechts);
      c.addEventListener('dragstart', (e) => { gezogen = k; c.classList.add('zieht'); e.dataTransfer.effectAllowed = 'move'; });
      c.addEventListener('dragend', () => { gezogen = null; c.classList.remove('zieht'); });
      c.addEventListener('dragover', (e) => { if (gezogen && gezogen !== k) { e.preventDefault(); c.classList.add('ziel'); } });
      c.addEventListener('dragleave', () => c.classList.remove('ziel'));
      c.addEventListener('drop', (e) => {
        e.preventDefault(); c.classList.remove('ziel');
        if (!gezogen || gezogen === k) return;
        const r = reihe.filter((x) => x !== gezogen);
        r.splice(r.indexOf(k) + (reihe.indexOf(gezogen) < i ? 1 : 0), 0, gezogen);
        setze(r);
      });
      leiste.append(c);
    });
    const vorlagen = elem('div', 'ae-vorlagen');
    const vorlage = (text, titel, r) => { const b = elem('button', 'anp-knopf', text); b.title = titel; b.addEventListener('click', () => setze(r, [])); return b; };
    vorlagen.append(vorlage('Mac', 'Red · yellow · green', ['zu', 'min', 'max']), vorlage('Windows', 'Yellow · green · red – like the Windows buttons', ['min', 'max', 'zu']));
    box.append(leiste, vorlagen);
  };
  zeichne();
  return box;
}
// Einstellung "Window transparency" (Schieber 0–80 %): Flaechen des Fensters scheinen durch, Menues und Fenster darueber bleiben deckend.
// Clear = Desktop scharf dahinter (Fenster muss so gestartet sein), Blurred = verschwommenes Acryl von Windows.
const durchsichtWert = () => Math.max(0, Math.min(80, Math.round(+cfg.durchsicht || 0)));
function durchsichtAnwenden(wert = durchsichtWert()) {
  const an = wert > 0;
  document.body.classList.toggle('durchsicht', an);
  document.documentElement.style.setProperty('--deck', String(1 - wert / 100));
  // Terminal: Zellen ohne eigene Farbe durchsichtig (kostet die Subpixel-Glaettung, darum nur wenn an)
  for (const { term: t } of agenten) {
    if (t.options.allowTransparency !== an) t.options.allowTransparency = an;
    if ((t.options.theme.background === '#00000000') !== an) t.options.theme = { ...THEMA, background: an ? '#00000000' : THEMA.background };
  }
}
// Einstellung "Brightness" (Settings → System, 60–140 %): Filter auf dem Wurzel-Element (nur dort aendert ein Filter
// nichts an fest positionierten Menues). 100 % = gar kein Filter.
// Design: Modern (Standard) oder Classic – Klasse am <html>, renderer/modern.css (aus build/modern-block.js)
function designAnwenden(v = cfg.design) {
  const modern = v !== 'classic';
  document.documentElement.classList.toggle('modern', modern);
  try { localStorage.setItem('gl-design', modern ? 'modern' : 'classic'); } catch {}
  window.bedienAuffrischen && window.bedienAuffrischen();
  requestAnimationFrame(() => dispatchEvent(new Event('resize'))); // Leiste und Terminals neu einpassen
}
const helligkeitWert = () => Math.max(60, Math.min(140, Math.round(+cfg.helligkeit || 100)));
function helligkeitAnwenden(wert = helligkeitWert()) {
  document.documentElement.style.filter = wert === 100 ? '' : `brightness(${wert / 100})`;
}
function helligkeitRegler() {
  const box = elem('div', 'durchsicht-regler helligkeit-regler');
  const r = elem('input');
  Object.assign(r, { type: 'range', min: 60, max: 140, step: 5, value: helligkeitWert() });
  const zahl = elem('span', 'durchsicht-zahl');
  const zeig = () => { r.style.setProperty('--wert', ((r.value - 60) / 80 * 100) + '%'); zahl.textContent = r.value + ' %'; };
  r.addEventListener('input', () => { zeig(); helligkeitAnwenden(+r.value); });
  r.addEventListener('change', () => {
    cfg.helligkeit = +r.value;
    window.api.setConfig({ helligkeit: cfg.helligkeit });
    hinweis('Brightness: ' + cfg.helligkeit + ' %', 2500);
  });
  // Doppelklick: zurueck auf 100 %
  r.addEventListener('dblclick', () => { r.value = 100; zeig(); helligkeitAnwenden(100); cfg.helligkeit = 100; window.api.setConfig({ helligkeit: 100 }); });
  zeig();
  box.append(r, zahl);
  return box;
}
const durchsichtHinweis = () => (durchsichtWert() && cfg.durchsichtArt !== 'blur' && !document.body.classList.contains('fenster-klar') ? ' – restart Glowline to see the desktop through it' : '');
// Schieber wie bei macOS + Clear/Blurred daneben
function durchsichtRegler() {
  const box = elem('div', 'durchsicht-regler');
  const r = elem('input');
  Object.assign(r, { type: 'range', min: 0, max: 80, step: 5, value: durchsichtWert() });
  const zahl = elem('span', 'durchsicht-zahl');
  const art = elem('div', 'chat-modi durchsicht-art');
  const zeig = () => { r.style.setProperty('--wert', (r.value / 80 * 100) + '%'); zahl.textContent = +r.value ? r.value + ' %' : 'Off'; };
  r.addEventListener('input', () => { zeig(); durchsichtAnwenden(+r.value); });
  r.addEventListener('change', () => {
    cfg.durchsicht = +r.value;
    window.api.setConfig({ durchsicht: cfg.durchsicht });
    hinweis('Transparency: ' + (cfg.durchsicht ? cfg.durchsicht + ' %' : 'off') + durchsichtHinweis(), 4000);
  });
  for (const [id, name] of [['klar', 'Clear'], ['blur', 'Blurred']]) {
    const b = elem('button', (cfg.durchsichtArt === 'blur' ? 'blur' : 'klar') === id ? 'an' : '', name);
    b.dataset.art = id;
    b.addEventListener('click', () => {
      cfg.durchsichtArt = id;
      for (const x of art.children) x.classList.toggle('an', x === b);
      window.api.setConfig({ durchsichtArt: id });
      durchsichtAnwenden();
      hinweis('Transparency look: ' + name.toLowerCase() + durchsichtHinweis(), 4000);
    });
    art.append(b);
  }
  zeig();
  box.append(r, zahl, art);
  return box;
}
const vierterPunktAn = (an) => { document.body.classList.toggle('ohne-vierten', !an); if (!an) $('#ampel').classList.remove('vierter'); };
const vierterWeg = (ms) => { clearTimeout(ampelWeg); ampelWeg = setTimeout(() => $('#ampel').classList.remove('vierter'), ms); };
// nur mit der Maus: ein Tipp am Touchscreen schickt sonst Ersatz-Mausereignisse (dort zeigt der erste Tipp alle vier)
$('#ampel .max').addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'mouse' || document.body.classList.contains('vollbild') || document.body.classList.contains('ohne-vierten') || $('#ampel').classList.contains('vierter')) return;
  clearTimeout(ampelLang); clearTimeout(ampelVierter);
  ampelLang = setTimeout(() => $('#ampel .max').classList.add('lang'), 200);
  ampelVierter = setTimeout(() => { $('#ampel .max').classList.remove('lang'); clearTimeout(ampelWeg); $('#ampel').classList.add('vierter'); }, AMPEL_HALTEN);
});
$('#ampel .max').addEventListener('pointerleave', () => { clearTimeout(ampelLang); clearTimeout(ampelVierter); $('#ampel .max').classList.remove('lang'); });
$('#ampel').addEventListener('pointerenter', () => clearTimeout(ampelWeg));
$('#ampel').addEventListener('pointerleave', () => { if ($('#ampel').classList.contains('vierter')) vierterWeg(AMPEL_NACHLAUF); });
// F11 kommt normal schon im Hauptprozess an; falls nicht (z. B. Fokus in einer eingebetteten Seite), hier als Ersatz
// (in der Fangphase: sonst schluckt das Terminal die Taste und schickt sie an das laufende Programm)
window.addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) window.api.fenster('voll'); } }, true);

$('#modell-chip').addEventListener('click', async () => {
  const offen = !$('#modelle').classList.contains('versteckt');
  schliesseMenues();
  if (offen) return;
  $('#modelle').classList.remove('versteckt');
  $('#modell-chip').classList.add('offen');
  menueUeber($('#modelle'), $('#modell-chip'));
  mSeite = null; // Seite (lokal/Cloud) des Modells, das gerade laeuft
  // Hinweis nur noch als Tooltip – das Menue soll ruhig aussehen
  $('#m-liste').title = $('#m-fuss').textContent = sitzung && sitzung.tool === 'claude'
    ? 'Click a model to switch it right inside Claude Code (/model)'
    : 'Click a model to restart the session with it';
  zeichneFavoriten();
  liste = await window.api.models();
  zeichneFavoriten();
});
$('#m-alle').addEventListener('click', () => oeffneBib('meine'));

const sortiere = (a) => [...a].sort((x, y) => (y.loaded - x.loaded) || anzeigeName(x.name).name.localeCompare(anzeigeName(y.name).name, 'en', { sensitivity: 'base' }));
const fav = () => cfg.favoriten || [];
const wolkenModelle = () => (liste && liste.wolke ? Object.values(liste.wolke).flatMap((g) => g.models || []) : []);
const alleModelle = () => (liste ? [...liste.ollama.models, ...liste.lmstudio.models, ...wolkenModelle()] : []);
// ---------- Zu kleines Modell fuer Coding-Agenten ----------
// Claude Code, Codex, OpenCode und Qwen Code schicken allein an Anleitung + Werkzeugen 20k+ Tokens. Modelle unter ~7B
// (oder MoE mit unter 2B aktiv, z. B. "8b-a1b") fuellen den Kontext schnell, fassen schlecht zusammen und machen Tool-Fehler.
const AGENT_WERKZEUGE = ['claude', 'codex', 'opencode', 'qwen'];
function milliarden(t) {
  const m = /(\d+(?:\.\d+)?)\s*([bm])\b/i.exec(String(t || ''));
  return m ? +m[1] / (m[2].toLowerCase() === 'm' ? 1000 : 1) : null;
}
function modellGroesse(id) {
  const m = alleModelle().find((x) => x.id === id);
  if (!m || m.wolke || istWolkeId(id)) return null; // Cloud-Modelle sind gross genug
  const name = String(m.name || id);
  // Gesamtgroesse: aus Ollama (parameter_size), sonst aus dem Namen ("…-24B-…", ":1.7b")
  const gesamt = milliarden(m.params) || milliarden((/(?:^|[-_:/ .])(\d+(?:\.\d+)?[bm])(?=$|[-_: .])/i.exec(name) || [])[1]);
  // aktive Parameter bei MoE: "a1b", "A3B", "a2.5b"
  const aktiv = milliarden((/(?:^|[-_:/ .])a(\d+(?:\.\d+)?b)(?=$|[-_: .])/i.exec(name) || [])[1]);
  return gesamt ? { gesamt, aktiv } : null;
}
function zuKlein(id) {
  const g = modellGroesse(id);
  return !!g && (g.gesamt < 7 || (g.aktiv != null && g.aktiv < 2));
}
// besseres Modell vorschlagen: ein Coder, der gross genug ist (sonst das groesste lokale Modell)
function besseresModell() {
  const gut = alleModelle().filter((m) => !m.wolke && modellGroesse(m.id) && !zuKlein(m.id));
  const coder = gut.filter((m) => /coder/i.test(m.name));
  const l = (coder.length ? coder : gut).sort((a, b) => (+!fav().includes(a.id)) - (+!fav().includes(b.id)) || (b.size || 0) - (a.size || 0));
  return l[0] || null;
}
function warneKlein(id, tool) {
  if (!AGENT_WERKZEUGE.includes(tool) || !zuKlein(id)) return false;
  const g = modellGroesse(id), b = besseresModell();
  const wie = g.aktiv != null && g.aktiv < 2 && g.gesamt >= 7 ? `only uses ${g.aktiv}B at a time` : `has only ${g.gesamt}B parameters`;
  hinweis(`⚠ ${modellAnzeige(id)} ${wie} – too small for ${WERKZEUG_NAME[tool]}: it fills its memory fast and makes mistakes. Pick a coder model` + (b ? ` like ${anzeigeName(b.name).name}` : ' (14B or more)'), 9000);
  return true;
}
function modellAnzeige(id) {
  if (id === 'kette,auto') return 'Cloud chain';
  const m = istWolkeId(id) && alleModelle().find((x) => x.id === id);
  return m ? m.name : anzeigeName(id).name;
}
const aktuellesModell = () => (imChat() ? (ansicht === 'chat' && chat.modus === 'auto' && chat.autoModell) || cfg.chatModel || cfg.defaultModel : sitzung ? sitzung.model : cfg.defaultModel);
const gb = (b) => (b < 1e9 ? zahl(b / 1e6, 0) + ' MB' : zahl(b / 1e9, 1) + ' GB');
const bibOffen = () => !$('#bib').classList.contains('versteckt');
const elem = (tag, klasse, text) => { const e = document.createElement(tag); if (klasse) e.className = klasse; if (text != null) e.textContent = text; return e; };
const gruppe = (box, text) => box.appendChild(elem('div', 'm-gruppe', text));
const leer = (box, text) => box.appendChild(elem('div', 'm-leer', text));

function waehleModell(id) {
  schliesseMenues();
  $('#bib').classList.add('versteckt');
  if (imChat()) return setzeChatModell(id);
  if (sitzung && !sitzung.beendet && KONTO[sitzung.tool]) {
    // eigenes Konto: das Modell waehlt man im Werkzeug selbst; gemerkt wird es fuer die anderen
    cfg.defaultModel = id;
    window.api.setConfig({ defaultModel: id });
    hinweis(WERKZEUG_NAME[sitzung.tool] + ' uses its own models – switch them inside it (/model)');
    zeichneLeiste();
    return;
  }
  if (sitzung && !sitzung.beendet && sitzung.tool === 'glowline') {
    // Glowline Code: ein Modell fuer alles festlegen (wie /model im Tab); /auto laesst Cowork wieder waehlen
    window.api.write(sitzung.id, '\x15/model ' + id);
    setTimeout(() => window.api.write(sitzung.id, '\r'), 150);
    sitzung.model = id;
    cfg.defaultModel = cfg.glModell = id;
    window.api.setConfig({ defaultModel: id, glModell: id });
    if (!warneKlein(id, 'glowline')) hinweis('Glowline Code now uses ' + modellAnzeige(id) + ' for everything – /auto lets Cowork pick again');
    zeichneLeiste();
    return;
  }
  if (!sitzung || sitzung.beendet || sitzung.tool === 'shell') return starteSitzung({ model: id, tool: sitzung && sitzung.tool === 'shell' ? cfg.defaultTool : undefined });
  const gleicheQuelle = istWolkeId(id) ? backendVon(id) === backendVon(sitzung.model) : !istWolkeId(sitzung.model);
  if (sitzung.tool === 'claude' && gleicheQuelle) {
    // Claude Code kann das Modell im laufenden Gespraech wechseln
    window.api.write(sitzung.id, '/model ' + (istWolkeId(id) ? id.replace(/^[a-z]+,/, '') : id));
    setTimeout(() => window.api.write(sitzung.id, '\r'), 150);
    sitzung.model = id;
    cfg.defaultModel = id;
    window.api.setConfig({ defaultModel: id });
    if (!warneKlein(id, sitzung.tool)) hinweis('Switched model: ' + modellAnzeige(id));
    zeichneLeiste();
  } else {
    starteSitzung({ model: id });
  }
}

// alles neu zeichnen, was gerade sichtbar ist
function zeichneModelle() {
  if (!$('#modelle').classList.contains('versteckt')) zeichneFavoriten();
  if (bibOffen()) zeichneBib();
}

// gl im Tab hat sein Modell gewechselt (/model, /auto): Knopf unten rechts zeigt es
window.api.onGlModell(({ tab, model }) => {
  cfg.glModell = model;
  if (!sitzung || sitzung.tool !== 'glowline' || sitzung.kennung !== tab) return;
  sitzung.model = model || null;
  zeichneLeiste();
});

// Modell-Menue getrennt nach Local (Ollama, LM Studio) und Cloud (Abos, API-Schluessel, Cloud chain)
let mSeite = null;
function zeichneFavoriten() {
  if (!mSeite) mSeite = istWolkeId(aktuellesModell()) ? 'wolke' : 'lokal';
  $('#m-seite').replaceChildren(seitenWahl(mSeite, (s) => { mSeite = s; zeichneFavoriten(); }));
  $('#m-kette').classList.toggle('versteckt', mSeite !== 'wolke');
  zeichneKetteMini(true);
  const box = $('#m-liste');
  if (!liste) { box.innerHTML = '<div class="m-leer">Loading models…</div>'; return; }
  box.innerHTML = '';
  const aufSeite = (m) => (mSeite === 'wolke' ? !istLokal(m) : istLokal(m));
  // lokal: Favoriten + was gerade geladen ist; Cloud: Favoriten
  const favs = sortiere(alleModelle().filter((m) => aufSeite(m) && (fav().includes(m.id) || (mSeite === 'lokal' && m.loaded))));
  // Favoriten nach Quelle getrennt zeigen (Ueberschrift nur, wenn mehrere Quellen vorkommen);
  // Claude- und ChatGPT-Abo zusammen unter "Subscriptions"
  const ABO = { abo: 'Claude', chatgpt: 'ChatGPT' };
  const gruppeVon = (b) => (ABO[b] ? 'Subscriptions' : BACKEND_NAME[b]);
  const namen = [...new Set(Object.keys(BACKEND_NAME).map(gruppeVon))];
  const teile = namen.map((n) => [n, favs.filter((m) => gruppeVon(backendVon(m.id)) === n)]).filter(([, l]) => l.length);
  for (const [name, l] of teile) {
    if (teile.length > 1) gruppe(box, name);
    for (const m of l) {
      const z = box.appendChild(modellZeile(m, true));
      const marke = ABO[backendVon(m.id)];
      if (marke && !m.name.toLowerCase().includes(marke.toLowerCase())) z.querySelector('.m-name').appendChild(elem('span', 'm-quelle', marke));
    }
  }
  if (!favs.length && mSeite === 'wolke' && !wolkenModelle().length) {
    const z = elem('div', 'm-leer lm-start');
    z.append(elem('span', null, 'No cloud account connected yet. '));
    const b = elem('button', 'm-knopf', 'Accounts');
    b.addEventListener('click', () => oeffneBib('konten'));
    z.append(b);
    box.append(z);
  } else if (!favs.length) leer(box, mSeite === 'wolke' ? 'No cloud favorites yet. Open “All models” below and click ☆ next to the models you use most.' : 'No local favorites and nothing loaded. Open “All models” below and click ☆ next to the models you use most.');
}

// klein = Zeile im kleinen Menue an der Leiste: Details nur fuer geladene Modelle, Stern + Knopf erst beim Drueberfahren
function modellZeile(m, klein) {
  const z = elem('div', 'm-zeile' + (m.id === aktuellesModell() ? ' aktuell' : ''));
  const info = [m.params, m.quant, m.size ? gb(m.size) : null].filter(Boolean).join(' · ');
  const vram = m.loaded && m.vram ? `${gb(m.vram)} VRAM${m.ctx ? ' · ' + kurz(m.ctx) + ' ctx' : ''}` : '';
  z.innerHTML = '<span class="punkt"></span><span class="m-name"></span><span class="m-info"></span><button class="m-stern"></button><button class="m-knopf"></button>';
  z.querySelector('.punkt').classList.toggle('an', !!m.loaded);
  const an = anzeigeName(m.name);
  const nm = z.querySelector('.m-name');
  nm.textContent = an.name;
  if (an.quelle) nm.appendChild(elem('span', 'm-quelle', an.quelle));
  z.querySelector('.m-info').textContent = klein
    ? (m.loaded ? [m.vram ? gb(m.vram) : null, m.ctx ? kurz(m.ctx) + ' ctx' : null].filter(Boolean).join(' · ') : '')
    : m.wolke ? (m.ctx ? kurz(m.ctx) + ' ctx' : 'cloud') : vram || info;
  z.title = m.id + (info ? '\n' + info : '');
  if (m.wolke) { z.classList.add('wolke'); nm.textContent = m.name; }
  const istFav = fav().includes(m.id);
  const stern = z.querySelector('.m-stern');
  stern.textContent = istFav ? '★' : '☆';
  stern.classList.toggle('an', istFav);
  stern.title = istFav ? 'Remove from favorites' : 'Add to favorites';
  stern.addEventListener('click', (e) => {
    e.stopPropagation();
    const f = new Set(fav());
    if (f.has(m.id)) f.delete(m.id); else f.add(m.id);
    cfg.favoriten = [...f];
    window.api.setConfig({ favoriten: cfg.favoriten });
    zeichneModelle();
  });
  const knopf = z.querySelector('.m-knopf');
  if (m.wolke) knopf.remove();
  knopf.textContent = m.loaded ? 'Unload' : 'Load';
  knopf.addEventListener('click', async (e) => {
    e.stopPropagation();
    knopf.disabled = true;
    knopf.textContent = m.loaded ? 'unloading…' : 'loading…';
    const laden = !m.loaded;
    await window.api.loadModel(m.id, laden);
    liste = await window.api.models();
    // Laden heisst auch benutzen: sonst arbeitet das Werkzeug (z. B. OpenCode) mit dem alten Modell weiter
    if (laden && m.id !== aktuellesModell()) return waehleModell(m.id);
    zeichneModelle();
  });
  z.addEventListener('click', () => waehleModell(m.id));
  return z;
}

// ---------------- Grosses Modellfenster ----------------
let bibTab = 'meine';

async function oeffneBib(tab) {
  schliesseMenues();
  if ((tab || bibTab) === 'meine') bSeite = istWolkeId(aktuellesModell()) ? 'wolke' : 'lokal';
  $('#bib').classList.remove('versteckt');
  $('#einst-chip').classList.add('offen');
  zeigeTab(tab || bibTab);
  if (EINST_SEITEN[bibTab]) window.api.gehirnVaults().then((g) => { gehirnStand = g; if (einstOffen()) zeichneEinstellungen(); }).catch(() => {});
  liste = await window.api.models();
  if (bibOffen()) zeichneBib();
}
function schliesseBib() { geheimOffen = false; $('#bib').classList.add('versteckt'); $('#einst-chip').classList.remove('offen'); fokus(); }
function zeigeTab(tab) {
  bibTab = tab;
  for (const b of document.querySelectorAll('.bib-tabs button')) b.classList.toggle('an', b.dataset.tab === tab);
  const knopf = document.querySelector(`.bib-tabs button[data-tab="${tab}"]`);
  $('#bib-bereich').textContent = knopf ? knopf.textContent : '';
  $('#bib-version').textContent = updStand ? 'Glowline ' + updStand.version : '';
  $('#einst').classList.toggle('versteckt', !EINST_SEITEN[tab]);
  $('#bib-meine').classList.toggle('versteckt', tab !== 'meine');
  $('#bib-laden').classList.toggle('versteckt', tab !== 'laden');
  $('#bib-konten').classList.toggle('versteckt', tab !== 'konten');
  $('#bib-cowork').classList.toggle('versteckt', tab !== 'cowork');
  $('#bib-dl').classList.toggle('versteckt', tab !== 'downloads');
  $('#bib-stats').classList.toggle('versteckt', tab !== 'stats');
  $('#bib-apps').classList.toggle('versteckt', tab !== 'apps');
  if (tab === 'apps') appsSeite().innerHTML = ''; // beim Oeffnen immer die Uebersicht
  $('#bib-downloads').classList.toggle('versteckt', tab === 'downloads' || tab === 'apps' || !!EINST_SEITEN[tab]);
  zeichneBib();
  if (tab === 'meine' || tab === 'laden') (tab === 'meine' ? $('#b-suche') : $('#hf-suche')).focus();
}
function zeichneBib() {
  if (EINST_SEITEN[bibTab]) zeichneEinstellungen(); else if (bibTab === 'apps') { if (!appsSeite().querySelector('.app-form, .apps-seite-text')) appsStartseite(); } else if (bibTab === 'meine') zeichneMeine(); else if (bibTab === 'konten') zeichneKonten(); else if (bibTab === 'cowork') zeichneAutoRollen(); else if (bibTab === 'downloads') { $('#dl-liste').dataset.schluessel = ''; zeichneDlSeite(); } else if (bibTab === 'stats') zeichneStats(); else zeichneLaden();
  zeichneDownloads();
}
for (const b of document.querySelectorAll('.bib-tabs button')) b.addEventListener('click', () => zeigeTab(b.dataset.tab));
$('#bib-zu').addEventListener('click', schliesseBib);
$('#bib').addEventListener('mousedown', (e) => { if (e.target.id === 'bib') schliesseBib(); });
$('#b-suche').addEventListener('input', zeichneMeine);
$('#b-neu').addEventListener('click', async () => { liste = null; zeichneMeine(); liste = await window.api.models(); zeichneMeine(); });

let bSeite = 'lokal'; // "My models": Local | Cloud
function zeichneMeine() {
  const box = $('#b-liste');
  const scroll = box.scrollTop;
  if (!liste) { box.innerHTML = '<div class="m-leer">Loading models…</div>'; return; }
  const such = $('#b-suche').value.trim().toLowerCase();
  box.innerHTML = '';
  $('#b-seite').replaceChildren(seitenWahl(bSeite, (s) => { bSeite = s; box.scrollTop = 0; zeichneMeine(); }));
  for (const [name, g] of bSeite === 'lokal' ? [['Ollama', liste.ollama], ['LM Studio', liste.lmstudio]] : []) {
    const geladen = g.models.filter((m) => m.loaded).length;
    gruppe(box, `${name} · ${g.online ? g.models.length + ' models' + (geladen ? `, ${geladen} loaded` : '') : 'offline'}`);
    const ms = sortiere(g.models.filter((m) => !such || m.name.toLowerCase().includes(such)));
    for (const m of ms) box.appendChild(modellZeile(m));
    if (!g.online && name === 'LM Studio' && g.installiert) box.appendChild(lmStartKnopf());
    else if (!g.online && !g.installiert) box.appendChild(installerKnopf(name === 'LM Studio' ? 'lmstudio' : 'ollama', `${name} is not installed.`));
    else if (!g.online) leer(box, 'Ollama is not running – start it.');
    else if (!ms.length) leer(box, such ? 'No match.' : 'No models yet – get some in the Download tab.');
  }
  const wolken = bSeite === 'wolke' ? Object.entries(liste.wolke || {}).filter(([, g]) => g.verbunden) : [];
  for (const [, g] of wolken) {
    gruppe(box, `${g.name} · ${g.fehler ? g.fehler : g.models.length + (g.models.length === 1 ? ' model' : ' models')}${g.nurWerkzeug ? ' · only in ' + WERKZEUG_NAME[g.nurWerkzeug] : ''}`);
    const ms = g.models.filter((m) => !such || (m.name + ' ' + m.model).toLowerCase().includes(such));
    for (const m of ms.slice(0, such ? 200 : 40)) box.appendChild(modellZeile(m));
    if (!such && ms.length > 40) leer(box, `${ms.length - 40} more – type in the filter above to find them.`);
    else if (!ms.length && !g.fehler) leer(box, 'No match.');
  }
  if (bSeite === 'wolke' && !wolken.length) {
    const z = elem('div', 'm-leer lm-start');
    z.append(elem('span', null, 'Use cloud models too: connect your Claude subscription, ChatGPT or API keys. '));
    const b = elem('button', 'm-knopf', 'Accounts');
    b.addEventListener('click', () => zeigeTab('konten'));
    z.appendChild(b);
    box.appendChild(z);
  }
  box.scrollTop = scroll;
}

// Installer von Ollama / LM Studio in den Downloads-Ordner laden und danach starten
function installerKnopf(id, text) {
  const z = elem('div', 'm-leer lm-start inst');
  z.dataset.inst = id;
  const t = elem('span', 'inst-text');
  const b = elem('button', 'm-knopf');
  const neben = elem('button', 'm-knopf');
  z.append(t, b, neben);
  let st = { id };
  z.zeichne = (s) => {
    st = s;
    neben.classList.toggle('versteckt', !s.laeuft && !s.fertig);
    b.disabled = !!s.laeuft;
    if (s.laeuft) {
      t.textContent = 'Downloading the installer… ';
      b.textContent = s.gesamt ? `${Math.floor((s.geladen / s.gesamt) * 100)} % · ${gb(s.geladen)} / ${gb(s.gesamt)}` : 'starting…';
      neben.textContent = 'Cancel';
    } else if (s.fertig) {
      t.textContent = `${s.datei} is in your Downloads. `;
      b.textContent = 'Run installer';
      neben.textContent = 'Show in folder';
    } else {
      t.textContent = s.fehler ? s.fehler + ' ' : text ? text + ' ' : '';
      b.textContent = s.fehler ? 'Try again' : 'Download installer';
    }
  };
  b.addEventListener('click', () => {
    if (st.fertig) { window.api.installerOeffnen(id); hinweis('Installer started – press ↻ when it is done'); } else window.api.installerHolen(id);
  });
  neben.addEventListener('click', () => (st.laeuft ? window.api.installerAbbrechen(id) : window.api.installerZeigen(id)));
  z.zeichne(st);
  window.api.installerStand(id).then((s) => z.zeichne(s));
  return z;
}
window.api.onInstaller((s) => document.querySelectorAll(`[data-inst="${s.id}"]`).forEach((z) => z.zeichne(s)));

// LM Studio installiert, aber sein Server laeuft nicht: per Knopf starten
function lmStartKnopf() {
  const z = elem('div', 'm-leer lm-start');
  z.append(elem('span', null, 'The LM Studio server is not running. '));
  const b = elem('button', 'm-knopf', 'Start LM Studio server');
  b.addEventListener('click', async () => {
    b.disabled = true;
    b.textContent = 'starting…';
    const ok = await window.api.lmStart();
    hinweis(ok ? 'LM Studio server started' : 'Could not start the LM Studio server – open LM Studio → Developer → Start Server');
    liste = await window.api.models();
    zeichneModelle();
  });
  z.appendChild(b);
  return z;
}

// ---------------- Download von Hugging Face ----------------
// Ziele: wohin ein Modell geladen wird. Weitere Konnektoren kommen hier dazu.
const ZIELE = [
  {
    id: 'ollama', name: 'Ollama',
    bereit: () => !!(liste && liste.ollama.online),
    info: () => 'Ollama downloads and stores it',
    aus: () => (liste && liste.ollama.installiert ? 'Ollama is not running – start it first' : 'Not installed – get it at ollama.com'),
  },
  {
    id: 'lmstudio', name: 'LM Studio',
    bereit: () => !!(liste && liste.lmstudio.ordner),
    info: () => liste.lmstudio.ordner.replace(/^[A-Z]:\\Users\\[^\\]+/i, '~'),
    aus: () => 'Not installed – get it at lmstudio.ai',
  },
];
const zielId = () => (ZIELE.some((z) => z.id === cfg.downloadZiel) ? cfg.downloadZiel : 'ollama');
const zielName = (id) => (ZIELE.find((z) => z.id === id) || { name: id }).name;
let hf = { q: '', laedt: false, ergebnisse: null, fehler: null, repo: null, dateien: null };
let hfTimer = null;
const downloads = new Map(); // key -> { ziel, repo, quant, status, completed, total }
const fehlerText = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

$('#hf-suche').addEventListener('input', () => {
  const q = $('#hf-suche').value.trim();
  clearTimeout(hfTimer);
  // neue Suche: das rechts gewaehlte Modell gehoert zur alten Suche – weg damit (sonst bleibt es stehen)
  if (q === hf.q) return;
  if (q.length < 2) { hf = { ...hf, q: '', laedt: false, ergebnisse: null, fehler: null, repo: null, dateien: null }; return zeichneLaden(); }
  hf = { ...hf, q, laedt: true, fehler: null, repo: null, dateien: null };
  zeichneLaden();
  hfTimer = setTimeout(async () => {
    let ergebnisse = [], fehler = null;
    try { ergebnisse = await window.api.hfSearch(q); } catch (e) { fehler = fehlerText(e); }
    if (hf.q !== q) return;
    Object.assign(hf, { ergebnisse, fehler, laedt: false });
    zeichneLaden();
  }, 400);
});

function zeichneLaden() {
  zeichneZiele();
  zeichneTreffer();
  zeichneDetails();
}

function zeichneZiele() {
  const box = $('#ziele');
  box.innerHTML = '';
  for (const z of ZIELE) {
    const b = elem('button', 'ziel' + (z.id === zielId() ? ' an' : ''));
    const ok = z.bereit();
    b.innerHTML = '<span class="punkt"></span><b></b><small></small>';
    b.querySelector('.punkt').classList.toggle('an', ok);
    b.querySelector('b').textContent = z.name;
    b.querySelector('small').textContent = ok ? z.info() : z.aus();
    b.addEventListener('click', () => {
      cfg.downloadZiel = z.id;
      window.api.setConfig({ downloadZiel: z.id });
      zeichneLaden();
    });
    box.appendChild(b);
  }
  const bald = elem('div', 'ziel bald');
  bald.innerHTML = '<span></span><b>More connectors</b><small>coming soon</small>';
  box.appendChild(bald);
}

function zeichneTreffer() {
  const box = $('#hf-treffer');
  const scroll = box.scrollTop;
  box.innerHTML = '';
  if (!hf.q) return leer(box, 'Type a model name above, e.g. “qwen3 8b” or “gemma”. Only GGUF models are shown – those run in Ollama and LM Studio.');
  if (hf.laedt) return leer(box, 'Searching Hugging Face…');
  if (hf.fehler) return leer(box, 'Hugging Face: ' + hf.fehler);
  if (!hf.ergebnisse.length) return leer(box, 'No GGUF models found.');
  for (const r of hf.ergebnisse) {
    const z = elem('div', 'm-zeile treffer' + (r.repo === hf.repo ? ' an' : ''));
    z.innerHTML = '<span class="m-name"></span><span class="m-info"></span>';
    z.querySelector('.m-name').textContent = r.repo;
    z.querySelector('.m-info').textContent = '↓ ' + kurz(r.downloads);
    z.title = 'huggingface.co/' + r.repo + '\n' + zahl(r.downloads) + ' downloads';
    z.addEventListener('click', () => waehleRepo(r.repo));
    box.appendChild(z);
  }
  box.scrollTop = scroll;
}

async function waehleRepo(repo) {
  hf.repo = repo;
  hf.dateien = null;
  zeichneLaden();
  let d;
  try { d = await window.api.hfFiles(repo); } catch (e) { d = { fehler: fehlerText(e) }; }
  if (hf.repo === repo) { hf.dateien = d; zeichneLaden(); }
}

function zeichneDetails() {
  const box = $('#hf-details');
  const scroll = box.scrollTop;
  box.innerHTML = '';
  if (!hf.repo) return leer(box, 'Pick a model on the left to see the available sizes.');
  box.appendChild(elem('div', 'd-kopf', hf.repo));
  if (!hf.dateien) return leer(box, 'Loading files…');
  if (hf.dateien.fehler) return leer(box, 'Could not load files: ' + hf.dateien.fehler);
  if (!hf.dateien.length) return leer(box, 'No GGUF files in this repo.');
  const ziel = zielId();
  const bereit = ZIELE.find((z) => z.id === ziel).bereit();
  const vram = status.gpu ? status.gpu.total * 1024 * 1024 : 0;
  const ollamaNamen = new Set(((liste && liste.ollama.models) || []).map((m) => m.name.toLowerCase()));
  box.appendChild(elem('div', 'd-hinweis', 'Smaller = faster and less memory, larger = better quality. Q4_K_M is a good default.'));
  for (const f of hf.dateien) {
    const z = elem('div', 'quant');
    const passt = vram && f.size < vram * 0.92;
    z.append(elem('b', null, f.quant), elem('span', 'q-groesse', gb(f.size)),
      elem('span', 'tag' + (passt ? ' passt' : ''), !vram ? '' : passt ? 'fits your VRAM' : 'partly on CPU (slower)'));
    const key = `${ziel}|${hf.repo}|${f.quant}`;
    const da = ziel === 'ollama' ? ollamaNamen.has(`hf.co/${hf.repo}:${f.quant}`.toLowerCase()) : f.lmstudio;
    const knopf = elem('button', 'm-knopf');
    if (da) { knopf.textContent = '✓ In ' + zielName(ziel); knopf.disabled = true; }
    else if (downloads.has(key)) { knopf.textContent = 'Downloading…'; knopf.disabled = true; }
    else if (ziel === 'ollama' && f.files.length > 1) { knopf.textContent = 'Split file'; knopf.disabled = true; knopf.title = 'Ollama cannot download split GGUF files – choose LM Studio as the target'; }
    else if (!bereit) { knopf.textContent = 'Target offline'; knopf.disabled = true; }
    else {
      knopf.textContent = '↓ ' + zielName(ziel);
      knopf.title = 'Download to ' + zielName(ziel);
      knopf.addEventListener('click', () => starteDownload(f));
    }
    z.appendChild(knopf);
    box.appendChild(z);
  }
  box.scrollTop = scroll;
}

function starteDownload(f) {
  const ziel = zielId();
  const key = `${ziel}|${hf.repo}|${f.quant}`;
  if (downloads.has(key)) return;
  downloads.set(key, { ziel, repo: hf.repo, quant: f.quant, status: 'starting…', completed: 0, total: f.size });
  window.api.download({ key, ziel, repo: hf.repo, quant: f.quant, files: f.files, total: f.size });
  hinweis(`Downloading ${f.quant} to ${zielName(ziel)}`);
  zeichneBib();
}

const prozent = (d) => (d.total ? Math.min(100, (d.completed / d.total) * 100) : 0);
const downloadText = (d) => (d.total && d.completed ? `${Math.floor(prozent(d))}% · ${gb(d.completed)} / ${gb(d.total)}` : d.status || 'starting…');

function zeichneDownloads() {
  const box = $('#bib-downloads');
  box.innerHTML = '';
  if (!downloads.size) return;
  for (const [key, d] of downloads) {
    const z = elem('div', 'dl');
    z.dataset.key = key;
    z.innerHTML = '<span class="m-name"></span><span class="m-info"></span><button class="m-knopf">Cancel</button><div class="m-fortschritt"><i></i></div>';
    z.querySelector('.m-name').textContent = d.ziel === 'bibliothek' ? `${d.repo} → Ollama (Cowork · ${ROLLE_NAME[d.rolle] || ''})` : `${d.repo} · ${d.quant} → ${zielName(d.ziel)}`;
    z.querySelector('.m-info').textContent = downloadText(d);
    z.querySelector('.m-fortschritt i').style.width = prozent(d) + '%';
    z.querySelector('.m-knopf').addEventListener('click', (e) => { e.stopPropagation(); window.api.downloadCancel(key); });
    // Klick auf die Zeile fuehrt zur Downloads-Seite
    z.title = 'Show all downloads';
    z.addEventListener('click', () => zeigeTab('downloads'));
    box.appendChild(z);
  }
}

window.api.onDownload(async (p) => {
  const d = downloads.get(p.key);
  if (!d) return;
  if (!p.fertig) {
    Object.assign(d, p);
    // nur die Fortschrittszeile aktualisieren
    const z = [...document.querySelectorAll('.dl')].find((x) => x.dataset.key === p.key);
    if (z) {
      z.querySelector('.m-info').textContent = downloadText(d);
      z.querySelector('.m-fortschritt i').style.width = prozent(d) + '%';
    }
    return;
  }
  downloads.delete(p.key);
  if (p.status === 'success' && d.ziel === 'bibliothek') {
    // empfohlenes Cowork-Modell fertig: gleich fuer die Rolle eintragen
    await window.api.autoSetzen(d.rolle, 'ollama,' + d.repo);
    hinweis(`${ROLLE_NAME[d.rolle]}: ${d.repo} is ready`);
    liste = await window.api.models();
    if (bibOffen() && bibTab === 'cowork') zeichneAutoRollen(true);
  } else if (p.status === 'success') {
    hinweis(`Downloaded ${d.quant} to ${zielName(d.ziel)}`);
    if (d.ziel === 'lmstudio' && hf.repo === d.repo && Array.isArray(hf.dateien)) {
      const f = hf.dateien.find((x) => x.quant === d.quant);
      if (f) f.lmstudio = true;
    }
    zeichneModelle();
    liste = await window.api.models();
  } else {
    hinweis(p.fehler === 'cancelled' ? 'Download cancelled' : 'Download failed: ' + p.fehler);
  }
  zeichneModelle();
});

// ---------------- Messwerte ----------------
function messwerte(kennung) {
  const k = kennung || 'global';
  if (!stats.has(k)) stats.set(k, { aktiv: new Map(), letzte: null, spitze: 0, model: null, runde: null, vorherEingabe: 0, zuletzt: 0 });
  return stats.get(k);
}

// Laufen mehrere Anfragen gleichzeitig (z. B. ein Titel nebenbei), zeigt die Leiste die mit den meisten Tokens,
// vor dem ersten Token die zuerst gestartete
function hauptLauf(m) {
  let best = null;
  if (m) for (const l of m.aktiv.values()) {
    if (!best || l.tokens > best.tokens || (l.tokens === best.tokens && l.t0 < best.t0)) best = l;
  }
  return best;
}

// "Saved": Glowline zaehlt die Tokens (neu / aus dem Cache / Ausgabe) und rechnet sie mit den Preisen
// des gewaehlten Vergleichsmodells um. So passt der Betrag sofort, wenn man ein anderes Modell waehlt.
// "Saved costs" je Bereich: Text-Bereiche zaehlen Tokens, Studio-Bereiche Bilder / Videosekunden / Zeichen
const PREIS_MODELLE = [
  { id: 'sonnet', name: 'Claude Sonnet', eingabe: 3, cache: 0.3, ausgabe: 15 },
  { id: 'opus', name: 'Claude Opus', eingabe: 5, cache: 0.5, ausgabe: 25 },
  { id: 'haiku', name: 'Claude Haiku', eingabe: 1, cache: 0.1, ausgabe: 5 },
  { id: 'gpt5', name: 'GPT-5', eingabe: 1.25, cache: 0.125, ausgabe: 10 },
  { id: 'gpt5mini', name: 'GPT-5 mini', eingabe: 0.25, cache: 0.025, ausgabe: 2 },
  { id: 'gemini', name: 'Gemini 2.5 Pro', eingabe: 1.25, cache: 0.31, ausgabe: 10 },
];
const KOSTEN_BEREICHE = {
  coding: { name: 'Coding', art: 'text', std: 'sonnet', info: 'coding agents in the terminal and the Code model in Cowork' },
  denken: { name: 'Reasoning', art: 'text', std: 'gpt5', info: 'the Reasoning model in Cowork' },
  chat: { name: 'Chat', art: 'text', std: 'haiku', info: 'fast and vision answers in Cowork' },
  apps: { name: 'Apps', art: 'text', std: 'haiku', info: 'your apps (Lastlook & co.) running on local models through Glowline' },
  bild: { name: 'Images', art: 'medien', zaehler: 'bild', einheit: 'per image', std: 'gptimage', liste: [
    { id: 'gptimage', name: 'GPT Image 1', je: 0.04 }, { id: 'flux', name: 'FLUX 1.1 Pro', je: 0.04 }, { id: 'imagen', name: 'Imagen 4 Ultra', je: 0.06 }] },
  video: { name: 'Video', art: 'medien', zaehler: 'videoSek', einheit: 'per second', std: 'sora', liste: [
    { id: 'sora', name: 'Sora 2', je: 0.1 }, { id: 'veofast', name: 'Veo 3 Fast', je: 0.15 }, { id: 'veo', name: 'Veo 3', je: 0.4 }] },
  stimme: { name: 'Voice', art: 'medien', zaehler: 'zeichen', einheit: 'per 1,000 characters', teiler: 1000, std: 'eleven', liste: [
    { id: 'eleven', name: 'ElevenLabs', je: 0.2 }, { id: 'openaitts', name: 'OpenAI TTS', je: 0.015 }] },
};
const LEER = { neu: 0, cache: 0, ausgabe: 0 };
function kostenBereich(k) {
  const b = KOSTEN_BEREICHE[k];
  const x = (cfg.kosten && cfg.kosten[k]) || {};
  if (b.art === 'text') {
    const std = PREIS_MODELLE.find((m) => m.id === b.std);
    return { modell: x.modell || b.std, preis: x.preis || { name: std.name, eingabe: std.eingabe, cache: std.cache, ausgabe: std.ausgabe }, tokens: x.tokens || { ...LEER } };
  }
  const std = b.liste.find((m) => m.id === b.std);
  return { modell: x.modell || b.std, preis: x.preis || { name: std.name, je: std.je } };
}
const medienZaehler = () => ({ bild: 0, videoSek: 0, zeichen: 0, ...(cfg.medienZaehler || {}) });
// Startwerte im Saved-Fenster: auf die Text-Bereiche verteilt (Coding am meisten), Tokens nach dem eigenen neu/cache/Ausgabe-Verhaeltnis
const START_ANTEIL = { coding: 0.72, denken: 0.1, chat: 0.11, apps: 0.07 };
function startAnteil(k) {
  const a = START_ANTEIL[k] || 0, sw = startWerte();
  if (!a || !(sw.tokens || sw.dollar)) return { neu: 0, cache: 0, ausgabe: 0, dollar: 0 };
  const g = Object.keys(START_ANTEIL).reduce((x, b) => { const t = kostenBereich(b).tokens; return { neu: x.neu + t.neu, cache: x.cache + t.cache, ausgabe: x.ausgabe + t.ausgabe }; }, { neu: 0, cache: 0, ausgabe: 0 });
  const summe = g.neu + g.cache + g.ausgabe;
  const v = summe > 1e5 ? { neu: g.neu / summe, cache: g.cache / summe, ausgabe: g.ausgabe / summe } : { neu: 0.15, cache: 0.82, ausgabe: 0.03 };
  const t = sw.tokens * a;
  return { neu: t * v.neu, cache: t * v.cache, ausgabe: t * v.ausgabe, dollar: sw.dollar * a };
}
function gespartIn(k) {
  const b = KOSTEN_BEREICHE[k], x = kostenBereich(k);
  if (b.art === 'text') { const p = x.preis, t = x.tokens; return (t.neu * p.eingabe + t.cache * p.cache + t.ausgabe * p.ausgabe) / 1e6 + startAnteil(k).dollar; }
  return (medienZaehler()[b.zaehler] / (b.teiler || 1)) * (x.preis.je || 0);
}
// Startwerte (Settings → System, versteckt hinter 10× Tab): zaehlen zu allen Gesamtzahlen dazu
// Saved und Requests aus den Start-Tokens: Verhaeltnis aus dem eigenen Verbrauch, sonst uebliche Werte fuer Coding-Agents
// (15 % neue, 82 % gecachte, 3 % Ausgabe-Tokens zum Coding-Vergleichspreis; ~38k Tokens pro Anfrage)
async function startAuto(tokens) {
  tokens = +tokens || 0;
  if (!tokens) return { dollar: 0, anfragen: 0 };
  const st = await window.api.statistik().catch(() => null);
  const w = Object.values((st && st.tage) || {});
  const eT = w.reduce((a, t) => a + (t.tokens || 0), 0), eA = w.reduce((a, t) => a + (t.anfragen || 0), 0), eD = w.reduce((a, t) => a + (t.dollar || 0), 0);
  const p = kostenBereich('coding').preis;
  const jeToken = eT > 1e5 && eD > 0 ? eD / eT : (0.15 * p.eingabe + 0.82 * p.cache + 0.03 * p.ausgabe) / 1e6;
  return { dollar: Math.round(tokens * jeToken * 100) / 100, anfragen: Math.max(1, Math.round(tokens / (eA >= 20 ? eT / eA : 38000))) };
}
const startWerte = () => { const s = cfg.startWerte || {}; const z = (x) => (Number.isFinite(+x) && +x > 0 ? +x : 0); return { dollar: z(s.dollar), tokens: z(s.tokens), anfragen: z(s.anfragen) }; };
function gespartJetzt() {
  // die Startwerte stecken anteilig in gespartIn() der Text-Bereiche
  return (cfg.gespartAlt || 0) + Object.keys(KOSTEN_BEREICHE).reduce((a, k) => a + gespartIn(k), 0);
}
// welcher Bereich bekommt die Tokens: Terminal = Coding, Cowork je nach Rolle der Antwort
function kostenBereichFuer(s) {
  if (/^app~/.test(s.tab || '') || s.tab === 'artex') return 'apps';
  if (s.tab !== 'chat') return 'coding';
  const r = typeof chat !== 'undefined' && chat.antwort && chat.antwort.rolle;
  return r === 'coder' ? 'coding' : r === 'denker' ? 'denken' : 'chat';
}
function setzeKosten(k, patch) {
  cfg.kosten = { ...(cfg.kosten || {}), [k]: { ...kostenBereich(k), ...patch } };
  window.api.setConfig({ kosten: { [k]: cfg.kosten[k] } });
}
window.api.onKosten((z) => { cfg.medienZaehler = z; zeichneLeiste(); if (!$('#preise').classList.contains('versteckt')) zeichnePreise(); });
function tokenAnteile(m, s) {
  const neu = s.neu != null ? s.neu : Math.max(0, s.eingabe - m.vorherEingabe);
  return { neu, cache: Math.max(0, s.eingabe - neu), ausgabe: s.ausgabe || 0 };
}

window.api.onZoom((z) => hinweis('Interface size ' + z + ' % · Ctrl 0 = automatic'));
window.api.onStat((s) => {
  const m = messwerte(s.tab);
  const jetzt = Date.now();
  if (s.phase === 'start') {
    // Ein "Turn" = alles von deiner Eingabe (Enter) bis zur naechsten, inkl. Tool-Pausen dazwischen.
    // Ohne neue Eingabe beginnt ein neuer Turn erst nach 2 min Ruhe.
    const ruhe = m.runde && m.runde.ende && !m.aktiv.size ? jetzt - m.runde.ende : 0;
    // Enter im passenden Terminal (Cowork merkt sich 'chat'; seine Anfragen laufen teils unter eigenen Kennungen)
    const neu = neueEingabe.has(s.tab) || (neueEingabe.has('chat') && !agentMitKennung(s.tab));
    if (!m.runde || neu || ruhe > 120000) m.runde = { start: jetzt, ende: null };
    else m.runde.ende = null;
    neueEingabe.delete(agentMitKennung(s.tab) ? s.tab : 'chat');
    m.aktiv.set(s.id, { id: s.id, t0: s.t0, erstes: null, tokens: 0, tps: null });
    m.model = s.backend + ',' + s.model;
  } else if (s.phase === 'erstes' && m.aktiv.has(s.id)) {
    m.aktiv.get(s.id).erstes = s.ttft;
  } else if (s.phase === 'lauf' && m.aktiv.has(s.id)) {
    const l = m.aktiv.get(s.id);
    l.tokens = s.tokens;
    l.tps = s.tps;
    // Spitze schiebt sich live mit, sobald die Geschwindigkeit drueber geht (erst nach 40 Token Token-fuer-Token, sonst zappelt der Anfang)
    if (s.tps && s.tokens >= 40) m.spitze = Math.max(m.spitze, s.tps);
  } else if (s.phase === 'ende') {
    m.aktiv.delete(s.id);
    if (m.runde && !m.aktiv.size) m.runde.ende = jetzt;
    // Spitze nur aus der Endauswertung (die filtert am Stueck gelieferte Tool-Aufrufe heraus)
    if (s.status === 'ok' && s.tps && s.ausgabe > 20) m.spitze = Math.max(m.spitze, s.tps);
    // ohne verlaessliche Geschwindigkeit (Antwort kam am Stueck) den letzten Wert stehen lassen
    if (!s.tps && m.letzte && m.letzte.tps) s.tps = m.letzte.tps;
    // kurze Hintergrund-Anfragen (Titel usw.) ueberschreiben nicht die Hauptwerte
    const klein = s.ausgabe < 8 && m.letzte && m.letzte.status === 'ok';
    if (!klein || s.status !== 'ok') m.letzte = s;
    if (s.status === 'ok') {
      m.zuletzt = jetzt;
      if (s.eingabe && !istWolkeId(m.model)) {
        const t = tokenAnteile(m, s), k = kostenBereichFuer(s), summe = kostenBereich(k).tokens;
        setzeKosten(k, { tokens: { neu: summe.neu + t.neu, cache: summe.cache + t.cache, ausgabe: summe.ausgabe + t.ausgabe } });
        const p = kostenBereich(k).preis;
        window.api.statistikZaehle({ tokens: t.neu + t.cache + t.ausgabe, ausgabe: t.ausgabe, model: m.model, bereich: k, denken: Math.round(t.ausgabe * Math.min(1, s.denkAnteil || 0)), dollar: (t.neu * p.eingabe + t.cache * p.cache + t.ausgabe * p.ausgabe) / 1e6 });
        m.vorherEingabe = s.eingabe;
      }
    }
  }
  zeichneLeiste();
});

const dauer = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const vor = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
const schoeneSkala = (v) => { for (const x of [50, 100, 150, 200, 300, 400, 500, 1000]) if (v <= x) return x; return Math.ceil(v / 500) * 500; };

function zeichneLeiste() {
  const m = stats.get(aktiveKennung());
  const leiste = $('#leiste');
  const l = hauptLauf(m);
  const e = m && m.letzte;
  leiste.classList.toggle('laeuft', !!(l && l.erstes != null));
  leiste.classList.toggle('prefill', !!(l && l.erstes == null));
  leiste.classList.toggle('fehler', !l && !!e && e.status === 'fehler');

  let jetztTps = null;
  if (l) {
    jetztTps = l.erstes == null ? null : l.tps;
    $('#tps').textContent = l.erstes == null ? '…' : zahl(l.tps, 1);
    $('#l-erstes').textContent = l.erstes == null ? 'Reading prompt' : 'First token';
    $('#erstes').textContent = zahl(l.erstes == null ? (Date.now() - l.t0) / 1000 : l.erstes, 1) + 's';
    $('#ausgabe').textContent = zahl(l.tokens) + ' tok';
    if (e) $('#prefill').textContent = e.prefill ? zahl(e.prefill) + ' tok/s' : e.eingabe ? 'cached' : '–';
  } else if (e) {
    jetztTps = e.tps;
    $('#tps').textContent = e.status === 'fehler' ? 'Error' : zahl(e.tps, 1);
    $('#l-erstes').textContent = 'First token';
    $('#erstes').textContent = e.ttft != null ? zahl(e.ttft, 1) + 's' : '–';
    $('#prefill').textContent = e.prefill ? zahl(e.prefill) + ' tok/s' : e.eingabe ? 'cached' : '–';
    $('#ausgabe').textContent = zahl(e.ausgabe) + ' tok';
    leiste.title = e.meldung ? 'Last error: ' + e.meldung : '';
  } else {
    for (const id of ['#tps', '#erstes', '#prefill', '#ausgabe']) $(id).textContent = '–';
    $('#l-erstes').textContent = 'First token';
    leiste.title = '';
  }

  // Tacho mit Spitzenwert
  const spitze = m ? m.spitze : 0;
  const skala = schoeneSkala(Math.max(50, spitze * 1.15, jetztTps || 0));
  $('#skala-max').textContent = skala;
  $('#skala-mitte').textContent = skala / 2;
  $('#tacho-b').style.width = Math.min(100, ((jetztTps || 0) / skala) * 100) + '%';
  $('#spitze-m').style.display = spitze ? 'block' : 'none';
  $('#spitze-m').style.left = (spitze / skala) * 100 + '%';
  const st = $('#spitze-text');
  st.innerHTML = '';
  if (spitze) {
    const sp = document.createElement('span');
    sp.textContent = 'peak ~' + zahl(spitze, 1);
    sp.style.left = Math.min(80, Math.max(20, (spitze / skala) * 100)) + '%';
    st.appendChild(sp);
  }

  // Runde + letzte Antwort
  const r = m && m.runde;
  $('#runde').textContent = r ? dauer((r.ende || Date.now()) - r.start) : '–';
  $('#letzte').textContent = m && m.zuletzt && !l ? 'Last reply ' + vor(Date.now() - m.zuletzt) : '';

  // Prompt / Kontext
  const inApp = !!appKennung();
  // ARTEX: bis zur ersten Anfrage das Modell aus seinem Standard-Profil zeigen
  const modelId = inApp ? (m && m.model) || (ansicht === 'artex' && artexProfil && artexProfil.model ? (artexProfil.backend || 'lmstudio') + ',' + artexProfil.model : '') : imChat() ? aktuellesModell() || '' : sitzung && KONTO[sitzung.tool] ? (m && m.model) || '' : (sitzung && sitzung.tool !== 'shell' && sitzung.model) || (m && m.model) || '';
  const wolke = istWolkeId(modelId);
  const name = modelId.replace(/^[a-z]+,/, '');
  const backend = BACKEND_NAME[backendVon(modelId)] || 'Ollama';
  const ausListe = liste && alleModelle().find((x) => x.id === modelId);
  const geladen = wolke ? { cloud: true } : (status.loaded || []).find((x) => x.name === name) || (ausListe && ausListe.loaded ? { ctx: ausListe.ctx } : null);
  const ctx = (geladen && geladen.ctx) || (ausListe && ausListe.ctx) || null;
  if (e && e.eingabe) {
    $('#kontext').textContent = ctx ? `${zahl(e.eingabe)} / ${kurz(ctx)}` : zahl(e.eingabe) + ' tok';
    const p = ctx ? Math.min(1, (e.eingabe + (e.ausgabe || 0)) / ctx) : 0;
    $('#kontext-b').style.width = p * 100 + '%';
    $('#kontext-b').className = p > 0.85 ? 'voll' : p > 0.6 ? 'warn' : '';
  } else {
    $('#kontext').textContent = ctx ? `0 / ${kurz(ctx)}` : '–';
    $('#kontext-b').style.width = '0';
  }

  // Kopfzeile + Knoepfe
  const kurzName = modellAnzeige(modelId);
  if (modelId) {
    const teile = [ausListe && ausListe.params, ausListe && ausListe.quant].filter(Boolean).join(', ');
    const gpuName = status.gpu && !wolke ? status.gpu.name.replace(/^NVIDIA (GeForce )?/, '') : '';
    $('#modell-info').textContent = kurzName + (teile ? ', ' + teile : '');
    const i = document.createElement('i');
    i.textContent = `  on ${backend}${gpuName ? ' · ' + gpuName : ''}${geladen ? '' : ' · not loaded'}`;
    $('#modell-info').append(i);
  } else {
    $('#modell-info').textContent = inApp ? 'This app hasn’t asked a local model yet – its speed shows up here when it does'
      : sitzung && sitzung.tool === 'shell' ? 'PowerShell · no model'
      : sitzung && sitzung.tool === 'glowline' ? 'Glowline Code · Cowork picks the right model for each message'
      : sitzung && KONTO[sitzung.tool] ? `${WERKZEUG_NAME[sitzung.tool]} · own ${KONTO[sitzung.tool]}, models chosen inside it` : 'No model active';
  }
  $('#tool-name').textContent = ansicht === 'artex' ? 'ARTEX' : ansicht === 'apps' ? 'Apps' : ansicht === 'studio' ? 'Studio · ' + BEREICHE[sz.bereich].name : ansicht === 'chat' ? 'Cowork' : sitzung ? WERKZEUG_NAME[sitzung.tool] : 'Tool';
  $('#modell-name').textContent = modelId ? kurzName : inApp ? 'no model' : sitzung && KONTO[sitzung.tool] && !imChat() && ansicht === 'terminal' ? 'own account'
    : sitzung && sitzung.tool === 'glowline' && !imChat() && ansicht === 'terminal' ? 'Auto' : 'no model';
  $('#modell-chip').title = (modelId || '') + '\nClick: manage models';
  $('#modell-punkt').classList.toggle('an', !!geladen);

  $('#gespart').textContent = zahl(gespartJetzt(), 2) + ' $';
  $('#f-gespart').title = 'Saved costs: what the same work would have cost in the cloud\n'
    + Object.entries(KOSTEN_BEREICHE).map(([k, b]) => `${b.name}: ${zahl(gespartIn(k), 2)} $ (vs. ${kostenBereich(k).preis.name || 'your model'})`).join('\n')
    + '\nClick to choose the models or enter your own prices';
}

// ---------------- Vergleichsmodell fuer "Saved" ----------------
$('#f-gespart').addEventListener('click', () => {
  const offen = !$('#preise').classList.contains('versteckt');
  schliesseMenues();
  if (offen) return;
  const r = $('#f-gespart').getBoundingClientRect();
  $('#preise').style.left = Math.max(16, Math.min(window.innerWidth - 396, r.left - 20)) + 'px';
  $('#preise').classList.remove('versteckt');
  zeichnePreise();
});

let kostenTab = 'coding';
function zeichnePreise() {
  const k = kostenTab, b = KOSTEN_BEREICHE[k], x = kostenBereich(k), p = x.preis;
  const tabs = $('#p-tabs');
  tabs.innerHTML = '';
  for (const [id, t] of Object.entries(KOSTEN_BEREICHE)) {
    const e = elem('button', id === k ? 'an' : null, t.name);
    e.title = t.info || '';
    e.addEventListener('click', () => { kostenTab = id; zeichnePreise(); });
    tabs.appendChild(e);
  }
  const text = b.art === 'text';
  $('#p-titel').textContent = text ? `${b.name}: compare with` : `${b.name}: compare with (price ${b.einheit})`;
  $('#p-einheit').textContent = text ? 'Name and price per 1M tokens (USD)' : `Name and price ${b.einheit} (USD)`;
  $('#p-text').classList.toggle('versteckt', !text);
  $('#p-medien').classList.toggle('versteckt', text);
  const box = $('#p-liste');
  box.innerHTML = '';
  const liste = text ? PREIS_MODELLE : b.liste;
  const gleich = (m) => (text ? m.eingabe === p.eingabe && m.cache === p.cache && m.ausgabe === p.ausgabe : m.je === p.je);
  const aktiv = liste.find((m) => m.id === x.modell && gleich(m));
  for (const m of [...liste, { id: 'eigen', name: 'Your own model' }]) {
    const e = elem('button', 'p-modell' + ((aktiv ? aktiv.id === m.id : m.id === 'eigen') ? ' an' : ''));
    e.append(elem('b', null, m.name), elem('small', null, m.id === 'eigen' ? 'enter name and price below' : text ? `${m.eingabe} $ in · ${m.ausgabe} $ out` : `${m.je} $ ${b.einheit.replace('per ', '/ ')}`));
    e.addEventListener('click', () => {
      if (m.id === 'eigen') { setzeKosten(k, { modell: 'eigen', preis: { ...p, name: aktiv ? 'My model' : p.name } }); zeichnePreise(); zeichneLeiste(); (text ? $('#p-name') : $('#p-mname')).select(); return; }
      setzeKosten(k, { modell: m.id, preis: text ? { name: m.name, eingabe: m.eingabe, cache: m.cache, ausgabe: m.ausgabe } : { name: m.name, je: m.je } });
      zeichnePreise();
      zeichneLeiste();
    });
    box.appendChild(e);
  }
  const felder = text ? [['#p-name', 'name'], ['#p-eingabe', 'eingabe'], ['#p-cache', 'cache'], ['#p-ausgabe', 'ausgabe']] : [['#p-mname', 'name'], ['#p-je', 'je']];
  for (const [id, f] of felder) if (document.activeElement !== $(id)) $(id).value = p[f] ?? '';
  const z = medienZaehler();
  $('#p-summe').textContent = (text
    ? (() => { const sa = startAnteil(k); return `${kurz(x.tokens.neu + sa.neu)} new · ${kurz(x.tokens.cache + sa.cache)} cached · ${kurz(x.tokens.ausgabe + sa.ausgabe)} output tokens`; })()
    : b.zaehler === 'bild' ? `${z.bild} images made` : b.zaehler === 'videoSek' ? `${z.videoSek} s of video made` : `${kurz(z.zeichen)} characters spoken`) + ` · ${zahl(gespartIn(k), 2)} $`;
  $('#p-gesamt').textContent = `Total saved: ${zahl(gespartJetzt(), 2)} $`;
}

for (const [id, f] of [['#p-name', 'name'], ['#p-eingabe', 'eingabe'], ['#p-cache', 'cache'], ['#p-ausgabe', 'ausgabe'], ['#p-mname', 'name'], ['#p-je', 'je']]) {
  $(id).addEventListener('input', () => {
    const v = f === 'name' ? $(id).value.slice(0, 40) : Math.max(0, parseFloat($(id).value) || 0);
    setzeKosten(kostenTab, { modell: 'eigen', preis: { ...kostenBereich(kostenTab).preis, [f]: v } });
    zeichnePreise();
    zeichneLeiste();
  });
}

$('#p-reset').addEventListener('click', () => {
  const b = $('#p-reset');
  if (!b.classList.contains('sicher')) {
    b.classList.add('sicher');
    b.textContent = 'Click again to reset all';
    setTimeout(() => { b.classList.remove('sicher'); b.textContent = 'Reset counter'; }, 3000);
    return;
  }
  b.classList.remove('sicher');
  b.textContent = 'Reset counter';
  for (const k of Object.keys(KOSTEN_BEREICHE)) if (KOSTEN_BEREICHE[k].art === 'text') setzeKosten(k, { tokens: { ...LEER } });
  cfg.medienZaehler = { bild: 0, videoSek: 0, zeichen: 0 };
  cfg.gespartAlt = 0;
  window.api.setConfig({ medienZaehler: cfg.medienZaehler, gespartAlt: 0 });
  zeichnePreise();
  zeichneLeiste();
});

// Laufende Zeiten hochzaehlen
let takt = 0;
setInterval(() => {
  if (document.hidden) return;
  const m = stats.get(aktiveKennung());
  if (m && (m.aktiv.size || (m.zuletzt && ++takt % 4 === 0))) zeichneLeiste();
}, 250);

window.api.onVollbild((an) => { document.body.classList.toggle('vollbild', an); ampelTitel(); try { fit.fit(); } catch {} });

window.api.onStatus((s) => {
  status = s;
  // nur anzeigen, was laeuft; laeuft keiner, ein kurzer Hinweis
  $('#b-ollama').classList.toggle('an', s.ollama);
  $('#b-lmstudio').classList.toggle('an', s.lmstudio);
  $('#b-ollama').classList.toggle('versteckt', !s.ollama);
  $('#b-lmstudio').classList.toggle('versteckt', !s.lmstudio);
  $('#b-keiner').classList.toggle('versteckt', !!(s.ollama || s.lmstudio));
  if (s.gpu) {
    $('#f-vram').title = s.gpu.name + ' – Grafikspeicher';
    $('#vram').textContent = `${zahl(s.gpu.used / 1024, 1)} / ${zahl(s.gpu.total / 1024, 1)} GB`;
    const p = s.gpu.used / s.gpu.total;
    $('#vram-b').style.width = p * 100 + '%';
    $('#vram-b').className = p > 0.92 ? 'voll' : p > 0.75 ? 'warn' : '';
    $('#strom').textContent = s.gpu.power != null && isFinite(s.gpu.power) ? `${zahl(s.gpu.power)} W` : s.gpu.util + ' %';
  }
  const m = stats.get(aktiveKennung());
  if (!m || !m.aktiv.size) zeichneLeiste();
});

// ---------------- Start ----------------
(async () => {
  cfg = await window.api.getConfig();
  vierterPunktAn(cfg.vollbildPunkt !== 'aus');
  ampelSeite(cfg.ampelSeite);
  durchsichtAnwenden();
  helligkeitAnwenden();
  designAnwenden();
  verlaufZeigen(!TESTMODUS && vlCfg().offen);
  ordneMenue();
  // Umstellung von altem "gespart"-Betrag auf Token-Zaehler: der bisherige Betrag bleibt erhalten
  if (!cfg.tokens && !cfg.kosten) {
    cfg.gespartAlt = cfg.gespart || 0;
    window.api.setConfig({ gespartAlt: cfg.gespartAlt });
  }
  // Umstellung auf Bereiche (3.3): bisheriger Zaehler + Vergleichsmodell werden "Coding"
  if (!cfg.kosten) {
    const alt = { tokens: cfg.tokens || { ...LEER } };
    if (cfg.preise) { alt.preis = { name: cfg.preise.name, eingabe: cfg.preise.eingabe, cache: cfg.preise.cache, ausgabe: cfg.preise.ausgabe }; alt.modell = cfg.preisModell || 'eigen'; }
    cfg.kosten = { coding: { ...kostenBereich('coding'), ...alt } };
    window.api.setConfig({ kosten: cfg.kosten });
  }
  for (const a of agenten) a.term.options.fontSize = cfg.fontSize || 14;
  fitAlle();
  liste = await window.api.models().catch(() => null);
  // Kein (oder ein nicht mehr vorhandenes) Standardmodell: erst ein geladenes, sonst das erste verfuegbare nehmen
  if (liste && !alleModelle().some((m) => m.id === cfg.defaultModel)) {
    cfg.defaultModel = (await standardModell()) || '';
  }
  zeichneLeiste();
  window.glowlineBereit = true;
  zeichneAgenten();
  if (!TESTMODUS) startAnsicht();
  // erster Start ohne ein einziges Modell: den Einrichtungs-Assistenten anbieten
  if (!TESTMODUS && !cfg.einrichtung && liste && !liste.ollama.models.length && !liste.lmstudio.models.length && !(await window.api.linkStand().catch(() => ({}))).app) zeigeEinrichtung();
})();

// ---------- Auto-Update: Chip unten rechts ----------
let updStand = null;
function zeigeUpdate(s) {
  if (!s) return;
  updStand = s;
  const chip = $('#update-chip');
  if (!chip) return;
  const zeigen = !!s.neu && s.modus !== 'aus';
  chip.classList.toggle('versteckt', !zeigen);
  if (!zeigen) return;
  if (s.bereit && updateGewollt) { updateGewollt = false; updatePopup(s, true); } else updatePopup(s);
  // kurz halten, damit der Knopf nicht breiter ist als Werkzeug/Modell daneben – die Version steht im Tooltip
  $('#update-text').textContent = s.laedt ? `Update ${s.gesamt ? Math.floor((s.geladen / s.gesamt) * 100) : 0}%` : s.bereit ? 'Restart' : 'Update';
  chip.title = 'Glowline ' + s.neu + '\n\n' + (s.fehler ? s.fehler + '\n\n' : '') + (s.bereit ? 'Downloaded and checked. Click to install – Glowline asks before it restarts. Or it installs by itself when you quit.' : 'Click to download Glowline ' + s.neu + ' – it asks you before it restarts') + ((s.punkte || []).length ? '\n\nWhat\'s new:\n' + s.punkte.filter((p) => !p.startsWith('  ')).map((p) => '• ' + p).join('\n') : '');
}
// Pop-up "New update available": einmal pro Version (und nochmal, wenn es fertig geladen ist)
let updateGewollt = false; // Nutzer hat "Update" geklickt: wenn es fertig geladen ist, Fenster zum Bestaetigen zeigen
function updatePopup(s, zwingen) {
  const pop = $('#update-pop');
  const merk = s.neu + (s.bereit ? '-bereit' : '');
  if (s.laedt || (!zwingen && (cfg.updateGesehen === merk || (cfg.updateGesehen === s.neu && !s.bereit)))) return;
  $('#up-titel').textContent = s.bereit ? `Glowline ${s.neu} is ready to install` : `New update available: Glowline ${s.neu}`;
  const neu = (s.punkte || []).map((p) => (p.startsWith('  ') ? '\u2003\u2003' + p.trim() : '•  ' + p)).join('\n');
  $('#up-text').textContent = (neu ? 'What’s new:\n' + neu + '\n\n' : '') + (s.bereit ? 'Downloaded and checked. Glowline closes and restarts to install it – your chats and settings stay. Or click “Later”: it installs by itself next time you quit Glowline.' : 'You have ' + s.version + '. “Download” loads it in the background – Glowline asks you again before it restarts.');
  $('#up-los').textContent = s.bereit ? 'Restart now' : 'Download';
  pop.dataset.merk = merk;
  pop.classList.remove('versteckt');
}
function updatePopupZu() {
  const pop = $('#update-pop');
  pop.classList.add('versteckt');
  cfg.updateGesehen = pop.dataset.merk;
  window.api.setConfig({ updateGesehen: cfg.updateGesehen });
}
$('#up-zu').addEventListener('click', updatePopupZu);
$('#up-spaeter').addEventListener('click', updatePopupZu);
$('#up-los').addEventListener('click', () => {
  const bereit = updStand && updStand.bereit;
  updatePopupZu();
  if (bereit) updateInstallieren(); else $('#update-chip').click();
});
// erst nach "Restart now": installieren und neu starten
async function updateInstallieren() {
  hinweis('Installing the update – Glowline restarts in a moment');
  const s = await window.api.updateJetzt();
  if (s && s.fehler) hinweis(s.fehler);
}
window.api.onUpdate(zeigeUpdate);
window.api.updateStand().then(zeigeUpdate).catch(() => {});
// Knopf "Update": laedt nur. Fertig geladen kommt ein Fenster – Glowline startet erst nach "Restart now" neu.
$('#update-chip').addEventListener('click', async () => {
  if (!updStand || updStand.laedt) return;
  if (updStand.bereit) return updatePopup(updStand, true);
  updateGewollt = true;
  hinweis('Downloading the update – Glowline asks you before it restarts');
  const s = await window.api.updateLaden();
  if (s && s.fehler) { updateGewollt = false; hinweis(s.fehler); }
});

// ---------- Leiste unten einpassen ----------
// Reicht der Platz nicht (z. B. wenn der Download- oder Update-Knopf dazukommt), fallen erst die unwichtigsten Werte weg –
// die Knoepfe rechts (Werkzeug, Modell, Zahnrad) bleiben immer ganz zu sehen
const LEISTE_WEG = ['#f-strom', '.feld:has(#runde)', '#f-gespart', '.feld:has(#prefill)', '.feld:has(#ausgabe)', '#f-vram', '.feld:has(#erstes)', '.feld:has(#kontext)', '.tacho', '.feld.gross'];
function leisteEinpassen() {
  const w = $('#leiste .werte');
  w.classList.remove('eng');
  for (const e of w.querySelectorAll('.eng-weg')) e.classList.remove('eng-weg');
  const zuBreit = () => w.scrollWidth > w.clientWidth + 1;
  for (const s of LEISTE_WEG) {
    if (!zuBreit()) return;
    const e = w.querySelector(s);
    if (e) e.classList.add('eng-weg');
  }
  // immer noch zu eng (sehr schmales Fenster): die Knopf-Texte werden gekuerzt
  if (zuBreit()) w.classList.add('eng');
}
{
  let geplant = false;
  const bald = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; leisteEinpassen(); }); } };
  const w = $('#leiste .werte');
  const mo = new MutationObserver(bald);
  // Zahlen und Knopf-Texte aendern sich; die Knoepfe kommen und gehen (Klasse "versteckt")
  mo.observe(w, { subtree: true, childList: true, characterData: true });
  for (const c of w.querySelectorAll('.chip')) mo.observe(c, { attributes: true, attributeFilter: ['class'] });
  mo.observe(document.body, { attributes: true, attributeFilter: ['data-ansicht'] });
  window.addEventListener('resize', bald);
  bald();
}

// ⚙ Settings → General: Aussehen der Bubble mit kleinen Skizzen, Klick spielt sie gleich einmal vor
function blaseStile() {
  const box = elem('div', 'sa-wahlen');
  const jetzt = cfg.blaseStil === 'tropfen' ? 'tropfen' : 'insel';
  for (const [stil, name, info] of [['insel', 'Island', 'Grows out of the top edge of the screen'], ['tropfen', 'Drop', 'Falls down from the top and floats']]) {
    const b = elem('button', 'sa-wahl blase-wahl' + (stil === jetzt ? ' an' : ''));
    b.dataset.stil = stil;
    b.title = info + ' – click to see it';
    const mini = elem('span', 'sa-mini bl-' + stil);
    mini.append(elem('i', 'k'));
    b.append(mini, elem('span', null, name));
    b.addEventListener('click', () => {
      cfg.blaseStil = stil;
      window.api.setConfig({ blaseStil: stil });
      hinweis('Bubble design: ' + name + ' – ' + info.toLowerCase());
      window.api.blaseVorschau(stil);
      zeichneEinstellungen();
    });
    box.appendChild(b);
  }
  return box;
}

// Klick auf die Bubble oben am Bildschirm: Glowline kommt nach vorne – hier noch den passenden Bereich zeigen
window.api.onBlaseOeffnen((tab) => {
  if (tab === 'chat') zeigeWorkspace();
  else if (agentMitKennung(tab)) { zeigeTerminal(); waehleAgent(agentMitKennung(tab), true); }
});
