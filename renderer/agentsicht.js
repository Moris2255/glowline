// Subagents im Fenster – fuer jedes CLI im Tab (erkannt ueber den Mess-Proxy, agentsicht.js).
// Wie sie erscheinen, stellt man pro CLI ein (⚙ Settings → CLIs → Subagents):
//   chip  = kleiner Chip unten rechts ("2 subagents"), Klick klappt sie auf
//   split = Fenster geteilt: links der Haupt-Agent, rechts die Subagents untereinander
//   frei  = eigene kleine Fenster ueber dem Terminal, frei verschieb- und vergroesserbar
//   aus   = nichts zeigen
const saStand = new Map(); // Tab-Kennung -> { subs }
const saEingabe = new Map(); // Tab-Kennung -> Zeit der letzten Eingabe (Enter): fertige Subagents davor verschwinden
const SA_ARTEN = [
  ['chip', 'Chip', 'A small chip at the bottom shows how many are running – click it to see them'],
  ['split', 'Split view', 'The window splits: the main agent on the left, the subagents stacked on the right'],
  ['frei', 'Floating', 'Each subagent gets its own small window – drag and resize them as you like'],
  ['aus', 'Off', 'Don’t show subagents'],
];
const SA_STATUS = { laeuft: 'working', werkzeug: 'using tools', geplant: 'waiting', fertig: 'done', fehler: 'error', gestoppt: 'stopped' };
const saVorbei = (s) => ['fertig', 'fehler', 'gestoppt'].includes(s.status);
const saArt = () => (sitzung && cliWert(sitzung.tool).subagenten) || 'chip';
let saPopAuf = false;
let saLetzteArt = 'aus';

window.api.onAgenten((z) => {
  if (!z || !z.tab) return;
  saStand.set(z.tab, z);
  if (sitzung && z.tab === sitzung.kennung) zeichneSa();
});

// Flaechen im Terminal-Bereich (einmal anlegen)
const saChip = elem('button', 'sa-chip versteckt');
const saPop = elem('div', 'sa-pop versteckt');
const saSeite = elem('div', 'sa-seite versteckt');
const saFrei = elem('div', 'sa-frei versteckt');
$('#terms').append(saSeite, saFrei, saPop, saChip);
saChip.addEventListener('click', () => { saPopAuf = !saPopAuf; zeichneSa(); });
document.addEventListener('mousedown', (e) => {
  if (saPopAuf && !saPop.contains(e.target) && !saChip.contains(e.target)) { saPopAuf = false; zeichneSa(); }
});
// .term wird in der geteilten Ansicht schmaler, ohne dass sich #terms aendert
new ResizeObserver(() => { try { fit.fit(); } catch {} }).observe(el);

function saSichtbar() {
  if (!sitzung || !sitzung.kennung || typeof ansicht === 'undefined' || ansicht !== 'terminal') return [];
  const z = saStand.get(sitzung.kennung);
  if (!z || !z.subs.length) return [];
  const ein = saEingabe.get(sitzung.kennung) || 0;
  const offen = z.subs.filter((s) => !(saVorbei(s) && s.zuletzt < ein));
  if (!offen.length) return [];
  const g = Math.max(...offen.map((s) => s.gruppe));
  return offen.filter((s) => s.gruppe === g);
}

const saDauer = (s) => { const x = Math.max(0, Math.round(((saVorbei(s) ? s.zuletzt : Date.now()) - s.start) / 1000)); return x < 60 ? x + 's' : Math.floor(x / 60) + 'm ' + (x % 60) + 's'; };

// eine Karte bauen oder aktualisieren (bleibt dasselbe Element -> Scrollstand bleibt)
function saKarte(box, s, karten) {
  let k = karten.get(s.id);
  if (!k) {
    k = elem('div', 'sa-karte');
    k.dataset.id = s.id;
    const kopf = elem('div', 'sa-kopf');
    kopf.append(elem('span', 'sa-punkt'), elem('b', 'sa-nr'), elem('span', 'sa-titel'), elem('span', 'sa-status'), elem('span', 'sa-mass'));
    k.append(kopf, elem('div', 'sa-inhalt'));
    karten.set(s.id, k);
  }
  if (k.parentNode !== box) box.appendChild(k);
  k.dataset.status = s.status;
  k.querySelector('.sa-nr').textContent = 'Subagent ' + s.nr + (s.von ? '/' + s.von : '');
  const t = k.querySelector('.sa-titel');
  t.textContent = s.titel || '';
  t.title = s.titel || '';
  k.querySelector('.sa-status').textContent = SA_STATUS[s.status] || s.status;
  k.querySelector('.sa-mass').textContent = s.status === 'geplant' ? '' : saDauer(s) + (s.tokens ? ' · ' + zahl(s.tokens) + ' tok' : '');
  const inhalt = k.querySelector('.sa-inhalt');
  const unten = inhalt.scrollTop + inhalt.clientHeight >= inhalt.scrollHeight - 24;
  inhalt.textContent = '';
  if (s.status === 'geplant') inhalt.appendChild(elem('div', 'sa-leise', 'Starts when the one before is done'));
  for (const sch of (s.schritte || []).slice(-8)) {
    if (sch.text) inhalt.appendChild(elem('div', 'sa-text', sch.text));
    for (const w of sch.werkzeuge || []) {
      const z = elem('div', 'sa-werkzeug');
      z.append(elem('b', null, '▸ ' + w.name), elem('span', null, w.info ? '  ' + w.info : ''));
      inhalt.appendChild(z);
    }
  }
  if (!inhalt.childNodes.length) inhalt.appendChild(elem('div', 'sa-leise', 'Thinking…'));
  if (unten) inhalt.scrollTop = inhalt.scrollHeight;
  return k;
}
function saAufraeumen(box, karten, ids) {
  for (const [id, k] of karten) if (!ids.has(id)) { k.remove(); karten.delete(id); }
}

const saKartenPop = new Map(), saKartenSeite = new Map(), saKartenFrei = new Map();
function zeichneSa() {
  const subs = saSichtbar();
  const art = subs.length ? saArt() : 'aus';
  const ids = new Set(subs.map((s) => s.id));
  const laufen = subs.filter((s) => !saVorbei(s) && s.status !== 'geplant').length;
  // Chip
  saChip.classList.toggle('versteckt', art !== 'chip');
  saChip.classList.toggle('laeuft', laufen > 0);
  saChip.textContent = '';
  saChip.append(elem('span', 'sa-punkt'), laufen
    ? `${laufen} subagent${laufen === 1 ? '' : 's'} running` + (subs.length > laufen ? ` · ${subs.length - laufen} more` : '')
    : `${subs.length} subagent${subs.length === 1 ? '' : 's'} done`, elem('span', 'sa-pfeil', saPopAuf ? '▾' : '▴'));
  if (art !== 'chip') saPopAuf = false;
  saPop.classList.toggle('versteckt', !(art === 'chip' && saPopAuf));
  if (art === 'chip' && saPopAuf) for (const s of subs) saKarte(saPop, s, saKartenPop);
  saAufraeumen(saPop, saKartenPop, art === 'chip' && saPopAuf ? ids : new Set());
  // geteilte Ansicht
  const split = art === 'split';
  saSeite.classList.toggle('versteckt', !split);
  if ($('#terms').classList.contains('sa-split') !== split) {
    $('#terms').classList.toggle('sa-split', split);
    requestAnimationFrame(() => { try { fit.fit(); } catch {} });
  }
  if (split) for (const s of subs) saKarte(saSeite, s, saKartenSeite);
  saAufraeumen(saSeite, saKartenSeite, split ? ids : new Set());
  // freie Fenster
  saFrei.classList.toggle('versteckt', art !== 'frei');
  if (art === 'frei') subs.forEach((s, i) => saFreiPlatz(saKarte(saFrei, s, saKartenFrei), s, i));
  saAufraeumen(saFrei, saKartenFrei, art === 'frei' ? ids : new Set());
  saLetzteArt = art;
}
setInterval(() => { if (saLetzteArt !== 'aus' || saSichtbar().length) zeichneSa(); }, 1000);

// freie Fenster: Platz je CLI + Nummer merken (nur in diesem Browser-Speicher)
const saPlatzSchluessel = () => 'sa-frei-' + ((sitzung && sitzung.tool) || 'x');
function saPlaetze() { try { return JSON.parse(localStorage.getItem(saPlatzSchluessel()) || '{}'); } catch { return {}; } }
function saPlatzMerken(nr, p) { try { const a = saPlaetze(); a[nr] = p; localStorage.setItem(saPlatzSchluessel(), JSON.stringify(a)); } catch {} }
function saFreiPlatz(k, s, i) {
  if (k.dataset.frei) return;
  k.dataset.frei = '1';
  const flaeche = $('#terms').getBoundingClientRect();
  // erstes Mal: rechts untereinander, ohne sich zu ueberdecken
  const n = Math.max(1, saFrei.querySelectorAll('.sa-karte').length), h0 = Math.max(140, Math.min(280, (flaeche.height - 24) / n - 12));
  const p = saPlaetze()[s.nr] || { w: 400, h: h0, x: flaeche.width - 400 - 20, y: 12 + i * (h0 + 12) };
  const setze = (x, y) => {
    const fx = Math.max(0, Math.min(x, flaeche.width - 120)), fy = Math.max(0, Math.min(y, flaeche.height - 60));
    k.style.left = fx + 'px'; k.style.top = fy + 'px';
    return { fx, fy };
  };
  setze(p.x, p.y);
  k.style.width = p.w + 'px'; k.style.height = p.h + 'px';
  const kopf = k.querySelector('.sa-kopf');
  kopf.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const sx = e.clientX - k.offsetLeft, sy = e.clientY - k.offsetTop;
    for (const x of saFrei.children) x.style.zIndex = x === k ? 2 : 1;
    const zieh = (m) => setze(m.clientX - sx, m.clientY - sy);
    const los = () => {
      document.removeEventListener('mousemove', zieh); document.removeEventListener('mouseup', los);
      saPlatzMerken(s.nr, { x: k.offsetLeft, y: k.offsetTop, w: k.offsetWidth, h: k.offsetHeight });
    };
    document.addEventListener('mousemove', zieh); document.addEventListener('mouseup', los);
  });
  // Groesse aendern (Ecke unten rechts): neue Groesse merken
  let warte = null;
  new ResizeObserver(() => {
    clearTimeout(warte);
    warte = setTimeout(() => { if (k.isConnected) saPlatzMerken(s.nr, { x: k.offsetLeft, y: k.offsetTop, w: k.offsetWidth, h: k.offsetHeight }); }, 300);
  }).observe(k);
}

// ⚙ Settings → CLIs: Auswahl mit kleinen Skizzen
function saAuswahl(id) {
  const box = elem('div', 'sa-wahlen');
  const jetzt = cliWert(id).subagenten || 'chip';
  for (const [art, name, info] of SA_ARTEN) {
    const b = elem('button', 'sa-wahl' + (art === jetzt ? ' an' : ''));
    b.dataset.art = art;
    b.title = info;
    const mini = elem('span', 'sa-mini ' + art);
    mini.append(elem('i', 'm'));
    if (art === 'split') mini.append(elem('i', 's s1'), elem('i', 's s2'));
    if (art === 'frei') mini.append(elem('i', 's f1'), elem('i', 's f2'));
    if (art === 'chip') mini.append(elem('i', 'p'));
    b.append(mini, elem('span', null, name));
    b.addEventListener('click', () => {
      setzeCli(id, { subagenten: art });
      hinweis(name === 'Off' ? 'Subagents are not shown' : 'Subagents: ' + name.toLowerCase() + ' – ' + info.charAt(0).toLowerCase() + info.slice(1));
      zeichneEinstellungen();
      zeichneSa();
    });
    box.appendChild(b);
  }
  return box;
}
