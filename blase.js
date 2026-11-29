// Bubble ausserhalb von Glowline: ein Tropfen oben am Bildschirm (wie eine Dynamic Island).
// Ist man in einer anderen App, zeigt er, was der Agent gerade tut, fragt nach, wenn er ein OK braucht
// (Freigabe direkt mit der Maus), und sagt Bescheid, wenn er fertig ist. In Glowline selbst: nichts.
const { BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const { execFile } = require('child_process');
const { fadenInfo } = require('./agentsicht');

const NAMEN = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', qwen: 'Qwen Code', glowline: 'Glowline Code', shell: 'Terminal', chat: 'Glowline' };
// Freigabe-Fragen der CLIs (so stehen sie in den Programmen selbst) – darunter muss eine Ja-Wahl stehen
const FRAGEN = [
  /Do you want to [^\n?]{2,90}\?/, // Claude Code, Qwen Code
  /Would you like to [^\n?]{2,90}\?/, // Codex
  /Apply this change\?/, // Qwen Code
  /Allow execution of[^\n]{0,80}/, // Qwen Code
  /Permission required/, // OpenCode
];
const JA = /(1\.\s*Yes|Yes, proceed|Yes, allow|Allow once|Accept)/;
// Antwort per Taste: die erste Wahl ist dort immer „Ja“ (Enter), Esc heisst „Nein“
const SCHIRM_OPTIONEN = [{ text: 'Allow', taste: '\r' }, { text: 'Deny', taste: '\x1b' }];
const W = 560, H = 230;
const FERTIG_ZEIGEN = 7000, ARBEIT_AB = 1500, WERKZEUG_HAELT = 90000;
// Agent antwortet ohne Werkzeug und macht gleich weiter (Ziel-Check, Nachfass): erst nach dieser Zeit gilt er als fertig
const NACHLAUF = 2500, WEITER_IN = 10000;

// Terminal-Ausgabe -> lesbarer Text (Cursor-Spruenge werden Zeilenumbrueche)
function sauber(t) {
  return String(t)
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[HfABEFGd]/g, '\n')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[()][0-9A-Za-z]|\x1b[=>78]/g, '')
    .replace(/\r\n?/g, '\n');
}

class Blase {
  constructor({ hauptfenster, cfg, schreibe, test }) {
    this.hauptfenster = hauptfenster; // () -> BrowserWindow
    this.cfg = cfg; // () -> cfg
    this.schreibe = schreibe; // (tab, text) -> in das Terminal des Tabs tippen
    this.test = !!test;
    this.tabs = new Map();
    this.w = null;
    this.sichtbar = false;
    this.letzte = null; // zuletzt geschickter Zustand
    this.demo = null;
    this.timer = setInterval(() => this.aendern(), 1000);
    this.timer.unref?.();
    // Klicks: die Seite meldet, wo ihre Form gerade ist – ist die Maus darueber, nimmt das Fenster Klicks an,
    // sonst gehen sie durch (Windows leitet Mausbewegungen an durchklickbare Fenster nicht zuverlaessig weiter)
    this.form = null;
    this.greift = false;
    ipcMain.on('blase:form', (e, r) => { if (this.w && e.sender === this.w.webContents && r && typeof r === 'object') this.form = { x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0 }; });
    this.mausTimer = setInterval(() => this.mausPruefen(), 40);
    this.mausTimer.unref?.();
    ipcMain.on('blase:klick', (e, a) => { if (this.w && e.sender === this.w.webContents) this.klick(a || {}); });
  }

  // liegt der Punkt (Bildschirm) auf der Form der Bubble?
  trifft(p) {
    if (!this.w || this.w.isDestroyed() || !this.form || !p) return false;
    const b = this.w.getBounds(), f = this.form;
    return p.x >= b.x + f.x && p.x <= b.x + f.x + f.w && p.y >= b.y + f.y && p.y <= b.y + f.y + f.h;
  }
  mausPruefen() {
    if (!this.sichtbar || !this.w || this.w.isDestroyed()) return;
    const an = this.trifft(screen.getCursorScreenPoint());
    if (an === this.greift) return;
    this.greift = an;
    this.w.setIgnoreMouseEvents(!an, { forward: true });
  }

  tab(t) {
    if (!this.tabs.has(t)) this.tabs.set(t, { tool: t === 'chat' ? 'chat' : '', laeuft: 0, seit: 0, werkzeug: null, frage: null, fertig: 0, puffer: '', timer: null });
    return this.tabs.get(t);
  }
  werkzeug(tab, tool) { this.tab(tab).tool = tool || 'shell'; }
  weg(tab) { const T = this.tabs.get(tab); if (T) clearTimeout(T.timer); this.tabs.delete(tab); this.aendern(); }

  // --- vom Proxy: Anfragen mit Werkzeugen (Agent arbeitet) oder Cowork-Antworten ---
  start(st, json, pfad) {
    if (!st || !st.tab) return;
    const f = fadenInfo(json, pfad);
    if (st.tab !== 'chat' && !(f && f.werkzeuge)) return; // Titel, Zusammenfassungen …
    const T = this.tab(st.tab);
    st.blase = true;
    T.laeuft++;
    clearTimeout(T.endeTimer);
    T.nachlauf = false;
    // gerade erst „fertig“ und gleich weiter: dieselbe Arbeit, also ohne Pause und mit der alten Zeit weiterzeigen
    if (!T.seit) T.seit = T.ende && Date.now() - T.ende < WEITER_IN ? T.altSeit : Date.now();
    T.fertig = 0;
    T.frage = null; // eine neue Anfrage heisst: die Frage ist beantwortet
    T.puffer = '';
    this.aendern();
  }
  ende(st, status) {
    if (!st || !st.blase) return;
    const T = this.tab(st.tab);
    T.laeuft = Math.max(0, T.laeuft - 1);
    // Cowork: fertig, wenn kurz danach nichts Neues mehr kommt
    if (st.tab === 'chat' && !T.laeuft) setTimeout(() => { if (!T.laeuft && T.seit) { T.seit = 0; T.fertig = status === 'ok' ? Date.now() : 0; this.aendern(); } }, 1200);
    this.aendern();
  }
  // --- von der Subagent-Ansicht: der Haupt-Agent hat einen Schritt beendet ---
  agent(tab, x) {
    const T = this.tab(tab);
    if (x.fertig) {
      // nicht sofort „fertig“: oft kommt gleich die naechste Anfrage (sonst klappt die Bubble kurz weg und wieder auf)
      T.nachlauf = true;
      clearTimeout(T.endeTimer);
      T.endeTimer = setTimeout(() => {
        if (T.laeuft || !T.nachlauf) return;
        Object.assign(T, { nachlauf: false, fertig: Date.now(), ende: Date.now(), altSeit: T.seit, seit: 0, werkzeug: null });
        this.aendern();
      }, NACHLAUF);
    }
    else if (x.werkzeuge && x.werkzeuge.length) T.werkzeug = { ...x.werkzeuge[x.werkzeuge.length - 1], zeit: Date.now() };
    this.aendern();
  }
  // --- Glowline Code meldet seine Nachfragen selbst (genau, mit allen Wahlmoeglichkeiten) ---
  frage(tab, f) {
    const T = this.tab(tab);
    T.frage = f && f.titel ? { quelle: 'gl', titel: String(f.titel).slice(0, 140), info: String(f.info || '').slice(0, 200), optionen: (f.optionen || []).slice(0, 3).map((o) => ({ text: String(o.text || '').slice(0, 40), taste: String(o.taste || '') })) } : null;
    this.aendern();
  }
  // --- andere CLIs: Freigabe-Frage am Bildschirm-Text erkennen ---
  schirm(tab, d) {
    const T = this.tabs.get(tab);
    if (!T || !T.tool || T.tool === 'shell' || T.tool === 'glowline') return;
    T.puffer = (T.puffer + d).slice(-8000);
    clearTimeout(T.timer);
    T.timer = setTimeout(() => this.pruefeSchirm(tab), 350);
  }
  pruefeSchirm(tab) {
    const T = this.tabs.get(tab);
    if (!T) return;
    const text = sauber(T.puffer).slice(-3000);
    let m = null;
    for (const re of FRAGEN) { const x = re.exec(text); if (x && (!m || x.index > m.index)) m = x; }
    const ja = m && JA.test(text.slice(m.index));
    if (ja) {
      if (T.frage && T.frage.quelle === 'schirm' && T.frage.titel === m[0].trim()) return;
      const davor = text.slice(0, m.index).split('\n').map((z) => z.replace(/[│┃|╭╮╰╯─━]/g, '').trim()).filter(Boolean);
      T.frage = { quelle: 'schirm', titel: m[0].trim().slice(0, 140), info: (davor[davor.length - 1] || '').slice(0, 200), optionen: SCHIRM_OPTIONEN };
      this.aendern();
    } else if (T.frage && T.frage.quelle === 'schirm') { T.frage = null; this.aendern(); }
  }
  // Nutzer tippt im Terminal: offene Frage ist damit beantwortet.
  // Nicht mitzaehlen: was das Terminal von selbst schickt – Fokus rein/raus (ESC[I / ESC[O, z. B. Claude Code und Codex
  // wollen das wissen, also genau beim Verlassen von Glowline) und Maus-Meldungen
  eingabe(tab, d) {
    const T = this.tabs.get(tab);
    if (!T) return;
    if (typeof d === 'string' && !d.replace(/\x1b\[[IO]/g, '').replace(/\x1b\[<[\d;]+[mM]/g, '').replace(/\x1b\[M[\s\S]{3}/g, '')) return;
    T.puffer = '';
    if (T.frage) { T.frage = null; this.aendern(); }
  }
  antworte(tab, taste) {
    const T = this.tabs.get(tab);
    if (!T || !T.frage || !T.frage.optionen.some((o) => o.taste === taste)) return false;
    T.frage = null;
    T.puffer = '';
    this.letzteAntwort = { tab, taste };
    try { this.schreibe(tab, taste); } catch {}
    this.aendern();
    return true;
  }

  // --- was gerade zu zeigen ist ---
  anzeige() {
    if (this.demo) return this.demo;
    // pro CLI abschaltbar (⚙ Settings → CLIs → Bubble)
    const clis = (this.cfg() || {}).clis || {};
    const jetzt = Date.now(), liste = [...this.tabs.entries()].filter(([, T]) => !(clis[T.tool] && clis[T.tool].blase === false));
    const name = (t, T) => NAMEN[T.tool] || NAMEN[t] || 'Glowline';
    const f = liste.find(([, T]) => T.frage);
    const arbeit = liste.filter(([, T]) => T.seit && (T.laeuft || T.nachlauf || (T.werkzeug && jetzt - T.werkzeug.zeit < WERKZEUG_HAELT)));
    if (f) {
      const [t, T] = f;
      return { art: 'frage', tab: t, name: name(t, T), titel: T.frage.titel, info: T.frage.info, optionen: T.frage.optionen, mehr: arbeit.filter(([x]) => x !== t).length };
    }
    const a = arbeit.sort((x, y) => x[1].seit - y[1].seit)[0];
    if (a && (jetzt - a[1].seit > ARBEIT_AB || this.zuletztArt === 'arbeitet')) {
      const [t, T] = a;
      // zuletzt aufgerufenes Werkzeug (z. B. „▸ Bash  npm test“), sonst denkt er noch
      const unter = t === 'chat' ? 'answering…' : T.werkzeug ? '▸ ' + T.werkzeug.name + (T.werkzeug.info ? '  ' + T.werkzeug.info : '') : 'thinking…';
      return { art: 'arbeitet', tab: t, name: name(t, T), unter, seit: T.seit, mehr: arbeit.length - 1 };
    }
    const fe = liste.filter(([, T]) => T.fertig && jetzt - T.fertig < FERTIG_ZEIGEN).sort((x, y) => y[1].fertig - x[1].fertig)[0];
    if (fe) return { art: 'fertig', tab: fe[0], name: name(fe[0], fe[1]), titel: fe[0] === 'chat' ? 'Your answer is ready' : name(fe[0], fe[1]) + ' is done' };
    return { art: 'weg' };
  }
  fokus() {
    if (this.fokusTest !== undefined) return this.fokusTest;
    const w = this.hauptfenster();
    return !!(w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused());
  }
  aendern() {
    let z = this.anzeige();
    const c = this.cfg() || {}, modus = c.blase || 'immer';
    if (!this.demo && (modus === 'aus' || this.fokus() || (modus === 'fragen' && z.art === 'arbeitet') || (modus === 'nurfragen' && z.art !== 'frage'))) z = { art: 'weg' };
    this.zuletztArt = z.art;
    // Aussehen: „insel“ waechst aus der oberen Kante, „tropfen“ faellt herunter und schwebt
    if (z.art !== 'weg') z = { ...z, stil: (this.demo && this.demoStil) || (c.blaseStil === 'tropfen' ? 'tropfen' : 'insel') };
    const s = JSON.stringify(z);
    if (s === this.letzte) return;
    this.letzte = s;
    this.zeige(z);
  }
  zeige(z) {
    if (z.art === 'weg') {
      if (!this.w || !this.sichtbar) return;
      this.sende(z);
      clearTimeout(this.ausTimer);
      this.ausTimer = setTimeout(() => { if (this.letzte === '{"art":"weg"}' && this.w && !this.w.isDestroyed()) { this.w.hide(); this.sichtbar = false; } }, 650);
      return;
    }
    clearTimeout(this.ausTimer);
    const w = this.fenster();
    if (!this.sichtbar) {
      // oben in der Mitte des Bildschirms, auf dem gerade die Maus ist
      const b = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
      w.setBounds({ x: Math.round(b.x + (b.width - W) / 2), y: b.y, width: W, height: H });
      w.setIgnoreMouseEvents(true, { forward: true });
      this.greift = false;
      this.form = null;
      if (!this.test) w.showInactive();
      w.setAlwaysOnTop(true, 'screen-saver');
      this.sichtbar = true;
    }
    this.sende(z);
  }
  sende(z) {
    const w = this.w;
    if (!w || w.isDestroyed()) return;
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', () => w.webContents.send('blase', z));
    else w.webContents.send('blase', z);
  }
  fenster() {
    if (this.w && !this.w.isDestroyed()) return this.w;
    this.w = new BrowserWindow({
      width: W, height: H, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, backgroundColor: '#00000000', title: 'Glowline bubble',
      webPreferences: { preload: path.join(__dirname, 'blase-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, offscreen: this.test },
    });
    this.w.setIgnoreMouseEvents(true, { forward: true });
    this.w.webContents.on('will-navigate', (e) => e.preventDefault());
    this.w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.w.on('closed', () => { this.w = null; this.sichtbar = false; });
    this.w.loadFile(path.join(__dirname, 'renderer', 'blase.html'));
    return this.w;
  }
  klick(a) {
    // Vorschau: „Open“ und ein Klick auf den Tropfen holen Glowline genauso nach vorne
    if (this.demo) { this.demoEnde(); if (a.aktion === 'oeffnen') this.oeffne(''); return; }
    if (a.aktion === 'antwort' && typeof a.taste === 'string') { this.antworte(String(a.tab), a.taste); return; }
    if (a.aktion === 'oeffnen') this.oeffne(String(a.tab || ''));
  }
  // Glowline nach vorne holen und den Tab zeigen
  oeffne(tab) {
    const w = this.hauptfenster();
    if (!w || w.isDestroyed()) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.setAlwaysOnTop(true);
    w.focus();
    w.moveTop();
    w.setAlwaysOnTop(false);
    this.geoeffnet = tab;
    w.webContents.send('blase:oeffnen', tab);
    this.aendern();
    // Windows laesst Programme im Hintergrund nicht einfach nach vorne (nur die Taskleiste blinkt) – dann nachhelfen
    if (this.test || process.platform !== 'win32') return;
    setTimeout(() => { if (!w.isDestroyed() && !w.isFocused()) this.nachVorne(w); }, 150);
  }
  // Fenster in den Vordergrund: kurzer Alt-Druck gibt das Recht dazu (bekannter Windows-Weg), dann SetForegroundWindow
  nachVorne(w) {
    try {
      const b = w.getNativeWindowHandle();
      const h = b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0));
      const ps = `$t = Add-Type -Name V -Namespace Glowline -PassThru -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'; `
        + `$h = [IntPtr]${h}; if ($t::IsIconic($h)) { [void]$t::ShowWindow($h, 9) }; $t::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void]$t::SetForegroundWindow($h); $t::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)`;
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 8000 }, () => {
        if (!w.isDestroyed()) { w.focus(); this.aendern(); }
      });
    } catch {}
  }
  // ⚙ Settings → General → „Show me“: kurzer Durchlauf, auch wenn Glowline vorne ist
  vorschau(stil) {
    clearTimeout(this.demoTimer);
    this.demoStil = stil === 'tropfen' || stil === 'insel' ? stil : null;
    const schritte = [
      [{ art: 'arbeitet', tab: 'demo', name: 'Claude Code', unter: '▸ Edit  src/game.js', seit: Date.now() - 42000, mehr: 0 }, 3500],
      [{ art: 'frage', tab: 'demo', name: 'Claude Code', titel: 'Do you want to proceed?', info: 'npm test', optionen: SCHIRM_OPTIONEN, mehr: 0 }, 4500],
      [{ art: 'fertig', tab: 'demo', name: 'Claude Code', titel: 'Claude Code is done' }, 3000],
    ];
    const weiter = (i) => {
      if (i >= schritte.length) return this.demoEnde();
      this.demo = schritte[i][0];
      this.aendern();
      this.demoTimer = setTimeout(() => weiter(i + 1), schritte[i][1]);
    };
    weiter(0);
  }
  demoEnde() { clearTimeout(this.demoTimer); this.demo = null; this.aendern(); }
}

module.exports = { Blase, sauber, NAMEN };
