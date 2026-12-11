// Agent-Leiste (Seitenleiste links, ueber dem Verlauf) und Aufleuchten: wer braucht dich, wer arbeitet, wer ist fertig.
// Der Zustand kommt aus main (agenten:zustand, je Tab): frage | arbeitet | ruhe. "Fertig" heisst: hat gearbeitet und ist
// jetzt ruhig – bis man ihn angeschaut hat. Dazu die Helfer, ueber die main die Bridge (glowline-agents) bedient.
const AG_GRUPPEN = [['frage', 'Needs you'], ['arbeitet', 'Working'], ['fertig', 'Done'], ['ruhe', 'Idle']];
let agZustand = {};
let agGemeldet = '';
let agBild = '';
let agAutoAuf = false; // die Leiste geht einmal von selbst auf, wenn der zweite Agent dazukommt

const agentSichtbar = (a) => ansicht === 'terminal' && (!agentZoom || agentZoom === a) && document.hasFocus();
const agentArt = (a) => { const z = a.zustand || { art: 'ruhe' }; return z.art === 'ruhe' && a.ungelesen ? 'fertig' : z.art; };
function agDauer(seit) {
  const s = Math.max(0, Math.floor((Date.now() - seit) / 1000));
  return s < 3600 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
}

window.api.onAgentZustand((z) => {
  agZustand = z || {};
  for (const a of agenten) {
    const neu = (a.sitzung && a.sitzung.kennung && agZustand[a.sitzung.kennung]) || { art: 'ruhe' };
    const alt = a.zustand || { art: 'ruhe' };
    // fertig geworden, waehrend man woanders war: gruener Punkt, bis man hinschaut
    if (alt.art === 'arbeitet' && neu.art === 'ruhe' && agenten.length > 1 && !(a === aktiv && agentSichtbar(a))) { a.ungelesen = true; a.fertigUm = Date.now(); }
    if (neu.art !== 'ruhe') a.ungelesen = false;
    a.zustand = neu;
  }
  zeichneAgentZustand();
});
function agentGesehen(a) { a.ungelesen = false; zeichneAgentZustand(); }
window.addEventListener('focus', () => { if (aktiv && aktiv.ungelesen && agentSichtbar(aktiv)) agentGesehen(aktiv); });

// von zeichneAgenten (app.js): Liste fuer die Bridge melden, Leiste beim zweiten Agent einmal aufmachen, neu zeichnen
function agentenGeaendert() {
  const l = agenten.filter((a) => a.sitzung && a.sitzung.kennung).map((a) => ({ tab: a.sitzung.kennung, name: a.name, tool: a.sitzung.tool, model: a.sitzung.model, cwd: a.sitzung.cwd }));
  const s = JSON.stringify(l);
  if (s !== agGemeldet) { agGemeldet = s; window.api.agentenMelden(l); }
  if (agenten.length > 1 && !agAutoAuf) { agAutoAuf = true; if (!vlOffen()) verlaufZeigen(true); }
  zeichneAgentZustand();
}

function agentHin(a) {
  if (ansicht !== 'terminal') zeigeTerminal();
  if (agentZoom) agentZoom = a;
  waehleAgent(a, true);
  zeichneAgenten();
}

function zeichneAgentZustand() {
  const mehrere = agenten.length > 1;
  for (const a of agenten) {
    const art = agentArt(a), z = a.zustand || {};
    a.box.dataset.zustand = mehrere ? art : '';
    if (a.reiter && a.reiter.isConnected) a.reiter.dataset.zustand = art;
    const st = a.kopf.querySelector('.agent-status');
    if (!st) continue;
    const rest = z.wartend ? '  ✉ ' + z.wartend : ''; // Nachrichten anderer Agents, die noch warten
    st.dataset.rest = rest;
    delete st.dataset.seit;
    if (art === 'frage') { st.textContent = 'needs you' + rest; st.title = z.titel || ''; }
    else if (art === 'arbeitet') { st.dataset.seit = z.seit || Date.now(); st.textContent = agDauer(+st.dataset.seit) + rest; st.title = z.unter ? '▸ ' + z.unter : 'working'; }
    else { st.textContent = (art === 'fertig' ? 'done' : '') + rest; st.title = ''; }
    if (rest) st.title += (st.title ? '\n' : '') + z.wartend + ' message(s) from other agents waiting';
  }
  // Knopf oben links: Punkt, wenn einer dich braucht und die Leiste zu ist
  $('#verlauf-knopf').classList.toggle('ruft', mehrere && !vlOffen() && agenten.some((a) => agentArt(a) === 'frage'));
  zeichneAgentLeiste();
}

function zeichneAgentLeiste() {
  const box = $('#ag-leiste'), liste = $('#ag-liste');
  const an = agenten.length > 1;
  box.classList.toggle('versteckt', !an);
  if (!an) { agBild = ''; liste.innerHTML = ''; return; }
  // nur neu bauen, wenn sich etwas geaendert hat (sonst geht ein Klick waehrend des Neubaus verloren)
  const bild = JSON.stringify(agenten.map((a) => [a.name, a.farbe, agentArt(a), a === aktiv, a.zustand, a.sitzung && [a.sitzung.tool, a.sitzung.model, a.sitzung.cwd, a.sitzung.beendet]]));
  $('#ag-zahl').textContent = agenten.length + ' running';
  if (bild === agBild) return;
  agBild = bild;
  const oben = liste.scrollTop;
  liste.innerHTML = '';
  for (const [art, titel] of AG_GRUPPEN) {
    const l = agenten.filter((a) => agentArt(a) === art);
    if (!l.length) continue;
    const g = elem('div', 'ag-gruppe', titel);
    g.dataset.art = art;
    g.append(elem('i', null, String(l.length)));
    liste.append(g);
    for (const a of l) liste.append(agentKarte(a, art));
  }
  liste.scrollTop = oben;
}

function agentKarte(a, art) {
  const z = a.zustand || {}, s = a.sitzung;
  const k = elem('div', 'ag-karte' + (a === aktiv ? ' an' : ''));
  k.dataset.zustand = art;
  k.dataset.nr = agenten.indexOf(a) + 1;
  k.style.setProperty('--agent', a.farbe);
  const z1 = elem('div', 'ag-k1');
  const rechts = elem('span');
  if (art === 'arbeitet') { rechts.dataset.seit = z.seit || Date.now(); rechts.textContent = agDauer(+rechts.dataset.seit); }
  else if (art === 'fertig' && a.fertigUm) rechts.textContent = vlZeit(a.fertigUm);
  else if (agenten.indexOf(a) < 9) rechts.textContent = 'Ctrl+' + (agenten.indexOf(a) + 1);
  const was = s ? WERKZEUG_NAME[s.tool] + (s.model && s.tool !== 'shell' ? ' · ' + modellAnzeige(s.model) : '') + (s.cwd ? ' · ' + ordnerName(s.cwd) : '') : '';
  // ruhige Agents einzeilig (Name + CLI), damit auch 16 in die Leiste passen
  const knapp = art === 'ruhe' && !(s && s.beendet) && !z.wartend;
  z1.append(elem('i', 'agent-punkt'), elem('b', null, a.name), ...(knapp && was ? [elem('em', 'ag-was', was)] : []), rechts);
  k.append(z1);
  if (!knapp && was) k.append(elem('div', 'ag-k2', was));
  if (knapp) k.classList.add('knapp');
  let unter = '';
  if (art === 'frage') unter = (z.titel || 'Needs your OK') + (z.info ? ' – ' + z.info : '');
  else if (art === 'arbeitet') unter = z.unter ? '▸ ' + z.unter : z.ki ? 'thinking…' : 'busy…';
  else if (art === 'fertig') unter = 'Finished – click to look';
  else if (s && s.beendet) unter = 'Stopped – press Enter in it to restart';
  if (z.wartend) unter += (unter ? ' · ' : '') + '✉ ' + z.wartend + ' waiting';
  if (unter) k.append(elem('div', 'ag-k3', unter));
  if (art === 'frage' && (z.optionen || []).length && s && s.kennung) {
    const wahl = elem('div', 'ag-wahl');
    z.optionen.forEach((o, i) => {
      const b = elem('button', i === 0 ? 'ja' : null, o.text);
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ok = await window.api.agentAntwort(s.kennung, o.taste);
        if (!ok) hinweis('That question is already answered');
      });
      wahl.append(b);
    });
    k.append(wahl);
  }
  k.title = a.name + (s ? '\n' + WERKZEUG_NAME[s.tool] + ' · ' + (s.cwd || '') : '');
  k.addEventListener('click', () => agentHin(a));
  return k;
}

// Zeiten (arbeitet seit …) jede Sekunde nachziehen, ohne die Karten neu zu bauen
setInterval(() => {
  for (const e of document.querySelectorAll('#ag-liste [data-seit], .agent-status[data-seit]')) e.textContent = agDauer(+e.dataset.seit) + (e.dataset.rest || '');
}, 1000);

// ---------- Bridge (main ruft das ueber executeJavaScript auf) ----------
// Bildschirm eines Agents als Text: die letzten n Zeilen ohne leere am Ende
function brueckeLesen(tab, n) {
  const a = agentMitKennung(tab);
  if (!a) return '';
  const b = a.term.buffer.active, z = [];
  for (let i = Math.max(0, b.length - n - 200); i < b.length; i++) { const l = b.getLine(i); if (l) z.push(l.translateToString(true)); }
  while (z.length && !z[z.length - 1].trim()) z.pop();
  return z.slice(-n).join('\n');
}
// Nachricht eines anderen Agents eingeben: wie eingefuegt (mehrzeilig nur, wenn das Programm Einfuegen versteht), dann Enter
// Glowline selbst tippt einen Befehl in einen ruhigen Tab (main prueft vorher: fertig, niemand tippt)
function tabBefehl(tab, text, info) {
  const a = agentMitKennung(tab);
  if (!a || !a.sitzung || a.sitzung.beendet || a.sitzung.tool !== 'claude') return false;
  window.api.write(a.sitzung.id, text);
  setTimeout(() => { if (a.sitzung && a.sitzung.kennung === tab && !a.sitzung.beendet) window.api.write(a.sitzung.id, '\r'); }, 250);
  if (info) hinweis(`${a.name}: ${info}`);
  return true;
}
function brueckeZustellen(tab, text, von) {
  const a = agentMitKennung(tab);
  if (!a || !a.sitzung || a.sitzung.beendet) return false;
  const t = a.term.modes.bracketedPasteMode ? text : text.replace(/\s*\n\s*/g, ' ');
  a.term.paste(t);
  setTimeout(() => { if (a.sitzung && a.sitzung.kennung === tab && !a.sitzung.beendet) window.api.write(a.sitzung.id, '\r'); }, 250);
  hinweis(`${von} → ${a.name}: message delivered`);
  return true;
}
