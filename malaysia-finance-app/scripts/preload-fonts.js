// Run after `expo export --platform web`: adds <link rel="preload"> for the Outfit font files so the browser starts
// fetching them with the page and makes Outfit Bold available to the loading screen.
// Usage: node scripts/preload-fonts.js
const fs = require('fs');
const path = require('path');

const dist = path.resolve(__dirname, '../dist');
const base = (process.env.EXPO_BASE_URL || '').replace(/\/$/, '');

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const fonts = [...walk(path.join(dist, 'assets'))].filter((f) => /Outfit_(400Regular|500Medium|600SemiBold|700Bold)\.[0-9a-f]+\.ttf$/.test(f));
const bold = fonts.find((f) => path.basename(f).startsWith('Outfit_700Bold.'));
if (!bold) {
  console.error('preload-fonts: Outfit Bold was not found in dist/assets');
  process.exit(1);
}
const fontUrl = (f) => `${base}/${path.relative(dist, f).split(path.sep).join('/')}`;
const links = fonts
  .map((f) => `<link rel="preload" href="${fontUrl(f)}" as="font" type="font/ttf" crossorigin />`)
  .join('');
const face = `<style id="duit-splash-font">@font-face{font-family:'Outfit Splash';src:url("${fontUrl(bold)}") format('truetype');font-weight:700;font-display:swap}</style>`;
const file = path.join(dist, 'index.html');
const html = fs.readFileSync(file, 'utf8');
if (html.includes('id="duit-splash-font"')) process.exit(0);
fs.writeFileSync(file, html.replace('</head>', `${links}${face}</head>`));
console.log(`preload-fonts: added ${fonts.length} preload links`);
