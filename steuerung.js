// Glowline steuern (MCP): Claude oder ein anderer Agent darf das Glowline-Fenster sehen und bedienen –
// Bildschirmfoto, Zustand und Terminal-Text lesen, klicken, mit der Maus drueber bleiben, tippen, Tasten druecken.
// Nur wenn unter ⚙ Settings eingeschaltet, nur auf 127.0.0.1 und nur mit dem geheimen Schluessel in der Adresse.
const http = require('http');
const crypto = require('crypto');

const PORT = process.env.GLOWLINE_TEST ? 3468 : 3462; // Selbsttest eigener Port – die echte App laeuft oft nebenher
const MAX_BREITE = 1600; // Bildschirmfotos kleiner rechnen (spart Tokens), Klick-Koordinaten gelten fuer das Foto

const WERKZEUGE = [
  {
    name: 'glowline_screenshot',
    description: 'Takes a screenshot of the Glowline window. Coordinates for glowline_click / glowline_hover / glowline_scroll refer to the pixels of the latest screenshot.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'glowline_state',
    description: 'Reads what Glowline shows right now as text: window state, view, current tool and model, bottom bar values, open menus and windows, the latest notice.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'glowline_terminal_text',
    description: 'Reads the last lines of the terminal in the current Glowline tab (e.g. what Claude Code shows).',
    inputSchema: { type: 'object', properties: { lines: { type: 'number', default: 60, description: '1-400' } } },
  },
  {
    name: 'glowline_click',
    description: 'Clicks in the Glowline window. Give a CSS selector, a visible text of a button/menu entry, or x/y from the latest screenshot.',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string' }, text: { type: 'string', description: 'Visible text of the element (exact match preferred, else contains)' },
        x: { type: 'number' }, y: { type: 'number' }, double: { type: 'boolean', description: 'Double-click' }, right: { type: 'boolean', description: 'Right-click' },
      },
    },
  },
  {
    name: 'glowline_hover',
    description: 'Moves the mouse over an element (selector, text or x/y) and keeps it there for ms milliseconds (default 600), e.g. to see tooltips or hover effects.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, ms: { type: 'number', default: 600, description: '0-10000' } } },
  },
  {
    name: 'glowline_scroll',
    description: 'Scrolls with the mouse wheel over an element or point. Positive dy scrolls down.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, dy: { type: 'number', default: 300 } } },
  },
  {
    name: 'glowline_type',
    description: 'Types text into the focused field or terminal of Glowline. Set enter to press Enter afterwards. Only type into a terminal that runs an agent if the user asked for it.',
    inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, enter: { type: 'boolean' } } },
  },
  {
    name: 'glowline_key',
    description: 'Presses a key in Glowline, e.g. Enter, Escape, Tab, Backspace, Up, Down, F11, or a letter with modifiers (control, shift, alt).',
    inputSchema: { type: 'object', required: ['key'], properties: { key: { type: 'string' }, modifiers: { type: 'array', items: { type: 'string', enum: ['control', 'shift', 'alt', 'meta'] } } } },
  },
];

const HINWEIS = 'Lets you see and use the user\'s Glowline window (an Electron app for local AI coding tools): screenshot, read state and terminal text, click, hover, scroll, type, press keys. The user watches the window. Start with glowline_screenshot or glowline_state. Never type into a terminal that runs an agent, never change settings or delete anything unless the user asked for it.';

function erstellen({ fenster, cfg, speichereConfig, version }) {
  let server = null;
  let fotoFaktor = 1; // Foto-Pixel -> Fenster-Punkte
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (t, fehler) => ({ content: [{ type: 'text', text: t }], isError: !!fehler });

  function schluessel() {
    if (!/^[0-9a-f]{32,}$/.test(String(cfg().steuerSchluessel || ''))) { cfg().steuerSchluessel = crypto.randomBytes(20).toString('hex'); speichereConfig(); }
    return cfg().steuerSchluessel;
  }
  const url = () => `http://127.0.0.1:${PORT}/mcp/${schluessel()}`;
  const befehl = () => `claude mcp add --transport http --scope user glowline ${url()}`;

  function wc() {
    const w = fenster();
    if (!w || w.isDestroyed()) throw new Error('The Glowline window is not open');
    return w;
  }
  const js = (code) => wc().webContents.executeJavaScript(code, true);

  // Punkt im Fenster (Fenster-Punkte, wie sendInputEvent sie will) aus Selektor, Text oder Foto-Koordinaten
  async function punkt(a) {
    const w = wc();
    if (a.selector || a.text) {
      const r = await js(`(() => {
        const sichtbar = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        let el = null;
        const sel = ${JSON.stringify(a.selector || '')}, txt = ${JSON.stringify(String(a.text || '').trim().toLowerCase())};
        if (sel) el = [...document.querySelectorAll(sel)].find(sichtbar) || null;
        else {
          const alle = [...document.querySelectorAll('button, a, [role=button], option, label, .m-zeile, .mk-zeile, .tab, li, summary, [title]')].filter(sichtbar);
          const t = (e) => (e.innerText || e.title || '').trim().toLowerCase();
          el = alle.find((e) => t(e) === txt) || alle.find((e) => t(e).split('\\n')[0] === txt) || alle.find((e) => t(e).includes(txt)) || null;
        }
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '');
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        // liegt etwas darueber (offenes Fenster, Overlay)? Dann trifft ein echter Klick das, nicht das gesuchte Element
        const oben = document.elementFromPoint(x, y);
        const verdeckt = oben && oben !== el && !el.contains(oben) ? name(oben) : '';
        return { x, y, verdeckt, was: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' "' + (el.innerText || el.title || '').trim().slice(0, 60).replace(/\\s+/g, ' ') + '"' };
      })()`);
      if (!r) throw new Error('Nothing visible matches ' + (a.selector ? 'selector ' + a.selector : 'text "' + a.text + '"'));
      const z = w.webContents.getZoomFactor();
      return { x: Math.round(r.x * z), y: Math.round(r.y * z), was: r.was, verdeckt: r.verdeckt };
    }
    if (typeof a.x === 'number' && typeof a.y === 'number') return { x: Math.round(a.x * fotoFaktor), y: Math.round(a.y * fotoFaktor), was: `point ${a.x},${a.y}` };
    throw new Error('Give selector, text or x and y');
  }

  const TASTEN = { enter: 'Enter', return: 'Enter', escape: 'Escape', esc: 'Escape', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', up: 'Up', down: 'Down', left: 'Left', right: 'Right', space: 'Space', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' };
  function taste(name, mods = []) {
    const w = wc();
    const k = TASTEN[String(name).toLowerCase()] || String(name);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods });
    if (k.length === 1 || k === 'Enter' || k === 'Space') w.webContents.sendInputEvent({ type: 'char', keyCode: k === 'Enter' ? '\r' : k === 'Space' ? ' ' : k, modifiers: mods });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods });
  }

  async function rufe(name, a) {
    const w = wc();
    if (name === 'glowline_screenshot') {
      if (!process.env.GLOWLINE_TEST && (w.isMinimized() || !w.isVisible())) return text('The Glowline window is minimized or hidden in the tray – ask the user to open it.', true);
      let bild = await w.webContents.capturePage();
      if (bild.isEmpty() && w.letztesBild) bild = w.letztesBild; // Selbsttest (unsichtbares Fenster)
      if (bild.isEmpty()) return text('The screenshot came back empty.', true);
      if (bild.getSize().width > MAX_BREITE) bild = bild.resize({ width: MAX_BREITE, quality: 'good' });
      const { width, height } = bild.getSize();
      const [b] = w.getContentSize();
      fotoFaktor = b / width;
      return { content: [{ type: 'image', data: bild.toPNG().toString('base64'), mimeType: 'image/png' }, { type: 'text', text: `Screenshot ${width}×${height}. Use these pixels as x/y for click, hover and scroll.` }] };
    }
    if (name === 'glowline_state') {
      const seite = await js(`(() => {
        const t = (s) => { const e = document.querySelector(s); return e ? e.innerText.trim().replace(/\\s+/g, ' ') : ''; };
        const offen = [...document.querySelectorAll('.menue:not(.versteckt)')].map((e) => e.id).filter(Boolean);
        const bib = !document.querySelector('#bib') || document.querySelector('#bib').classList.contains('versteckt') ? '' : (document.querySelector('.bib-tabs .an') || {}).innerText || 'open';
        return {
          view: document.body.dataset.ansicht || 'terminal', title: t('#titel-text'),
          tool: typeof sitzung !== 'undefined' && sitzung ? sitzung.tool : null, model: typeof aktuellesModell === 'function' ? aktuellesModell() : null,
          folder: typeof sitzung !== 'undefined' && sitzung ? sitzung.cwd : null,
          bar: t('#leiste'), openMenus: offen, bigWindow: bib, notice: document.querySelector('#hinweis.versteckt') ? '' : t('#hinweis'),
          focusedElement: document.activeElement ? document.activeElement.tagName.toLowerCase() + (document.activeElement.id ? '#' + document.activeElement.id : '') + (document.activeElement.className && typeof document.activeElement.className === 'string' ? '.' + document.activeElement.className.split(' ')[0] : '') : '',
        };
      })()`);
      const fensterZustand = { focused: w.isFocused(), maximized: w.isMaximized(), fullScreen: w.isFullScreen(), minimized: w.isMinimized(), visible: w.isVisible(), size: w.getContentSize().join('×'), zoom: Math.round(w.webContents.getZoomFactor() * 100) + '%' };
      return text(JSON.stringify({ glowline: version, window: fensterZustand, ...seite }, null, 1));
    }
    if (name === 'glowline_terminal_text') {
      const n = Math.max(1, Math.min(400, Math.round(+a.lines || 60)));
      const t = await js(`(() => { if (typeof term === 'undefined') return null; const b = term.buffer.active, z = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); if (l) z.push(l.translateToString(true)); } while (z.length && !z[z.length - 1].trim()) z.pop(); return z.slice(-${n}).join('\\n'); })()`);
      return t == null ? text('No terminal in this view.', true) : text(t || '(empty)');
    }
    if (name === 'glowline_click') {
      const p = await punkt(a);
      const knopf = a.right ? 'right' : 'left';
      w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      await warte(40); // erst drueber (Hover-Zustand), dann druecken
      for (let i = 1; i <= (a.double ? 2 : 1); i++) {
        w.webContents.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: knopf, clickCount: i });
        w.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: knopf, clickCount: i });
      }
      await warte(250);
      const wort = a.double ? 'Double-clicked' : a.right ? 'Right-clicked' : 'Clicked';
      if (p.verdeckt) return text(`${wort} where ${p.was} is, but ${p.verdeckt} lies on top of it, so the click hit ${p.verdeckt}. Close what covers it first (glowline_key Escape, or take a screenshot).`, true);
      return text(`${wort} ${p.was}.`);
    }
    if (name === 'glowline_hover') {
      const p = await punkt(a);
      w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      const ms = Math.max(0, Math.min(10000, a.ms == null ? 600 : +a.ms));
      // waehrend des Wartens leicht nachschieben, damit Hover-Zeitgeber (z. B. gruener Knopf 3 s) sicher laufen
      for (let t = 0; t < ms; t += 400) { await warte(Math.min(400, ms - t)); w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x + ((t / 400) % 2 ? 1 : 0), y: p.y }); }
      return text(`Mouse over ${p.was} for ${ms} ms.`);
    }
    if (name === 'glowline_scroll') {
      const p = await punkt(a);
      w.webContents.sendInputEvent({ type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY: -(+a.dy || 300), canScroll: true });
      await warte(200);
      return text(`Scrolled ${+a.dy || 300} px at ${p.was}.`);
    }
    if (name === 'glowline_type') {
      w.webContents.insertText(String(a.text ?? ''));
      if (a.enter) { await warte(80); taste('Enter'); }
      return text(`Typed ${String(a.text ?? '').length} characters${a.enter ? ' and pressed Enter' : ''}.`);
    }
    if (name === 'glowline_key') {
      taste(a.key, Array.isArray(a.modifiers) ? a.modifiers : []);
      await warte(150);
      return text(`Pressed ${(a.modifiers || []).concat(a.key).join('+')}.`);
    }
    return text('Unknown tool ' + name, true);
  }

  async function nachricht(m) {
    if (!m || m.jsonrpc !== '2.0' || !m.method || m.id === undefined) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'glowline', version }, instructions: HINWEIS });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: WERKZEUGE });
    if (m.method === 'tools/call') {
      try { return ok(await rufe(m.params.name, m.params.arguments || {})); } catch (e) { return ok(text('Failed: ' + e.message, true)); }
    }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
  }

  function an() {
    if (server) return;
    const pfad = '/mcp/' + schluessel();
    server = http.createServer((req, res) => {
      // nur unser geheimer Pfad, keine Browser (die schicken einen Origin mit)
      if (req.url !== pfad || req.headers.origin) { res.writeHead(404).end(); return; }
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
      let roh = '';
      req.on('data', (d) => { roh += d; if (roh.length > 1e6) req.destroy(); });
      req.on('end', async () => {
        let m;
        try { m = JSON.parse(roh); } catch { res.writeHead(400).end(); return; }
        const antworten = (await Promise.all((Array.isArray(m) ? m : [m]).map(nachricht))).filter(Boolean);
        if (!antworten.length) { res.writeHead(202).end(); return; }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(Array.isArray(m) ? antworten : antworten[0]));
      });
    });
    server.on('error', () => { server = null; });
    server.listen(PORT, '127.0.0.1');
  }
  function aus() { if (server) { server.close(); server = null; } }
  const laeuft = () => !!server;
  return { an, aus, laeuft, url, befehl, PORT };
}

module.exports = { erstellen, PORT };
