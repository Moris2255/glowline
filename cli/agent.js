// Glowline Code als Coding-Agent: Werkzeuge, die im Terminal (im Projektordner) laufen.
// Bewusst wenige, kurz beschriebene Werkzeuge – lokale Modelle verschlucken sich an 20+ langen Schemas.
// Dazu: Aenderungen als Diff, Zwischenstaende fuer /undo + /redo, Formatieren und Fehlerpruefung nach jeder
// Aenderung (wie OpenCode), Werkzeug-Aufrufe aus Text retten (kleine Modelle schreiben sie gern als JSON in den Text).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const WIN = process.platform === 'win32';
const MAX_AUSGABE = 30000; // Zeichen pro Werkzeug-Ergebnis fuers Modell
const IGNORIERT = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', '.cache', 'target', '.idea', '.vs', 'coverage', 'dist-link', '.gradle', 'bin', 'obj']);

// ---------- Werkzeuge (Schemas) ----------
// art: lesen (nie fragen), schreiben (Dateien), befehl (Shell), intern
const WERKZEUGE = [
  {
    name: 'read', art: 'lesen',
    description: 'Read a file (numbered lines) or list a folder.',
    params: { path: { type: 'string' }, offset: { type: 'integer', description: 'first line, 1-based' }, limit: { type: 'integer', description: 'number of lines' } },
    pflicht: ['path'],
  },
  {
    name: 'edit', art: 'schreiben',
    description: 'Replace text in a file. "old" must be copied exactly from the file (without line numbers) and be unique – add surrounding lines if needed.',
    params: { path: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' }, replace_all: { type: 'boolean' } },
    pflicht: ['path', 'old', 'new'],
  },
  {
    name: 'write', art: 'schreiben',
    description: 'Create a file or replace its whole content.',
    params: { path: { type: 'string' }, content: { type: 'string' } },
    pflicht: ['path', 'content'],
  },
  {
    name: 'list', art: 'lesen',
    description: 'Find files by glob pattern like "src/**/*.ts". Without pattern: all project files.',
    params: { pattern: { type: 'string' }, path: { type: 'string', description: 'folder to search in' } },
    pflicht: [],
  },
  {
    name: 'grep', art: 'lesen',
    description: 'Search file contents with a regular expression. Returns file:line: text.',
    params: { pattern: { type: 'string' }, path: { type: 'string' }, glob: { type: 'string', description: 'only files like "*.js"' } },
    pflicht: ['pattern'],
  },
  {
    name: 'bash', art: 'befehl',
    description: `Run a ${WIN ? 'PowerShell' : 'bash'} command in the project folder (tests, builds, git, installing packages).`,
    params: { command: { type: 'string' }, timeout: { type: 'integer', description: 'seconds, default 120' } },
    pflicht: ['command'],
  },
  {
    name: 'todo', art: 'intern',
    description: 'Set your task list (replaces it). Use it for work with 3 or more steps. Status: pending, in_progress, done.',
    params: { items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'done'] } }, required: ['text', 'status'] } } },
    pflicht: ['items'],
  },
];
const ART = Object.fromEntries(WERKZEUGE.map((w) => [w.name, w.art]));
// Werkzeuge im OpenAI-Format; nurLesen: Plan- und Lese-Modus bekommen nur die lesenden
function schemas(nurLesen) {
  return WERKZEUGE.filter((w) => !nurLesen || w.art === 'lesen' || w.art === 'intern').map((w) => ({
    type: 'function',
    function: { name: w.name, description: w.description, parameters: { type: 'object', properties: w.params, required: w.pflicht } },
  }));
}
// fuer Modelle ohne Werkzeug-Unterstuetzung: Werkzeuge als Text im System-Prompt
function alsText(nurLesen) {
  const z = ['You can use these tools. To use one, reply with ONLY this (one or more blocks, nothing else):',
    '<tool_call>{"name": "read", "arguments": {"path": "src/app.js"}}</tool_call>', 'Tools:'];
  for (const w of WERKZEUGE) if (!nurLesen || w.art !== 'schreiben' && w.art !== 'befehl') z.push(`- ${w.name}(${Object.keys(w.params).map((k) => k + (w.pflicht.includes(k) ? '' : '?')).join(', ')}): ${w.description}`);
  z.push('After each tool call you get the result. When you are done, answer normally without a tool call.');
  return z.join('\n');
}

// ---------- System-Prompt ----------
const MODUS_TEXT = {
  ask: 'Changes and commands need the user\'s OK – Glowline asks them for you. Just use the tools.',
  auto: 'You may change files and run commands without asking.',
  plan: 'PLAN MODE: you can only look (read, list, grep). Do NOT change anything yet. Look at the relevant code, then answer with a short numbered plan of what you would change and where. The user approves it before you build.',
  lesen: 'READ-ONLY MODE: you can only look (read, list, grep), not change files or run commands.',
};
// Projektregeln wie bei Claude Code / Codex / OpenCode: AGENTS.md, CLAUDE.md, … vom Projektordner bis hoch zum Laufwerk
const REGEL_DATEIEN = ['AGENTS.md', 'CLAUDE.md', 'GLOWLINE.md', '.github/copilot-instructions.md'];
function projektRegeln(cwd) {
  const funde = [];
  let ordner = path.resolve(cwd);
  for (let i = 0; i < 6; i++) {
    for (const n of REGEL_DATEIEN) {
      const p = path.join(ordner, n);
      try { if (fs.statSync(p).isFile()) { funde.unshift({ pfad: p, text: fs.readFileSync(p, 'utf8').slice(0, 12000) }); break; } } catch {}
    }
    const hoch = path.dirname(ordner);
    if (hoch === ordner || ordner.toLowerCase() === os.homedir().toLowerCase()) break;
    ordner = hoch;
  }
  return funde;
}
function systemPrompt({ cwd, modus, regeln = [], todo = [], zusatz = '', ohneWerkzeuge = false }) {
  const z = [
    `You are Glowline Code, a coding agent. You work in the user's project folder: ${cwd}`,
    `System: ${WIN ? 'Windows (shell: Windows PowerShell 5.1 – separate commands with ";", not "&&")' : os.platform()}. Today: ${new Date().toISOString().slice(0, 10)}.`,
    '',
    'How you work:',
    '- Look before you change: use list, grep and read to find the right files and code.',
    '- Change files only with the edit and write tools. Never just print code for the user to paste.',
    '- For edit, copy "old" exactly from what read showed you (without the line numbers).',
    '- After changes, run the tests or the program with bash when that makes sense, and fix problems you find.',
    '- For tasks with 3 or more steps, keep a todo list with the todo tool and update it as you go.',
    '- Keep going until the task is done. Then say in 1-3 short sentences what you did.',
    '- Answer in the language the user writes in.',
    '',
    MODUS_TEXT[modus] || MODUS_TEXT.ask,
  ];
  if (ohneWerkzeuge) z.push('', alsText(modus === 'plan' || modus === 'lesen'));
  for (const r of regeln) z.push('', `Project instructions from ${path.basename(r.pfad)} (follow them):`, r.text.trim());
  if (todo.length) z.push('', 'Your current todo list:', ...todo.map((t) => `- [${t.status}] ${t.text}`));
  if (zusatz) z.push('', zusatz);
  return z.join('\n');
}

// ---------- Hilfen ----------
function lies(p) {
  const b = fs.readFileSync(p);
  if (b.subarray(0, 8000).includes(0)) return { binaer: true, text: '' };
  let t = b.toString('utf8');
  const bom = t.charCodeAt(0) === 0xfeff;
  if (bom) t = t.slice(1);
  return { text: t, crlf: /\r\n/.test(t), bom };
}
function kuerzeAusgabe(t, max = MAX_AUSGABE) {
  t = String(t);
  if (t.length <= max) return t;
  const h = Math.floor(max * 0.4);
  return t.slice(0, h) + `\n\n[… ${t.length - max} characters cut …]\n\n` + t.slice(-(max - h));
}
const imOrdner = (p, ordner) => { const r = path.relative(ordner, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r) || r === ''; };
function pfadAus(cwd, p) {
  if (typeof p !== 'string' || !p.trim()) throw new Error('path is missing');
  p = p.trim().replace(/^["']|["']$/g, '').replace(/^file:\/\/\/?/i, '');
  if (p.startsWith('~')) p = path.join(os.homedir(), p.slice(1));
  return path.resolve(cwd, p);
}
const rel = (cwd, p) => { const r = path.relative(cwd, p); return r && !r.startsWith('..') ? r.replace(/\\/g, '/') : p; };

// Glob -> RegExp ("src/**/*.js", "*.ts", "{a,b}")
function globRegex(g) {
  let r = '';
  g = g.replace(/\\/g, '/');
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { r += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 2 : 1; } else r += '[^/]*';
    } else if (c === '?') r += '[^/]';
    else if (c === '{') { const e = g.indexOf('}', i); if (e > i) { r += '(?:' + g.slice(i + 1, e).split(',').map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')'; i = e; } else r += '\\{'; }
    else r += /[.+^$()|[\]\\]/.test(c) ? '\\' + c : c;
  }
  // ohne Ordner im Muster ("*.js"): ueberall suchen
  return new RegExp('^' + (g.includes('/') ? '' : '(?:.*/)?') + r + '$', 'i');
}
function* dateienUnter(ordner, max = 20000) {
  const stapel = [ordner];
  let n = 0;
  while (stapel.length) {
    const o = stapel.pop();
    let eintraege;
    try { eintraege = fs.readdirSync(o, { withFileTypes: true }); } catch { continue; }
    eintraege.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of eintraege) {
      if (e.name.startsWith('.') && e.name !== '.github' && e.isDirectory()) continue;
      const p = path.join(o, e.name);
      if (e.isDirectory()) { if (!IGNORIERT.has(e.name)) stapel.push(p); }
      else if (e.isFile()) { yield p; if (++n >= max) return; }
    }
  }
}

// ---------- Diff (Myers, zeilenweise) ----------
function diffZeilen(a, b) {
  // gleiche Anfangs-/Endzeilen abschneiden (schnell + kleine Mitte)
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e);
  const ops = [];
  for (let i = 0; i < s; i++) ops.push([' ', a[i], i + 1, i + 1]);
  if (A.length * B.length > 4e6) {
    // zu gross fuer einen feinen Vergleich: alles Alte raus, alles Neue rein
    A.forEach((x, i) => ops.push(['-', x, s + i + 1, null]));
    B.forEach((x, i) => ops.push(['+', x, null, s + i + 1]));
  } else {
    // LCS-Tabelle (Mitte ist meist klein)
    const n = A.length, m = B.length;
    const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = A[i] === B[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { ops.push([' ', A[i], s + i + 1, s + j + 1]); i++; j++; }
      else if (j < m && (i >= n || t[i][j + 1] >= t[i + 1][j])) { ops.push(['+', B[j], null, s + j + 1]); j++; }
      else { ops.push(['-', A[i], s + i + 1, null]); i++; }
    }
  }
  for (let i = 0; i < e; i++) ops.push([' ', a[a.length - e + i], a.length - e + i + 1, b.length - e + i + 1]);
  return ops;
}
// Ausschnitte mit Kontext: [{art, text, alt, neu}] + Summen
function diff(altText, neuText, kontext = 2) {
  const teile = (t) => (t === null ? [] : t.replace(/\n$/, '').split('\n'));
  const ops = diffZeilen(teile(altText), teile(neuText));
  const plus = ops.filter((o) => o[0] === '+').length, minus = ops.filter((o) => o[0] === '-').length;
  const zeigen = new Set();
  ops.forEach((o, i) => { if (o[0] !== ' ') for (let k = i - kontext; k <= i + kontext; k++) zeigen.add(k); });
  const stuecke = [];
  let letzte = -2;
  ops.forEach((o, i) => {
    if (!zeigen.has(i)) return;
    if (i !== letzte + 1 && stuecke.length) stuecke.push({ art: '…' });
    stuecke.push({ art: o[0], text: o[1], alt: o[2], neu: o[3] });
    letzte = i;
  });
  return { plus, minus, zeilen: stuecke };
}

// ---------- Zwischenstaende (/undo, /redo) ----------
// pro Nutzer-Nachricht ein Stand: alter Inhalt jeder geaenderten Datei (null = gab es nicht)
class Zwischenstaende {
  constructor() { this.stapel = []; this.wieder = []; this.offen = null; }
  beginne(titel) { this.offen = { titel, dateien: new Map() }; }
  merke(p) {
    if (!this.offen) this.beginne('change');
    const k = path.resolve(p).toLowerCase();
    if (this.offen.dateien.has(k)) return;
    let alt = null;
    try { alt = fs.readFileSync(p); } catch {}
    this.offen.dateien.set(k, { pfad: path.resolve(p), alt });
  }
  schliesse() {
    if (this.offen && this.offen.dateien.size) { this.stapel.push(this.offen); this.wieder = []; if (this.stapel.length > 50) this.stapel.shift(); }
    this.offen = null;
  }
  // Stand zuruecksetzen, Gegenstueck fuer redo/undo liefern
  static anwenden(stand) {
    const gegen = { titel: stand.titel, dateien: new Map() };
    const geaendert = [];
    for (const [k, d] of stand.dateien) {
      let jetzt = null;
      try { jetzt = fs.readFileSync(d.pfad); } catch {}
      gegen.dateien.set(k, { pfad: d.pfad, alt: jetzt });
      if (d.alt === null) { try { fs.rmSync(d.pfad, { force: true }); } catch {} geaendert.push({ pfad: d.pfad, was: 'removed' }); }
      else { fs.mkdirSync(path.dirname(d.pfad), { recursive: true }); fs.writeFileSync(d.pfad, d.alt); geaendert.push({ pfad: d.pfad, was: jetzt === null ? 'restored' : 'reverted' }); }
    }
    return { gegen, geaendert };
  }
  // alle Dateien, die in dieser Sitzung geaendert wurden, mit ihrem Stand vor der ersten Aenderung (fuer /diff)
  sitzung() {
    const m = new Map();
    for (const s of [...this.stapel, ...(this.offen ? [this.offen] : [])]) for (const [k, d] of s.dateien) if (!m.has(k)) m.set(k, d);
    return [...m.values()];
  }
  undo() {
    this.schliesse();
    const s = this.stapel.pop();
    if (!s) return null;
    const { gegen, geaendert } = Zwischenstaende.anwenden(s);
    this.wieder.push(gegen);
    return { titel: s.titel, geaendert };
  }
  redo() {
    const s = this.wieder.pop();
    if (!s) return null;
    const { gegen, geaendert } = Zwischenstaende.anwenden(s);
    this.stapel.push(gegen);
    return { titel: s.titel, geaendert };
  }
}

// ---------- Formatieren + Pruefen (wie OpenCode) ----------
function findeHoch(start, test, grenze = 8) {
  let o = start;
  for (let i = 0; i < grenze; i++) {
    const r = test(o);
    if (r) return r;
    const h = path.dirname(o);
    if (h === o) break;
    o = h;
  }
  return null;
}
const binDatei = (o, n) => { for (const x of WIN ? [n + '.cmd', n + '.exe', n] : [n]) { const p = path.join(o, 'node_modules', '.bin', x); if (fs.existsSync(p)) return p; } return null; };
const programmDa = (() => {
  const merk = new Map();
  return (n) => {
    if (merk.has(n)) return merk.get(n);
    let r = null;
    try { r = execFileSync(WIN ? 'where.exe' : 'which', [n], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 }).split(/\r?\n/)[0].trim() || null; } catch {}
    merk.set(n, r);
    return r;
  };
})();
function laufe(exe, args, { cwd, zeit = 30000, env } = {}) {
  return new Promise((ok) => {
    let aus = '';
    let p;
    try {
      // .cmd-Dateien brauchen auf Windows die Shell
      const shell = WIN && /\.(cmd|bat)$/i.test(exe);
      p = spawn(shell ? `"${exe}"` : exe, shell ? args.map((a) => `"${a}"`) : args, { cwd, env: env || process.env, shell, windowsHide: true });
    } catch (e) { return ok({ code: -1, aus: String(e.message) }); }
    const t = setTimeout(() => { try { p.kill(); } catch {} }, zeit);
    p.stdout.on('data', (d) => { aus += d; });
    p.stderr.on('data', (d) => { aus += d; });
    p.on('error', (e) => { clearTimeout(t); ok({ code: -1, aus: aus + String(e.message) }); });
    p.on('close', (code) => { clearTimeout(t); ok({ code, aus }); });
  });
}
// Formatierer nur, wenn das Projekt ihn sowieso benutzt (sonst wuerde fremder Code komplett umformatiert)
function formatierer(datei, cwd) {
  const ext = path.extname(datei).toLowerCase();
  const o = path.dirname(datei);
  if (/^\.(js|jsx|mjs|cjs|ts|tsx|json|css|scss|less|html|vue|svelte|md|ya?ml)$/.test(ext)) {
    const projekt = findeHoch(o, (x) => {
      const cfgDa = ['.prettierrc', '.prettierrc.json', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.yaml', '.prettierrc.yml', 'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs'].some((n) => fs.existsSync(path.join(x, n)));
      let inPkg = false;
      try { const pk = JSON.parse(fs.readFileSync(path.join(x, 'package.json'), 'utf8')); inPkg = !!(pk.prettier || (pk.devDependencies || {}).prettier || (pk.dependencies || {}).prettier); } catch {}
      return cfgDa || inPkg ? x : null;
    });
    const bin = projekt && (binDatei(projekt, 'prettier') || findeHoch(projekt, (x) => binDatei(x, 'prettier')));
    if (bin) return { name: 'prettier', exe: bin, args: ['--write', '--log-level', 'warn', datei], cwd: projekt };
  }
  if (ext === '.py') {
    const projekt = findeHoch(o, (x) => { try { const t = fs.readFileSync(path.join(x, 'pyproject.toml'), 'utf8'); return /\[tool\.(ruff|black)\b/.test(t) ? { x, ruff: /\[tool\.ruff\b/.test(t) } : null; } catch { return fs.existsSync(path.join(x, 'ruff.toml')) ? { x, ruff: true } : null; } });
    if (projekt) {
      if (projekt.ruff && programmDa('ruff')) return { name: 'ruff', exe: programmDa('ruff'), args: ['format', datei], cwd: projekt.x };
      if (programmDa('black')) return { name: 'black', exe: programmDa('black'), args: ['-q', datei], cwd: projekt.x };
    }
  }
  if (ext === '.go' && programmDa('gofmt')) return { name: 'gofmt', exe: programmDa('gofmt'), args: ['-w', datei], cwd };
  if (ext === '.rs' && programmDa('rustfmt')) return { name: 'rustfmt', exe: programmDa('rustfmt'), args: ['--edition', '2021', datei], cwd };
  return null;
}
async function formatiere(datei, cwd) {
  const f = formatierer(datei, cwd);
  if (!f) return null;
  const vorher = fs.readFileSync(datei, 'utf8');
  const r = await laufe(f.exe, f.args, { cwd: f.cwd, zeit: 20000 });
  if (r.code !== 0) return null;
  let nachher = vorher;
  try { nachher = fs.readFileSync(datei, 'utf8'); } catch {}
  return { name: f.name, geaendert: nachher !== vorher };
}
// Fehler nach einer Aenderung finden: das Modell bekommt sie sofort zurueck und repariert selbst
async function pruefe(datei, cwd) {
  const ext = path.extname(datei).toLowerCase();
  const name = path.basename(datei);
  const funde = [];
  try {
    if (ext === '.json') {
      try { JSON.parse(fs.readFileSync(datei, 'utf8').replace(/^﻿/, '')); } catch (e) { funde.push(`${name}: invalid JSON – ${e.message}`); }
    } else if (/^\.(js|cjs|mjs)$/.test(ext)) {
      // Glowline laeuft selbst als Node (ELECTRON_RUN_AS_NODE) – das kann die Syntax pruefen
      const r = await laufe(process.execPath, ['--check', datei], { cwd, zeit: 15000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      if (r.code !== 0) funde.push(r.aus.split(/\r?\n/).filter((z) => z.trim() && !/^\s+at |^Node\.js v/.test(z)).slice(0, 8).join('\n'));
    } else if (ext === '.py') {
      const py = programmDa('python') || programmDa('python3') || (WIN && programmDa('py'));
      if (py && !/WindowsApps/i.test(py)) {
        const r = await laufe(py, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1])', datei], { cwd, zeit: 15000 });
        if (r.code !== 0) funde.push(r.aus.split(/\r?\n/).filter((z) => z.trim() && !/^Traceback|^\s+File "<string>"/.test(z)).slice(-5).join('\n'));
      }
    }
    // ESLint / TypeScript, wenn das Projekt sie hat (nur Meldungen zu dieser Datei)
    if (/^\.(js|jsx|mjs|cjs|ts|tsx|vue)$/.test(ext) && !funde.length) {
      const projekt = findeHoch(path.dirname(datei), (x) => (fs.existsSync(path.join(x, 'package.json')) ? x : null));
      const eslint = projekt && binDatei(projekt, 'eslint');
      const eslintCfg = projekt && fs.readdirSync(projekt).some((n) => /^(\.eslintrc(\.\w+)?|eslint\.config\.\w+)$/.test(n));
      if (eslint && eslintCfg) {
        const r = await laufe(eslint, ['--format', 'unix', '--quiet', datei], { cwd: projekt, zeit: 30000 });
        if (r.code === 1) funde.push(r.aus.split(/\r?\n/).filter((z) => /:\d+:\d+:/.test(z)).slice(0, 10).map((z) => z.replace(datei, name)).join('\n'));
      }
      const tsc = projekt && /^\.tsx?$/.test(ext) && fs.existsSync(path.join(projekt, 'tsconfig.json')) && binDatei(projekt, 'tsc');
      if (tsc) {
        const r = await laufe(tsc, ['--noEmit', '-p', projekt, '--pretty', 'false'], { cwd: projekt, zeit: 60000 });
        if (r.code !== 0) {
          const meine = r.aus.split(/\r?\n/).filter((z) => z.replace(/\\/g, '/').includes(rel(projekt, datei)));
          if (meine.length) funde.push(meine.slice(0, 10).join('\n'));
        }
      }
    }
  } catch {}
  return funde.filter(Boolean).join('\n').trim();
}

// ---------- Gefaehrliche Befehle: fragen auch im Auto-Modus ----------
const GEFAEHRLICH = /\b(rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|Remove-Item\b[^|;]*-Recurse|rd\s+\/s|rmdir\s+\/s|del\s+\/[sq]|format\s+[a-z]:|git\s+push\b[^|;]*(--force|-f\b)|git\s+reset\s+--hard|git\s+clean\s+-[a-z]*f|shutdown\b|Stop-Computer|Restart-Computer|reg\s+delete|diskpart|mkfs|dd\s+if=|Set-ExecutionPolicy|curl[^|]*\|\s*(sh|bash|iex)|iwr[^|]*\|\s*iex|Invoke-Expression)/i;

// ---------- Ausfuehren ----------
// plane(): pruefen + Vorschau (Diff), noch nichts aendern. anwenden() schreibt dann wirklich.
// ctx: { cwd, staende, todo, nurDateien (Set, fuer Subagents), signal, beiAusgabe }
function plane(name, args, ctx) {
  args = args && typeof args === 'object' ? args : {};
  const cwd = ctx.cwd;
  const art = ART[name];
  if (!art) return { fehler: `Unknown tool "${name}". Available: ${WERKZEUGE.map((w) => w.name).join(', ')}` };
  try {
    if (name === 'edit' || name === 'write') {
      const p = pfadAus(cwd, args.path || args.file || args.file_path || args.filename);
      if (ctx.nurDateien && !ctx.nurDateien.has(p.toLowerCase())) return { fehler: `${rel(cwd, p)} is not one of your files. Only change: ${[...ctx.nurDateien].map((x) => rel(cwd, x)).join(', ')}` };
      let alt = null, info = {};
      try { if (fs.statSync(p).isDirectory()) return { fehler: `${rel(cwd, p)} is a folder` }; info = lies(p); alt = info.text; } catch {}
      if (info.binaer) return { fehler: `${rel(cwd, p)} is a binary file` };
      let neu;
      if (name === 'write') {
        neu = String(args.content ?? args.text ?? '');
        if (info.crlf) neu = neu.replace(/\r?\n/g, '\r\n');
      } else {
        if (alt === null) return { fehler: `${rel(cwd, p)} does not exist – use write to create it` };
        const r = ersetze(alt, String(args.old ?? args.old_string ?? ''), String(args.new ?? args.new_string ?? ''), !!(args.replace_all ?? args.all));
        if (r.fehler) return { fehler: `${r.fehler} in ${rel(cwd, p)}` };
        neu = r.text;
      }
      if (alt !== null && neu === alt) return { fehler: 'Nothing changed – the new text is the same as the old one' };
      const d = diff(alt === null ? null : alt.replace(/\r\n/g, '\n'), neu.replace(/\r\n/g, '\n'));
      const ausserhalb = !imOrdner(p, cwd);
      return {
        art, pfad: p, titel: rel(cwd, p), neu: alt === null, diff: d, ausserhalb,
        anwenden: async () => {
          ctx.staende.merke(p);
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, (info.bom ? '﻿' : '') + neu);
          let fmt = null;
          try { fmt = await formatiere(p, cwd); } catch {}
          const probleme = await pruefe(p, cwd);
          const zeilen = neu.split('\n').length;
          let aus = alt === null ? `Created ${rel(cwd, p)} (${zeilen} lines).` : `Changed ${rel(cwd, p)} (+${d.plus} −${d.minus} lines).`;
          if (fmt && fmt.geaendert) aus += ` Formatted with ${fmt.name}.`;
          if (probleme) aus += `\n\nProblems found in the file after this change – fix them:\n${probleme}`;
          return { ausgabe: aus, probleme, format: fmt && fmt.geaendert ? fmt.name : null };
        },
      };
    }
    if (name === 'bash') {
      const befehl = String(args.command || args.cmd || '').trim();
      if (!befehl) return { fehler: 'command is missing' };
      const zeit = Math.max(5, Math.min(600, +args.timeout || 120)) * 1000;
      return {
        art, titel: befehl, gefaehrlich: GEFAEHRLICH.test(befehl),
        anwenden: () => shell(befehl, cwd, zeit, ctx),
      };
    }
    // lesende + interne: sofort
    return { art, titel: kurzArgs(name, args, cwd), anwenden: async () => lesend(name, args, ctx) };
  } catch (e) {
    return { fehler: String(e.message || e) };
  }
}
function kurzArgs(name, a, cwd) {
  if (name === 'read') return rel(cwd, pfadAus(cwd, a.path || a.file || a.file_path || '.'));
  if (name === 'list') return (a.pattern || '**') + (a.path ? ' in ' + a.path : '');
  if (name === 'grep') return `"${a.pattern}"` + (a.glob ? ' in ' + a.glob : a.path ? ' in ' + a.path : '');
  if (name === 'todo') return '';
  return '';
}
// edit: exakt, sonst tolerant (Zeilenenden, Leerzeichen am Ende, Einrueckung) – lokale Modelle treffen es selten aufs Zeichen
function ersetze(text, alt, neu, alle) {
  if (!alt) return { fehler: '"old" is empty – use write for new files' };
  const crlf = /\r\n/.test(text);
  const t = text.replace(/\r\n/g, '\n');
  let a = alt.replace(/\r\n/g, '\n'), n = neu.replace(/\r\n/g, '\n');
  // Zeilennummern aus read mitkopiert ("  12\t…")? weg damit
  if (/^\s*\d+\t/.test(a) && a.split('\n').every((z) => /^\s*\d+\t/.test(z) || !z)) { a = a.replace(/^\s*\d+\t/gm, ''); n = n.replace(/^\s*\d+\t/gm, ''); }
  const fertig = (x) => ({ text: crlf ? x.replace(/\n/g, '\r\n') : x });
  const zaehle = (h, s) => { let c = 0, i = 0; while ((i = h.indexOf(s, i)) >= 0) { c++; i += s.length; } return c; };
  let c = zaehle(t, a);
  if (c === 1 || (c > 1 && alle)) return fertig(alle ? t.split(a).join(n) : t.replace(a, () => n));
  if (c > 1) return { fehler: `"old" was found ${c} times – add more surrounding lines so it is unique, or set replace_all` };
  // tolerant: Zeile fuer Zeile ohne Leerraum am Ende / am Anfang vergleichen
  const tz = t.split('\n'), az = a.replace(/\n+$/, '').split('\n');
  for (const norm of [(z) => z.replace(/\s+$/, ''), (z) => z.trim()]) {
    const ziel = az.map(norm);
    const treffer = [];
    for (let i = 0; i + ziel.length <= tz.length; i++) {
      let ok = true;
      for (let k = 0; k < ziel.length && ok; k++) ok = norm(tz[i + k]) === ziel[k];
      if (ok) treffer.push(i);
    }
    if (treffer.length === 1 || (treffer.length > 1 && alle)) {
      // Einrueckung des Originals uebernehmen, wenn das Modell sie verschoben hat
      const ein = (z) => (/^\s*/.exec(z) || [''])[0];
      const delta = ein(tz[treffer[0]]).length - ein(az[0]).length;
      let nz = n.replace(/\n+$/, '').split('\n');
      if (delta > 0) nz = nz.map((z) => (z ? ' '.repeat(delta) + z : z));
      else if (delta < 0) nz = nz.map((z) => z.replace(new RegExp(`^ {0,${-delta}}`), ''));
      for (const i of [...treffer].reverse()) tz.splice(i, ziel.length, ...nz);
      return fertig(tz.join('\n'));
    }
    if (treffer.length > 1) return { fehler: `"old" was found ${treffer.length} times – add more surrounding lines so it is unique` };
  }
  return { fehler: '"old" was not found – read the file again and copy the exact text' };
}
async function lesend(name, a, ctx) {
  const cwd = ctx.cwd;
  if (name === 'read') {
    const p = pfadAus(cwd, a.path || a.file || a.file_path || '.');
    if (!fs.existsSync(p)) throw new Error(`${rel(cwd, p)} does not exist – use list to find the right path`);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      const e = fs.readdirSync(p, { withFileTypes: true }).filter((x) => !IGNORIERT.has(x.name)).slice(0, 300);
      return { ausgabe: e.map((x) => x.name + (x.isDirectory() ? '/' : '')).join('\n') || '(empty folder)', anzeige: `${e.length} entries` };
    }
    if (st.size > 20e6) return { ausgabe: `File is too big (${Math.round(st.size / 1e6)} MB). Use grep to find what you need.` };
    const l = lies(p);
    if (l.binaer) return { ausgabe: `${rel(cwd, p)} is a binary file.`, anzeige: 'binary' };
    const zeilen = l.text.replace(/\r\n/g, '\n').split('\n');
    const von = Math.max(1, +a.offset || 1);
    const anz = Math.max(1, Math.min(+a.limit || 2000, 4000));
    const teil = zeilen.slice(von - 1, von - 1 + anz).map((z, i) => `${String(von + i).padStart(5)}\t${z.length > 2000 ? z.slice(0, 2000) + ' …' : z}`);
    let aus = teil.join('\n');
    if (von - 1 + anz < zeilen.length) aus += `\n\n[${zeilen.length} lines in total – read more with offset ${von + anz}]`;
    return { ausgabe: kuerzeAusgabe(aus || '(empty file)'), anzeige: `${teil.length} lines` };
  }
  if (name === 'list') {
    const basis = a.path ? pfadAus(cwd, a.path) : cwd;
    const re = a.pattern ? globRegex(String(a.pattern)) : null;
    const l = [];
    for (const p of dateienUnter(basis)) {
      const r = path.relative(basis, p).replace(/\\/g, '/');
      if (!re || re.test(r)) { l.push(r); if (l.length >= 400) break; }
    }
    return { ausgabe: l.length ? l.join('\n') + (l.length >= 400 ? '\n[… more files – use a narrower pattern]' : '') : 'No files found.', anzeige: `${l.length >= 400 ? '400+' : l.length} files` };
  }
  if (name === 'grep') {
    let re;
    try { re = new RegExp(String(a.pattern), 'i'); } catch { re = new RegExp(String(a.pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
    const basis = a.path ? pfadAus(cwd, a.path) : cwd;
    const nur = a.glob ? globRegex(String(a.glob)) : null;
    const treffer = [];
    let dateien = 0;
    const liste = fs.existsSync(basis) && fs.statSync(basis).isFile() ? [basis] : dateienUnter(basis);
    for (const p of liste) {
      const r = path.relative(cwd, p).replace(/\\/g, '/');
      if (nur && !nur.test(r) && !nur.test(path.basename(p))) continue;
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.size > 2e6) continue;
      let l;
      try { l = lies(p); } catch { continue; }
      if (l.binaer) continue;
      let hier = 0;
      l.text.split(/\r?\n/).forEach((z, i) => { if (treffer.length < 200 && re.test(z)) { treffer.push(`${r}:${i + 1}: ${z.trim().slice(0, 200)}`); hier++; } });
      if (hier) dateien++;
      if (treffer.length >= 200) break;
    }
    return { ausgabe: treffer.length ? treffer.join('\n') + (treffer.length >= 200 ? '\n[… more matches]' : '') : 'No matches.', anzeige: `${treffer.length >= 200 ? '200+' : treffer.length} matches in ${dateien} files` };
  }
  if (name === 'todo') {
    let items = a.items || a.todos || a.list;
    if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = items.split('\n').filter(Boolean).map((t) => ({ text: t.replace(/^[-*\d.)\s]+/, ''), status: 'pending' })); } }
    if (!Array.isArray(items)) return { ausgabe: 'items must be a list' };
    const st = { pending: 'pending', todo: 'pending', in_progress: 'in_progress', doing: 'in_progress', active: 'in_progress', done: 'done', completed: 'done', complete: 'done' };
    ctx.todo.splice(0, ctx.todo.length, ...items.slice(0, 30).map((x) => (typeof x === 'string' ? { text: x, status: 'pending' } : { text: String(x.text || x.content || x.task || x.title || ''), status: st[String(x.status || '').toLowerCase()] || 'pending' })).filter((x) => x.text));
    return { ausgabe: 'Todo list updated.', todo: true };
  }
  return { ausgabe: 'Unknown tool' };
}
// Windows PowerShell 5.1 kennt && und || nicht (Modelle schreiben sie trotzdem dauernd):
// "a && b || c" -> "a; if ($?) { b }; if (-not $?) { c }" – nur ausserhalb von Anfuehrungszeichen
function undOder(befehl) {
  const teile = [], ops = [];
  let akt = '', q = null;
  for (let i = 0; i < befehl.length; i++) {
    const ch = befehl[i], zwei = befehl.slice(i, i + 2);
    if (q) { akt += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; akt += ch; continue; }
    if (zwei === '&&' || zwei === '||') { teile.push(akt.trim()); ops.push(zwei); akt = ''; i++; continue; }
    akt += ch;
  }
  teile.push(akt.trim());
  if (!ops.length || teile.some((t) => !t)) return befehl;
  let out = teile[0];
  ops.forEach((op, k) => {
    const t = teile[k + 1] === 'true' ? '$null' : teile[k + 1];
    out += `; if (${op === '&&' ? '$?' : '-not $?'}) { ${t} }`;
  });
  return out;
}
function shell(befehl, cwd, zeit, ctx) {
  if (WIN) befehl = undOder(befehl);
  return new Promise((ok) => {
    const exe = WIN ? 'powershell.exe' : 'bash';
    // PowerShell: Fortschrittsbalken aus, UTF-8 raus
    const args = WIN ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${befehl}`] : ['-lc', befehl];
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE; // sonst startet jedes Electron-Programm im Befehl als Node
    let aus = '';
    const p = spawn(exe, args, { cwd, env, windowsHide: true });
    const start = Date.now();
    let ende = false;
    const fertig = (code, grund) => {
      if (ende) return;
      ende = true;
      clearTimeout(t);
      if (ctx.signal) ctx.signal.removeEventListener('abort', stopp);
      const sauber = aus.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r(?!\n)/g, '\n').trimEnd();
      const z = sauber ? sauber.split('\n').length : 0;
      const kopf = grund || `Exit code ${code}`;
      ok({ ausgabe: kuerzeAusgabe(`${kopf}\n${sauber || '(no output)'}`), anzeige: `${grund || (code === 0 ? 'done' : 'exit ' + code)} · ${z} lines · ${Math.round((Date.now() - start) / 1000)}s`, text: sauber, code });
    };
    const toeten = () => { try { if (WIN) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }); else p.kill('SIGKILL'); } catch {} };
    const t = setTimeout(() => { toeten(); fertig(null, `Stopped after ${zeit / 1000}s (timeout)`); }, zeit);
    const stopp = () => { toeten(); fertig(null, 'Stopped by the user'); };
    if (ctx.signal) ctx.signal.addEventListener('abort', stopp);
    const daten = (d) => { aus += d; if (aus.length > 400000) aus = aus.slice(-300000); if (ctx.beiAusgabe) ctx.beiAusgabe(aus); };
    p.stdout.on('data', daten);
    p.stderr.on('data', daten);
    p.on('error', (e) => { aus += String(e.message); fertig(-1); });
    p.on('close', (code) => fertig(code));
  });
}

// ---------- Werkzeug-Aufrufe aus Text retten ----------
// Modelle ohne saubere Tool-Calls schreiben z. B. <tool_call>{…}</tool_call>, ```json {"name":…}```, {"tool": …, "args": …}
function locker(s) {
  try { return JSON.parse(s); } catch {}
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch {}
  return null;
}
function jsonObjekte(text) {
  const aus = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    let tiefe = 0, inStr = false, esc = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') tiefe++;
      else if (c === '}' && --tiefe === 0) { aus.push({ von: i, bis: j + 1, roh: text.slice(i, j + 1) }); i = j; break; }
    }
  }
  return aus;
}
function ausText(text, erlaubt = WERKZEUGE.map((w) => w.name)) {
  const roh = String(text || '');
  const calls = [];
  const weg = [];
  for (const o of jsonObjekte(roh)) {
    const j = locker(o.roh);
    if (!j || typeof j !== 'object') continue;
    const name = j.name || j.tool || j.tool_name || j.function || (j.function_call && j.function_call.name);
    let args = j.arguments ?? j.args ?? j.parameters ?? j.input ?? (j.function_call && j.function_call.arguments);
    if (typeof name !== 'string' || !erlaubt.includes(name)) continue;
    if (typeof args === 'string') args = locker(args) || {};
    calls.push({ id: 'txt' + calls.length + Date.now().toString(36), name, args: args && typeof args === 'object' ? args : {} });
    weg.push(o);
  }
  if (!calls.length) return { calls: [], text: roh };
  let rest = roh;
  for (const o of weg.reverse()) rest = rest.slice(0, o.von) + rest.slice(o.bis);
  rest = rest.replace(/<\/?tool_call>|<\/?function_call>|```(?:json|tool_call)?\s*```/gi, '').replace(/```(?:json)?\s*\n?\s*```/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return { calls, text: rest };
}
// Argumente aus dem Stream (String, manchmal kaputt) lesen
function argsLesen(a) {
  if (a && typeof a === 'object') return a;
  const s = String(a || '').trim();
  if (!s) return {};
  return locker(s) || locker(s + '}') || locker(s + '"}') || {};
}

// ---------- Kontext klein halten ----------
const schaetzeTokens = (msgs, system = '') => Math.ceil((String(system).length + JSON.stringify(msgs).length) / 3.6);
// alte Werkzeug-Ergebnisse kuerzen (die letzten bleiben ganz)
function altesKuerzen(msgs, behalten = 8) {
  let n = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.role !== 'tool') continue;
    if (++n <= behalten) continue;
    if (typeof m.content === 'string' && m.content.length > 400 && !m.gekuerzt) { m.content = m.content.slice(0, 300) + '\n[… older output shortened]'; m.gekuerzt = true; }
  }
}
const ZUSAMMENFASSEN = 'Summarize this coding session so you can continue it later without the details. Include: the user\'s goal, important decisions, which files were created or changed (with paths), what works now, open problems and the next steps. Use short bullet points, at most 300 words. Do not call tools.';

// ---------- Sitzungen (/resume) ----------
function sitzungsOrdner(basis) { const o = path.join(basis, 'gl-sitzungen'); fs.mkdirSync(o, { recursive: true }); return o; }
function sitzungSpeichern(basis, s) {
  try {
    const o = sitzungsOrdner(basis);
    fs.writeFileSync(path.join(o, s.id + '.json'), JSON.stringify(s));
    // hoechstens 60 Sitzungen behalten
    const alle = fs.readdirSync(o).filter((n) => n.endsWith('.json')).map((n) => ({ n, t: fs.statSync(path.join(o, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of alle.slice(60)) fs.rmSync(path.join(o, x.n), { force: true });
  } catch {}
}
function sitzungen(basis) {
  try {
    const o = sitzungsOrdner(basis);
    return fs.readdirSync(o).filter((n) => n.endsWith('.json')).map((n) => {
      try { const j = JSON.parse(fs.readFileSync(path.join(o, n), 'utf8')); return { id: j.id, titel: j.titel, cwd: j.cwd, zeit: j.zeit, n: (j.verlauf || []).filter((m) => m.role === 'user').length }; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.zeit - a.zeit);
  } catch { return []; }
}
function sitzungLaden(basis, id) { try { return JSON.parse(fs.readFileSync(path.join(sitzungsOrdner(basis), String(id).replace(/[^\w-]/g, '') + '.json'), 'utf8')); } catch { return null; } }

// ---------- Subagents fuer Code: Plan lesen ----------
// nach den Subagents: der Leiter steckt die Teile zusammen und prueft das Ganze
const ZUSAMMENSTECKEN = (aufgabe) => `The subagents are done. Now YOU make the whole thing work – the task was: ${aufgabe}
1. Read the files they wrote and connect the parts: every file must be loaded or imported where it is needed (script tags, imports, requires), names must match between files, and placeholders or TODOs must become real code.
2. Run the checks (syntax checks, tests, start it if possible) and fix every problem.
Don't ask me anything. When it all works together, reply with a short summary.`;
const LEITER = (n) => `You lead ${n} coding subagents. Split the user's task into ${n} parts that can be built one after another by different agents.
Each part must own DIFFERENT files (no file in two parts). List the files each part creates or changes (relative paths).
Reply with ONLY this JSON, nothing else:
{"parts":[{"title":"short title","files":["path/one.js"],"task":"what exactly to build in these files, including names other parts rely on"}]}`;
function codePlanLesen(text, n, cwd) {
  const roh = String(text || '').replace(/^\s*<think>[\s\S]*?<\/think>/, '');
  for (const o of jsonObjekte(roh).sort((a, b) => b.roh.length - a.roh.length)) {
    const j = locker(o.roh);
    const teile = j && (Array.isArray(j.parts) ? j.parts : Array.isArray(j.agents) ? j.agents : null);
    if (!teile) continue;
    const gesehen = new Set();
    const aus = teile.filter((p) => p && typeof p.task === 'string' && p.task.trim()).slice(0, n).map((p, i) => {
      const files = (Array.isArray(p.files) ? p.files : []).map((f) => { try { return pfadAus(cwd, String(f)); } catch { return null; } })
        .filter((f) => f && !gesehen.has(f.toLowerCase()) && gesehen.add(f.toLowerCase()));
      return { titel: String(p.title || p.name || `Part ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 50), dateien: files, aufgabe: p.task.trim() };
    }).filter((p) => p.dateien.length);
    if (aus.length) return aus;
  }
  return null;
}

module.exports = {
  WERKZEUGE, ART, schemas, alsText, systemPrompt, projektRegeln, plane, ersetze, diff, Zwischenstaende,
  formatierer, formatiere, pruefe, ausText, argsLesen, schaetzeTokens, altesKuerzen, ZUSAMMENFASSEN, GEFAEHRLICH,
  sitzungSpeichern, sitzungen, sitzungLaden, LEITER, codePlanLesen, globRegex, kuerzeAusgabe, rel, imOrdner, undOder, ZUSAMMENSTECKEN,
};
