// Bubble oben am Bildschirm (Fenster aus blase.js): Zustand zeichnen, Tropfen-Animation, Klicks zurueck
const b = document.getElementById('b');
const inhalt = b.querySelector('.inhalt');
let jetzt = { art: 'weg' };
let wechsel = null;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dauer = (seit) => { const s = Math.max(0, Math.round((Date.now() - seit) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function fuelle(z) {
  inhalt.textContent = '';
  if (z.art === 'arbeitet') {
    const r = el('div', 'zeile');
    r.append(el('span', 'punkt'), el('span', 'name', z.name), el('span', 'unter', z.unter || ''));
    if (z.mehr) r.append(el('span', 'mehr', '+' + z.mehr));
    r.append(el('span', 'zeit', dauer(z.seit)));
    inhalt.append(r);
  } else if (z.art === 'fertig') {
    const r = el('div', 'zeile');
    r.append(el('span', 'punkt'), el('span', 'name', z.titel), el('span', 'unter', 'click to open'));
    inhalt.append(r);
  } else if (z.art === 'frage') {
    const box = el('div', 'frage-box');
    const kopf = el('div', 'kopf');
    kopf.append(el('span', 'punkt'), el('span', 'name', 'Glowline needs your opinion'), el('small', null, z.name + (z.mehr ? ' · +' + z.mehr + ' working' : '')));
    const titel = el('div', 'titel', z.titel);
    titel.title = z.titel;
    const info = el('div', 'info', z.info || '');
    info.title = z.info || '';
    const kn = el('div', 'knoepfe');
    const auf = el('button', 'oeffnen', 'Open Glowline ↗');
    auf.addEventListener('click', (e) => { e.stopPropagation(); window.blase.klick({ aktion: 'oeffnen', tab: z.tab }); });
    kn.append(auf);
    // erste Wahl ist das Ja – rechts und hell
    const opt = z.optionen || [];
    [...opt].reverse().forEach((o) => {
      const k = el('button', 'wahl' + (o === opt[0] ? ' haupt' : ''), o.text);
      k.title = o.text;
      k.addEventListener('click', (e) => { e.stopPropagation(); window.blase.klick({ aktion: 'antwort', tab: z.tab, taste: o.taste }); });
      kn.append(k);
    });
    box.append(kopf, titel, info, kn);
    inhalt.append(box);
  }
}

function setze(z) {
  const alt = jetzt;
  jetzt = z;
  clearTimeout(wechsel);
  if (z.art === 'weg') { b.className = 'weg'; return; }
  const stil = z.stil === 'tropfen' ? 'tropfen' : 'insel';
  const neuerStil = !document.body.classList.contains('stil-' + stil);
  document.body.className = 'stil-' + stil;
  const gleich = alt.art === z.art && alt.tab === z.tab && !neuerStil;
  if (alt.art === 'weg' || neuerStil) {
    fuelle(z);
    if (stil === 'tropfen') {
      // ein Tropfen loest sich von der Kante, faellt, setzt kurz auf und geht dann auf
      b.className = 'fall';
      void b.offsetWidth;
      document.body.classList.add('faellt');
      wechsel = setTimeout(() => { document.body.classList.remove('faellt'); b.className = z.art + ' zeigt'; }, 500);
      return;
    }
    // Insel: erst ein kleiner Tropfen an der Kante, dann geht er auf
    b.className = 'tropfen';
    wechsel = setTimeout(() => { b.className = z.art + ' zeigt'; }, 190);
  } else if (gleich) {
    fuelle(z);
    b.className = z.art + ' zeigt';
  } else {
    // anderer Inhalt: kurz ausblenden, Form wechseln, neu einblenden
    b.classList.remove('zeigt');
    wechsel = setTimeout(() => { fuelle(z); b.className = z.art + ' zeigt'; }, 140);
  }
}

window.blase.an(setze);
// wo die Form gerade ist (auch waehrend der Animation) – darueber nimmt das Fenster Klicks an, sonst gehen sie durch
let letzteForm = '';
setInterval(() => {
  const r = b.getBoundingClientRect(), insel = document.body.classList.contains('stil-insel');
  const f = jetzt.art === 'weg' || r.height < 4 ? { x: 0, y: 0, w: 0, h: 0 }
    : { x: Math.round(r.left - (insel ? 18 : 0)), y: Math.max(0, Math.round(r.top)), w: Math.round(r.width + (insel ? 36 : 0)), h: Math.round(r.bottom - Math.max(0, r.top)) };
  const t = JSON.stringify(f);
  if (t !== letzteForm) { letzteForm = t; window.blase.form(f); }
}, 60);
b.addEventListener('click', () => { if (jetzt.art === 'arbeitet' || jetzt.art === 'fertig') window.blase.klick({ aktion: 'oeffnen', tab: jetzt.tab }); });
setInterval(() => { const z = b.querySelector('.zeit'); if (z && jetzt.art === 'arbeitet') z.textContent = dauer(jetzt.seit); }, 1000);
