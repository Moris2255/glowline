// Subagent-Ansicht: erkennt an den Anfragen, die durch den Mess-Proxy laufen, welche zu einem Subagent gehoeren –
// in jedem CLI im Tab (Claude Code, OpenCode, Qwen Code, Glowline Code …) – und schreibt mit, was jeder gerade tut.
//
// Ein "Faden" = eine Unterhaltung, erkannt an ihrer ersten Nutzer-Nachricht (bleibt bei jeder Anfrage gleich).
// Der Haupt-Agent ist der erste Faden mit Werkzeugen. Ein neuer Faden ist ein Subagent, wenn er gerade erst anfaengt
// (eine Nachricht), der Haupt-Agent auf ein Werkzeug wartet (er hat den Subagent ja gestartet) und er einen anderen
// System-Prompt hat (gleicher System-Prompt = der Haupt-Agent nach dem Zusammenfassen). Glowline Code sagt es direkt.
const crypto = require('crypto');

const textAus = (c) => (typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((b) => (b && (b.type === 'text' || b.type === 'input_text') ? String(b.text || '') : '')).join('\n') : '');
const ohneErinnerung = (t) => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
const hash = (t, n) => crypto.createHash('sha1').update(t).digest('hex').slice(0, n);
const GL_SUB = /^You are subagent (\d) of (\d)\b/;
const STILL_NACH = 10 * 60000; // laenger nichts gehoert: gilt als beendet
const MAX_SUBS = 12, MAX_SCHRITTE = 15, MAX_TEXT = 1500;

function fadenInfo(json, pfad) {
  if (!json || typeof json !== 'object') return null;
  let system = '', nachrichten = [];
  if (pfad === '/v1/responses') {
    const ein = Array.isArray(json.input) ? json.input : typeof json.input === 'string' ? [{ role: 'user', content: json.input }] : [];
    system = String(json.instructions || '') + ein.filter((x) => x && (x.role === 'system' || x.role === 'developer')).map((x) => textAus(x.content)).join('\n');
    nachrichten = ein.filter((x) => x && (x.role === 'user' || x.role === 'assistant'));
  } else {
    const m = Array.isArray(json.messages) ? json.messages : [];
    system = textAus(json.system) + m.filter((x) => x && x.role === 'system').map((x) => textAus(x.content)).join('\n');
    nachrichten = m.filter((x) => x && (x.role === 'user' || x.role === 'assistant'));
  }
  const erste = nachrichten.find((x) => x.role === 'user');
  const ersteText = erste ? textAus(erste.content) : '';
  if (!ersteText.trim()) return null;
  return {
    schluessel: hash(ersteText.slice(0, 4000), 16),
    systemKopf: hash(system.slice(0, 400), 12),
    werkzeuge: Array.isArray(json.tools) && json.tools.length > 0,
    anzahl: nachrichten.length,
    erste: ohneErinnerung(ersteText).slice(0, 2000),
  };
}

// das Wichtigste eines Werkzeug-Aufrufs (Datei, Befehl, Suche …) – auch aus halb gestreamtem JSON
function kurzInfo(args) {
  const SCHLUESSEL = ['file_path', 'path', 'command', 'cmd', 'pattern', 'query', 'url', 'description', 'prompt'];
  let a = null;
  try { a = JSON.parse(args); } catch {}
  if (a && typeof a === 'object') {
    for (const k of SCHLUESSEL) if (typeof a[k] === 'string' && a[k].trim()) return a[k].trim().split('\n')[0].slice(0, 120);
    if (Array.isArray(a.command)) return a.command.join(' ').slice(0, 120);
    return '';
  }
  for (const k of SCHLUESSEL) {
    const m = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(String(args || ''));
    if (m) return m[1].replace(/\\\\/g, '\\').replace(/\\n[\s\S]*$/, '').split('\n')[0].slice(0, 120);
  }
  return '';
}

class Agentsicht {
  constructor(sende) {
    this.sende = sende; // (zustand) -> Fenster
    this.tabs = new Map();
    this.zeit = new Map();
    this.ereignis = null; // (tab, { fertig, werkzeuge }) – fuer die Bubble
  }

  tab(t) {
    if (!this.tabs.has(t)) this.tabs.set(t, { haupt: null, subs: [], gruppe: 0 });
    return this.tabs.get(t);
  }

  // Anfrage beginnt (vom Proxy): einordnen. st bekommt st.sicht, wenn wir mitlesen.
  start(st, json, pfad) {
    if (!st.tab) return;
    const f = fadenInfo(json, pfad);
    if (!f) return;
    const gl = GL_SUB.exec(f.erste);
    if (!f.werkzeuge && !gl) return; // Titel, Zusammenfassungen, Plan des Leiters: keine Agents
    const T = this.tab(st.tab), jetzt = Date.now();
    st.sicht = { text: '', werkzeuge: [], rolle: 'haupt', sub: null };
    let sub = T.subs.find((x) => x.schluessel === f.schluessel);
    if (!sub && T.haupt && T.haupt.schluessel === f.schluessel) { T.haupt.zuletzt = jetzt; return; }
    if (!sub) {
      const h = T.haupt;
      const istSub = !!gl || (h && f.anzahl <= 1 && h.wartet && jetzt - h.zuletzt < 15 * 60000 && f.systemKopf !== h.systemKopf);
      if (!istSub) { T.haupt = { schluessel: f.schluessel, systemKopf: f.systemKopf, zuletzt: jetzt, wartet: false }; return; }
      // neue Gruppe, wenn gerade keiner laeuft
      if ((gl && gl[1] === '1') || !T.subs.some((x) => x.gruppe === T.gruppe && !this.vorbei(x))) {
        for (const x of T.subs) if (!this.vorbei(x) && x.status !== 'werkzeug' && x.status !== 'laeuft') x.status = 'gestoppt'; // nie gestartete Plaetze der alten Gruppe
        T.gruppe++;
      }
      const nr = gl ? +gl[1] : T.subs.filter((x) => x.gruppe === T.gruppe).length + 1;
      sub = T.subs.find((x) => x.gruppe === T.gruppe && x.nr === nr && !x.schluessel);
      if (!sub) { sub = { id: hash(f.schluessel + jetzt, 10), gruppe: T.gruppe, nr, status: 'laeuft', start: jetzt, schritte: [], tokens: 0 }; T.subs.push(sub); }
      Object.assign(sub, { schluessel: f.schluessel, titel: this.titel(f.erste), von: gl ? +gl[2] : null, start: jetzt });
      // Glowline Code sagt, wie viele es werden: die anderen schon als "wartet" zeigen
      if (gl) for (let i = 1; i <= +gl[2]; i++) if (!T.subs.some((x) => x.gruppe === T.gruppe && x.nr === i)) {
        T.subs.push({ id: hash(f.schluessel + jetzt + i, 10), gruppe: T.gruppe, nr: i, von: +gl[2], status: 'geplant', titel: '', start: jetzt, zuletzt: jetzt, schritte: [], tokens: 0 });
      }
      T.subs.sort((a, b) => a.gruppe - b.gruppe || a.nr - b.nr);
      while (T.subs.length > MAX_SUBS) T.subs.shift();
    }
    sub.status = 'laeuft';
    sub.zuletzt = jetzt;
    sub.modell = st.model;
    sub.schritte.push({ text: '', werkzeuge: [] });
    if (sub.schritte.length > MAX_SCHRITTE) sub.schritte.shift();
    st.sicht.rolle = 'sub';
    st.sicht.sub = sub;
    this.melde(st.tab, true);
  }

  titel(erste) {
    const teil = /YOUR PART:\s*(.+)/.exec(erste);
    const t = teil ? teil[1] : (erste.split('\n').find((z) => z.trim()) || '');
    return t.trim().replace(/\s+/g, ' ').slice(0, 90);
  }

  vorbei(s) { return ['fertig', 'fehler', 'gestoppt'].includes(s.status) || (s.status !== 'geplant' && Date.now() - s.zuletzt > STILL_NACH); }

  // ein Stream-Ereignis (schon als JSON) – Text und Werkzeug-Aufrufe mitschreiben
  lies(st, d) {
    const s = st.sicht;
    if (!s || !d) return;
    const t = d.type;
    const neuW = (name) => s.werkzeuge.push({ name: String(name || ''), args: '' });
    const letztes = () => s.werkzeuge[s.werkzeuge.length - 1];
    if (t === 'content_block_start' && d.content_block && d.content_block.type === 'tool_use') neuW(d.content_block.name);
    else if (t === 'content_block_delta' && d.delta) {
      if (d.delta.type === 'text_delta') s.text += d.delta.text || '';
      else if (d.delta.type === 'input_json_delta' && letztes()) letztes().args += d.delta.partial_json || '';
    } else if (t === 'response.output_text.delta') s.text += d.delta || '';
    else if (t === 'response.output_item.added' && d.item && d.item.type === 'function_call') neuW(d.item.name);
    else if (t === 'response.function_call_arguments.delta' && letztes()) letztes().args += d.delta || '';
    else if (Array.isArray(d.choices) && d.choices[0]) {
      const dl = d.choices[0].delta || d.choices[0].message || {};
      if (typeof dl.content === 'string') s.text += dl.content;
      if (Array.isArray(dl.tool_calls)) for (const tc of dl.tool_calls) {
        const i = Number.isInteger(tc.index) ? tc.index : s.werkzeuge.length;
        if (!s.werkzeuge[i]) s.werkzeuge[i] = { name: '', args: '' };
        const w = s.werkzeuge[i];
        if (tc.function && tc.function.name && !w.name) w.name = tc.function.name;
        if (tc.function && tc.function.arguments) w.args += tc.function.arguments;
      }
    }
    if (s.text.length > 20000) s.text = s.text.slice(-12000);
    if (s.sub) { this.uebernimm(s); this.melde(st.tab); }
  }

  // laufende Anfrage -> aktueller Schritt des Subagents
  uebernimm(s, fertig) {
    const sub = s.sub, schritt = sub.schritte[sub.schritte.length - 1];
    if (!schritt) return;
    let text = s.text, werkzeuge = s.werkzeuge.filter(Boolean);
    // Modelle ohne echte Werkzeug-Aufrufe schreiben sie als <tool_call>{…}</tool_call> in den Text
    if (fertig) for (const m of text.matchAll(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g)) {
      try { const j = JSON.parse(m[1]); werkzeuge.push({ name: j.name, args: typeof j.arguments === 'string' ? j.arguments : JSON.stringify(j.arguments || {}) }); } catch {}
    }
    text = text.replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
    schritt.text = text.length > MAX_TEXT ? '…' + text.slice(-MAX_TEXT) : text;
    schritt.werkzeuge = werkzeuge.map((w) => ({ name: w.name || 'tool', info: kurzInfo(w.args) }));
    sub.zuletzt = Date.now();
  }

  ende(st, status, ausgabe) {
    const s = st.sicht;
    if (!s) return;
    const T = this.tab(st.tab);
    const mitWerkzeug = s.werkzeuge.some(Boolean) || /<tool_call>/.test(s.text);
    if (s.rolle === 'haupt') {
      const h = T.haupt;
      if (h) { h.wartet = status === 'ok' && mitWerkzeug; h.zuletzt = Date.now(); }
      if (this.ereignis) { try { this.ereignis(st.tab, { fertig: status === 'ok' && !mitWerkzeug, werkzeuge: s.werkzeuge.filter(Boolean).map((w) => ({ name: w.name || 'tool', info: kurzInfo(w.args) })) }); } catch {} }
      return;
    }
    const sub = s.sub;
    this.uebernimm(s, true);
    sub.tokens += ausgabe || 0;
    sub.status = status === 'abgebrochen' ? 'gestoppt' : status !== 'ok' ? 'fehler' : mitWerkzeug ? 'werkzeug' : 'fertig';
    this.melde(st.tab, true);
  }

  zustand(tab) {
    const T = this.tabs.get(tab);
    if (!T) return { tab, subs: [] };
    return {
      tab,
      subs: T.subs.map((x) => ({
        id: x.id, gruppe: x.gruppe, nr: x.nr, von: x.von, titel: x.titel, modell: x.modell, tokens: x.tokens, start: x.start, zuletzt: x.zuletzt,
        status: x.status !== 'geplant' && !['fertig', 'fehler', 'gestoppt'].includes(x.status) && Date.now() - x.zuletzt > STILL_NACH ? 'fertig' : x.status,
        schritte: x.schritte,
      })),
    };
  }

  // hoechstens alle 200 ms pro Tab ans Fenster (sofort bei Start/Ende)
  melde(tab, sofort) {
    const z = this.zeit.get(tab) || { letzt: 0, timer: null };
    this.zeit.set(tab, z);
    const los = () => { z.timer = null; z.letzt = Date.now(); try { this.sende(this.zustand(tab)); } catch {} };
    if (sofort || Date.now() - z.letzt > 200) { if (z.timer) clearTimeout(z.timer); return los(); }
    if (!z.timer) z.timer = setTimeout(los, 200);
  }
}

module.exports = { Agentsicht, fadenInfo, kurzInfo };
