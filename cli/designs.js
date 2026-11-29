'use strict';
// Designs fuer Glowline Code (gl) und die Theme-Listen der anderen CLIs (⚙ Settings → CLIs).
// gl: ui = Oberflaeche, syn = Syntax-Farben, diff = Hintergruende im Diff; licht = fuer helle Terminals.

const GL = {
  glowline: {
    name: 'Glowline', info: 'warm grey with soft colours (default)',
    ui: { hell: [235, 232, 227], text: [214, 211, 206], leise: [150, 147, 142], dunkel: [96, 94, 90], rot: [240, 113, 103], gruen: [126, 204, 145], gelb: [230, 190, 105], code: [173, 204, 240], nutzerBg: [42, 42, 46] },
    syn: { kw: [198, 160, 246], lit: [232, 171, 115], num: [232, 171, 115], str: [158, 203, 128], kom: [118, 116, 110], fn: [128, 176, 255], typ: [230, 200, 128], tag: [238, 124, 124], attr: [232, 171, 115], key: [132, 196, 236], var: [238, 124, 124] },
    diff: { plus: [22, 52, 32], plusStark: [40, 96, 56], minus: [62, 24, 28], minusStark: [118, 40, 46] },
  },
  midnight: {
    name: 'Midnight', info: 'cool blue-grey, calm',
    ui: { hell: [226, 232, 244], text: [200, 208, 222], leise: [130, 142, 165], dunkel: [82, 92, 112], rot: [240, 120, 130], gruen: [120, 210, 180], gelb: [235, 200, 120], code: [140, 200, 255], nutzerBg: [32, 38, 52] },
    syn: { kw: [140, 160, 255], lit: [255, 170, 120], num: [255, 170, 120], str: [130, 215, 170], kom: [100, 112, 135], fn: [100, 200, 255], typ: [240, 210, 130], tag: [255, 125, 145], attr: [255, 170, 120], key: [150, 200, 240], var: [255, 125, 145] },
    diff: { plus: [18, 48, 46], plusStark: [30, 92, 84], minus: [60, 26, 38], minusStark: [112, 42, 62] },
  },
  dracula: {
    name: 'Dracula', info: 'purple, pink and green',
    ui: { hell: [248, 248, 242], text: [230, 230, 224], leise: [160, 165, 190], dunkel: [98, 114, 164], rot: [255, 85, 85], gruen: [80, 250, 123], gelb: [241, 250, 140], code: [139, 233, 253], nutzerBg: [52, 55, 70] },
    syn: { kw: [255, 121, 198], lit: [189, 147, 249], num: [189, 147, 249], str: [241, 250, 140], kom: [98, 114, 164], fn: [80, 250, 123], typ: [139, 233, 253], tag: [255, 121, 198], attr: [80, 250, 123], key: [139, 233, 253], var: [255, 184, 108] },
    diff: { plus: [24, 56, 36], plusStark: [36, 104, 60], minus: [70, 26, 40], minusStark: [130, 40, 66] },
  },
  nord: {
    name: 'Nord', info: 'arctic blue, low contrast',
    ui: { hell: [236, 239, 244], text: [216, 222, 233], leise: [150, 160, 180], dunkel: [97, 110, 136], rot: [191, 97, 106], gruen: [163, 190, 140], gelb: [235, 203, 139], code: [136, 192, 208], nutzerBg: [59, 66, 82] },
    syn: { kw: [129, 161, 193], lit: [180, 142, 173], num: [180, 142, 173], str: [163, 190, 140], kom: [110, 122, 146], fn: [136, 192, 208], typ: [143, 188, 187], tag: [191, 97, 106], attr: [208, 135, 112], key: [136, 192, 208], var: [208, 135, 112] },
    diff: { plus: [38, 58, 46], plusStark: [62, 94, 70], minus: [66, 40, 48], minusStark: [110, 58, 68] },
  },
  gruvbox: {
    name: 'Gruvbox', info: 'retro, warm and earthy',
    ui: { hell: [251, 241, 199], text: [235, 219, 178], leise: [168, 153, 132], dunkel: [124, 111, 100], rot: [251, 73, 52], gruen: [184, 187, 38], gelb: [250, 189, 47], code: [131, 165, 152], nutzerBg: [60, 56, 54] },
    syn: { kw: [251, 73, 52], lit: [211, 134, 155], num: [211, 134, 155], str: [184, 187, 38], kom: [146, 131, 116], fn: [250, 189, 47], typ: [250, 189, 47], tag: [251, 73, 52], attr: [254, 128, 25], key: [131, 165, 152], var: [254, 128, 25] },
    diff: { plus: [44, 52, 22], plusStark: [80, 90, 30], minus: [70, 30, 24], minusStark: [124, 44, 32] },
  },
  farbenblind: {
    name: 'Colour-blind friendly', info: 'blue and orange instead of green and red',
    ui: { hell: [235, 232, 227], text: [214, 211, 206], leise: [150, 147, 142], dunkel: [96, 94, 90], rot: [240, 150, 60], gruen: [100, 170, 255], gelb: [235, 200, 110], code: [173, 204, 240], nutzerBg: [42, 42, 46] },
    syn: { kw: [190, 160, 250], lit: [240, 170, 90], num: [240, 170, 90], str: [120, 190, 250], kom: [118, 116, 110], fn: [150, 200, 255], typ: [235, 205, 130], tag: [240, 150, 60], attr: [240, 170, 90], key: [150, 210, 240], var: [240, 150, 60] },
    diff: { plus: [20, 40, 72], plusStark: [36, 72, 130], minus: [70, 44, 12], minusStark: [130, 80, 22] },
  },
  hell: {
    name: 'Light', info: 'for terminals with a light background', licht: true,
    ui: { hell: [16, 16, 20], text: [44, 44, 50], leise: [104, 104, 112], dunkel: [150, 150, 156], rot: [200, 40, 40], gruen: [30, 130, 60], gelb: [160, 110, 0], code: [30, 90, 170], nutzerBg: [230, 230, 235] },
    syn: { kw: [130, 60, 200], lit: [180, 90, 20], num: [180, 90, 20], str: [40, 128, 40], kom: [140, 140, 140], fn: [30, 90, 200], typ: [150, 110, 0], tag: [200, 40, 40], attr: [180, 90, 20], key: [20, 110, 160], var: [200, 40, 40] },
    diff: { plus: [214, 240, 220], plusStark: [168, 224, 180], minus: [250, 220, 222], minusStark: [240, 170, 176] },
  },
  schlicht: {
    name: 'Plain', info: 'no syntax colours, just the diff',
    ui: { hell: [235, 235, 235], text: [212, 212, 212], leise: [150, 150, 150], dunkel: [96, 96, 96], rot: [235, 110, 110], gruen: [130, 200, 140], gelb: [225, 190, 110], code: [212, 212, 212], nutzerBg: [44, 44, 44] },
    syn: { kw: [212, 212, 212], lit: [212, 212, 212], num: [212, 212, 212], str: [212, 212, 212], kom: [130, 130, 130], fn: [212, 212, 212], typ: [212, 212, 212], tag: [212, 212, 212], attr: [212, 212, 212], key: [212, 212, 212], var: [212, 212, 212] },
    diff: { plus: [26, 50, 32], plusStark: [42, 90, 54], minus: [60, 26, 28], minusStark: [110, 42, 46] },
  },
};
const glDesign = (id) => GL[id] || GL.glowline;

// Theme-Listen der anderen CLIs ('' = das, was man im CLI selbst eingestellt hat). Werte = genau die Namen, die das CLI kennt.
const THEMES = {
  claude: [['dark', 'Dark'], ['light', 'Light'], ['dark-daltonized', 'Dark (colour-blind friendly)'], ['light-daltonized', 'Light (colour-blind friendly)'],
    ['dark-ansi', 'Dark (terminal colours only)'], ['light-ansi', 'Light (terminal colours only)'], ['auto', 'Match the terminal']],
  codex: [['catppuccin-mocha', 'Catppuccin Mocha'], ['catppuccin-latte', 'Catppuccin Latte (light)'], ['dracula', 'Dracula'], ['github', 'GitHub (light)'],
    ['gruvbox-dark', 'Gruvbox Dark'], ['gruvbox-light', 'Gruvbox Light'], ['monokai-extended', 'Monokai'], ['nord', 'Nord'], ['one-half-dark', 'One Half Dark'],
    ['one-half-light', 'One Half Light'], ['solarized-dark', 'Solarized Dark'], ['solarized-light', 'Solarized Light'], ['two-dark', 'Two Dark'], ['zenburn', 'Zenburn'], ['ansi', 'Terminal colours only']],
  opencode: [['opencode', 'OpenCode'], ['aura', 'Aura'], ['ayu', 'Ayu'], ['catppuccin', 'Catppuccin'], ['catppuccin-macchiato', 'Catppuccin Macchiato'], ['cobalt2', 'Cobalt2'],
    ['dracula', 'Dracula'], ['everforest', 'Everforest'], ['flexoki', 'Flexoki'], ['github', 'GitHub'], ['gruvbox', 'Gruvbox'], ['kanagawa', 'Kanagawa'], ['material', 'Material'],
    ['matrix', 'Matrix'], ['monokai', 'Monokai'], ['nightowl', 'Night Owl'], ['nord', 'Nord'], ['one-dark', 'One Dark'], ['palenight', 'Palenight'], ['rosepine', 'Rosé Pine'],
    ['solarized', 'Solarized'], ['synthwave84', 'Synthwave 84'], ['tokyonight', 'Tokyo Night'], ['vesper', 'Vesper'], ['zenburn', 'Zenburn']],
  qwen: [['Qwen Dark', 'Qwen Dark'], ['Qwen Light', 'Qwen Light'], ['Default', 'Default'], ['Default Light', 'Default Light'], ['Dracula', 'Dracula'], ['GitHub', 'GitHub'],
    ['GitHub Light', 'GitHub Light'], ['Ayu', 'Ayu'], ['Ayu Light', 'Ayu Light'], ['Atom One', 'Atom One'], ['Shades Of Purple', 'Shades of Purple'], ['Xcode', 'Xcode (light)'],
    ['Google Code', 'Google Code (light)'], ['ANSI', 'Terminal colours only'], ['ANSI Light', 'Terminal colours only (light)'], ['NoColor', 'No colours']],
};
const passt = (tool, id) => !id || (THEMES[tool] || []).some((t) => t[0] === id);

// Claude Code fuer lokale Modelle: nur die Kern-Werkzeuge (Werkzeug-Beschreibungen sind der groesste Brocken im Kontext)
const CLAUDE_LOKAL_TOOLS = 'Bash,Read,Edit,Write,Glob,Grep';

// Start-Modus je CLI: womit Glowline das CLI startet ('' = wie das CLI selbst eingestellt ist)
const MODI = [
  ['', 'Normal', 'As the CLI itself is set up – usually it asks before changing files or running commands'],
  ['edits', 'Accept edits', 'Changes files without asking, still asks before running commands'],
  ['auto', 'No questions', 'Does everything without asking – also commands. Only use it in folders where nothing can break'],
  ['plan', 'Plan only', 'Only reads and plans, changes nothing'],
];
const MODUS_FUER = { glowline: ['', 'auto', 'plan'], claude: ['', 'edits', 'auto', 'plan'], codex: ['', 'edits', 'auto', 'plan'],
  opencode: ['', 'edits', 'auto', 'plan'], qwen: ['', 'edits', 'auto', 'plan'], antigravity: ['', 'edits', 'auto', 'plan'] };
const modusPasst = (tool, m) => !m || (MODUS_FUER[tool] || []).includes(m);
// Start-Argumente (feste Werte, nichts vom Nutzer); OpenCode bekommt Bearbeiten/Plan ueber seine Konfiguration
const MODUS_ARGS = {
  glowline: { auto: ['--modus', 'auto'], plan: ['--modus', 'plan'] },
  claude: { edits: ['--permission-mode', 'acceptEdits'], auto: ['--dangerously-skip-permissions'], plan: ['--permission-mode', 'plan'] },
  codex: { edits: ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'], auto: ['--dangerously-bypass-approvals-and-sandbox'], plan: ['--sandbox', 'read-only'] },
  opencode: { auto: ['--auto'] },
  qwen: { edits: ['--approval-mode', 'auto-edit'], auto: ['--approval-mode', 'yolo'], plan: ['--approval-mode', 'plan'] },
  antigravity: { edits: ['--mode', 'accept-edits'], auto: ['--dangerously-skip-permissions'], plan: ['--mode', 'plan'] },
};
const modusArgs = (tool, m) => (modusPasst(tool, m) && MODUS_ARGS[tool] && MODUS_ARGS[tool][m]) || [];

module.exports = { GL, glDesign, THEMES, passt, CLAUDE_LOKAL_TOOLS, MODI, MODUS_FUER, modusPasst, modusArgs };
