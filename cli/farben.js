// Glowline Code: Syntax-Farben fuer Code im Terminal (Diffs, live geschriebene Dateien, Codebloecke).
// Bewusst klein: eine Zeile rein, Stuecke { t, art } raus. Der Zustand ueber Zeilen hinweg (offener Block-Kommentar,
// mehrzeiliger String) ist ein einfacher String, damit man ihn wie einen Wert kopieren kann.
'use strict';

const W = (s) => new Set(s.split(/\s+/).filter(Boolean));
const JS_KW = W(`break case catch class const continue debugger default delete do else export extends finally for function if import in
  instanceof let new return super switch this throw try typeof var void while with yield async await of static get set from as interface type
  enum implements private public protected readonly declare namespace abstract keyof satisfies`);
const C_KW = W(`auto break case char const continue default do double else enum extern float for goto if int long register return short signed
  sizeof static struct switch typedef union unsigned void volatile while class public private protected new delete this namespace using template
  typename virtual override bool import package extends implements interface final throws throw try catch finally string var foreach in out ref
  async await internal sealed readonly fn let mut pub impl trait match mod use crate dyn where loop move unsafe Self self func go defer chan
  map range select struct type fallthrough`);
const PY_KW = W(`and as assert async await break class continue def del elif else except finally for from global if import in is lambda
  nonlocal not or pass raise return try while with yield match case self`);
const SH_KW = W(`if then else elif fi for while do done case esac function in return export local echo source alias param elseif foreach
  switch try catch finally throw begin process end exit`);
const SQL_KW = W(`select from where insert into update delete create table drop alter join left right inner outer on group by order having
  limit as and or not null values set primary key foreign references index distinct union all case when then else end is in like between`);
const LIT = W('true false null undefined NaN Infinity nil None True False nullptr iota $true $false $null');

// Sprache aus Dateiname oder Codeblock-Angabe
const ENDUNG = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js', javascript: 'js', typescript: 'js', node: 'js', vue: 'html', svelte: 'html',
  json: 'json', jsonc: 'json', json5: 'json',
  py: 'py', pyw: 'py', python: 'py',
  html: 'html', htm: 'html', xml: 'html', svg: 'html', xaml: 'html', csproj: 'html',
  css: 'css', scss: 'css', less: 'css', sass: 'css',
  c: 'c', h: 'c', cpp: 'c', cc: 'c', hpp: 'c', cs: 'c', java: 'c', kt: 'c', go: 'c', rs: 'c', rust: 'c', swift: 'c', dart: 'c', gd: 'py', gdscript: 'py',
  'c++': 'c', csharp: 'c', golang: 'c', php: 'c', scala: 'c',
  sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'sh', psm1: 'sh', powershell: 'sh', pwsh: 'sh', shell: 'sh', console: 'sh', bat: 'sh', cmd: 'sh',
  yaml: 'yaml', yml: 'yaml', toml: 'yaml', ini: 'yaml', env: 'yaml', cfg: 'yaml',
  sql: 'sql', md: 'md', markdown: 'md', lua: 'c', rb: 'py', ruby: 'py',
};
function sprache(name) {
  const s = String(name || '').toLowerCase().trim();
  if (!s) return null;
  if (ENDUNG[s]) return ENDUNG[s];
  const b = s.replace(/^.*[\\/]/, '');
  if (b === 'dockerfile' || b === 'makefile') return 'sh';
  const e = /\.([\w+-]+)$/.exec(b);
  return e ? ENDUNG[e[1]] || null : null;
}

const REGELN = {
  js: { kw: JS_KW, zk: ['//'], bk: ['/*', '*/'], str: ['"', "'", '`'], mehr: ['`'], typ: true },
  c: { kw: C_KW, zk: ['//'], bk: ['/*', '*/'], str: ['"', "'", '`'], mehr: [], typ: true },
  py: { kw: PY_KW, zk: ['#'], bk: null, str: ['"', "'"], mehr: ['"""', "'''"], typ: true },
  sh: { kw: SH_KW, zk: ['#', 'REM ', '::'], bk: ['<#', '#>'], str: ['"', "'"], mehr: [], var: true, ohneFall: true },
  sql: { kw: SQL_KW, zk: ['--'], bk: ['/*', '*/'], str: ["'", '"'], mehr: [], ohneFall: true },
  yaml: { kw: new Set(), zk: ['#', ';'], bk: null, str: ['"', "'"], mehr: [], schluessel: /^(\s*-?\s*)([\w.\-"' ]+?)(\s*[:=])(?=\s|$)/ },
  json: { kw: new Set(), zk: ['//'], bk: ['/*', '*/'], str: ['"'], mehr: [], json: true },
  css: { kw: new Set(), zk: [], bk: ['/*', '*/'], str: ['"', "'"], mehr: [], css: true },
};
const ZAHL = /(?:0x[\da-fA-F_]+|0b[01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)(?:px|em|rem|vh|vw|ms|s|deg|fr|n|u|f|L|%)?/y;
const NAME = /[A-Za-z_$@][\w$-]*/y;
const NAME_OHNE_STRICH = /[A-Za-z_$@][\w$]*/y;

// eine Zeile einfaerben. zustand: null oder das Ende eines offenen Blocks ('*/', '"""', '`', '-->' …)
function faerbe(zeile, spr, zustand = null) {
  const s = String(zeile);
  const r = [];
  const dazu = (t, art) => { if (!t) return; const l = r[r.length - 1]; if (l && l.art === art) l.t += t; else r.push({ t, art }); };
  if (!spr || spr === 'md') {
    if (spr === 'md' && /^\s*#{1,6}\s/.test(s)) dazu(s, 'kw');
    else if (spr === 'md') { for (const m of s.split(/(`[^`]+`)/)) dazu(m, m.startsWith('`') ? 'str' : 'text'); }
    else dazu(s, 'text');
    return { teile: r, zustand: null };
  }
  if (spr === 'html') return html(s, zustand);
  const R = REGELN[spr];
  let i = 0;
  // offener Block aus der Zeile davor
  if (zustand) {
    const k = s.indexOf(zustand);
    const art = zustand === (R.bk && R.bk[1]) ? 'kom' : 'str';
    if (k < 0) { dazu(s, art); return { teile: r, zustand }; }
    dazu(s.slice(0, k + zustand.length), art);
    i = k + zustand.length;
    zustand = null;
  }
  if (R.schluessel && !i) {
    const m = R.schluessel.exec(s);
    if (m) { dazu(m[1], 'text'); dazu(m[2], 'key'); dazu(m[3], 'text'); i = m[0].length; }
  }
  const beginnt = (x) => s.startsWith(x, i);
  while (i < s.length) {
    const ch = s[i];
    if (R.bk && beginnt(R.bk[0])) {
      const k = s.indexOf(R.bk[1], i + R.bk[0].length);
      if (k < 0) { dazu(s.slice(i), 'kom'); return { teile: r, zustand: R.bk[1] }; }
      dazu(s.slice(i, k + R.bk[1].length), 'kom'); i = k + R.bk[1].length; continue;
    }
    const zk = R.zk.find((x) => beginnt(x) && (x !== '#' || spr !== 'css') && (x.length > 1 || x !== '#' || !/[\w$]/.test(s[i - 1] || '')));
    if (zk && !(spr === 'sh' && zk === '#' && s[i + 1] === '>')) { dazu(s.slice(i), 'kom'); break; }
    const mehr = R.mehr.find((x) => beginnt(x));
    if (mehr) {
      const k = s.indexOf(mehr, i + mehr.length);
      if (k < 0) { dazu(s.slice(i), 'str'); return { teile: r, zustand: mehr }; }
      dazu(s.slice(i, k + mehr.length), 'str'); i = k + mehr.length; continue;
    }
    if (R.str.includes(ch)) {
      let k = i + 1;
      while (k < s.length && s[k] !== ch) k += s[k] === '\\' ? 2 : 1;
      const t = s.slice(i, k + 1);
      i = Math.min(s.length, k + 1);
      // JSON / Objekt-Schluessel: "name":
      if ((R.json || spr === 'js' || spr === 'py') && /^\s*:/.test(s.slice(i)) && !/\?\s*$/.test(s.slice(0, i - t.length))) dazu(t, 'key'); else dazu(t, 'str');
      continue;
    }
    if (/\d/.test(ch) && !/[\w$]/.test(s[i - 1] || '')) {
      ZAHL.lastIndex = i;
      const m = ZAHL.exec(s);
      if (m) { dazu(m[0], 'num'); i += m[0].length; continue; }
    }
    if (R.css) {
      const vorher = s.slice(0, i).trimEnd();
      const hol = (re) => { re.lastIndex = i; return re.exec(s); };
      let x;
      if (ch === '#' && /:/.test(vorher) && (x = hol(/#[\da-fA-F]{3,8}(?![\w-])/y))) { dazu(x[0], 'num'); i += x[0].length; continue; }
      if (ch === '@' && (x = hol(/@[\w-]+/y))) { dazu(x[0], 'kw'); i += x[0].length; continue; }
      if (/[\w-]/.test(ch) && (x = hol(/[\w-]+/y))) {
        const art = /^\s*:(?!:)/.test(s.slice(i + x[0].length)) && (!vorher || /[;{]$/.test(vorher)) ? 'key' : s.indexOf('{', i) > 0 && !/:/.test(vorher) ? 'tag' : 'text';
        dazu(x[0], art); i += x[0].length; continue;
      }
    }
    if (R.var && ch === '$') { const m = /\$[\w:{}]+/y; m.lastIndex = i; const x = m.exec(s); if (x) { dazu(x[0], LIT.has(x[0].toLowerCase()) ? 'lit' : 'var'); i += x[0].length; continue; } }
    const re = spr === 'sh' ? NAME : NAME_OHNE_STRICH;
    re.lastIndex = i;
    const m = /[A-Za-z_$@]/.test(ch) ? re.exec(s) : null;
    if (m) {
      const w = m[0];
      const klein = R.ohneFall ? w.toLowerCase() : w;
      let art = 'text';
      if (R.kw.has(klein)) art = 'kw';
      else if (LIT.has(w)) art = 'lit';
      else if (ch === '@') art = 'typ';
      else if (/^\s*\(/.test(s.slice(i + w.length)) && !R.json) art = 'fn';
      else if (R.typ && /^[A-Z][a-z0-9]/.test(w)) art = 'typ';
      dazu(w, art);
      i += w.length;
      continue;
    }
    dazu(ch, 'text');
    i++;
  }
  return { teile: r, zustand: null };
}
// HTML/XML: Tags, Attribute, Strings, Kommentare
function html(s, zustand) {
  const r = [];
  const dazu = (t, art) => { if (!t) return; const l = r[r.length - 1]; if (l && l.art === art) l.t += t; else r.push({ t, art }); };
  let i = 0;
  if (zustand === '-->') {
    const k = s.indexOf('-->');
    if (k < 0) { dazu(s, 'kom'); return { teile: r, zustand }; }
    dazu(s.slice(0, k + 3), 'kom'); i = k + 3; zustand = null;
  }
  let imTag = zustand === '>';
  zustand = null;
  while (i < s.length) {
    if (!imTag && s.startsWith('<!--', i)) {
      const k = s.indexOf('-->', i + 4);
      if (k < 0) { dazu(s.slice(i), 'kom'); return { teile: r, zustand: '-->' }; }
      dazu(s.slice(i, k + 3), 'kom'); i = k + 3; continue;
    }
    if (!imTag) {
      const m = /<\/?[\w:.-]+|<!\w+/y; m.lastIndex = i;
      const x = s[i] === '<' ? m.exec(s) : null;
      if (x) { dazu(x[0], 'tag'); i += x[0].length; imTag = true; continue; }
      const k = s.indexOf('<', i + 1);
      dazu(s.slice(i, k < 0 ? s.length : k), 'text'); i = k < 0 ? s.length : k; continue;
    }
    if (s.startsWith('/>', i) || s[i] === '>') { const t = s[i] === '>' ? '>' : '/>'; dazu(t, 'tag'); i += t.length; imTag = false; continue; }
    if (s[i] === '"' || s[i] === "'") { const k = s.indexOf(s[i], i + 1); const e = k < 0 ? s.length : k + 1; dazu(s.slice(i, e), 'str'); i = e; continue; }
    const a = /[\w:@.#-]+/y; a.lastIndex = i;
    const x = a.exec(s);
    if (x) { dazu(x[0], 'attr'); i += x[0].length; continue; }
    dazu(s[i], 'text'); i++;
  }
  return { teile: r, zustand: imTag ? '>' : null };
}

module.exports = { sprache, faerbe };
