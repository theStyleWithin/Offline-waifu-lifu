// Draws the emoji the game's rules and screens use, from Noto Color Emoji, into assets/.
// usage: node tools/make-emoji.js   (needs Playwright and the font installed)
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..', '..');
const found = new Set();
for (const dir of ['src', 'ui']) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (!name.endsWith('.js')) continue;
    const text = fs.readFileSync(path.join(root, dir, name), 'utf8');
    for (const [, c, style] of text.matchAll(/(\p{Extended_Pictographic})(\uFE0F?)/gu)) {
      if (style || /\p{Emoji_Presentation}/u.test(c)) found.add(c);
    }
  }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const c of found) {
    const data = await page.evaluate((ch) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const g = canvas.getContext('2d');
      g.font = '52px "Noto Color Emoji"';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`${ch}\uFE0F`, 32, 35);
      return canvas.toDataURL().split(',')[1];
    }, c);
    fs.writeFileSync(path.join(__dirname, '..', 'assets', `emoji-${c.codePointAt(0).toString(16)}.png`), Buffer.from(data, 'base64'));
  }
  console.log(found.size, 'emoji drawn');
  await browser.close();
})();
