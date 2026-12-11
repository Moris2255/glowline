// Stats-Seite (Models → Stats): Heatmap der letzten 12 Monate, Serien, gesparte Kosten, Lieblingsmodelle
function statZahl(n) {
  n = +n || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.?0+$/, '') + 'b';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'm';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}
const statTag = (z) => `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, '0')}-${String(z.getDate()).padStart(2, '0')}`;
const MONATE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Serien: aktuelle (bis heute oder gestern) und laengste, nur Tage mit Anfragen zaehlen
function statSerien(tage, heute) {
  const aktiv = new Set(Object.entries(tage).filter(([, t]) => t.anfragen > 0 || Object.values(t.medien || {}).some((x) => x > 0)).map(([k]) => k));
  const sortiert = [...aktiv].sort();
  let laengste = 0, lauf = 0, vorher = null;
  for (const k of sortiert) {
    const d = new Date(k + 'T12:00:00');
    lauf = vorher && (d - vorher) / 864e5 < 1.5 ? lauf + 1 : 1;
    laengste = Math.max(laengste, lauf);
    vorher = d;
  }
  let aktuell = 0;
  const z = new Date(heute + 'T12:00:00');
  if (!aktiv.has(statTag(z))) z.setDate(z.getDate() - 1); // heute noch nichts gemacht: Serie von gestern zaehlt noch
  while (aktiv.has(statTag(z))) { aktuell++; z.setDate(z.getDate() - 1); }
  return { aktiv: aktiv.size, aktuell, laengste };
}

// Einsatzbereiche auf der Stats-Seite (gleiche Namen wie bei "Saved costs")
const STATS_BEREICHE = {
  coding: { name: 'Coding', info: 'coding agents in the terminal and the Code model in Cowork' },
  denken: { name: 'Reasoning', info: 'the Reasoning model in Cowork' },
  chat: { name: 'Chat', info: 'fast and vision answers in Cowork' },
  apps: { name: 'Apps', info: 'your apps (Lastlook & co.) through Glowline' },
};
let statsAnsicht = 'modelle', statsModell = null;
// Wofuer ein Modell benutzt wurde: aufgezeichnete Bereiche; Tokens aus Tagen ohne Aufteilung (vor 8.1.16) nach dem
// eigenen Verhaeltnis des Modells bzw. dem Gesamtverhaeltnis aus "Saved costs" verteilt
function statWofuer(tage, m, gesamt) {
  const b = { coding: 0, denken: 0, chat: 0, apps: 0 };
  let nachdenken = 0, ausgabe = 0;
  for (const t of Object.values(tage)) {
    const a = (t.arten || {})[m];
    if (!a) continue;
    for (const k of Object.keys(b)) b[k] += a[k] || 0;
    nachdenken += a.nachdenken || 0; ausgabe += a.ausgabe || 0;
  }
  const bekannt = Object.values(b).reduce((x, y) => x + y, 0);
  const rest = Math.max(0, (gesamt || 0) - bekannt);
  if (rest > 0) {
    let v = bekannt > 0 ? { ...b } : {};
    if (!bekannt) for (const k of Object.keys(b)) { const t = kostenBereich(k).tokens; v[k] = t.neu + t.cache + t.ausgabe; }
    const vs = Object.values(v).reduce((x, y) => x + y, 0);
    if (!vs) v = { coding: 1, denken: 0, chat: 0, apps: 0 };
    const s2 = Object.values(v).reduce((x, y) => x + y, 0);
    for (const k of Object.keys(b)) b[k] += Math.round((rest * v[k]) / s2);
  }
  return { bereiche: b, nachdenken, ausgabe, geschaetzt: rest > 0 && rest / (gesamt || 1) > 0.02 };
}

async function zeichneStats() {
  const box = $('#stats-inhalt');
  if (!box) return;
  const s = await window.api.statistik().catch(() => null);
  box.replaceChildren();
  if (!s) return;
  // echte Tage fuer die Gesamtzahlen (die Startwerte kommen dort als Summe dazu) – Heatmap, Serien und Modelle
  // zeigen zusaetzlich die aus den Startwerten erfundene Vorgeschichte (Tage vor dem ersten echten Tag)
  const echt = s.tage || {};
  const tage = { ...(s.erfunden || {}), ...echt };
  const werte = Object.values(echt);
  const summe = (f) => werte.reduce((a, t) => a + (f(t) || 0), 0);
  const serien = statSerien(tage, s.heute);
  // Gesamt-Tokens: Zaehler von "Saved costs" (laeuft schon laenger als die Tagesstatistik)
  const tokensGesamt = Object.keys(KOSTEN_BEREICHE).filter((k) => KOSTEN_BEREICHE[k].art === 'text')
    .reduce((a, k) => { const t = kostenBereich(k).tokens; return a + t.neu + t.cache + t.ausgabe; }, 0);
  const modelle = {};
  for (const t of Object.values(tage)) for (const [m, n] of Object.entries(t.modelle || {})) modelle[m] = (modelle[m] || 0) + n;
  const top = Object.entries(modelle).sort((a, b) => b[1] - a[1]);
  const medien = (art) => summe((t) => (t.medien || {})[art]);
  const heuteT = tage[s.heute] || {};

  const karten = elem('div', 'stats-karten');
  const karte = (titel, wert, extra, cls) => { const k = elem('div', 'stats-karte' + (cls ? ' ' + cls : '')); k.append(elem('small', null, titel), elem('b', null, wert)); if (extra) k.appendChild(elem('small', null, extra)); karten.appendChild(k); };
  // Startwerte (Settings → System) kommen zu den Gesamtzahlen dazu, nicht zu "today"
  const sw = startWerte();
  karte('Tokens on your PC', statZahl(Math.max(tokensGesamt, summe((t) => t.tokens)) + sw.tokens), 'today ' + statZahl(heuteT.tokens || 0));
  karte('Saved', (Math.max(gespartJetzt() - sw.dollar, summe((t) => t.dollar)) + sw.dollar).toFixed(2) + ' $', 'today ' + (heuteT.dollar || 0).toFixed(2) + ' $');
  karte('Requests', statZahl(summe((t) => t.anfragen) + sw.anfragen), 'today ' + statZahl(heuteT.anfragen || 0));
  karte('Current streak', serien.aktuell + (serien.aktuell === 1 ? ' day' : ' days'), 'longest ' + serien.laengste);
  karte('Active days', String(serien.aktiv), 'since you started counting');
  karte('Favourite model', top[0] ? top[0][0].replace(/:latest$/, '') : '–', top[0] ? statZahl(top[0][1]) + ' tokens' : 'nothing yet', 'text');
  const mz = medienZaehler();
  karte('Made in Studio', statZahl((mz.bild || 0) + medien('upscale')) + ' images', `${Math.round(mz.videoSek || 0)} s video · ${statZahl(medien('stimme'))} voice`);
  box.appendChild(karten);

  // Heatmap: 53 Wochen, Spalten = Wochen (Mo oben), Farbe nach Tokens des Tages
  box.appendChild(elem('div', 'stats-titel', 'Activity – last 12 months'));
  const hb = elem('div', 'stats-heat-box');
  const ende = new Date(s.heute + 'T12:00:00');
  const start = new Date(ende);
  start.setDate(start.getDate() - 7 * 52 - ((ende.getDay() + 6) % 7)); // auf Montag
  const maxT = Math.max(1, ...Object.entries(tage).filter(([k]) => k >= statTag(start)).map(([, t]) => t.tokens || 0));
  const stufe = (t) => { if (!t || !(t.tokens || t.anfragen)) return ''; const r = (t.tokens || 0) / maxT; return r > 0.6 ? 's4' : r > 0.3 ? 's3' : r > 0.1 ? 's2' : 's1'; };
  const monate = elem('div', 'stats-monate');
  const heat = elem('div', 'stats-heat');
  let letzterMonat = -1, woche = 0;
  for (const z = new Date(start); z <= ende || (z.getDay() + 6) % 7 !== 0; z.setDate(z.getDate() + 1)) {
    const wt = (z.getDay() + 6) % 7;
    if (wt === 0) {
      const m = elem('span', null, z.getMonth() !== letzterMonat && z.getDate() <= 7 ? MONATE[z.getMonth()] : '');
      if (m.textContent) letzterMonat = z.getMonth();
      monate.appendChild(m);
      woche++;
    }
    const k = statTag(z);
    const t = tage[k];
    const c = elem('i', z > ende ? 'leer' : stufe(t) + (k === s.heute ? ' heute' : ''));
    if (z <= ende) c.title = `${z.getDate()} ${MONATE[z.getMonth()]} ${z.getFullYear()}: ` + (t && t.anfragen ? `${statZahl(t.tokens)} tokens · ${t.anfragen} requests · ${(t.dollar || 0).toFixed(2)} $ saved` : 'nothing') + (t && t.medien && Object.keys(t.medien).length ? ' · ' + Object.entries(t.medien).map(([a, n]) => `${n} ${a === 'bild' ? 'image' : a === 'stimme' ? 'voice' : a}`).join(', ') : '');
    heat.appendChild(c);
  }
  const zeile = elem('div', 'stats-heat-zeile');
  const wtage = elem('div', 'stats-wtage');
  for (const w of ['Mon', '', 'Wed', '', 'Fri', '', '']) wtage.appendChild(elem('span', null, w));
  zeile.append(wtage, heat);
  hb.append(monate, zeile);
  const leg = elem('div', 'stats-legende');
  leg.appendChild(elem('span', null, 'Less '));
  for (const st of ['s0', 's1', 's2', 's3', 's4']) leg.appendChild(elem('i', st));
  leg.appendChild(elem('span', null, ' More'));
  hb.appendChild(leg);
  box.appendChild(hb);
  // Kaestchen so gross, dass die 53 Wochen die Breite fuellen
  const groesse = () => { const z = Math.max(10, Math.min(24, Math.floor((hb.clientWidth - 64) / woche) - 3)); hb.style.setProperty('--z', z + 'px'); hb.scrollLeft = hb.scrollWidth; };
  setTimeout(groesse, 0);
  new ResizeObserver(() => requestAnimationFrame(groesse)).observe(hb);

  // Lieblingsmodelle – Umschalter: alle Modelle oder wofuer ein Modell benutzt wurde (Coding, Reasoning, Chat, Apps + Nachdenken)
  if (top.length) {
    const kopf = elem('div', 'stats-kopf');
    const um = elem('div', 's-formate stats-umschalter');
    for (const [id, name] of [['modelle', 'Models'], ['wofuer', 'What for']]) {
      const k = elem('button', statsAnsicht === id ? 'an' : null, name);
      k.dataset.ansicht = id;
      k.addEventListener('click', () => { if (statsAnsicht !== id) { statsAnsicht = id; zeichneStats(); } });
      um.appendChild(k);
    }
    kopf.append(elem('div', 'stats-titel', statsAnsicht === 'wofuer' ? 'What you use it for' : 'Most used models'), um);
    box.appendChild(kopf);
    const l = elem('div', 'stats-modelle');
    const zeile = (name, n, max, titel, klick) => {
      const z = elem('div', 'stats-modell' + (klick ? ' klickbar' : ''));
      const balken = elem('div');
      const i = elem('i');
      i.style.width = Math.max(2, (n / (max || 1)) * 100) + '%';
      balken.appendChild(i);
      z.append(elem('span', null, name), balken, elem('b', null, statZahl(n)));
      z.title = titel || name;
      if (klick) z.addEventListener('click', klick);
      l.appendChild(z);
    };
    if (statsAnsicht === 'wofuer') {
      const m = top.some(([x]) => x === statsModell) ? statsModell : top[0][0];
      const w = statWofuer(tage, m, modelle[m]);
      const wahl = elem('select', 'stats-modellwahl');
      for (const [x] of top.slice(0, 8)) wahl.appendChild(Object.assign(document.createElement('option'), { value: x, textContent: x, selected: x === m }));
      wahl.addEventListener('change', () => { statsModell = wahl.value; zeichneStats(); });
      const oben = elem('div', 'stats-wofuer-kopf');
      oben.append(wahl, elem('small', null, statZahl(modelle[m]) + ' tokens' + (w.geschaetzt ? ' · days before the split was recorded are estimated from your overall use' : '')));
      box.appendChild(oben);
      const reihen = Object.entries(w.bereiche).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
      for (const [b, n] of reihen) zeile(STATS_BEREICHE[b].name, n, reihen[0][1], STATS_BEREICHE[b].info);
      if (w.ausgabe > 0 && w.nachdenken > 0) {
        const p = Math.round((w.nachdenken / w.ausgabe) * 100);
        const z = elem('div', 'stats-modell stats-denken');
        const balken = elem('div'), i = elem('i');
        i.style.width = Math.max(2, p) + '%';
        balken.appendChild(i);
        z.append(elem('span', null, 'Thinking'), balken, elem('b', null, p + ' %'));
        z.title = statZahl(w.nachdenken) + ' of ' + statZahl(w.ausgabe) + ' written tokens were thinking before the answer';
        l.appendChild(z);
      }
    } else {
      for (const [m, n] of top.slice(0, 8)) zeile(m, n, top[0][1], m + ' – click to see what you use it for', () => { statsModell = m; statsAnsicht = 'wofuer'; zeichneStats(); });
    }
    box.appendChild(l);
  }
  box.appendChild(elem('p', 'stats-hinweis', 'Counts everything your local models answer in Glowline (Claude Code, Codex, OpenCode, Cowork, your apps …) and what the Studio makes. Cloud models aren’t counted – they cost money. Everything stays on this PC.'
    + (Object.keys(echt).length <= 2 && !Object.keys(s.erfunden || {}).length ? ' The daily activity is recorded from version 5.0 on, so the map fills up from today.' : '')));
}
