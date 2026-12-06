// Flickt das WebGL-Addon von xterm.js (MIT, https://github.com/xtermjs/xterm.js) und legt es nach renderer/vendor.
// Fehler im Original: eine Zelle bekommt einen Hintergrund-Block, sobald im bg-Wert irgendein Bit gesetzt ist –
// auch nur "dim" oder "kursiv". Der Block hat die Hintergrundfarbe mit voller Deckkraft, bei durchsichtigem
// Fenster also schwarz (z. B. Claude Codes grauer Platzhalter "Try …" in der Eingabe). Hier zaehlen nur noch
// Farbmodus + Farbe (bg & 0x3FFFFFF), so wie es gemeint ist.
const fs = require('fs');
const path = require('path');

const quelle = path.join(__dirname, '..', 'node_modules', '@xterm', 'addon-webgl', 'lib', 'addon-webgl.js');
const ziel = path.join(__dirname, '..', 'renderer', 'vendor', 'addon-webgl.js');
const alt = '(0!==a||h&&0!==l)';
const neu = '(0!==(67108863&a)||h&&0!==l)';

let s = fs.readFileSync(quelle, 'utf8');
const n = s.split(alt).length - 1;
if (n !== 2 && !s.includes(neu)) {
  console.error(`xterm-flicken: Stelle ${n}x statt 2x gefunden – neue addon-webgl-Version? Bitte Flicken pruefen.`);
  process.exit(1);
}
s = s.split(alt).join(neu);
fs.mkdirSync(path.dirname(ziel), { recursive: true });
fs.writeFileSync(ziel, '/* @xterm/addon-webgl (MIT, xterm.js authors) – patched by Glowline: build/xterm-flicken.js */\n' + s);
console.log('xterm-flicken: ok ->', path.relative(process.cwd(), ziel));
