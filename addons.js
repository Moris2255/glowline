// Add-ons: Erweiterungen fuer die Coding-Agents, die in den Arbeitsordner eingerichtet werden (keine eigene Web-Oberflaeche
// wie die Apps). Erstes Add-on: Spec Kit von GitHub (MIT, https://github.com/github/spec-kit) – legt Befehle wie
// /speckit-specify, -plan, -tasks, -implement fuer Claude Code, Codex und OpenCode in den Projektordner.
// Spec Kit braucht "uv" (Python-Werkzeug von Astral). Fehlt es, holt Glowline die portable uv.exe in den eigenen Ordner;
// uv besorgt sich bei Bedarf selbst ein passendes Python – der Nutzer muss nichts installieren.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

let DIR = '';
function init({ userData }) { DIR = path.join(userData, 'addons'); }

// Glowline-Werkzeug -> Spec-Kit-Integration (Antigravity laesst sich nicht neben anderen installieren, darum nicht dabei)
const SPECKIT_INTEGRATION = { claude: 'claude', codex: 'codex', opencode: 'opencode' };
const SPECKIT_ORDNER = { claude: '.claude/skills', codex: '.agents/skills', opencode: '.opencode/commands' };

function imPfad(exe) {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [exe], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); return true; } catch { return false; }
}
const eigenesUv = () => path.join(DIR, 'uv', process.platform === 'win32' ? 'uv.exe' : 'uv');
function uvDatei() {
  if (fs.existsSync(eigenesUv())) return eigenesUv();
  return imPfad('uv') ? 'uv' : '';
}
function uvArchiv() {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  if (process.platform === 'win32') return `uv-${arch}-pc-windows-msvc.zip`;
  if (process.platform === 'darwin') return `uv-${arch}-apple-darwin.tar.gz`;
  return `uv-${arch}-unknown-linux-gnu.tar.gz`;
}
// Programm laufen lassen, Ausgabe (letzte ~8 KB) mitschreiben
function lauf(exe, args, { cwd, ms = 300000, env } = {}) {
  return new Promise((loese) => {
    let aus = '';
    let p;
    try { p = spawn(exe, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return loese({ ok: false, aus: e.message }); }
    const mit = (d) => { aus = (aus + d).slice(-8000); };
    p.stdout.on('data', mit); p.stderr.on('data', mit);
    const t = setTimeout(() => { try { p.kill(); } catch {} loese({ ok: false, aus: aus + '\n(timed out)' }); }, ms);
    p.on('error', (e) => { clearTimeout(t); loese({ ok: false, aus: aus + e.message }); });
    p.on('exit', (code) => { clearTimeout(t); loese({ ok: code === 0, aus }); });
  });
}
function fehlerZeile(aus) {
  const z = String(aus || '').replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map((t) => t.replace(/^[│|\s]+|[│|\s]+$/g, '')).filter(Boolean);
  const f = z.filter((t) => /\b(error|failed|could not|not found|denied|timed out)\b/i.test(t));
  return (f.length ? f.slice(-2) : z.slice(-1)).join(' · ').slice(0, 240);
}

// uv holen (einmalig, ~15 MB), falls weder eigenes noch eines im PATH da ist
async function holeUv(melde = () => {}) {
  const da = uvDatei();
  if (da) return da;
  melde('Getting uv (Python tool runner, ~15 MB) …');
  fs.mkdirSync(path.join(DIR, 'uv'), { recursive: true });
  const archiv = path.join(DIR, uvArchiv());
  const r = await fetch('https://github.com/astral-sh/uv/releases/latest/download/' + uvArchiv());
  if (!r.ok) throw new Error('Could not download uv (' + r.status + ')');
  fs.writeFileSync(archiv, Buffer.from(await r.arrayBuffer()));
  // Windows 10+ und macOS/Linux bringen tar mit; es entpackt auch .zip. Mac/Linux-Archive haben einen Unterordner
  // unter Windows fest das mitgelieferte bsdtar – ein GNU-tar aus Git im PATH haelt "C:" fuer einen Rechnernamen
  const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const tar = process.platform === 'win32' && fs.existsSync(sysTar) ? sysTar : 'tar';
  const x = await lauf(tar,['-xf', archiv, '-C', path.join(DIR, 'uv')].concat(process.platform === 'win32' ? [] : ['--strip-components=1']), { ms: 120000 });
  try { fs.unlinkSync(archiv); } catch {}
  if (!x.ok || !fs.existsSync(eigenesUv())) throw new Error('Could not unpack uv' + (x.aus ? ': ' + fehlerZeile(x.aus) : ''));
  if (process.platform !== 'win32') try { fs.chmodSync(eigenesUv(), 0o755); } catch {}
  return eigenesUv();
}
// Spec Kit ueber uv aufrufen – Cache/Python in Glowlines Ordner, Ausgabe ohne Farben und als UTF-8 (sonst stolpert
// die Rahmen-Grafik der Ausgabe unter Windows ueber die Codepage)
async function specify(args, ordner, melde) {
  const uv = await holeUv(melde);
  const env = {
    UV_CACHE_DIR: path.join(DIR, 'uv-cache'), UV_TOOL_DIR: path.join(DIR, 'uv-tools'), UV_PYTHON_INSTALL_DIR: path.join(DIR, 'python'),
    PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', NO_COLOR: '1', TERM: 'dumb', COLUMNS: '100',
  };
  return lauf(uv, ['tool', 'run', '--from', 'specify-cli', 'specify', ...args], { cwd: ordner, env, ms: 600000 });
}

// ---------- Spec Kit ----------
function speckitStatus(ordner) {
  if (!ordner || !fs.existsSync(ordner)) return { da: false, ordner: ordner || '', integrationen: [] };
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(ordner, '.specify', 'integration.json'), 'utf8')); } catch {}
  const integrationen = (j && Array.isArray(j.installed_integrations) ? j.installed_integrations : []).filter((k) => typeof k === 'string');
  return { da: integrationen.length > 0, ordner, integrationen, version: (j && j.version) || '' };
}
// Werkzeuge: Glowline-Namen (claude, codex, opencode …). Ohne passendes Werkzeug: Claude Code (laeuft auch mit lokalen Modellen)
async function speckitEinrichten(ordner, werkzeuge = [], melde = () => {}) {
  if (!ordner || !fs.existsSync(ordner)) return { ok: false, fehler: 'Working folder not found' };
  let ziele = [...new Set(werkzeuge.map((w) => SPECKIT_INTEGRATION[w]).filter(Boolean))];
  if (!ziele.length) ziele = ['claude'];
  if (ziele.includes('claude')) ziele = ['claude', ...ziele.filter((z) => z !== 'claude')];
  try {
    let st = speckitStatus(ordner);
    const neu = [];
    if (!st.da) {
      melde('Setting up Spec Kit …');
      const r = await specify(['init', '--here', '--force', '--integration', ziele[0], '--script', process.platform === 'win32' ? 'ps' : 'sh', '--non-interactive', '--ignore-agent-tools'], ordner, melde);
      if (!r.ok) return { ok: false, fehler: fehlerZeile(r.aus) || 'Spec Kit setup failed' };
      neu.push(ziele[0]);
      st = speckitStatus(ordner);
    }
    for (const z of ziele) {
      if (st.integrationen.includes(z)) continue;
      melde('Adding Spec Kit for ' + z + ' …');
      const r = await specify(['integration', 'install', z, '--script', process.platform === 'win32' ? 'ps' : 'sh'], ordner, melde);
      if (r.ok) neu.push(z);
    }
    return { ok: true, neu, ...speckitStatus(ordner) };
  } catch (e) {
    return { ok: false, fehler: String(e.message || e).slice(0, 240) };
  }
}
// Entfernen: Integrationen mit Spec Kits eigenem "uninstall" (laesst selbst geaenderte Dateien liegen), dann das
// Werkzeug-Geruest in .specify. Eigene Inhalte bleiben: specs/ (die Feature-Beschreibungen) und eine bearbeitete constitution.md
async function speckitEntfernen(ordner, melde = () => {}) {
  const st = speckitStatus(ordner);
  if (!st.da && !fs.existsSync(path.join(ordner || '', '.specify'))) return { ok: true, behalten: [] };
  try {
    for (const k of [...st.integrationen].reverse()) {
      melde('Removing Spec Kit for ' + k + ' …');
      await specify(['integration', 'uninstall', k], ordner, melde);
    }
  } catch (e) { return { ok: false, fehler: String(e.message || e).slice(0, 240) }; }
  const sp = path.join(ordner, '.specify');
  const behalten = [];
  const lies = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  const verfassung = lies(path.join(sp, 'memory', 'constitution.md'));
  const vorlage = lies(path.join(sp, 'templates', 'constitution-template.md'));
  const eigeneVerfassung = verfassung !== null && verfassung !== vorlage;
  for (const f of ['scripts', 'templates', 'integrations', 'workflows', 'extensions', 'presets', 'init-options.json', 'integration.json', '.gitignore']) {
    try { fs.rmSync(path.join(sp, f), { recursive: true, force: true }); } catch {}
  }
  if (eigeneVerfassung) behalten.push('.specify/memory/constitution.md');
  else try { fs.rmSync(path.join(sp, 'memory'), { recursive: true, force: true }); } catch {}
  try { if (!fs.readdirSync(sp).length) fs.rmdirSync(sp); } catch {}
  // leere Befehls-Ordner der Agents aufraeumen (nur wenn wirklich leer)
  for (const rel of Object.values(SPECKIT_ORDNER)) {
    let p = path.join(ordner, rel);
    try {
      for (const n of fs.readdirSync(p)) {
        const u = path.join(p, n);
        if (n.startsWith('speckit') && fs.statSync(u).isDirectory() && !fs.readdirSync(u).length) fs.rmdirSync(u);
      }
    } catch {}
    for (let i = 0; i < 2; i++) { try { if (fs.readdirSync(p).length) break; fs.rmdirSync(p); } catch { break; } p = path.dirname(p); }
  }
  if (fs.existsSync(path.join(ordner, 'specs'))) behalten.push('specs/');
  return { ok: true, behalten, ...speckitStatus(ordner) };
}

module.exports = { init, uvDatei, holeUv, speckitStatus, speckitEinrichten, speckitEntfernen, fehlerZeile, SPECKIT_INTEGRATION };
