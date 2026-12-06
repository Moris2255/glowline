// Bridge: Agents in Glowline arbeiten zusammen (MCP-Server "glowline-agents"). Jeder Agent hat seine eigene Adresse
// (.../agents/<tab>), so weiss Glowline, wer schreibt. Eine Nachricht landet im Terminal des Ziel-Agents wie getippt
// (als neue Eingabe von dem anderen Agent). Arbeitet das Ziel gerade, wartet es auf ein OK des Nutzers oder tippt der
// Nutzer dort gerade, wartet die Nachricht in einer Schlange und kommt, sobald es frei ist.
const WERKZEUGE = [
  {
    name: 'list_agents',
    description: 'Lists the agents running in Glowline next to you: name, CLI, model, folder and what each is doing (working, idle, waiting for the user). Also tells you your own name.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'send_message',
    description: 'Sends a message to another agent. It arrives in that agent\'s chat as a new prompt from you. If the agent is busy, the message waits and is delivered as soon as it is free. Use wait_for_agent afterwards if you need its answer – it will usually reply with send_message to you.',
    inputSchema: { type: 'object', required: ['agent', 'message'], properties: { agent: { type: 'string', description: 'Name of the agent (see list_agents)' }, message: { type: 'string' } } },
  },
  {
    name: 'read_agent',
    description: 'Reads the last lines of another agent\'s terminal – what its screen shows right now.',
    inputSchema: { type: 'object', required: ['agent'], properties: { agent: { type: 'string' }, lines: { type: 'number', default: 60, description: '1-300' } } },
  },
  {
    name: 'wait_for_agent',
    description: 'Waits until another agent is done with its current work and has got all messages waiting for it, then returns the end of its screen. Returns early if it needs the user\'s permission. Max 15 minutes.',
    inputSchema: { type: 'object', required: ['agent'], properties: { agent: { type: 'string' }, timeout_seconds: { type: 'number', default: 300, description: '5-900' } } },
  },
];
const HINWEIS = 'You run inside Glowline next to other coding agents the user started. With these tools you can see them, send them messages and read their screens, so you can split work, ask for a review or hand over results. Only contact other agents when the user asked for teamwork or it clearly helps the task. Messages you get from other agents start with "[Message from agent …]".';

const ZUSTAND_TEXT = { arbeitet: 'working', frage: 'waiting for the user to allow something', ruhe: 'idle' };
const NAME_TOOL = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', qwen: 'Qwen Code', glowline: 'Glowline Code', gemini: 'Gemini CLI', antigravity: 'Antigravity', copilot: 'Copilot CLI', droid: 'Droid', cline: 'Cline', shell: 'PowerShell' };
const RUHE_FUER = 2500; // so lange muss ein Agent ruhig sein, bevor eine Nachricht kommt
const TIPP_PAUSE = 3000; // der Nutzer hat eben dort getippt: nicht dazwischenschreiben

// Steuerzeichen raus (sonst koennte eine Nachricht Tasten wie Esc oder Strg+C ins andere Terminal schicken)
const sauber = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '').slice(0, 20000);

function erstellen({ liste, zustand, lesen, zustellen, eingabeZeit, test }) {
  const schlange = new Map(); // Ziel-Tab -> [{ von, text }]
  const geliefert = new Map(); // Ziel-Tab -> Zeitpunkt der letzten Zustellung
  const ruhigSeit = new Map(); // Tab -> seit wann ruhig
  const text = (t, fehler) => ({ content: [{ type: 'text', text: t }], isError: !!fehler });
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));

  const agent = (tab) => liste().find((a) => a.tab === tab);
  function finde(wer, ich) {
    const w = String(wer || '').trim().replace(/^#/, '').toLowerCase();
    const l = liste();
    const genau = l.find((a) => a.name.toLowerCase() === w) || l.find((a) => a.tab === w) || (/^\d+$/.test(w) ? l[+w - 1] : null);
    if (genau || !w) return genau || null;
    const anfang = l.filter((a) => a.tab !== ich && a.name.toLowerCase().startsWith(w)); // "nov" -> Nova, wenn eindeutig
    return anfang.length === 1 ? anfang[0] : null;
  }
  const beschreibe = (a) => `${a.name}: ${NAME_TOOL[a.tool] || a.tool}${a.model && a.tool !== 'shell' ? ' · ' + a.model : ''} · folder ${a.cwd || '?'}`;
  const empfaengt = (a) => a.tool !== 'shell' || test; // PowerShell ist keine KI – dort wuerde eine Nachricht als Befehl laufen
  const frei = (tab) => zustand(tab).art === 'ruhe' && Date.now() - (ruhigSeit.get(tab) || Date.now()) >= RUHE_FUER;

  // Schlange abarbeiten: je Ziel eine Nachricht, wenn es ruhig ist und der Nutzer dort nicht gerade tippt
  function takt() {
    const jetzt = Date.now();
    for (const a of liste()) {
      const z = zustand(a.tab).art;
      if (z !== 'ruhe') ruhigSeit.delete(a.tab); else if (!ruhigSeit.has(a.tab)) ruhigSeit.set(a.tab, jetzt);
    }
    for (const [tab, l] of schlange) {
      if (!agent(tab)) { schlange.delete(tab); continue; }
      if (!l.length) { schlange.delete(tab); continue; }
      if (!frei(tab) || jetzt - (eingabeZeit(tab) || 0) < TIPP_PAUSE || jetzt - (geliefert.get(tab) || 0) < 4000) continue;
      const n = l.shift();
      if (!l.length) schlange.delete(tab);
      geliefert.set(tab, jetzt);
      ruhigSeit.delete(tab);
      Promise.resolve(zustellen(tab, `[Message from agent ${n.von} via Glowline]\n${n.text}\n(If ${n.von} needs an answer, reply with send_message to "${n.von}".)`, n.von)).catch(() => {});
    }
  }
  const timer = setInterval(takt, 500);
  timer.unref?.();

  const wartend = (tab) => (schlange.get(tab) || []).length;
  const fertig = (tab) => !wartend(tab) && frei(tab) && Date.now() - (geliefert.get(tab) || 0) > 5000;

  async function rufe(name, a, ich) {
    const selbst = agent(ich);
    if (!selbst) return text('This agent is no longer running in Glowline.', true);
    if (name === 'list_agents') {
      const andere = liste().filter((x) => x.tab !== ich);
      const zeilen = andere.map((x) => {
        const z = zustand(x.tab);
        const was = z.art === 'arbeitet' && z.unter ? `working (${z.unter})` : ZUSTAND_TEXT[z.art] || 'idle';
        return `- ${beschreibe(x)} · ${was}${wartend(x.tab) ? ` · ${wartend(x.tab)} message(s) waiting` : ''}${empfaengt(x) ? '' : ' · plain PowerShell, cannot receive messages'}`;
      });
      return text(`You are ${beschreibe(selbst)}.\n` + (zeilen.length ? 'Other agents:\n' + zeilen.join('\n') : 'No other agents are running right now. The user can start more with the + button in Glowline.'));
    }
    const ziel = finde(a.agent, ich);
    if (!ziel) return text(`No agent "${a.agent}". Call list_agents to see the names.`, true);
    if (ziel.tab === ich) return text('That is you. Pick another agent (see list_agents).', true);
    if (name === 'send_message') {
      const t = sauber(a.message).trim();
      if (!t) return text('The message is empty.', true);
      if (!empfaengt(ziel)) return text(`${ziel.name} is a plain PowerShell terminal, not an AI agent – it cannot receive messages.`, true);
      if (!schlange.has(ziel.tab)) schlange.set(ziel.tab, []);
      const l = schlange.get(ziel.tab);
      if (l.length >= 20) return text(`${ziel.name} already has 20 messages waiting. Wait for it first (wait_for_agent).`, true);
      const msg = { von: selbst.name, text: t };
      l.push(msg);
      takt();
      const da = !(schlange.get(ziel.tab) || []).includes(msg);
      const z = zustand(ziel.tab).art;
      return text(da ? `Delivered to ${ziel.name}.` : `${ziel.name} is ${z === 'frage' ? 'waiting for the user' : z === 'arbeitet' ? 'busy' : 'about to be free'} – your message waits (${wartend(ziel.tab)} in line) and arrives as soon as it is free.`);
    }
    if (name === 'read_agent') {
      const n = Math.max(1, Math.min(300, Math.round(+a.lines || 60)));
      const t = await lesen(ziel.tab, n);
      return text(`${beschreibe(ziel)} · ${ZUSTAND_TEXT[zustand(ziel.tab).art] || 'idle'}\n---\n${t || '(empty screen)'}`);
    }
    if (name === 'wait_for_agent') {
      const bis = Date.now() + Math.max(5, Math.min(900, +a.timeout_seconds || 300)) * 1000;
      await warte(1000);
      while (Date.now() < bis) {
        if (!agent(ziel.tab)) return text(`${ziel.name} was closed.`, true);
        const z = zustand(ziel.tab);
        if (z.art === 'frage') return text(`${ziel.name} waits for the user to allow something: ${z.titel || ''}${z.info ? ' (' + z.info + ')' : ''}. Ask the user to answer it in Glowline.`);
        if (fertig(ziel.tab)) break;
        await warte(700);
      }
      const t = await lesen(ziel.tab, 80);
      return text(`${fertig(ziel.tab) ? ziel.name + ' is done.' : 'Still busy after the timeout – here is its screen so far.'}\n---\n${t || '(empty screen)'}`);
    }
    return text('Unknown tool ' + name, true);
  }

  async function nachricht(m, ich, version) {
    if (!m || m.jsonrpc !== '2.0' || !m.method || m.id === undefined) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'glowline-agents', version }, instructions: HINWEIS });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: WERKZEUGE });
    if (m.method === 'tools/call') {
      try { return ok(await rufe(m.params.name, m.params.arguments || {}, ich)); } catch (e) { return ok(text('Failed: ' + e.message, true)); }
    }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
  }

  return { nachricht, wartend, takt, schlange };
}

module.exports = { erstellen, WERKZEUGE, sauber };
