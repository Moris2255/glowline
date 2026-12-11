// Schreibt den Block "Bedienelemente" ans Ende von renderer/style.css (ersetzt den alten Block).
// Jede ART von Bedienelement hat EIN Design: Klick-Knopf, Symbol-Knopf, Umschalter, Auswahl-Chip, Ausklapp-Feld,
// Aufklapp-Zeile, Schalter, Haekchen, Schieberegler, Auswahlkarte, Listenzeile, Text-Link.
// Listen hier aendern, dann: node build/bedien-block.js renderer/style.css
const fs = require('fs');
const datei = process.argv[2];
let css = fs.readFileSync(datei, 'utf8');
for (const MARKE of ['/* ========== Bedienelemente', '/* ========== Einheitliche Knoepfe']) {
  if (css.includes(MARKE)) css = css.slice(0, css.indexOf(MARKE)).replace(/\s+$/, '\n');
}
const is = (liste) => `:is(${liste.join(', ')})`;

// 1. Klick-Knopf (Text) und 2. Symbol-Knopf (quadratisch)
const TEXT = [
  '.m-knopf', '.anp-knopf', '.ax-knopf', '.app-ab', '.s-los', '.am-los', '.s-verbessern', '.f-plus', '.s-nacht-dazu', '.rolle-empf',
  '.app-pin', '.app-update', '.agent-tab', '.tools-fuss button', '[id="chat-rollen"] button', '[id="chat-modelle"]',
  '.n-fuss button', '.n-notizen button', '.chat-kopf button:not(:is(.chat-modi, .kette-modi, .s-formate) > button)', '.datei-zeile button', '.ag-wahl button',
];
const SYMBOL = [
  '.anp-zeile button:not(.anp-knopf, .ae-punkt button)', '.einst-liste button', '.bib-leiste > button', '[id="bib-zu"]',
  '[id="ein-zu"]', '[id="link-zu"]', '.f-mini', '.mk-mehr', '.app-weg', '.am-anzahl button', '.k-pfeil', '.hp-zu', '.s-nacht-weg',
];
const HAUPT = ['.s-los', '.am-los', '.ag-wahl button.ja'];
// 3. Umschalter: eine Wahl aus wenigen festen Optionen, ein Zeiger gleitet zur gewaehlten (renderer/bedien.js)
const SEG = ['.chat-modi', '.kette-modi', '.s-formate', '.anzahl-knoepfe', '[id="p-tabs"]'];
// 4. Auswahl-Chips: eine Wahl aus vielen Optionen, die umbrechen duerfen
const CHIPS = ['[id="vl-filter"] button', '.am-tool'];
// 5. Ausklapp-Felder (Drop-downs)
const SELECTS = [
  '.einst-zeile select', '.anp-start select', '[id="auto-rollen"] .rolle select', '.kette-lokal select', '.s-nacht-zeit select',
  '.hp-fuss select', '.s-feld select', '[id="apps-wahl"]', '.stats-modellwahl',
];
const FELDER = [
  '.bib-leiste input', '.k-aktion input', '.s-feld input:not([type=range]):not([type=checkbox])', '.m-kopf input', '.p-felder input',
  '.app-feld input', '.kette-key input', '.start-feld',
];
const MENUES = ['.menue', '[id="update-pop"]', '[id="hoeren-pop"]', '.sa-pop', '[id="chat-befehle"]'];
const FENSTER = ['.bib-fenster', '.ein-fenster'];
const BLENDEN = ['[id="bib"]', '[id="einrichtung"]', '[id="link"]'];
// 9. Auswahlkarten und 10. Listenzeilen
const KARTEN = ['.ein-karte', '.ein-stufe', '.hp-karte', '.sa-wahl', '.ziel', '.f-film', '.s-kachel'];
const ZEILEN = ['[id="tools"] > button', '.am-modell', '.vl-zeile', '[id="chat-befehle"] button', '.p-modell', '.link-pc', '.bib-tabs button', '.cli-kopf'];
const LINKS = ['.k-link', '.kette-mehr'];
// gleicher Abstand zwischen Knoepfen
const REIHEN = [
  '.m-seite', '.am-anzahl', '[id="vl-filter"]', '.am-tools', '.ag-wahl', '.s-aktionen', '.f-leiste', '.k-aktion', '.s-nacht-fuss',
  '.bib-leiste', '.sa-wahlen', '.status-zeile', '.lm-start', '.datei-zeile', '.n-notizen', '.n-fuss', '.tools-fuss', '.chat-kopf',
  '.app-karte-reihe', '.ein-fuss', '.am-fuss', '.f-szene-kopf',
];

const ALLE = is([...TEXT, ...SYMBOL, '.ag-wahl button.ja']);
const FEDER = 'cubic-bezier(.34, 1.56, .64, 1)';
const svg = (d, farbe) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='${d}' fill='none' stroke='%23${farbe}' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;

const block = `
/* ========== Bedienelemente ==========
   Jede ART hat EIN Design (Erzeugt von build/bedien-block.js – Listen dort aendern, dann: node build/bedien-block.js renderer/style.css):
   1 Klick-Knopf  2 Symbol-Knopf  3 Umschalter  4 Auswahl-Chip  5 Ausklapp-Feld/-Menue  6 Aufklapp-Zeile
   7 Schalter  8 Haekchen  9 Schieberegler  10 Auswahlkarte  11 Listenzeile  12 Text-Link
   Neue Elemente: m-knopf (Text-Knopf), f-mini (Symbol), s-los (Hauptaktion), .sicher (Gefahr), s-formate (Umschalter),
   label.schalter (Schalter), input[type=checkbox] (Haekchen), input[type=range] (Regler) – dann passen sie automatisch. */
:root { --k-hoehe: 30px; --k-rund: 8px; --k-abstand: 8px; --k-rand-hover: #3a3836; --k-rand-an: #5a5753; --k-feder: ${FEDER}; }

/* ----- 1 Klick-Knopf: 30 px, 8 px rund, gibt beim Druecken kurz nach ----- */
${ALLE} {
  box-sizing: border-box; height: var(--k-hoehe); min-height: var(--k-hoehe); padding: 0 14px;
  border: 1px solid var(--linie); border-radius: var(--k-rund); background: transparent;
  color: var(--leise); font: 400 12px/1 var(--sans); white-space: nowrap; cursor: pointer;
  transition: color .12s, background-color .12s, border-color .12s, transform .12s var(--k-feder);
}
${ALLE}:hover:not(:disabled) { color: var(--text); background: var(--bg3); border-color: var(--k-rand-hover); }
${ALLE}:active:not(:disabled) { transform: scale(.96); transition-duration: .05s; }
${ALLE}.an { color: var(--weiss); background: var(--bg3); border-color: var(--k-rand-an); }
${ALLE}:disabled { opacity: .4; cursor: default; }
/* Hauptaktion: die eine wichtigste Taste einer Ansicht */
${ALLE}${is(HAUPT)} { color: var(--bg); background: var(--weiss); border-color: var(--weiss); font-weight: 600; }
${ALLE}${is(HAUPT)}:hover:not(:disabled) { color: var(--bg); background: #d9d6d1; border-color: #d9d6d1; }
/* Gefahr: Entfernen, Stoppen, Trennen */
${ALLE}.sicher, ${ALLE}.app-weg:hover:not(:disabled) { color: var(--rot); border-color: color-mix(in srgb, var(--rot) 45%, var(--linie)); }
${ALLE}.sicher:hover:not(:disabled) { background: color-mix(in srgb, var(--rot) 12%, transparent); }
/* Signale, die bleiben sollen */
${ALLE}.app-update { color: var(--gelb); }
${ALLE}[data-zustand="frage"] { color: var(--gelb); border-color: color-mix(in srgb, var(--gelb) 50%, var(--linie)); }

/* ----- 2 Symbol-Knopf: quadratisch 30 × 30 ----- */
${ALLE}${is(SYMBOL)} { width: var(--k-hoehe); min-width: var(--k-hoehe); padding: 0; flex: none; font-size: 14px; }

/* ----- 3 Umschalter: Kasten mit Optionen, ein heller Zeiger gleitet mit Federung zur gewaehlten ----- */
${is(SEG)} {
  position: relative; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 2px; box-sizing: border-box;
  min-height: var(--k-hoehe); width: max-content; max-width: 100%; background: var(--bg); border: 1px solid var(--linie); border-radius: var(--k-rund);
}
${is(SEG)}::before {
  content: ''; position: absolute; left: 0; top: 0; width: var(--zb, 0); height: var(--zh, 0); transform: translate(var(--zx, 0), var(--zy, 0));
  box-sizing: border-box; background: var(--bg3); border: 1px solid var(--k-rand-an); border-radius: 6px; opacity: 0; pointer-events: none;
  transition: transform .32s var(--k-feder), width .32s var(--k-feder), height .2s ease, opacity .15s;
}
${is(SEG)}.seg-bereit::before { opacity: 1; }
${is(SEG)}.seg-ohne::before { transition: none; }
${is(SEG)} > button {
  position: relative; z-index: 1; box-sizing: border-box; height: calc(var(--k-hoehe) - 6px); padding: 0 12px; border: 0; border-radius: 6px;
  background: transparent; color: var(--leise); font: 400 12px/1 var(--sans); white-space: nowrap; cursor: pointer;
  transition: color .2s, transform .12s var(--k-feder);
}
${is(SEG)} > button:hover:not(:disabled) { color: var(--text); }
${is(SEG)} > button:active:not(:disabled) { transform: scale(.95); }
${is(SEG)} > button.an { color: var(--weiss); }
${is(SEG)}:not(.seg-bereit) > button.an { background: var(--bg3); }
${is(SEG)} > button:disabled { opacity: .4; cursor: default; }
[id="p-tabs"] { margin: 8px 12px 4px; }

/* ----- 4 Auswahl-Chip: runde Pille, gewaehlt = hell gefuellt ----- */
${is(CHIPS)} {
  box-sizing: border-box; height: 26px; padding: 0 11px; border: 1px solid var(--linie); border-radius: 999px; background: transparent;
  color: var(--leise); font: 400 12px/1 var(--sans); white-space: nowrap; cursor: pointer;
  transition: color .15s, background-color .2s, border-color .2s, transform .12s var(--k-feder);
}
${is(CHIPS)}:hover { color: var(--text); border-color: var(--k-rand-hover); }
${is(CHIPS)}:active { transform: scale(.94); }
${is(CHIPS)}.an { color: var(--bg); background: var(--text); border-color: var(--text); font-weight: 600; }
${is(CHIPS)}.an i { color: color-mix(in srgb, var(--bg) 60%, transparent); }

/* ----- 5 Ausklapp-Feld: Drop-down mit eigener Liste, Pfeil dreht sich, Liste gleitet auf ----- */
${is(SELECTS)}, ${is(SELECTS)}::picker(select) { appearance: base-select; }
${is(SELECTS)} {
  display: inline-flex; align-items: center; gap: 8px; box-sizing: border-box; height: var(--k-hoehe); padding: 0 10px 0 12px; border: 1px solid var(--linie); border-radius: var(--k-rund);
  background: var(--bg); color: var(--text); font: 400 12.5px var(--sans); cursor: pointer; transition: border-color .15s, background-color .15s;
}
${is(SELECTS)}:hover { border-color: var(--k-rand-hover); background: var(--bg3); }
${is(SELECTS)}:open { border-color: var(--k-rand-an); }
${is(SELECTS)}::picker-icon { content: ''; flex: none; margin-left: auto; width: 10px; height: 10px; background: ${svg('M3 4.5l3 3 3-3', '8f8b86')} center / 10px no-repeat; transition: rotate .25s var(--k-feder); }
${is(SELECTS)}:open::picker-icon { rotate: 180deg; }
${is(SELECTS)}::picker(select) {
  margin-top: 4px; padding: 4px; border: 1px solid var(--linie); border-radius: 10px; background: var(--bg2); color: var(--text);
  box-shadow: 0 14px 40px #000c; opacity: 0; transform: translateY(-6px) scale(.98); transform-origin: top center;
  transition: opacity .16s, transform .2s var(--k-feder), overlay .2s allow-discrete, display .2s allow-discrete;
}
${is(SELECTS)}:open::picker(select) { opacity: 1; transform: none; }
@starting-style { ${is(SELECTS)}:open::picker(select) { opacity: 0; transform: translateY(-6px) scale(.98); } }
${is(SELECTS)} option { padding: 7px 10px; border-radius: 6px; font-size: 12.5px; color: var(--leise); background: transparent; transition: background-color .1s, color .1s; }
${is(SELECTS)} option:hover, ${is(SELECTS)} option:focus-visible { background: var(--bg3); color: var(--text); outline: none; }
${is(SELECTS)} option:checked { color: var(--weiss); font-weight: 600; }
${is(SELECTS)} option::checkmark { order: 1; margin-left: auto; color: var(--leise); }
/* Eingabefelder neben Knoepfen: gleiche Hoehe und Rundung */
${is(FELDER)} { box-sizing: border-box; height: var(--k-hoehe); padding: 0 10px; border: 1px solid var(--linie); border-radius: var(--k-rund); background: var(--bg); color: var(--text); font: 12.5px var(--mono); outline: none; transition: border-color .15s; }
${is(FELDER)}:hover { border-color: var(--k-rand-hover); }
${is(FELDER)}:focus { border-color: var(--k-rand-an); }
/* Knoepfe unten in der Leiste klappen Menues auf: Pfeil dreht sich mit */
.chip { border-radius: var(--k-rund); transition: background-color .12s, border-color .12s, transform .12s var(--k-feder); }
.chip:active { transform: scale(.97); }
.chip .pfeil { display: inline-block; transition: transform .25s var(--k-feder); }
.chip.offen .pfeil { transform: rotate(180deg); }
/* Menues und Fenster gleiten auf */
${is(MENUES)} { animation: bedien-auf .2s var(--k-feder) backwards; transform-origin: bottom right; }
[id="agent-menue"] { transform-origin: top left; }
${is(FENSTER)} { animation: bedien-fenster .22s var(--k-feder) backwards; }
${is(BLENDEN)} { animation: bedien-blende .18s ease-out backwards; }
@keyframes bedien-auf { from { opacity: 0; transform: translateY(8px) scale(.97); } }
@keyframes bedien-fenster { from { opacity: 0; transform: scale(.97); } }
@keyframes bedien-blende { from { opacity: 0; } }

/* ----- 6 Aufklapp-Zeile: Pfeil dreht sich, Inhalt gleitet herein ----- */
.cli-karte.auf .cli-pfeil { animation: bedien-dreh .25s var(--k-feder); }
@keyframes bedien-dreh { from { transform: rotate(0); } }
.cli-inhalt, details[open] > :not(summary), [id="tools"] > button.unter:not(.zu) { animation: bedien-klapp .22s ease-out backwards; }
@keyframes bedien-klapp { from { opacity: 0; transform: translateY(-4px); } }

/* ----- 7 Schalter: Knopf springt mit Federung, wird beim Druecken breiter ----- */
.schalter { width: 36px; height: 20px; }
.schalter span { border-radius: 999px; background: var(--bg3); border: 1px solid var(--linie); transition: background-color .2s, border-color .2s; }
.schalter span::after { top: 2px; left: 2px; width: 14px; height: 14px; background: var(--leise); box-shadow: 0 1px 2px #0006; transition: transform .3s var(--k-feder), width .15s ease, background-color .2s; }
.schalter:hover span { border-color: var(--k-rand-hover); }
.schalter input:checked + span { background: var(--text); border-color: var(--text); }
.schalter input:checked + span::after { transform: translateX(16px); background: var(--bg); }
.schalter input:active + span::after { width: 18px; }
.schalter input:checked:active + span::after { transform: translateX(12px); }
.schalter input:focus-visible + span { outline: 2px solid #ffffff55; outline-offset: 2px; }
.schalter input:disabled + span { opacity: .4; }
.schalter.klein { width: 30px; height: 18px; }
.schalter.klein span::after { width: 12px; height: 12px; }
.schalter.klein input:checked + span::after { transform: translateX(12px); }
.schalter.klein input:active + span::after { width: 15px; }
.schalter.klein input:checked:active + span::after { transform: translateX(9px); }

/* ----- 8 Haekchen: eckiges Kaestchen, der Haken ploppt herein ----- */
input[type=checkbox]:not(.schalter > input) {
  -webkit-appearance: none; appearance: none; flex: none; width: 16px; height: 16px; box-sizing: border-box; vertical-align: middle;
  border: 1px solid #4a4845; border-radius: 4px; background: var(--bg) ${svg('M2.5 6.2l2.4 2.4 4.6-5', '0e0e0e')} center / 0 0 no-repeat; cursor: pointer;
  transition: background-color .15s, border-color .15s, background-size .25s var(--k-feder), transform .12s var(--k-feder);
}
input[type=checkbox]:not(.schalter > input):hover:not(:disabled) { border-color: var(--leise); }
input[type=checkbox]:not(.schalter > input):active:not(:disabled) { transform: scale(.88); }
input[type=checkbox]:not(.schalter > input):checked { background-color: var(--text); border-color: var(--text); background-size: 12px 12px; }
input[type=checkbox]:not(.schalter > input):disabled { opacity: .4; cursor: default; }

/* ----- 9 Schieberegler: duenne Spur, hell gefuellt bis zum Knopf; Knopf waechst beim Drueberfahren und Ziehen ----- */
@property --wert { syntax: '<percentage>'; inherits: false; initial-value: 0%; }
input[type=range] {
  -webkit-appearance: none; appearance: none; height: 4px; margin: 0; border-radius: 999px; outline: none; cursor: pointer; accent-color: auto;
  background: linear-gradient(to right, var(--akzent) var(--wert), var(--bg3) var(--wert)); transition: --wert .15s ease-out;
}
input[type=range]:active { transition: none; }
input[type=range]::-webkit-slider-thumb {
  -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #fff; cursor: grab;
  box-shadow: 0 1px 3px #0009, 0 0 0 0 #ffffff00; transition: transform .2s var(--k-feder), box-shadow .2s;
}
input[type=range]:hover::-webkit-slider-thumb { transform: scale(1.15); box-shadow: 0 1px 3px #0009, 0 0 0 6px #ffffff14; }
input[type=range]:active::-webkit-slider-thumb { transform: scale(1.3); cursor: grabbing; box-shadow: 0 1px 4px #000a, 0 0 0 8px #ffffff1f; }
input[type=range]:focus-visible::-webkit-slider-thumb { box-shadow: 0 1px 3px #0009, 0 0 0 3px #ffffff55; }
input[type=range]:disabled { opacity: .4; cursor: default; }
/* Stufenregler (.stufen-regler um den Regler): Punkte auf der Spur, Knopf "ploppt" beim Einrasten (.pop), Bernstein-Variante (.amb) */
@keyframes k-plopp { 0% { transform: scale(1); } 40% { transform: scale(1.45); } 100% { transform: scale(1); } }
.stufen-regler { position: relative; height: 18px; display: flex; align-items: center; }
.stufen-regler input[type=range] { width: 100%; height: 4px; }
.stufen-regler input[type=range]::-webkit-slider-thumb { width: 18px; height: 18px; }
.stufen-regler input[type=range].pop::-webkit-slider-thumb { animation: k-plopp .38s var(--k-feder); }
.stufen-regler i { position: absolute; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: #4a4845; pointer-events: none; transition: background-color .2s, opacity .15s; }
.stufen-regler i.an { background: #0e0e0e66; }
.stufen-regler i.hier { opacity: 0; }
.stufen-regler.amb input[type=range] { background: linear-gradient(to right, #f5b83d var(--wert), var(--bg3) var(--wert)); }
.stufen-regler.amb i.an { background: #f8d58c; }

/* ----- 10 Auswahlkarte: hebt sich beim Drueberfahren leicht an, gewaehlt = heller Rand ----- */
${is(KARTEN)} { border-radius: 10px; transition: border-color .18s, background-color .18s, transform .2s var(--k-feder), box-shadow .2s; }
${is(KARTEN)}:hover:not(:disabled) { border-color: #4a4845; transform: translateY(-2px); box-shadow: 0 8px 22px #0007; }
${is(KARTEN)}:active:not(:disabled) { transform: translateY(0) scale(.985); transition-duration: .06s; }
${is(KARTEN)}.an { border-color: var(--text); background: var(--bg3); }

/* ----- 11 Listenzeile: Hintergrund blendet weich ein ----- */
${is(ZEILEN)} { transition: background-color .12s, border-color .12s, color .12s; }
${is(ZEILEN)}:active:not(:disabled) { background: #2a2927; }

/* ----- 12 Text-Link: Unterstrich blendet ein ----- */
${is(LINKS)} { color: var(--leise); text-decoration: underline; text-decoration-color: transparent; text-underline-offset: 3px; transition: color .15s, text-decoration-color .15s; }
${is(LINKS)}:hover { color: var(--text); text-decoration-color: currentColor; }

/* Tastatur: sichtbarer Ring um das gewaehlte Element */
:is(button, select, summary):focus-visible { outline: 2px solid #ffffff55; outline-offset: 2px; }

/* gleicher Abstand zwischen Knoepfen */
${is(REIHEN)} { gap: var(--k-abstand); }

@media (prefers-reduced-motion: reduce) {
  ${is([...MENUES, ...FENSTER, ...BLENDEN, ...KARTEN, '.cli-inhalt', '.cli-pfeil', 'details[open] > *', '[id="tools"] > button'])} { animation: none !important; transform: none !important; }
  ${is(SEG)}::before, .schalter span::after, input[type=range], input[type=range]::-webkit-slider-thumb { transition: none !important; }
}
`;
fs.writeFileSync(datei, css + block);
console.log('Block geschrieben');
