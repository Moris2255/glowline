// Menue "New agent" (Knopf + oben neben dem Verlauf, Strg+Shift+N): CLI, Modell (lokal oder Cloud/Abo), Ordner und Anzahl waehlen.
// Jeder neue Agent bekommt sein eigenes Terminal (app.js: neuerAgent); die laufenden arbeiten weiter.
const am = { tool: null, model: null, cwd: null, anzahl: 1, seite: 'lokal', suche: '' };
const AM_TOOLS = ['glowline', 'claude', 'codex', 'opencode', 'qwen', 'gemini', 'antigravity', 'copilot', 'droid', 'cline', 'shell'];
const amMenue = elem('div', 'menue versteckt');
amMenue.id = 'agent-menue';
document.body.appendChild(amMenue);
const amOffen = () => !amMenue.classList.contains('versteckt');
const istLokal = (m) => !m.wolke && !istWolkeId(m.id);
const amOhneModell = (t) => t === 'shell' || !!KONTO[t];

function oeffneAgentMenue() {
  if (amOffen()) { schliesseMenues(); return; }
  if (agenten.length >= AGENT_MAX) { hinweis(`That’s the maximum of ${AGENT_MAX} agents – close one first`); return; }
  schliesseMenues();
  if (ansicht !== 'terminal') zeigeTerminal();
  const s = sitzung || {};
  am.tool = s.tool && s.tool !== 'shell' ? s.tool : cfg.defaultTool || 'claude';
  am.model = s.tool === am.tool ? s.model : am.tool === 'glowline' ? cfg.glModell || null : cfg.defaultModel || null;
  am.cwd = s.cwd || cfg.lastDir || '';
  am.anzahl = 1;
  am.suche = '';
  am.seite = am.model && istWolkeId(am.model) ? 'wolke' : 'lokal';
  amMenue.classList.remove('versteckt');
  amPlatz();
  $('#agent-neu').classList.add('an');
  zeichneAgentMenue();
  window.api.models().then((l) => { liste = l; if (amOffen()) zeichneAgentMenue(); }).catch(() => {});
}
window.oeffneAgentMenue = oeffneAgentMenue;
// unter dem Knopf +, aber immer ganz im Fenster (Knopf sitzt je nach Ampel-Seite links oder rechts)
function amPlatz() {
  const k = $('#agent-neu').getBoundingClientRect();
  const b = amMenue.offsetWidth || 400;
  amMenue.style.top = Math.round(k.bottom + 6) + 'px';
  amMenue.style.right = '';
  amMenue.style.left = Math.round(Math.min(Math.max(8, k.left - 8), innerWidth - b - 8)) + 'px';
}
window.addEventListener('resize', () => { if (amOffen()) amPlatz(); });

function amModelle() {
  const alle = alleModelle().filter((m) => (am.seite === 'wolke' ? !istLokal(m) : istLokal(m)));
  const such = am.suche.trim().toLowerCase();
  const l = alle.filter((m) => !such || (m.name + ' ' + m.id).toLowerCase().includes(such));
  // Favoriten und geladene zuerst
  return l.sort((a, b) => (+fav().includes(b.id) - +fav().includes(a.id)) || (b.loaded - a.loaded) || anzeigeName(a.name).name.localeCompare(anzeigeName(b.name).name, 'en', { sensitivity: 'base' }));
}

function zeichneAgentMenue() {
  const scroll = (amMenue.querySelector('.am-modelle') || {}).scrollTop || 0;
  amMenue.innerHTML = '';
  const kopf = elem('div', 'am-kopf');
  kopf.append(elem('b', null, 'New agent'), elem('span', 'am-leise', `${agenten.length} running · up to ${AGENT_MAX}`));
  amMenue.append(kopf);

  // CLI
  amMenue.append(elem('div', 'm-gruppe', 'CLI'));
  const tools = elem('div', 'am-tools');
  for (const t of AM_TOOLS) {
    const b = elem('button', 'am-tool' + (t === am.tool ? ' an' : ''), WERKZEUG_NAME[t]);
    b.dataset.tool = t;
    b.addEventListener('click', () => {
      am.tool = t;
      if (t === 'glowline') am.model = cfg.glModell || null;
      else if (!am.model && !amOhneModell(t)) am.model = cfg.defaultModel || null;
      zeichneAgentMenue();
    });
    tools.append(b);
  }
  amMenue.append(tools);

  // Modell
  amMenue.append(elem('div', 'm-gruppe', 'Model'));
  if (amOhneModell(am.tool)) {
    amMenue.append(elem('div', 'am-hinweis', am.tool === 'shell' ? 'PowerShell needs no model.' : `${WERKZEUG_NAME[am.tool]} uses your ${KONTO[am.tool]} and picks its models itself.`));
  } else {
    const zeile = elem('div', 'am-modellkopf');
    zeile.append(seitenWahl(am.seite, (s) => { am.seite = s; zeichneAgentMenue(); }));
    const such = elem('input', 'am-suche');
    such.placeholder = 'Filter';
    such.spellcheck = false;
    such.value = am.suche;
    such.addEventListener('input', () => { am.suche = such.value; zeichneAgentModelle(); });
    such.addEventListener('keydown', (e) => e.stopPropagation());
    zeile.append(such);
    amMenue.append(zeile);
    const box = elem('div', 'am-modelle');
    amMenue.append(box);
    zeichneAgentModelle();
    box.scrollTop = scroll;
  }

  // Ordner
  amMenue.append(elem('div', 'm-gruppe', 'Folder'));
  const ord = elem('div', 'am-ordner');
  const pfad = elem('span', 'am-pfad', String(am.cwd || '~').replace(/^C:\\Users\\[^\\]+/i, '~'));
  pfad.title = am.cwd || '';
  const wahl = elem('button', 'm-knopf', 'Change…');
  wahl.addEventListener('click', async () => {
    const p = await window.api.pickDir(am.cwd || cfg.lastDir);
    if (p) { am.cwd = p; zeichneAgentMenue(); }
  });
  ord.append(pfad, wahl);
  amMenue.append(ord);

  // Anzahl + Start
  const fuss = elem('div', 'am-fuss');
  const frei = AGENT_MAX - agenten.length;
  am.anzahl = Math.max(1, Math.min(am.anzahl, frei));
  const zahl = elem('div', 'am-anzahl');
  const minus = elem('button', null, '−'), plus = elem('button', null, '+');
  const wert = elem('b', null, '× ' + am.anzahl);
  minus.disabled = am.anzahl <= 1;
  plus.disabled = am.anzahl >= frei;
  minus.title = plus.title = 'How many agents with these settings';
  minus.addEventListener('click', () => { am.anzahl--; zeichneAgentMenue(); });
  plus.addEventListener('click', () => { am.anzahl++; zeichneAgentMenue(); });
  zahl.append(minus, wert, plus);
  const los = elem('button', 'am-los', am.anzahl > 1 ? `Start ${am.anzahl} agents` : 'Start agent');
  los.addEventListener('click', starteAgentenAusMenue);
  fuss.append(zahl, elem('span', 'platz'), los);
  amMenue.append(fuss);
  if (am.anzahl > 1 && !amOhneModell(am.tool) && am.model && !istWolkeId(am.model)) {
    amMenue.append(elem('div', 'am-hinweis klein', 'Agents on the same local model share it – they answer at the same time only if Ollama or LM Studio runs several requests in parallel.'));
  }
}

function zeichneAgentModelle() {
  const box = amMenue.querySelector('.am-modelle');
  if (!box) return;
  box.innerHTML = '';
  if (!liste) { box.append(elem('div', 'm-leer', 'Loading models…')); return; }
  if (am.tool === 'glowline') {
    const auto = elem('button', 'am-modell' + (!am.model ? ' an' : ''));
    auto.append(elem('span', 'm-name', 'Auto'), elem('span', 'm-info', 'Cowork picks the model for each message'));
    auto.addEventListener('click', () => { am.model = null; zeichneAgentModelle(); });
    box.append(auto);
  }
  if (am.seite === 'wolke') {
    const k = elem('button', 'am-modell' + (am.model === 'kette,auto' ? ' an' : ''));
    k.append(elem('span', 'm-name', 'Cloud chain'), elem('span', 'm-info', 'free cloud models, one after another'));
    k.addEventListener('click', () => { am.model = 'kette,auto'; zeichneAgentModelle(); });
    box.append(k);
  }
  const l = amModelle();
  for (const m of l.slice(0, am.suche ? 300 : 80)) {
    const b = elem('button', 'am-modell' + (m.id === am.model ? ' an' : ''));
    b.title = m.id;
    const an = anzeigeName(m.name);
    const name = elem('span', 'm-name', m.wolke ? m.name : an.name);
    if (fav().includes(m.id)) name.prepend(elem('span', 'am-stern', '★ '));
    const info = m.wolke ? (BACKEND_NAME[backendVon(m.id)] || 'cloud') : [m.loaded ? 'loaded' : null, m.params, m.size ? gb(m.size) : null].filter(Boolean).join(' · ');
    b.append(elem('span', 'punkt' + (m.loaded ? ' an' : '')), name, elem('span', 'm-info', info));
    b.addEventListener('click', () => { am.model = m.id; zeichneAgentModelle(); });
    box.append(b);
  }
  if (!l.length) {
    if (am.seite === 'wolke' && !wolkenModelle().length) {
      const z = elem('div', 'm-leer lm-start');
      z.append(elem('span', null, 'No cloud account connected yet. '));
      const b = elem('button', 'm-knopf', 'Accounts');
      b.addEventListener('click', () => { schliesseMenues(); oeffneBib('konten'); });
      z.append(b);
      box.append(z);
    } else box.append(elem('div', 'm-leer', am.suche ? 'No match.' : am.seite === 'lokal' ? 'No local models yet – get some under ⚙ Settings → Download.' : 'No models.'));
  }
}

async function starteAgentenAusMenue() {
  if (!amOhneModell(am.tool) && am.tool !== 'glowline' && !am.model) { hinweis('Pick a model first'); return; }
  const o = { tool: am.tool, model: amOhneModell(am.tool) ? null : am.model, cwd: am.cwd };
  const n = am.anzahl;
  schliesseMenues();
  for (let i = 0; i < n && agenten.length < AGENT_MAX; i++) await neuerAgent(o);
  if (n > 1) hinweis(`${n} agents started`);
}

// Lokal | Cloud: zwei Knoepfe nebeneinander (Modell-Menue, "My models", New agent)
function seitenWahl(jetzt, wechsel) {
  const box = elem('div', 'chat-modi m-seite');
  for (const [id, name, tip] of [['lokal', 'Local', 'Models on this PC (Ollama, LM Studio)'], ['wolke', 'Cloud', 'Subscriptions, API keys and the cloud chain']]) {
    const b = elem('button', id === jetzt ? 'an' : null, name);
    b.dataset.seite = id;
    b.title = tip;
    b.addEventListener('click', (e) => { e.stopPropagation(); if (id !== jetzt) wechsel(id); });
    box.append(b);
  }
  return box;
}

$('#agent-neu').addEventListener('click', (e) => { e.stopPropagation(); oeffneAgentMenue(); });
