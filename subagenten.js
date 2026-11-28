'use strict';
// Cowork-Subagents: "mach das mit 2 Agents" oder /agents 2 …
// 1. Der Leiter (Reasoning-Modell) teilt die Aufgabe in N Teile, jeder Teil bekommt eine Art (code / think / fast).
// 2. Jeder Subagent arbeitet seinen Teil ab – mit dem passenden Modell der Cowork-Rollen oder einem fest eingestellten.
//    Lokale Modelle laufen nacheinander, wenn es verschiedene sind (sonst wirft die Grafikkarte sie staendig hin und her),
//    Cloud-Modelle und mehrere Agents mit demselben Modell gleichzeitig.
// 3. Der Leiter fuegt die Ergebnisse zu einer Antwort zusammen.

const ART = { code: 'coder', think: 'denker', fast: 'schnell' };
const MAX = 4;
const ZAHL = { ein: 1, eine: 1, einen: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4 };

// Will der Nutzer Subagents? -> Anzahl (0 = nein). "mit 2 Subagents", "starte zwei Agenten", "launch 3 agents", "use subagents"
// "zwei Agents" allein reicht nicht ("was ist der Unterschied zwischen zwei Agents?") – es braucht "Subagent" oder ein Startwort davor
const ANZ = '(\\d|ein|eine|einen|one|zwei|two|drei|three|vier|four)';
const START = '\\b(?:launch|start|starte|startet|starten|spawn|use|using|nutze|benutze|mit|with|lass|run|schick|setz|nimm)\\b';
function wunsch(text, standard = 2) {
  const t = String(text || '');
  const zahl = (w) => Math.max(1, Math.min(MAX, +w || ZAHL[w.toLowerCase()] || standard));
  let m = new RegExp(`\\b${ANZ}\\s+(?:\\w+\\s+)?sub-?(?:agent|agents|agenten)\\b`, 'i').exec(t);
  if (m) return zahl(m[1]);
  m = new RegExp(`${START}[^.?!\\n]{0,24}?\\b${ANZ}\\s+(?:\\w+\\s+)?(?:agent|agents|agenten)\\b`, 'i').exec(t);
  if (m) return zahl(m[1]);
  if (/\bsub-?agent(s|en)?\b/i.test(t) && !/\b(what|was|wie|how|why|warum|kann|can)\b[^.?!]*\bsub-?agent/i.test(t)) return zahl('');
  return 0;
}

// Plan aus der Antwort des Leiters lesen (kleine Modelle schreiben gern Text drumherum)
function planLesen(text, n, aufgabe) {
  const roh = String(text || '').replace(/^\s*<think>[\s\S]*?<\/think>/, '');
  const kandidaten = [...roh.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const a = roh.indexOf('{'), e = roh.lastIndexOf('}');
  if (a >= 0 && e > a) kandidaten.push(roh.slice(a, e + 1));
  for (const k of kandidaten) {
    try {
      const j = JSON.parse(k);
      const teile = (Array.isArray(j) ? j : j.parts || j.agents || j.teile || []).filter((p) => p && typeof p.task === 'string' && p.task.trim());
      if (!teile.length) continue;
      return teile.slice(0, n).map((p, i) => ({
        name: String(p.name || p.title || `Part ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 40),
        rolle: ART[String(p.kind || p.type || '').toLowerCase()] || 'denker',
        aufgabe: p.task.trim().slice(0, 2000),
      }));
    } catch {}
  }
  // kein brauchbarer Plan: jeder Agent nimmt sich einen Blickwinkel auf die ganze Aufgabe
  const blick = ['Plan and structure', 'Build it', 'Check and improve', 'Alternatives and extras'];
  return Array.from({ length: n }, (_, i) => ({
    name: blick[i] || `Part ${i + 1}`, rolle: i === 1 ? 'coder' : 'denker',
    aufgabe: `${blick[i] || `Part ${i + 1}`} for this task: ${aufgabe}`,
  }));
}

const PLAN = (n) => `You are the lead of a team of ${n} AI subagents. Split the user's task into exactly ${n} parts that different agents can work on independently at the same time. Together the parts must cover the whole task; each part must be concrete and useful on its own.
For each part pick the kind of agent: "code" (writes code), "think" (planning, design, maths, analysis), "fast" (short texts, lists, summaries).
Write each task in the user's language and include everything the agent needs to know – the agents do not see the conversation.
Answer ONLY with JSON, nothing else:
{"parts":[{"name":"2-4 word title","kind":"code|think|fast","task":"clear instructions for this agent"}]}`;

const AGENT = (i, n, teil, plan, aufgabe) => `You are subagent ${i + 1} of ${n} ("${teil.name}") in a team.
The team's overall task: ${aufgabe}
The other agents handle: ${plan.filter((p) => p !== teil).map((p) => p.name).join(', ') || 'nothing else'}.
Do ONLY your part, completely and concretely – real code, real numbers, real text, no placeholders, no questions back. Answer in the language of the task.`;

const ZUSAMMEN = `You are the lead of a team of AI subagents. Each agent worked on one part of the user's task. Combine their results into ONE complete, well-structured answer for the user: keep all working code and concrete details, remove duplicates, fix contradictions, fill small gaps. Start with one short sentence on how the work was split, then give the result. Answer in the user's language.`;

// d = { rollen, streame(modellId, system, msgs, beiTeil) -> {text, denken}, istWolke(id), melde(p), signal }
// cfg = { anzahl, modell (fest fuer alle Agents), leiter (fest fuer den Leiter), fest (in Cowork fest gewaehltes Modell) }
async function lauf({ aufgabe, verlauf, anzahl, system, cfg, d }) {
  const n = Math.max(1, Math.min(MAX, anzahl || cfg.anzahl || 2));
  const leiter = cfg.leiter || cfg.fest || d.rollen.denker.id || d.rollen.schnell.id;
  if (!leiter) throw new Error('No model installed yet – open Models → Express setup or download one.');
  const modellFuer = (rolle) => cfg.modell || cfg.fest || (d.rollen[rolle] && d.rollen[rolle].id) || d.rollen.denker.id || leiter;
  const agenten = [];
  const zeige = (p) => d.melde({ agenten: agenten.map((a) => ({ ...a })), ...p });

  // 1. Plan
  zeige({ phase: 'plan', leiter, text: '' });
  const kontext = (verlauf || []).slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.content).slice(0, 1500)}`).join('\n\n');
  const planText = await d.streame(leiter, [system, PLAN(n)].filter(Boolean).join('\n\n'),
    [{ role: 'user', content: (kontext ? `Conversation so far:\n${kontext}\n\n` : '') + `Task to split into ${n} parts:\n${aufgabe}` }], null);
  const plan = planLesen(planText.text, n, aufgabe);
  for (const [i, p] of plan.entries()) agenten.push({ nr: i + 1, name: p.name, rolle: p.rolle, modell: modellFuer(p.rolle), aufgabe: p.aufgabe, status: 'wartet', text: '' });
  zeige({ phase: 'arbeit' });

  // 2. Agents: verschiedene lokale Modelle nacheinander, sonst gleichzeitig
  const lokal = new Set(agenten.filter((a) => !d.istWolke(a.modell)).map((a) => a.modell));
  const einzeln = async (a, i) => {
    if (d.signal.aborted) return;
    a.status = 'laeuft';
    zeige({});
    try {
      let zuletzt = 0;
      const r = await d.streame(a.modell, AGENT(i, agenten.length, plan[i], plan, aufgabe), [{ role: 'user', content: a.aufgabe }], (t) => {
        a.text = t.text;
        if (Date.now() - zuletzt > 250) { zuletzt = Date.now(); zeige({}); }
      });
      a.text = r.text.trim();
      a.status = a.text ? 'fertig' : 'fehler';
      if (!a.text) a.fehler = 'empty answer';
    } catch (e) {
      a.status = 'fehler';
      a.fehler = d.signal.aborted ? 'stopped' : e.message;
    }
    zeige({});
  };
  if (lokal.size > 1) {
    // nach Modell sortiert: jedes lokale Modell wird nur einmal geladen
    const reihe = agenten.map((a, i) => [a, i]).sort((x, y) => (d.istWolke(x[0].modell) - d.istWolke(y[0].modell)) || x[0].modell.localeCompare(y[0].modell));
    const wolke = reihe.filter(([a]) => d.istWolke(a.modell));
    await Promise.all([
      (async () => { for (const [a, i] of reihe.filter(([x]) => !d.istWolke(x.modell))) await einzeln(a, i); })(),
      ...wolke.map(([a, i]) => einzeln(a, i)),
    ]);
  } else await Promise.all(agenten.map((a, i) => einzeln(a, i)));
  if (d.signal.aborted) throw new Error('stopped');
  const gut = agenten.filter((a) => a.status === 'fertig');
  if (!gut.length) throw new Error('All subagents failed: ' + agenten.map((a) => a.fehler).filter(Boolean).join('; ').slice(0, 300));

  // 3. Zusammenfuehren
  zeige({ phase: 'zusammen', text: '' });
  const ergebnisse = gut.map((a) => `## Agent ${a.nr} – ${a.name}\n${a.text.slice(0, 24000)}`).join('\n\n');
  const ende = await d.streame(leiter, [system, ZUSAMMEN].filter(Boolean).join('\n\n'),
    [{ role: 'user', content: `The user's task:\n${aufgabe}\n\nResults of the subagents:\n\n${ergebnisse}` }], (t) => zeige({ text: t.text, denken: t.denken }));
  return { text: ende.text, denken: ende.denken, agenten, leiter };
}

module.exports = { lauf, wunsch, planLesen, MAX };
