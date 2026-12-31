// Draws the town's pictures with the desktop game's own shapes, so the native town
// looks the same. Run from native/: node tools/make-sprites.js  (needs Playwright
// and the Noto Color Emoji font, which is under the SIL Open Font License).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const Town = require('../../src/town');
const Farm = require('../../src/farm');

const source = fs.readFileSync(path.join(__dirname, '../../ui/town.js'), 'utf8');
const shapes = source.slice(source.indexOf("const SVG ="), source.indexOf('function drawTile'));
const furniture = source.slice(source.indexOf('const PIECE_ART'), source.indexOf('// A character shown small'));
const out = path.join(__dirname, '../assets');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent('<style>body{margin:0;background:transparent;font-family:system-ui,"Noto Color Emoji",sans-serif}svg text{text-anchor:middle;font-size:18px}' +
    '.shade{filter:brightness(.75)}.lit{filter:brightness(1.3)}.size-1{font-size:17px}.size-2{font-size:22px}.size-3{font-size:27px}</style><div id="box"></div>');
  await page.addScriptTag({ content: shapes });
  await page.addScriptTag({ content: `${furniture}\nwindow.PIECES = PIECE_ART;` });
  const pieces = await page.evaluate(() => Object.keys(PIECES));
  for (const id of pieces) {
    await page.evaluate((id) => {
      const root = svg('svg', { width: 64, height: 64, viewBox: '0 0 64 64', style: 'display:block' }, ...pieceShapes(id));
      document.querySelector('#box').replaceChildren(root);
    }, id);
    await page.locator('#box svg').screenshot({ path: path.join(out, `piece-${id}.png`), omitBackground: true });
  }
  const shot = async (name, width, height, draw, args) => {
    await page.evaluate(([width, height, draw, args]) => {
      const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, style: 'display:block' });
      new Function('root', 'args', draw)(root, args);
      document.querySelector('#box').replaceChildren(root);
    }, [width, height, draw, args]);
    await page.locator('#box svg').screenshot({ path: path.join(out, `town-${name}.png`), omitBackground: true });
  };
  // Each tile picture is 96 x 96, with the top corner of its plot at 48, 56.
  const diamond = `root.append(svg('polygon', { points: '48,56 80,72 48,88 16,72', fill: args[0], stroke: args[1], 'stroke-width': args[2] }));`;
  await shot('grass', 96, 96, diamond, ['#9bb03c', '#8a9d33', 1]);
  await shot('road', 96, 96, diamond, ['#b98762', '#a5754f', 1]);
  await shot('chosen', 96, 96, diamond, ['#e6dd7a', '#ffffff', 2]);
  await shot('soil', 96, 96, diamond, ['#8a6240', '#8a6240', 1]);
  const text = (y, size) => `root.append(svg('text', { x: 48, y: ${y}, style: 'font-size:${size}px' }, args));`;
  await shot('sprout', 96, 96, text(78, 17), '🌱');
  const small = `root.append(svg('text', { x: 12, y: 18, style: 'font-size:18px' }, args));`;
  for (const [id, crop] of Object.entries(Farm.CROPS)) {
    await shot(`crop-${id}`, 96, 96, text(78, 22), crop.icon);
    await shot(`icon-${id}`, 24, 24, small, crop.icon);
  }
  await shot('icon-look', 24, 24, small, '👆');
  await shot('icon-eraser', 24, 24, small, '🧽');
  for (const [type, info] of Object.entries(Town.TYPES)) {
    if (info.icon) await shot(`icon-${type}`, 24, 24, `root.append(svg('text', { x: 12, y: 18, style: 'font-size:18px' }, args));`, info.icon);
    if (info.home) {
      await shot(`${type}-1`, 96, 96, `root.append(homeShape(args, 48, 56));`, type);
    } else if (type !== 'road' && type !== 'field') {
      for (let level = 1; level <= 3; level++) {
        await shot(`${type}-${level}`, 96, 96, `
          const [info, level] = args;
          const x = 48, y = 56;
          const points = (list) => list.map(([dx, dy]) => (x + dx) + ',' + (y + dy)).join(' ');
          if (info.color) {
            const height = 12 + level * 7;
            root.append(
              svg('polygon', { points: points([[-20, 16], [0, 26], [0, 26 - height], [-20, 16 - height]]), fill: info.color }),
              svg('polygon', { points: points([[0, 26], [20, 16], [20, 16 - height], [0, 26 - height]]), fill: info.color, class: 'shade' }),
              svg('polygon', { points: points([[0, 6 - height], [20, 16 - height], [0, 26 - height], [-20, 16 - height]]), fill: info.color, class: 'lit' }),
              svg('text', { x, y: y + 16 - height }, info.icon));
          } else root.append(svg('text', { x, y: y + 18, class: 'size-' + level }, info.icon));`, [info, level]);
      }
    }
  }
  await browser.close();
  console.log(fs.readdirSync(out).filter((f) => f.startsWith('town-')).length, 'pictures');
})();
