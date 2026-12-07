// Schreibt den Block "Einheitliche Knoepfe" ans Ende von style.css (ersetzt einen alten Block).
const fs = require('fs');
const datei = process.argv[2];
let css = fs.readFileSync(datei, 'utf8');
const MARKE = '/* ========== Einheitliche Knoepfe';
if (css.includes(MARKE)) css = css.slice(0, css.indexOf(MARKE)).replace(/\s+$/, '\n');

const TEXT = [
  '.m-knopf', '.anp-knopf', '.ax-knopf', '.app-ab', '.s-los', '.am-los', '.s-verbessern', '.f-plus', '.s-nacht-dazu', '.rolle-empf',
  '.app-pin', '.app-update', '.am-tool', '.agent-tab', '.chat-modi button', '.kette-modi button', '[id="vl-filter"] button',
  '[id="p-tabs"] button', '.s-formate button', '.tools-fuss button', '[id="chat-rollen"] button', '[id="chat-modelle"]',
  '.n-fuss button', '.n-notizen button', '.chat-kopf button', '.datei-zeile button', '.ag-wahl button',
];
const SYMBOL = [
  '.anzahl-knoepfe button', '.anp-zeile button:not(.anp-knopf)', '.einst-liste button', '.bib-leiste > button', '[id="bib-zu"]',
  '[id="ein-zu"]', '[id="link-zu"]', '.f-mini', '.mk-mehr', '.app-weg', '.am-anzahl button', '.k-pfeil', '.hp-zu', '.s-nacht-weg',
];
const HAUPT = ['.s-los', '.am-los', '.ag-wahl button.ja'];
const ALLE = `:is(\n  ${[...TEXT, ...SYMBOL, '.ag-wahl button.ja'].join(', ')}\n)`;
const sym = `:is(${SYMBOL.join(', ')})`;
const haupt = `:is(${HAUPT.join(', ')})`;
// Behaelter mit Knopfreihen: ueberall derselbe Abstand
const REIHEN = [
  '.chat-modi', '.kette-modi', '.m-seite', '.am-anzahl', '[id="vl-filter"]', '[id="p-tabs"]', '.s-formate', '.anzahl-knoepfe', '.am-tools',
  '.ag-wahl', '.s-aktionen', '.f-leiste', '.k-aktion', '.s-nacht-fuss', '.bib-leiste', '.sa-wahlen', '.status-zeile', '.lm-start',
  '.datei-zeile', '.n-notizen', '.n-fuss', '.tools-fuss', '.chat-kopf', '.app-karte-reihe', '.ein-fuss', '.am-fuss', '.f-szene-kopf',
];

const block = `
/* ========== Einheitliche Knoepfe ==========
   EIN Knopf fuer die ganze App: 30 px hoch, 8 px rund, 12 px Schrift, 8 px Abstand zwischen Knoepfen.
   Arten: normal, ausgewaehlt (.an), Hauptaktion (weiss), Gefahr (.sicher, rot); Symbolknoepfe quadratisch 30 × 30.
   Neue Knoepfe: Klasse m-knopf (Text) bzw. f-mini (Symbol) nehmen – dann passen sie automatisch.
   Ausnahmen mit Absicht: Ampel, Mini-Knoepfe im Agent-Kopf, Listenzeilen und Karten.
   Erzeugt von build/knopf-block.js – Listen dort aendern, dann: node build/knopf-block.js renderer/style.css */
:root { --k-hoehe: 30px; --k-rund: 8px; --k-abstand: 8px; --k-rand-hover: #3a3836; --k-rand-an: #5a5753; }
${ALLE} {
  box-sizing: border-box; height: var(--k-hoehe); min-height: var(--k-hoehe); padding: 0 14px;
  border: 1px solid var(--linie); border-radius: var(--k-rund); background: transparent;
  color: var(--leise); font: 400 12px/1 var(--sans); white-space: nowrap; cursor: pointer;
  transition: color .12s, background-color .12s, border-color .12s;
}
${ALLE}${sym} { width: var(--k-hoehe); min-width: var(--k-hoehe); padding: 0; flex: none; font-size: 14px; }
${ALLE}:hover:not(:disabled) { color: var(--text); background: var(--bg3); border-color: var(--k-rand-hover); }
${ALLE}.an { color: var(--weiss); background: var(--bg3); border-color: var(--k-rand-an); }
${ALLE}:disabled { opacity: .4; cursor: default; }
/* Hauptaktion: die eine wichtigste Taste einer Ansicht */
${ALLE}${haupt} { color: var(--bg); background: var(--weiss); border-color: var(--weiss); font-weight: 600; }
${ALLE}${haupt}:hover:not(:disabled) { color: var(--bg); background: #d9d6d1; border-color: #d9d6d1; }
/* Gefahr: Entfernen, Stoppen, Trennen */
${ALLE}.sicher, ${ALLE}.app-weg:hover:not(:disabled) { color: var(--rot); border-color: color-mix(in srgb, var(--rot) 45%, var(--linie)); }
${ALLE}.sicher:hover:not(:disabled) { background: color-mix(in srgb, var(--rot) 12%, transparent); }
/* Signale, die bleiben sollen */
${ALLE}.app-update { color: var(--gelb); }
${ALLE}[data-zustand="frage"] { color: var(--gelb); border-color: color-mix(in srgb, var(--gelb) 50%, var(--linie)); }
/* Abstand zwischen Knoepfen: ueberall gleich */
:is(${REIHEN.join(', ')}) { gap: var(--k-abstand); }
/* Eingabefelder neben Knoepfen: gleiche Hoehe und Rundung */
:is(.bib-leiste input, .k-aktion input, [id="apps-wahl"], .einst-zeile select, .anp-start select, [id="auto-rollen"] .rolle select, .kette-lokal select, .s-nacht-zeit select, .hp-fuss select, .s-feld select, .s-feld input:not([type=range]):not([type=checkbox]), .m-kopf input, .p-felder input, .app-feld input, .kette-key input) { box-sizing: border-box; height: var(--k-hoehe); padding-top: 0; padding-bottom: 0; border-radius: var(--k-rund); }
/* Knoepfe unten in der Leiste: gleiche Rundung */
.chip { border-radius: var(--k-rund); }
`;
fs.writeFileSync(datei, css + block);
console.log('Block geschrieben');
