// Mess-Proxy: steht zwischen Claude Code / Codex / OpenCode und Ollama bzw. LM Studio.
// Reicht alles unveraendert durch (beide koennen Anthropic- und OpenAI-Format selbst)
// und misst dabei Prefill, erstes Token und Tokens pro Sekunde.
//
// Pfad-Schema: /s/<tab>/<backend>/v1/...   (backend = auto | ollama | lmstudio)
// Modellnamen duerfen "ollama,name" oder "lmstudio,name" sein (wie bei claude-code-router).
const http = require('http');
const { EventEmitter } = require('events');

// Lokale Modelle (http://, also Ollama/LM Studio/Link): ohne Zeitlimit holen. Nodes fetch gibt nach 5 Minuten ohne Daten auf –
// so lange liest ein lokales Modell bei 100k+ Tokens Kontext aber schon mal ein, bevor das erste Wort kommt.
// Liefert dasselbe wie fetch, soweit Glowline es braucht (ok, status, headers, body, text()).
function holeOhneFrist(url, { method = 'GET', headers = {}, body, signal } = {}) {
  if (!/^http:\/\//i.test(String(url))) return fetch(url, { method, headers, body, signal });
  return new Promise((ok, nein) => {
    const daten = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const kopf = { ...headers };
    if (daten) kopf['content-length'] = String(daten.length);
    const q = http.request(url, { method, headers: kopf, signal }, (r) => {
      const h = new Headers();
      for (const [k, v] of Object.entries(r.headers)) if (v != null) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      ok({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, headers: h, body: r,
        text: async () => { const teile = []; for await (const t of r) teile.push(t); return Buffer.concat(teile).toString('utf8'); } });
    });
    q.on('error', (e) => nein(Object.assign(new Error('fetch failed'), { cause: e })));
    q.end(daten || undefined);
  });
}

// Ping nach so viel Stille (ms); im Selbsttest kuerzer (proxy.pingMs)
const PING_LOKAL = 20000;

const GEMESSEN = new Set(['/v1/messages', '/v1/responses', '/responses', '/v1/chat/completions', '/v1/completions', '/api/chat', '/api/generate']);
const WEG_ANFRAGE = new Set(['host', 'content-length', 'connection', 'accept-encoding']);
const WEG_ANTWORT = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

// Cloud-Anbieter nur mit Komma ("openai,gpt-5"), damit lokale Namen wie "openai/gpt-oss-20b" lokal bleiben
const WOLKEN_IDS = ['abo', 'chatgpt', 'anthropic', 'openai', 'openrouter', 'gemini', 'deepseek', 'groq', 'mistral', 'xai'];
const WOLKE = new RegExp(`^(${WOLKEN_IDS.join('|')}|kette),(.+)$`);
function teileModell(name) {
  const m = /^(ollama|lmstudio)[,/](.+)$/.exec(name) || WOLKE.exec(name);
  return m ? { backend: m[1], model: m[2] } : { backend: null, model: name };
}
const istWolke = (b) => WOLKEN_IDS.includes(b);
// Werkzeuge mit eigenem Google-Login (Gemini CLI): Glowline reicht Anfragen samt Login unveraendert durch und misst nur
const DURCH = { google: 'https://cloudcode-pa.googleapis.com', googleapi: 'https://generativelanguage.googleapis.com' };
const gemessen = (pfad) => GEMESSEN.has(pfad) || /:(stream)?generateContent$/i.test(pfad);

function liesKoerper(req) {
  return new Promise((ok, fehler) => {
    const teile = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', () => ok(Buffer.concat(teile)));
    req.on('error', fehler);
  });
}

// Offene Bloecke mitzaehlen; kommt LM Studios "kein gueltiger Werkzeug-Aufruf", das Fehler-Ereignis durch ein
// regulaeres Ende ersetzen: offene Bloecke schliessen, stop_reason max_tokens, message_stop.
const KAPUTTER_AUFRUF = 'Failed to generate a valid tool call';
function rettungsEnde(r, b, maxTokens) {
  r.rest += r.dec.decode(b, { stream: true });
  let i;
  while ((i = r.rest.indexOf('\n')) >= 0) {
    const z = r.rest.slice(0, i).trim();
    r.rest = r.rest.slice(i + 1);
    if (!z.startsWith('data:') || !z.includes('content_block_')) continue;
    try {
      const d = JSON.parse(z.slice(5));
      if (d.type === 'content_block_start') r.offen.add(d.index);
      else if (d.type === 'content_block_stop') r.offen.delete(d.index);
    } catch {}
  }
  const wo = b.indexOf('event: error');
  if (wo < 0 || b.indexOf(KAPUTTER_AUFRUF, wo) < 0) return b;
  r.fertig = true;
  const ev = (typ, d) => `event: ${typ}\ndata: ${JSON.stringify({ type: typ, ...d })}\n\n`;
  let ersatz = '';
  for (const index of [...r.offen].sort((x, y) => x - y)) ersatz += ev('content_block_stop', { index });
  ersatz += ev('message_delta', { delta: { stop_reason: 'max_tokens', stop_sequence: null }, usage: { output_tokens: maxTokens || 0 } });
  ersatz += ev('message_stop', {});
  return Buffer.concat([b.subarray(0, wo), Buffer.from(ersatz)]);
}

// LM Studio meldet einen Kontext, der waehrend der Antwort volllaeuft, als "Context size has been exceeded." – das kennen
// OpenCode und Claude Code nicht als Kontext-Ueberlauf (kein Zusammenfassen, die Aufgabe scheitert immer wieder).
// Glowline haengt Woerter an, auf die beide reagieren.
const VOLL = 'Context size has been exceeded.';
const VOLL_NEU = 'Context size has been exceeded (context window exceeded, prompt is too long for the loaded context).';
const vollUebersetzen = (b) => (b.includes(VOLL) ? Buffer.from(Buffer.from(b).toString('utf8').split(VOLL).join(VOLL_NEU)) : b);

// LM Studio (llama.cpp) teilt den geladenen Kontext auf alle gleichzeitigen Anfragen an ein Modell auf (Parallel 4).
// Zusammen zu gross -> alle brechen mit "Context size has been exceeded" ab. Darum: passt eine neue Anfrage nicht mehr
// neben die laufenden, wartet sie, bis genug frei ist. Kleine Anfragen laufen weiter gleichzeitig.
const ANTWORT_RESERVE = 16384;
function lmBedarf(roh, json) {
  const aus = Math.min(+(json && (json.max_tokens || json.max_output_tokens || json.max_completion_tokens)) || ANTWORT_RESERVE, ANTWORT_RESERVE);
  return Math.ceil(roh.length / 3.5) + aus;
}

class StatsProxy extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.nr = 0;
    this.lmBelegt = new Map(); // Modell -> { summe, laeuft, warte: [] }
    this.durch = { ...DURCH };
  }

  // Platz im Kontext eines LM-Studio-Modells reservieren; liefert eine Freigabe-Funktion (einmal aufrufbar)
  lmPlatz(model, bedarf, ctx, signal) {
    let b = this.lmBelegt.get(model);
    if (!b) this.lmBelegt.set(model, (b = { summe: 0, laeuft: 0, warte: [] }));
    const passt = (n) => b.laeuft === 0 || b.summe + n <= ctx;
    const nimm = (n) => {
      b.summe += n; b.laeuft++;
      let frei = false;
      return () => {
        if (frei) return;
        frei = true; b.summe -= n; b.laeuft--;
        while (b.warte.length && passt(b.warte[0].n)) { const w = b.warte.shift(); w.ok(nimm(w.n)); }
      };
    };
    if (!b.warte.length && passt(bedarf)) return Promise.resolve(nimm(bedarf));
    return new Promise((ok, nein) => {
      const w = { n: bedarf, ok };
      b.warte.push(w);
      if (signal) signal.addEventListener('abort', () => { const i = b.warte.indexOf(w); if (i >= 0) { b.warte.splice(i, 1); nein(new Error('aborted')); } }, { once: true });
    });
  }

  listen(port) {
    return new Promise((ok, fehler) => {
      this.server = http.createServer((q, s) =>
        this.handle(q, s).catch((err) => {
          if (!s.headersSent) s.writeHead(502, { 'content-type': 'application/json' });
          s.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'Glowline: ' + err.message } }));
        })
      );
      this.server.requestTimeout = 0;
      this.server.headersTimeout = 0;
      this.server.on('error', fehler);
      this.server.listen(port, '127.0.0.1', ok);
    });
  }

  // Eigener Port fuer eine App (Lastlook & Co.): die App bekommt ihn als Ollama-Adresse (OLLAMA_HOST usw.).
  // Alles, was dort ankommt, laeuft durch denselben Mess-Proxy – unter der Kennung der App, damit Glowline
  // Tokens pro Sekunde und "Saved" auch fuer Apps zeigt. Ollama-eigene Pfade (/api/...) gehen zu Ollama.
  appTor(kennung) {
    this.tore = this.tore || new Map();
    if (this.tore.has(kennung)) return this.tore.get(kennung);
    const p = new Promise((ok, fehler) => {
      const srv = http.createServer((q, s) => {
        const pfad = String(q.url || '/');
        q.url = '/s/' + encodeURIComponent(kennung) + '/' + (pfad.startsWith('/api/') ? 'ollama' : 'auto') + pfad;
        this.handle(q, s).catch((err) => {
          if (!s.headersSent) s.writeHead(502, { 'content-type': 'application/json' });
          s.end(JSON.stringify({ error: 'Glowline: ' + err.message }));
        });
      });
      srv.requestTimeout = 0;
      srv.headersTimeout = 0;
      srv.on('error', (e) => { this.tore.delete(kennung); fehler(e); });
      srv.listen(0, '127.0.0.1', () => ok(srv.address().port));
    });
    this.tore.set(kennung, p);
    return p;
  }

  async handle(req, res) {
    const z = { frei: null };
    try { return await this.anfrage(req, res, z); } finally { if (z.frei) z.frei(); }
  }

  async anfrage(req, res, z) {
    // Browser schicken immer einen Origin mit (bei DNS-Rebinding auch einen fremden Host). Solche Anfragen nie
    // weiterreichen, sonst koennte eine Webseite ueber Glowline die eigenen API-Schluessel benutzen.
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost|\[::1\])$/i.test(host)) { res.writeHead(403).end(); return; }
    const url = new URL(req.url, 'http://lokal');
    let pfad = url.pathname, tab = null, backend = 'auto';
    const s = /^\/s\/([^/]+)\/([^/]+)(\/.*)?$/.exec(pfad);
    if (s) { tab = decodeURIComponent(s[1]); backend = s[2]; pfad = s[3] || '/'; }
    if (backend === 'auto') backend = this.cfg.defaultBackend || 'ollama';

    const roh = await liesKoerper(req);
    let json = null;
    if (roh.length && (req.headers['content-type'] || '').includes('json')) {
      try { json = JSON.parse(roh.toString('utf8')); } catch {}
    }

    let model = json && typeof json.model === 'string' ? json.model : null;
    if (model) {
      const t = teileModell(model);
      if (t.backend) backend = t.backend;
      model = json.model = t.model;
      // Modelle, die in Ollama kein "Denken" koennen: Thinking-Felder entfernen
      if ((this.cfg.ohneDenken || []).includes(model)) {
        delete json.thinking; delete json.reasoning; delete json.reasoning_effort; delete json.think;
      }
    }
    // Cloud-Kette ("kette,auto"): Anbieter der Reihe nach, bei Limit/Fehler weiter zum naechsten (kette.js)
    const kette = backend === 'kette' && this.kette && req.method === 'POST' && !!json && pfad !== '/v1/messages/count_tokens';
    if (backend === 'kette' && !kette) backend = 'ollama';
    const durch = this.durch[backend] || null;
    const wolke = !kette && !durch && istWolke(backend) && this.wolke;
    if (!kette && !wolke && !durch && !this.cfg.backends[backend]) backend = 'ollama';

    if (!wolke && pfad === '/v1/messages/count_tokens') return this.zaehleTokens(req, res, backend, pfad + url.search, json);

    const kopf = {};
    for (const [k, v] of Object.entries(req.headers)) if (!WEG_ANFRAGE.has(k)) kopf[k] = v;
    let versuche = null;
    if (kette) {
      versuche = await this.kette.kandidaten(pfad);
      if (!versuche.length) {
        res.writeHead(503, { 'content-type': 'application/json' });
        const an = this.kette.einst().modus !== 'aus';
        res.end(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: an
          ? 'Glowline cloud chain: every provider is at its limit or has no key right now – add keys under Models → Accounts or wait a bit'
          : 'Glowline cloud chain is off – turn it on under Models → Accounts' } }));
        return;
      }
    }
    // Cloud: der Schluessel kommt erst hier dazu (Platzhalter "glowline" wird ersetzt)
    const zielFuer = (b, k) => (durch ? durch + pfad : wolke || (kette && istWolke(b)) ? this.wolke(b, pfad, k) : this.cfg.backends[b] + pfad) + url.search;
    // Gemini-API: das Modell steht im Pfad (/v1beta/models/<modell>:streamGenerateContent)
    if (!model && durch) { const mp = /\/models\/([^/:]+):/.exec(pfad); if (mp) model = mp[1]; }

    const ac = new AbortController();
    res.on('close', () => { if (!res.writableFinished) ac.abort(); });

    // OpenAI-Chat gestreamt ohne include_usage: dann kommt nie eine Token-Zahl (Prompt, Saved bleiben leer – z. B. ARTEX, Qwen Code).
    // Glowline fragt die Zaehler selbst mit an und nimmt das zusaetzliche Stueck ({choices: [], usage}) wieder raus,
    // damit der Client genau das bekommt, was er bestellt hat. Mistral kennt den Schalter nicht (schickt die Zahlen ohnehin).
    let usageVerstecken = false;
    if (json && pfad === '/v1/chat/completions' && json.stream === true && !(json.stream_options && json.stream_options.include_usage)
      && !kette && backend !== 'mistral') {
      json.stream_options = { ...(json.stream_options || {}), include_usage: true };
      usageVerstecken = true;
    }
    const st = req.method === 'POST' && json && gemessen(pfad) ? this.beginne(tab, backend, model, json) : null;
    if (st) st.rohLaenge = roh.length;
    // Subagent-Ansicht: welche Unterhaltung ist das (Haupt-Agent oder Subagent)?
    if (st && this.sicht) { try { this.sicht.start(st, json, pfad); } catch {} }
    // Bubble oben am Bildschirm: arbeitet gerade ein Agent?
    if (st && this.blase) { try { this.blase.start(st, json, pfad); } catch {} }

    let oben;
    for (let i = 0; ; i++) {
      const v = versuche ? versuche[i] : null;
      const kopfJetzt = { ...kopf };
      const letzter = !versuche || i === versuche.length - 1;
      // in dieser Anfrage gerade gesperrt (z. B. Tageslimit des ganzen Kontos): die anderen Modelle des Anbieters gar nicht erst fragen
      if (v && i > 0 && !letzter && v.wolke !== false && this.kette.gesperrt(v.backend + ',' + v.model)) continue;
      let ziel;
      try {
        if (v) {
          backend = v.backend; model = json.model = v.model;
          // Ollama-eigener Wert (Denken aus) – Cloud-Anbieter kennen ihn nicht
          if (v.wolke !== false && json.reasoning_effort === 'none') delete json.reasoning_effort;
          if (st) { st.backend = backend; st.model = model; }
          ziel = v.basis ? v.basis + pfad + url.search : zielFuer(backend, kopfJetzt);
        } else ziel = zielFuer(backend, kopfJetzt);
        if (backend === 'lmstudio' && model && req.method === 'POST' && this.vorLm) {
          const ctx = await this.vorLm(model).catch(() => null);
          if (ctx && st && !z.frei) z.frei = await this.lmPlatz(model, lmBedarf(roh, json), ctx, ac.signal).catch((e) => { this.beende(st, 'abgebrochen'); throw e; });
        }
      } catch (e) {
        if (!letzter) { this.kette.melde(tab, v, 401, null, ''); continue; }
        throw e;
      }
      try {
        oben = await holeOhneFrist(ziel, {
          method: req.method,
          headers: kopfJetzt,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : json ? JSON.stringify(json) : roh,
          signal: ac.signal,
        });
      } catch (e) {
        if (v && !letzter && !ac.signal.aborted) { this.kette.melde(tab, v, 0, null, ''); continue; }
        if (st) this.beende(st, 'fehler', `${backend} not reachable`);
        throw new Error(`${backend} not reachable (${(e.cause && e.cause.code) || e.message})`);
      }
      if (v && !oben.ok) {
        // Limit erreicht, Schluessel abgelehnt, Anbieter faellt aus …: naechsten Anbieter mit derselben Anfrage (= ganzer Kontext)
        const text = await oben.text().catch(() => '');
        if (this.kette.melde(tab, v, oben.status, oben.headers, text) && !letzter) continue;
        res.writeHead(oben.status, { 'content-type': oben.headers.get('content-type') || 'application/json' });
        res.end(text);
        if (st) this.beende(st, 'fehler', fehlerText(text) || `HTTP ${oben.status}`);
        return;
      }
      if (v) this.kette.erfolg(tab, v);
      break;
    }

    const rk = {};
    oben.headers.forEach((v, k) => { if (!WEG_ANTWORT.has(k)) rk[k] = v; });
    res.writeHead(oben.status, rk);
    if (!oben.body) { res.end(); if (st) this.beende(st, oben.ok ? 'ok' : 'fehler'); return; }

    // ChatGPT (Codex-Login) schickt seinen Stream ohne content-type: dann zaehlt, was bestellt war
    const ctOben = oben.headers.get('content-type') || '';
    const strom = ctOben.includes('event-stream') || (!ctOben && !!json && json.stream === true);
    // Ollamas eigenes Format (/api/chat, /api/generate) streamt eine JSON-Zeile pro Stueck statt SSE
    const zeilen = !strom && (oben.headers.get('content-type') || '').includes('ndjson');
    const dec = new TextDecoder();
    let puffer = '', ganz = '';
    // nur die von Glowline zusaetzlich bestellten Zaehler-Stuecke rausfiltern (ganze SSE-Ereignisse, nie halbe)
    const filter = usageVerstecken && strom && oben.ok ? { dec: new TextDecoder(), rest: '' } : null;
    const schreibe = (b) => {
      if (!filter) return res.write(b);
      filter.rest += filter.dec.decode(b, { stream: true });
      let t, raus = '';
      while ((t = /\r?\n\r?\n/.exec(filter.rest))) {
        const ev = filter.rest.slice(0, t.index + t[0].length);
        filter.rest = filter.rest.slice(t.index + t[0].length);
        const d = /^data:\s*(\{.*\})\s*$/s.exec(ev.trim());
        if (d) { try { const j = JSON.parse(d[1]); if (Array.isArray(j.choices) && !j.choices.length && j.usage) continue; } catch {} }
        raus += ev;
      }
      if (raus) res.write(raus);
    };
    // Lebenszeichen: LM Studio schickt einen Werkzeug-Aufruf (z. B. Write mit einer ganzen Datei) erst, wenn er fertig ist –
    // bei langsamen lokalen Modellen minutenlang kein Byte. Damit niemand (Claude Code, Codex …) wegen Stille auflegt,
    // schickt Glowline dann alle 20 s einen Ping: im Anthropic-Format ein "ping"-Ereignis, sonst einen SSE-Kommentar.
    // Nur zwischen zwei Ereignissen (nie mitten in eines hinein).
    let letzte = Date.now(), ende = '\n\n';
    const pingMs = this.pingMs || PING_LOKAL;
    // LM Studio: stoesst das Modell mitten in einem Werkzeug-Aufruf an max_tokens (z. B. eine ganze Datei in einem Write),
    // ist das JSON halb und LM Studio schickt nur "event: error – Failed to generate a valid tool call". Claude Code
    // nennt das "Server error mid-response" und die ganze Aufgabe bleibt stehen. Glowline macht daraus ein sauberes
    // Ende mit stop_reason "max_tokens": dann macht Claude Code selbst weiter ("Output token limit hit … in kleineren Stuecken").
    const retten = strom && oben.ok && pfad === '/v1/messages' && !istWolke(backend) && !durch && backend !== 'kette'
      ? { dec: new TextDecoder(), rest: '', offen: new Set(), fertig: false } : null;
    const ping = pingMs && strom && oben.ok && !istWolke(backend) && !durch && backend !== 'kette'
      ? setInterval(() => {
        if (Date.now() - letzte < pingMs || res.writableEnded || !/\n\r?\n$/.test(ende)) return;
        res.write(pfad === '/v1/messages' ? 'event: ping\ndata: {"type": "ping"}\n\n' : ': ping\n\n');
        letzte = Date.now();
      }, Math.min(5000, pingMs)) : null;
    try {
      for await (const roh of oben.body) {
        let stueck = roh;
        if (retten) {
          if (retten.fertig) continue;
          stueck = rettungsEnde(retten, Buffer.from(roh), json && json.max_tokens);
          if (retten.fertig && st) st.gerettet = true;
        }
        if (!istWolke(backend) && !durch && backend !== 'kette') stueck = vollUebersetzen(stueck);
        schreibe(stueck);
        letzte = Date.now();
        if (ping) ende = (ende + Buffer.from(stueck).toString('latin1')).slice(-4);
        if (!st) continue;
        const text = dec.decode(stueck, { stream: true });
        if ((strom || zeilen) && oben.ok) {
          puffer += text;
          let i;
          while ((i = puffer.indexOf('\n')) >= 0) {
            const zeile = puffer.slice(0, i).trim();
            puffer = puffer.slice(i + 1);
            if (strom && zeile.startsWith('data:')) this.ereignis(st, zeile.slice(5).trim());
            else if (zeilen && zeile) this.ereignis(st, zeile);
          }
        } else if (ganz.length < 4e6) ganz += text;
      }
    } catch {
      if (ping) clearInterval(ping);
      // Clients legen oft direkt nach dem letzten Ereignis auf (Codex): war die Antwort schon komplett, ist das kein Abbruch
      if (st) this.beende(st, st.komplett ? 'ok' : 'abgebrochen');
      res.end();
      return;
    }
    if (ping) clearInterval(ping);
    if (filter && filter.rest) res.write(filter.rest);
    res.end();
    if (!st) return;
    if (!oben.ok) return this.beende(st, 'fehler', fehlerText(ganz) || `HTTP ${oben.status}`);
    if (zeilen && puffer.trim()) this.ereignis(st, puffer.trim());
    if (!strom && !zeilen && ganz) { try { const j = JSON.parse(ganz); const g = geminiTeil(j); this.verbrauch(st, j.usage || (g && geminiVerbrauch(g.usageMetadata)) || ollamaVerbrauch(st, j)); } catch {} }
    this.beende(st, 'ok');
  }

  // Ollama kennt count_tokens nicht immer -> grob schaetzen statt Fehler
  async zaehleTokens(req, res, backend, pfad, json) {
    try {
      const r = await fetch(this.cfg.backends[backend] + pfad, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json || {}),
      });
      if (r.ok) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(await r.text()); }
    } catch {}
    const n = Math.ceil(JSON.stringify([json && json.system, json && json.messages, json && json.tools]).length / 3.5);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ input_tokens: n }));
  }

  beginne(tab, backend, model, json) {
    const st = {
      id: ++this.nr, tab, backend, model, t0: Date.now(), erstes: 0, deltas: 0, denkDeltas: 0,
      eingabe: 0, ausgabe: 0, gesendet: 0, max: json.max_tokens || json.max_output_tokens || null,
    };
    this.emit('stat', { phase: 'start', id: st.id, tab, backend, model, t0: st.t0 });
    return st;
  }

  verbrauch(st, u) {
    if (!u) return;
    // Anthropic-Format: input_tokens = nur neu verarbeitete, Cache kommt extra.
    // OpenAI-Format: prompt_tokens = alles, davon cached_tokens aus dem Cache.
    const cache = u.cache_read_input_tokens ?? (u.prompt_tokens_details || u.input_tokens_details || {}).cached_tokens ?? 0;
    let ein, neu;
    if (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) {
      neu = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      ein = neu + (u.cache_read_input_tokens || 0);
    } else {
      ein = u.input_tokens ?? u.prompt_tokens ?? 0;
      neu = Math.max(0, ein - cache);
    }
    const aus = u.output_tokens ?? u.completion_tokens ?? 0;
    if (ein > 0) { st.eingabe = ein; st.neu = neu; }
    if (aus > 0) st.ausgabe = aus;
  }

  ereignis(st, daten) {
    if (daten === '[DONE]') { st.komplett = true; return; }
    if (!daten) return;
    let d;
    try { d = JSON.parse(daten); } catch { return; }
    const t = d.type;
    let token = false, denkt = false;
    if (t === 'content_block_delta') { token = true; denkt = !!(d.delta && d.delta.type === 'thinking_delta'); }
    else if (t === 'message_start') this.verbrauch(st, d.message && d.message.usage);
    else if (t === 'message_delta') this.verbrauch(st, d.usage);
    else if (t === 'message_stop') st.komplett = true;
    else if (typeof t === 'string' && t.startsWith('response.')) {
      if (t.endsWith('.delta')) { token = true; denkt = t.includes('reasoning'); }
      else if (t === 'response.completed' || t === 'response.incomplete') { this.verbrauch(st, d.response && d.response.usage); st.komplett = true; }
    } else if (Array.isArray(d.choices)) {
      const dl = d.choices[0] && (d.choices[0].delta || d.choices[0]);
      if (dl && (dl.content || dl.reasoning || dl.reasoning_content || dl.tool_calls || dl.text)) { token = true; denkt = !!((dl.reasoning || dl.reasoning_content) && !dl.content); }
      if (d.usage) this.verbrauch(st, d.usage);
    } else if (geminiTeil(d)) {
      // Gemini (Google-Login: { response: { candidates, usageMetadata } }, API: { candidates, usageMetadata }) – kommt in Stuecken
      const g = geminiTeil(d);
      st.stueckweise = true;
      const teile = (g.candidates && g.candidates[0] && g.candidates[0].content && g.candidates[0].content.parts) || [];
      if (teile.some((p) => p.text || p.functionCall)) token = true;
      if (g.usageMetadata) this.verbrauch(st, geminiVerbrauch(g.usageMetadata));
      if (g.candidates && g.candidates[0] && g.candidates[0].finishReason) st.komplett = true;
    } else if ('done' in d && (d.message || 'response' in d)) {
      // Ollama-eigenes Format: { message: { content }, done } bzw. { response, done }, am Ende die Zaehler
      const m = d.message || {};
      if (m.content || m.thinking || (m.tool_calls && m.tool_calls.length) || d.response || d.thinking) { token = true; denkt = !!((m.thinking || d.thinking) && !m.content && !d.response); }
      if (d.done) { this.verbrauch(st, ollamaVerbrauch(st, d)); st.komplett = true; }
    }
    if (token) { if (denkt) st.denkDeltas++; this.tick(st); }
    if (st.sicht && this.sicht) { try { this.sicht.lies(st, d); } catch {} }
  }

  tick(st) {
    const jetzt = Date.now();
    st.deltas++;
    if (!st.erstes) {
      st.erstes = jetzt;
      this.emit('stat', { phase: 'erstes', id: st.id, tab: st.tab, ttft: (jetzt - st.t0) / 1000, eingabe: st.eingabe });
    }
    if (jetzt - st.gesendet < 150) return;
    st.gesendet = jetzt;
    const dauer = (jetzt - st.erstes) / 1000;
    this.emit('stat', {
      phase: 'lauf', id: st.id, tab: st.tab, tokens: st.deltas,
      tps: dauer > 0.6 && st.deltas >= 8 ? (st.deltas - 1) / dauer : null,
    });
  }

  beende(st, status, meldung) {
    const ende = Date.now();
    const aus = st.ausgabe || st.deltas;
    // Anbieter ohne Token-Zahl fuer den Prompt: grob aus der Groesse der Anfrage schaetzen (~3,5 Zeichen pro Token)
    if (status === 'ok' && !st.eingabe && st.rohLaenge > 0) { st.eingabe = st.neu = Math.ceil(st.rohLaenge / 3.5); st.geschaetzt = true; }
    if (st.sicht && this.sicht) { try { this.sicht.ende(st, status, aus); } catch {} }
    if (this.blase) { try { this.blase.ende(st, status); } catch {} }
    const ttft = st.erstes ? (st.erstes - st.t0) / 1000 : null;
    // Nur wenn wirklich Token fuer Token gestreamt wurde, ist (Tokens / Streamzeit) die echte Geschwindigkeit.
    // Kommt z. B. ein Tool-Aufruf am Stueck, waere das Zeitfenster winzig -> unrealistische Spitzen.
    const fenster = (ende - (st.erstes || ende)) / 1000;
    const stueckTps = st.stueckweise && st.erstes && st.deltas >= 3 && fenster >= 0.3 && aus > st.deltas ? (aus - aus / st.deltas) / fenster : null;
    const dekodier = st.olTps ? st.olTps : stueckTps ? stueckTps : st.erstes && st.deltas >= 8 && fenster >= 0.5 && st.deltas >= aus * 0.7
      ? (Math.max(aus, st.deltas) - 1) / fenster
      : null;
    this.emit('stat', {
      phase: 'ende', id: st.id, tab: st.tab, backend: st.backend, model: st.model, status, meldung: meldung || null,
      eingabe: st.eingabe, ausgabe: aus, ttft, dauer: (ende - st.t0) / 1000,
      neu: st.neu, tps: dekodier,
      // Anteil der Ausgabe, der Nachdenken war (Reasoning-Modelle wie Qwen) – aus den gestreamten Stuecken
      denkAnteil: st.deltas ? st.denkDeltas / st.deltas : 0,
      // Prefill nur aus wirklich neu verarbeiteten Tokens (Cache-Treffer kosten keine Rechenzeit)
      prefill: st.neu > 32 && ttft ? st.neu / ttft : null,
    });
  }
}

const geminiTeil = (d) => (d && d.response && typeof d.response === 'object' && (d.response.candidates || d.response.usageMetadata) ? d.response
  : d && (d.candidates || d.usageMetadata) ? d : null);
const geminiVerbrauch = (u) => u && ({ prompt_tokens: u.promptTokenCount || 0, completion_tokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0),
  prompt_tokens_details: { cached_tokens: u.cachedContentTokenCount || 0 } });

// Ollamas eigene Zaehler (prompt_eval_count / eval_count) ins OpenAI-Format; dazu Ollamas eigene, genaue Geschwindigkeit
function ollamaVerbrauch(st, d) {
  if (!d || d.eval_count == null) return null;
  if (d.eval_duration > 0 && d.eval_count >= 8) st.olTps = d.eval_count / (d.eval_duration / 1e9);
  return { prompt_tokens: d.prompt_eval_count || 0, completion_tokens: d.eval_count || 0 };
}

function fehlerText(roh) {
  try {
    const j = JSON.parse(roh);
    return (j.error && (j.error.message || j.error)) || j.message || null;
  } catch { return roh ? roh.slice(0, 200) : null; }
}

module.exports = {
  istWolke, StatsProxy, teileModell, holeOhneFrist };
