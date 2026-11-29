// Spracheingabe in Cowork: Mikrofon-Knopf neben "Send" (oder Strg+Shift+Leertaste).
// Aufnahme hier im Fenster (16 kHz mono WAV), Erkennung mit Parakeet in hoeren.js – alles bleibt auf diesem PC.
const hz = { st: null, aufnahme: null, schreibt: null, wartend: null };
const MIC_SVG = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const HZ_TEST = new URLSearchParams(location.search).has('test');

// Wohin der Text geht
const DIKTAT_ZIELE = {
  chat: { art: 'feld', feld: () => $('#chat-text') },
};
function zielHier() { return ansicht === 'chat' ? 'chat' : null; }
// Aufnahmen per gehaltener Leertaste (gl und die Terminal-Tabs im Fenster): das Loslassen beendet, Text geht zurueck an den Aufrufer
const halteModus = (id) => id === 'gl' || id === 'term';

function micKnopf(id, cls) {
  const b = elem('button', 'mic' + (cls ? ' ' + cls : ''));
  b.type = 'button';
  b.dataset.ziel = id;
  b.innerHTML = MIC_SVG + '<i></i>';
  b.addEventListener('click', (e) => { e.preventDefault(); diktat(id); });
  micZeichnen(b);
  return b;
}
function micZeichnen(nur) {
  for (const b of nur ? [nur] : document.querySelectorAll('.mic[data-ziel]')) {
    const id = b.dataset.ziel;
    const nimmt = hz.aufnahme && hz.aufnahme.id === id;
    const schreibt = hz.schreibt && hz.schreibt.id === id;
    b.classList.toggle('nimmt', !!nimmt);
    b.classList.toggle('schreibt', !!schreibt);
    b.title = nimmt ? 'Listening… click again (or Ctrl+Shift+Space) to stop' : schreibt ? 'Turning speech into text…'
      : hz.st && hz.st.bereit ? 'Voice input – click and talk (Ctrl+Shift+Space)' : 'Voice input – set up once (runs on this PC)';
  }
}
window.api.onHoeren((s) => {
  hz.st = s;
  hoerenPopZeichnen();
  micZeichnen();
  if (typeof dlAktualisieren === 'function') dlAktualisieren();
  // fertig geladen, waehrend jemand diktieren wollte: Fenster zu, Bescheid geben
  if (s.bereit && !s.laedt && hz.wartend) { hoerenPopZu(); hinweis('Voice input is ready – click the microphone and talk'); }
});
window.api.hoerenStand().then((s) => { hz.st = s; micZeichnen(); });

async function diktat(id) {
  if (!id) id = zielHier();
  if (!id) return;
  if (hz.aufnahme) return aufnahmeStopp();
  if (hz.schreibt) return;
  if (!hz.st) hz.st = await window.api.hoerenStand();
  if (!hz.st.bereit) { hz.wartend = id; return hoerenPopAuf(); }
  const fehler = await aufnahmeStart(id);
  if (fehler) hinweis(fehler);
}

// ---------- Aufnahme ----------
// gibt bei einem Problem den Text dazu zurueck (sonst nichts)
async function aufnahmeStart(id) {
  let strom = null;
  try {
    // Test: kein echtes Mikrofon – ein leiser Testton statt der Stimme
    if (!HZ_TEST) strom = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    return /denied|not allowed/i.test(String(e && e.message)) ? 'No access to the microphone – allow it in Windows settings → Privacy → Microphone' : 'No microphone found';
  }
  const ctx = new AudioContext({ sampleRate: 16000 });
  const quelle = strom ? ctx.createMediaStreamSource(strom) : (() => { const o = ctx.createOscillator(); o.frequency.value = 220; o.start(); const g = ctx.createGain(); g.gain.value = 0.2; o.connect(g); return g; })();
  await ctx.audioWorklet.addModule('aufnahme-worklet.js');
  const proz = new AudioWorkletNode(ctx, 'aufnahme');
  const a = { id, ziel: DIKTAT_ZIELE[id], ctx, strom, teile: [], laenge: 0, pegel: 0, start: Date.now() };
  proz.port.onmessage = (e) => {
    const d = e.data;
    if (hz.aufnahme !== a) return;
    // gl haelt die Leertaste: dort beendet das Loslassen, nach 5 Minuten wird nur nichts mehr angehaengt
    if (halteModus(a.id) && a.laenge > ctx.sampleRate * 300) return;
    a.teile.push(d);
    a.laenge += d.length;
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    a.pegel = Math.sqrt(s / d.length);
    for (const b of document.querySelectorAll('.mic.nimmt i')) b.style.transform = `scale(${1 + Math.min(1, a.pegel * 8)})`;
    if (!halteModus(a.id) && a.laenge > ctx.sampleRate * 300) aufnahmeStopp(); // max. 5 Minuten
  };
  quelle.connect(proz);
  proz.connect(ctx.destination); // gibt nur Stille aus (wir kopieren nichts in den Ausgang)
  a.proz = proz;
  hz.aufnahme = a;
  micZeichnen();
  if (!halteModus(id)) hinweis('Listening… click the microphone again to stop');
  return null;
}
function wavAus(teile, laenge, rate) {
  const buf = new ArrayBuffer(44 + laenge * 2);
  const v = new DataView(buf);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + laenge * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, laenge * 2, true);
  let o = 44;
  for (const t of teile) for (let i = 0; i < t.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, t[i])) * 0x7fff, true);
  return new Uint8Array(buf);
}
// fuer gl: das Ergebnis zurueckgeben statt es ins Feld zu schreiben
async function aufnahmeStopp(verwerfen) {
  const a = hz.aufnahme;
  if (!a) return { fehler: 'Not recording' };
  const gl = halteModus(a.id);
  hz.aufnahme = null;
  try { a.proz.disconnect(); } catch {}
  if (a.strom) for (const t of a.strom.getTracks()) t.stop();
  const rate = a.ctx.sampleRate;
  a.ctx.close().catch(() => {});
  if (verwerfen || a.laenge < rate * 0.4) {
    micZeichnen();
    if (!verwerfen && !gl) hinweis('Too short – hold on a bit longer');
    return { fehler: verwerfen ? 'Cancelled' : 'Too short – keep holding Space while you talk', kurz: !verwerfen };
  }
  hz.schreibt = a;
  micZeichnen();
  const r = await window.api.hoerenSchreiben(wavAus(a.teile, a.laenge, rate)).catch((e) => ({ fehler: String(e) }));
  hz.schreibt = null;
  micZeichnen();
  if (gl) return r;
  if (r.fehler) return hinweis(r.fehler);
  if (!r.text) return hinweis('Didn’t catch anything – try again a bit closer to the microphone');
  einfuegen(a, r.text);
}
function einfuegen(a, text) {
  const f = a.ziel.feld();
  if (!f) { window.api.clipWrite(text); return hinweis('Copied: ' + text.slice(0, 60)); }
  const s = f.selectionStart ?? f.value.length, e = f.selectionEnd ?? f.value.length;
  const vor = f.value.slice(0, s);
  const teil = (vor && !/\s$/.test(vor) ? ' ' : '') + text;
  f.value = vor + teil + f.value.slice(e);
  f.selectionStart = f.selectionEnd = s + teil.length;
  f.dispatchEvent(new Event('input', { bubbles: true }));
  f.focus();
}

// Strg+Shift+Leertaste in Cowork (Esc bricht ab)
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && (e.code === 'Space' || e.key === ' ') && (ansicht === 'chat' || hz.aufnahme)) { e.preventDefault(); e.stopPropagation(); diktat(hz.aufnahme ? hz.aufnahme.id : null); }
  else if (e.key === 'Escape' && hz.aufnahme) { aufnahmeStopp(true); hinweis('Recording cancelled'); }
}, true);

// ---------- gl im Terminal: Leertaste halten ----------
// gl hat kein Mikrofon – Glowline nimmt hier auf (auch wenn das Fenster im Infobereich versteckt ist), gl bekommt nur den Text
async function glHoerenStart() {
  if (hz.aufnahme || hz.schreibt) return { fehler: 'Voice input is busy in the Glowline window' };
  hz.st = await window.api.hoerenStand();
  if (!hz.st.bereit && !HZ_TEST) return { fehler: 'Voice input is not set up yet – type /voice', einrichten: true };
  const fehler = await aufnahmeStart('gl');
  return fehler ? { fehler } : { ok: true };
}
async function glHoerenStopp(verwerfen) {
  if (!hz.aufnahme || hz.aufnahme.id !== 'gl') return { fehler: 'Not recording' };
  return aufnahmeStopp(verwerfen);
}
function glHoerenPegel() { return hz.aufnahme && hz.aufnahme.id === 'gl' ? hz.aufnahme.pegel : 0; }
async function glHoerenEinrichten() {
  hz.st = await window.api.hoerenStand();
  if (hz.st && hz.st.bereit) return { bereit: true, modell: hz.st.modelle[hz.st.modell].name };
  hoerenPopAuf();
  return { bereit: false };
}

// ---------- Terminal-Tabs im Fenster: Leertaste halten = sprechen ----------
// Kurz tippen = normales Leerzeichen (geht beim Loslassen raus, oder sofort, wenn schon die naechste Taste kommt).
// Gehalten (> 350 ms) = Aufnahme; Loslassen = Text wird ins Programm eingefuegt (ohne Enter), Esc bricht ab.
// Nur wenn die Spracheingabe eingerichtet ist; abschaltbar in ⚙ Settings → General → Voice input.
const LT = { unten: false, timer: null, aktiv: false };
const ltAn = () => cfg.leertasteSprechen !== false && !!(hz.st && hz.st.bereit) && !!(sitzung && sitzung.id && !sitzung.beendet) && ansicht === 'terminal';
function ltTippen(t) { if (sitzung && sitzung.id) window.api.write(sitzung.id, t); }
function ltAnzeige(text) {
  let b = $('#lt-anzeige');
  if (!b) { b = elem('div', 'lt-anzeige versteckt'); b.id = 'lt-anzeige'; $('#terms').appendChild(b); }
  b.textContent = text || '';
  b.classList.toggle('versteckt', !text);
}
async function ltStart() {
  if (!LT.unten || LT.aktiv) return;
  if (hz.aufnahme || hz.schreibt) { LT.unten = false; ltTippen(' '); return hinweis('Voice input is busy'); }
  LT.aktiv = true;
  ltAnzeige('● Listening…  release Space to finish · Esc cancels');
  const fehler = await aufnahmeStart('term');
  if (fehler) { LT.aktiv = false; ltAnzeige(''); hinweis(fehler); }
}
async function ltStopp(verwerfen) {
  LT.aktiv = false; LT.unten = false; clearTimeout(LT.timer);
  if (!hz.aufnahme || hz.aufnahme.id !== 'term') return ltAnzeige('');
  ltAnzeige(verwerfen ? '' : 'Turning speech into text…');
  const r = await aufnahmeStopp(verwerfen);
  ltAnzeige('');
  if (r && r.text) { term.paste(r.text); term.focus(); }
  else if (r && r.fehler && !verwerfen) hinweis(r.kurz ? 'Too short – keep holding Space while you talk' : r.fehler);
  else if (r && !r.fehler && !verwerfen) hinweis('Didn’t catch anything – try again a bit closer to the microphone');
}
el.addEventListener('keydown', (e) => {
  const leer = e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
  if (!leer) {
    if (LT.aktiv && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ltStopp(true); return; }
    // schnelles Tippen: die naechste Taste kommt, bevor die Leertaste oben ist → Leerzeichen jetzt, in der richtigen Reihenfolge
    if (LT.unten && !LT.aktiv) { clearTimeout(LT.timer); LT.unten = false; ltTippen(' '); }
    return;
  }
  if (!LT.unten && !LT.aktiv && (e.repeat || !ltAn())) return; // aus / nicht eingerichtet: ganz normales Leerzeichen
  e.preventDefault(); e.stopPropagation();
  if (e.repeat || LT.unten || LT.aktiv) return;
  LT.unten = true;
  LT.timer = setTimeout(ltStart, 350);
}, true);
el.addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || (!LT.unten && !LT.aktiv)) return;
  e.preventDefault(); e.stopPropagation();
  clearTimeout(LT.timer);
  if (LT.aktiv) ltStopp(); else { LT.unten = false; ltTippen(' '); }
}, true);
// Fenster verliert den Fokus, waehrend die Leertaste unten ist (kein keyup mehr): Aufnahme normal beenden
window.addEventListener('blur', () => { if (LT.aktiv) ltStopp(); else if (LT.unten) { clearTimeout(LT.timer); LT.unten = false; } });

// ---------- Einrichten (einmal) ----------
function hoerenPopAuf() {
  $('#hoeren-pop').classList.remove('versteckt');
  hoerenPopZeichnen();
}
function hoerenPopZu() { $('#hoeren-pop').classList.add('versteckt'); hz.wartend = null; }
function hoerenPopZeichnen() {
  const box = $('#hoeren-pop');
  if (!box || box.classList.contains('versteckt') || !hz.st) return;
  const s = hz.st;
  box.replaceChildren();
  const kopf = elem('div', 'hp-kopf');
  kopf.appendChild(elem('b', null, 'Voice input'));
  const zu = elem('button', 'hp-zu', '✕');
  zu.title = 'Close';
  zu.addEventListener('click', hoerenPopZu);
  kopf.appendChild(zu);
  box.appendChild(kopf);
  box.appendChild(elem('p', null, 'Talk to Cowork instead of typing – in the window and in gl (hold Space). Speech recognition runs on this PC; nothing you say leaves your computer. Download once:'));
  const karten = elem('div', 'hp-karten');
  for (const [id, m] of Object.entries(s.modelle)) {
    const k = elem('button', 'hp-karte' + (s.modell === id && s.bereit ? ' an' : ''));
    k.dataset.id = id;
    k.append(elem('b', null, m.name), elem('span', null, 'Fast and very accurate · finds the language by itself · 25 European languages (German, English, French, …) · ' + Math.round(m.groesse / 1e6) + ' MB'));
    if (s.modell === id && s.bereit) k.appendChild(elem('em', null, 'installed'));
    k.disabled = !!s.laedt;
    k.addEventListener('click', () => { if (!(s.modell === id && s.bereit)) window.api.hoerenHolen(id); });
    karten.appendChild(k);
  }
  box.appendChild(karten);
  if (s.laedt) {
    const p = s.laedt.gesamt ? (s.laedt.geladen / s.laedt.gesamt) * 100 : 0;
    const z = elem('div', 'hp-lauf');
    const b = elem('div', 'dl-balken');
    const i = elem('i');
    i.style.width = Math.max(1, Math.min(100, p)) + '%';
    b.appendChild(i);
    const ab = elem('button', 'anp-knopf', 'Cancel');
    ab.addEventListener('click', () => window.api.hoerenAbbrechen());
    z.append(elem('span', null, `Downloading… ${Math.floor(p)}% · ${Math.round(s.laedt.geladen / 1e6)} / ${Math.round(s.laedt.gesamt / 1e6)} MB`), b, ab);
    box.appendChild(z);
  }
  if (s.fehler) box.appendChild(elem('p', 'hp-fehler', s.fehler));
  const fuss = elem('div', 'hp-fuss');
  fuss.appendChild(elem('span', 'hp-leise', 'Language is detected automatically'));
  if (s.bereit && !s.laedt) {
    const weg = elem('button', 'anp-knopf', 'Remove');
    weg.title = 'Delete the speech model from this PC';
    weg.addEventListener('click', async () => { hz.st = await window.api.hoerenEntfernen(); hoerenPopZeichnen(); hinweis('Voice input removed'); });
    fuss.appendChild(weg);
  }
  box.appendChild(fuss);
}

// Zeile im Tool-Menue (Start & list)
// zeile(titel, unter, ...knoepfe) kommt aus den Einstellungen (eine Zeile in der Karte "Voice")
function hoerenMenueZeile(zeile) {
  const s = hz.st;
  const m = s && s.bereit ? s.modelle[s.modell] : null;
  const k = elem('button', 'anp-knopf', m ? 'Change' : 'Set up');
  k.addEventListener('click', () => { schliesseMenues(); hoerenPopAuf(); });
  // Leertaste halten in den Terminal-Tabs an/aus (nur sinnvoll, wenn eingerichtet)
  let t = null;
  if (m) {
    const an = () => cfg.leertasteSprechen !== false;
    t = elem('button', 'anp-knopf lt-schalter');
    const zeige = () => { t.textContent = an() ? 'Hold Space: on' : 'Hold Space: off'; t.title = an() ? 'Holding Space in a terminal tab (Claude Code, Codex, OpenCode …) records your voice – click to turn off' : 'Click to talk by holding Space in the terminal tabs'; };
    t.addEventListener('click', () => { cfg.leertasteSprechen = !an(); window.api.setConfig({ leertasteSprechen: cfg.leertasteSprechen }); zeige(); });
    zeige();
  }
  zeile('Voice input', m ? m.name + ' · finds the language itself · hold Space in any terminal tab to talk' : 'Not set up – talk instead of typing, runs on your PC', t, k);
}

// Eintrag im Downloads-Tab
function hoerenDownloads() {
  const s = hz.st;
  if (!s || !s.laedt) return [];
  const p = s.laedt.gesamt ? (s.laedt.geladen / s.laedt.gesamt) * 100 : 0;
  return [{
    key: 'h:' + s.laedt.modell, gruppe: 'Voice input', titel: 'Voice input · ' + s.modelle[s.laedt.modell].name, ziel: 'this PC',
    prozent: p, text: `${Math.floor(p)}% · ${Math.round(s.laedt.geladen / 1e6)} / ${Math.round(s.laedt.gesamt / 1e6)} MB`,
    abbrechen: () => window.api.hoerenAbbrechen(),
  }];
}

// Knopf in der Cowork-Eingabe, links neben "Send"
{
  const b = micKnopf('chat');
  b.id = 'chat-mic';
  $('#chat-los').before(b);
}
