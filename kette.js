// Cloud-Kette: ein Modell "kette,auto" in jedem Tab. Der Mess-Proxy probiert die Cloud-Anbieter der Reihe nach und springt
// zum naechsten, sobald einer sein Limit erreicht hat (429), keine Credits mehr hat, den Schluessel ablehnt oder ausfaellt.
// Der ganze Verlauf steckt in jeder Anfrage – der naechste Anbieter bekommt den Kontext also automatisch mit.
// Am Ende (wenn gewuenscht) das lokale Modell als letzter Notnagel.
const konten = require('./konten');

// Standard-Reihenfolge: Anbieter mit Gratis-Stufe zuerst; die kostenpflichtigen sind anfangs aus
const STANDARD = ['openrouter', 'gemini', 'groq', 'mistral', 'deepseek', 'openai', 'xai', 'anthropic'];
const GRATIS = new Set(['openrouter', 'gemini', 'groq', 'mistral']);
const MODI = ['aus', 'cloud-lokal', 'nur-cloud'];
// Welches Modell je Anbieter: das erste Muster, das passt (Liste neueste zuerst)
const WAHL = {
  gemini: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-pro$/, /flash/],
  groq: [/gpt-oss-120b/, /llama-3\.3-70b/, /qwen/, /llama/],
  mistral: [/^devstral-medium-latest$/, /^mistral-medium-latest$/, /^mistral-large-latest$/, /^devstral/, /latest$/],
  deepseek: [/^deepseek-chat$/],
  openai: [/^gpt-[\d.]+-mini$/, /^gpt-[\d.]+$/],
  xai: [/^grok-[\d.]+-fast/, /^grok-[\d.]+$/],
  anthropic: [/sonnet/],
};
const OR_GRATIS = 6; // so viele Gratis-Modelle von OpenRouter nacheinander
// welche Anfragen ein Anbieter versteht (lokal: Ollama / LM Studio koennen alle)
const PFADE = { anthropic: ['/v1/messages'], openrouter: ['/v1/chat/completions', '/v1/messages'], openai: ['/v1/chat/completions', '/v1/responses'] };
const pfadPasst = (id, pfad) => (PFADE[id] || ['/v1/chat/completions']).includes(pfad);

const MIN = 60000, STUNDE = 3600000;
function bisMorgen() {
  const d = new Date();
  d.setHours(24, 5, 0, 0);
  return d - Date.now();
}

class Kette {
  // cfg(): aktuelle Einstellungen; lokale(): Liste lokaler Modell-Ids (fuer den Notnagel)
  constructor({ cfg, lokale }) {
    this.cfg = cfg;
    this.lokale = lokale || (async () => []);
    this.sperren = new Map(); // "anbieter,modell" -> { bis, grund }
    this.zuletzt = new Map(); // tab -> zuletzt erfolgreicher Schluessel
    this.grund = new Map(); // tab -> warum zuletzt weitergesprungen wurde
    this.melden = null; // (x) => Hinweis an die Oberflaeche
    this.test = null; // Test: [{ backend, model, name, basis }]
  }
  einst() {
    const k = (this.cfg() || {}).kette || {};
    const eigen = (k.reihenfolge || []).filter((id) => STANDARD.includes(id));
    return {
      modus: MODI.includes(k.modus) ? k.modus : 'aus',
      reihenfolge: [...new Set([...eigen, ...STANDARD])],
      an: (id) => (k.an && typeof k.an[id] === 'boolean' ? k.an[id] : GRATIS.has(id)),
      lokal: typeof k.lokal === 'string' ? k.lokal : '',
    };
  }
  gesperrt(schluessel) {
    for (const k of [schluessel.replace(/,.*$/, ',*'), schluessel]) {
      const s = this.sperren.get(k);
      if (s && s.bis > Date.now()) return s;
      if (s) this.sperren.delete(k);
    }
    return null;
  }

  // Modelle, die die Kette bei einem Anbieter nimmt
  async modelle(id) {
    const liste = await konten.anbieterModelle(id);
    if (id === 'openrouter') {
      // groesste zuerst (Milliarden Parameter aus dem Namen, unbekannt = mittelgross), winzige (< 7B) nie – die schaffen keine Agent-Arbeit
      const groesse = (id) => { const z = [...String(id).matchAll(/(?:^|[-_/:])(\d+(?:\.\d+)?)b(?=$|[-_:])/gi)].map((x) => +x[1]); return z.length ? Math.max(...z) : 120; };
      return liste.filter((m) => m.frei && m.werkzeuge && groesse(m.model) >= 7)
        .sort((a, b) => groesse(b.model) - groesse(a.model) || (b.ctx || 0) - (a.ctx || 0)).slice(0, OR_GRATIS).map((m) => m.model);
    }
    const namen = liste.map((m) => m.model).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const re of WAHL[id] || []) { const t = namen.find((n) => re.test(n)); if (t) return [t]; }
    return namen.slice(0, 1);
  }
  async lokal() {
    const e = this.einst();
    if (e.lokal) return e.lokal;
    const d = (this.cfg() || {}).defaultModel || '';
    if (/^(ollama|lmstudio),/.test(d)) return d;
    return (await this.lokale())[0] || '';
  }

  // Reihenfolge der Versuche fuer eine Anfrage
  async kandidaten(pfad) {
    if (this.test) return this.test.filter((v) => !this.gesperrt(v.backend + ',' + v.model));
    const e = this.einst();
    if (e.modus === 'aus') return [];
    const ids = e.reihenfolge.filter((id) => konten.WOLKEN[id] && e.an(id) && pfadPasst(id, pfad) && !this.gesperrt(id + ',*') && konten.schluessel(konten.WOLKEN[id].key));
    const listen = await Promise.all(ids.map((id) => Promise.race([this.modelle(id).catch(() => []), new Promise((ok) => setTimeout(() => ok([]), 4000))])));
    const aus = [];
    ids.forEach((id, i) => { for (const m of listen[i]) if (!this.gesperrt(id + ',' + m)) aus.push({ backend: id, model: m, name: konten.WOLKEN[id].name, wolke: true }); });
    if (e.modus === 'cloud-lokal') {
      const l = await this.lokal();
      const m = /^(ollama|lmstudio),(.+)$/.exec(l);
      if (m) aus.push({ backend: m[1], model: m[2], name: 'local ' + m[2], wolke: false });
    }
    return aus;
  }

  // Ein Versuch ist schiefgegangen: sperren und sagen, ob der naechste drankommt
  melde(tab, v, status, kopf, text) {
    const t = String(text || '').slice(0, 3000);
    let ms = 0, grund = '', ganz = false; // ganz: der ganze Anbieter, nicht nur dieses Modell
    const schluesselFalsch = /api.?key|invalid.*key|key.*invalid|unauthori[sz]ed|authenticat/i.test(t);
    if (status === 429) {
      const ra = Number(kopf && kopf.get ? kopf.get('retry-after') : 0);
      const tag = /day|daily|per.?day|quota|RESOURCE_EXHAUSTED/i.test(t);
      ms = ra > 0 ? ra * 1000 : tag ? bisMorgen() : MIN;
      ganz = tag; // Tageslimit gilt fuers Konto, nicht nur fuer ein Modell
      grund = tag ? 'daily limit reached' : 'limit reached';
    } else if (status === 402) { ms = 6 * STUNDE; ganz = true; grund = /subscription|no_api_budget|plan/i.test(t) ? 'no plan active – activate the free plan in the provider console' : 'no credits left'; }
    else if (status === 401 || status === 403 || (status === 400 && schluesselFalsch)) { ms = STUNDE; ganz = true; grund = 'key not accepted'; }
    else if (status === 404 && /data policy|privacy|guardrail/i.test(t)) { ms = STUNDE; ganz = true; grund = 'free models are off in your OpenRouter privacy settings'; }
    else if (status === 404) { ms = 24 * STUNDE; grund = 'model not available'; }
    else if (!status || status === 408 || status >= 500) { ms = MIN; grund = status ? 'error ' + status : 'not reachable'; }
    // andere Anbieter verstehen die Anfrage oft trotzdem (zu lang, unbekanntes Feld …): weiter, ohne zu sperren
    else if (status >= 400 && status < 500) grund = 'could not handle the request';
    else return false;
    if (ms && v.wolke !== false) this.sperren.set(v.backend + ',' + (ganz ? '*' : v.model), { bis: Date.now() + ms, grund, name: v.name });
    this.grund.set(tab, `${v.name}: ${grund}`);
    return true;
  }
  // Antwort kommt: einmal Bescheid geben, wenn ein anderer Anbieter als zuletzt antwortet
  erfolg(tab, v) {
    const s = v.backend + ',' + v.model;
    if (this.zuletzt.get(tab) === s) return;
    this.zuletzt.set(tab, s);
    const grund = this.grund.get(tab) || '';
    this.grund.delete(tab);
    if (this.melden) this.melden({ tab, name: v.name, model: v.model, lokal: v.wolke === false, grund });
  }

  // fuer ⚙ Models → Accounts: jeder Anbieter mit Schluessel, an/aus, Modellen und Sperre
  async zustand() {
    const e = this.einst();
    const st = konten.status();
    const anbieter = await Promise.all(e.reihenfolge.map(async (id) => {
      const w = konten.WOLKEN[id];
      const schluessel = !!(st[w.key] && st[w.key].gesetzt);
      let modelle = [];
      if (schluessel) { try { modelle = await Promise.race([this.modelle(id), new Promise((ok) => setTimeout(() => ok(null), 4000))]) || []; } catch {} }
      const sperren = modelle.map((m) => this.gesperrt(id + ',' + m)).filter(Boolean);
      const alleGesperrt = this.gesperrt(id + ',*') || (modelle.length && sperren.length === modelle.length ? { bis: Math.min(...sperren.map((s) => s.bis)), grund: sperren[0].grund } : null);
      return {
        id, name: w.name, link: w.link, gratis: GRATIS.has(id), an: e.an(id), schluessel, modelle,
        sperre: alleGesperrt ? { bis: alleGesperrt.bis, grund: alleGesperrt.grund } : null,
      };
    }));
    return { modus: e.modus, lokal: e.lokal, anbieter };
  }
}

module.exports = { Kette, STANDARD, GRATIS, MODI };
