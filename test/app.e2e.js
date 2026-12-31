// Drives the real app: make a card, keep it, add it to the party, restart, check it is still there.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const root = path.join(__dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-e2e-'));

async function open(errors) {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])],
    env: { ...process.env, OWL_DATA_DIR: data },
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return { app, page };
}

(async () => {
  // Push the pad every way, shoulders too: the focus must stay on the screen.
  const stays = async () => {
    const heading = await page.locator('nav button.active, nav button[aria-current]').allInnerTexts();
    for (const press of ['left', 'up', 'down', 'right']) for (let i = 0; i < 8; i++) await page.evaluate((p) => padDo(p), press);
    for (let i = 0; i < 12; i++) await page.evaluate(() => padDo('left'));
    for (const press of ['previous', 'next']) await page.evaluate((p) => padDo(p), press);
    assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('#view'))), 'the pad left the screen');
    assert.deepStrictEqual(await page.locator('nav button.active, nav button[aria-current]').allInnerTexts(), heading);
  };
  const errors = [];
  const shots = process.env.OWL_SHOTS;
  let { app, page } = await open(errors);
  await page.getByRole('button', { name: 'Settings' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'cog.png') });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Interface size').selectOption('125');
  await page.getByLabel('Spin the prize wheels').uncheck();
  if (shots) await page.screenshot({ path: path.join(shots, 'settings.png') });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  assert.strictEqual(await page.getByLabel('Interface size').inputValue(), '125');
  assert.ok(!(await page.getByLabel('Spin the prize wheels').isChecked()));
  await page.getByLabel('Interface size').selectOption('100');
  await page.getByRole('button', { name: 'Back' }).click();
  // A guest game is thrown away on leaving.
  await page.getByRole('button', { name: 'Play as guest' }).click();
  await page.getByText('Guest (not saved)').waitFor();
  await page.getByRole('button', { name: 'Switch profile' }).click();
  // Another guest saves their game as a profile.
  await page.getByRole('button', { name: 'Play as guest' }).click();
  await page.getByRole('button', { name: 'Save game' }).click();
  await page.getByLabel('Profile name').fill('Tester');
  await page.getByRole('button', { name: 'Save as profile' }).click();
  await page.getByText('Tester is now a profile').waitFor();
  await page.getByRole('button', { name: 'Switch profile' }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'start.png') });
  // Right-click hides a user; Settings brings them back.
  await page.locator('.profile').filter({ hasText: 'Tester' }).click({ button: 'right' });
  if (shots) await page.screenshot({ path: path.join(shots, 'menu.png') });
  await page.getByRole('menuitem', { name: 'Hide' }).click();
  await page.getByText('Tester is hidden').waitFor();
  assert.strictEqual(await page.locator('.profile').count(), 0);
  await page.getByRole('button', { name: 'Settings' }).click();
  // Light mode and a colour change the whole app at once.
  const paint = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  const purple = await paint();
  await page.getByLabel('Background').selectOption('light');
  await page.getByRole('button', { name: 'Green' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.color === 'green');
  assert.notStrictEqual(await paint(), purple);
  if (shots) await page.screenshot({ path: path.join(shots, 'light.png') });
  await page.getByRole('tab', { name: 'Hidden users' }).click();
  await page.getByRole('button', { name: 'Blur the name of Tester' }).click();
  await page.locator('strong.blurred').waitFor();
  assert.strictEqual(await page.getByLabel('Interface size').count(), 0);
  if (shots) await page.screenshot({ path: path.join(shots, 'hidden.png') });
  // The blur is still there after the app is closed and opened again.
  await app.close();
  ({ app, page } = await open(errors));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Hidden users' }).click();
  await page.locator('strong.blurred').waitFor();
  assert.strictEqual(await page.getByRole('button', { name: /Tester/ }).count(), 0);
  if (shots) await page.screenshot({ path: path.join(shots, 'blurred.png') });
  // A hidden user can be opened from here, and stays hidden.
  await page.getByRole('button', { name: 'Open hidden user 1' }).click();
  await page.getByText('You have no cards yet').waitFor();
  await page.getByRole('button', { name: 'Switch profile' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Hidden users' }).click();
  await page.getByRole('button', { name: 'Show the name of hidden user 1' }).click();
  await page.getByRole('button', { name: 'Unhide Tester' }).click();
  await page.getByText('Nobody is hidden').waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.locator('.profile').filter({ hasText: 'Tester' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open' }).click();
  await page.getByText('You have no cards yet').waitFor();
  await page.getByRole('button', { name: 'Make a card' }).click();
  await page.fill('#field-name', 'Mira');
  await page.setInputFiles('#field-picture', process.env.OWL_PICTURE || path.join(__dirname, 'pixel.png'));
  await page.selectOption('#field-rarity', 'Epic');
  await page.getByRole('button', { name: 'Create card' }).click();
  await page.getByText('Saved Mira.').waitFor();
  // A tag added on the card, then a folder that the card is dragged into.
  await page.getByLabel('Add a tag to Mira').fill('cute');
  await page.getByLabel('Add a tag to Mira').press('Enter');
  await page.getByRole('button', { name: 'Remove the tag cute from Mira' }).waitFor();
  await page.getByLabel('New folder name').fill('Favourites');
  await page.getByRole('button', { name: '+ Folder' }).click();
  await page.locator('.card strong', { hasText: 'Mira' }).dragTo(page.getByRole('button', { name: '📁 Favourites (0)' }));
  await page.getByRole('button', { name: '📁 Favourites (1)' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'folders.png'), fullPage: true });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  if (shots) await page.screenshot({ path: path.join(shots, 'maker.png') });
  // Copy the card to a new profile; it stays here too.
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByLabel('New profile name').fill('Friend');
  if (shots) await page.screenshot({ path: path.join(shots, 'send.png') });
  await page.getByRole('button', { name: 'Copy to new profile' }).click();
  await page.getByText('Copied Mira to Friend.').waitFor();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit' }).waitFor();
  // The eye blurs one card without clearing what is typed in the form.
  await page.locator('#field-name').fill('half typed');
  await page.getByRole('button', { name: /^Blur the art of/ }).click();
  await page.locator('.card.blurred').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'blur.png') });
  if (await page.locator('#field-name').inputValue() !== 'half typed') throw new Error('blurring cleared the form');
  await page.getByRole('button', { name: /^Show the art of/ }).click();
  await page.locator('.card.blurred').waitFor({ state: 'detached' });
  await page.locator('#field-name').fill('');
  await page.getByRole('button', { name: 'Swiper' }).click();
  await page.getByText('Mira #1').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'swiper.png') });
  // Skip, look back, come forward again, and keep.
  const swiped = () => page.locator('.swiper strong').textContent();
  const firstMet = await swiped();
  await page.getByRole('button', { name: /Skip/ }).click();
  await page.locator('.swiper strong', { hasNotText: firstMet }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'swiper.png') });
  await page.getByRole('button', { name: 'Previous card' }).click();
  await page.locator('.swiper strong', { hasText: firstMet }).waitFor();
  await page.keyboard.press('ArrowRight');
  await page.locator('.swiper strong', { hasNotText: firstMet }).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.swiper strong', { hasText: firstMet }).waitFor();
  await page.getByRole('button', { name: /Keep/ }).click();
  await page.getByText('Mira #2').waitFor();
  await page.getByRole('button', { name: /Sell/ }).click();
  await page.getByText('Mira #3').waitFor();
  await page.getByRole('button', { name: 'Trader' }).click();
  await page.getByRole('button', { name: 'Buy 1 Cookies', exact: true }).click();
  await page.getByText('you have 1').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'trader.png') });
  await page.getByRole('button', { name: 'Collection' }).click();
  await page.getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Give Cookies' }).click();
  await page.getByText(/XP\./).first().waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'character.png') });
  await page.getByRole('button', { name: 'My Party' }).click();
  await page.getByLabel('Party 1 slot 1').selectOption({ label: 'Mira #1' });
  await page.getByText('Mira #1 · Lv.').waitFor();
  // A second party; drag it above the first, then drag a character to another slot.
  await page.getByRole('button', { name: '+ New party' }).click();
  const parties = page.locator('.party');
  await parties.nth(1).waitFor();
  await parties.nth(1).locator('.handle').dragTo(parties.nth(0).locator('.filters'));
  await page.waitForFunction(() => document.querySelector('.party').ariaLabel === 'Party 2');
  const first = page.locator('.party[aria-label="Party 1"] .card');
  await first.nth(0).locator('img').evaluate((img) => img.decode());
  await first.nth(0).locator('strong').dragTo(first.nth(3));
  await page.waitForFunction(() => document.querySelector('[aria-label="Party 1 slot 4"]').value !== '');
  if (shots) await page.screenshot({ path: path.join(shots, 'parties.png'), fullPage: true });
  // Each mini game opens and takes a move.
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await page.getByRole('button', { name: 'Pick Mira' }).click();
  // A plugged-in controller is read: the shoulder buttons change screen.
  await page.evaluate(() => {
    window.pad = { mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
    navigator.getGamepads = () => [window.pad];
    window.pad.buttons[5].pressed = true;
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  await page.getByRole('heading', { name: 'Battle' }).waitFor();
  await page.evaluate(() => { window.pad.buttons[5].pressed = false; });
  await page.waitForTimeout(100);
  await page.evaluate(() => { window.pad.buttons[4].pressed = true; });
  await page.getByRole('heading', { name: 'Games' }).waitFor();
  await page.evaluate(() => { navigator.getGamepads = () => []; });
  // A game saved on the way out is still there to continue.
  await page.getByRole('button', { name: 'Checkers', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Game saved.').waitFor();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await page.getByRole('button', { name: /^Continue Checkers with Mira/ }).click();
  await page.getByRole('button', { name: 'Give up' }).click();
  await page.getByRole('button', { name: 'Really give up?' }).click();
  await page.getByRole('button', { name: 'Back to games' }).click();
  // Waifu Stack-Off: play a few moves, save on the way out, and come back to it.
  await page.getByRole('button', { name: 'Waifu Stack-Off', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'Space', 'ArrowRight', 'ArrowRight', 'Space']) await page.keyboard.press(key);
  await page.getByRole('img', { name: 'Your board' }).click({ position: { x: 20, y: 100 } });
  await page.waitForTimeout(3500);
  if (shots) await page.screenshot({ path: path.join(shots, 'stack.png') });
  // The pad moves blocks and never reaches the menu while the game runs.
  for (const press of [...Array(12).fill('left'), 'previous', 'next']) await page.evaluate((p) => padDo(p), press);
  assert.strictEqual(await page.getByRole('heading', { name: 'Waifu Stack-Off' }).count(), 1);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Game saved.').waitFor();
  const saved = await page.locator('.stack strong').first().innerText();
  // What is played after saving is given up by exiting.
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await page.getByRole('button', { name: 'Exit without saving?' }).click();
  await page.getByRole('button', { name: /^Continue Waifu Stack-Off with Mira/ }).click();
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor();
  assert.strictEqual(await page.locator('.stack strong').first().innerText(), saved);
  await page.getByRole('button', { name: 'Give up' }).click();
  await page.getByRole('button', { name: 'Really give up?' }).click();
  await page.getByRole('button', { name: 'Back to games' }).click();
  // Every game's name fits inside its button.
  assert.ok(await page.locator('.menu-games button').evaluateAll((all) => all.every((b) => b.scrollWidth <= b.clientWidth)));
  if (shots) await page.screenshot({ path: path.join(shots, 'games-menu.png') });
  for (const [name, moves] of [['Chess', ['e2 white pawn', 'e4']], ['Checkers', []], ['Chinese Checkers', []], ['Solitaire', ['Draw a card']]]) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.locator('.opponent').waitFor();
    for (const label of moves) await page.getByRole('button', { name: label, exact: true }).click();
    if (name === 'Chess') {
      // Drag a piece with the mouse, then move another with the keyboard alone.
      await page.locator('.square.moved').first().waitFor();
      // Their replies vary, so take whatever move is allowed now.
      const move = () => page.evaluate(() => Games.chessMoves(state.match.pos).find((m) => !m.promo));
      const board = () => page.evaluate(() => JSON.stringify(state.match.pos.board));
      const moved = (was) => page.waitForFunction((b) => JSON.stringify(state.match.pos.board) !== b, was);
      const square = (i) => page.locator(`[data-key="s${i}"]`);
      // The presses that walk from one square to another.
      const walk = ({ from, to }) => [
        ...Array(Math.abs((to >> 3) - (from >> 3))).fill((to >> 3) < (from >> 3) ? 'Up' : 'Down'),
        ...Array(Math.abs((to & 7) - (from & 7))).fill((to & 7) < (from & 7) ? 'Left' : 'Right')];
      let next = await move(), was = await board();
      await square(next.from).dragTo(square(next.to));
      await moved(was);
      next = await move(); was = await board();
      await square(next.from).focus();
      for (const key of ['Enter', ...walk(next).map((d) => `Arrow${d}`), 'Enter']) await page.keyboard.press(key);
      await moved(was);
      // A controller's presses walk the board the same way.
      next = await move(); was = await board();
      await square(next.from).focus();
      for (const press of ['press', ...walk(next).map((d) => d.toLowerCase()), 'press']) await page.evaluate((p) => padDo(p), press);
      await moved(was);
      // However far the pad is pushed, it stays with the game.
      const inGame = () => page.evaluate(() => Boolean(document.activeElement.closest('#view .mg')));
      for (const press of [...Array(14).fill('left'), ...Array(14).fill('down'), 'next', 'previous']) await page.evaluate((p) => padDo(p), press);
      assert.ok(await inGame(), 'the pad left the game');
      assert.strictEqual(await page.getByRole('heading', { name: 'Chess' }).count(), 1);
      // Even after the mouse has been in the menu.
      await page.getByRole('button', { name: 'Hotel', exact: true }).focus();
      await page.evaluate(() => padDo('press'));
      assert.ok(await inGame(), 'A pressed a menu button');
      // Leaving hands the menu back.
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Game saved.').waitFor();
      await page.getByRole('button', { name: 'Exit', exact: true }).click();
      await page.getByRole('heading', { name: 'Games', exact: true }).waitFor();
      await page.getByRole('button', { name: /^Continue Chess with Mira/ }).focus();
      for (let i = 0; i < 6; i++) await page.evaluate(() => padDo('left'));
      assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('nav'))), 'the menu stayed locked');
      await page.getByRole('button', { name: /^Continue Chess with Mira/ }).click();
    }
    if (name === 'Checkers') {
      await page.locator('[data-key="s40"]').dragTo(page.locator('[data-key="s33"]'));
      await page.getByRole('button', { name: /^b4 your piece/ }).waitFor();
    }
    if (name === 'Chinese Checkers') {
      const peg = page.locator('.star .hole[draggable="true"]').first();
      await peg.dispatchEvent('dragstart', { dataTransfer: await page.evaluateHandle(() => new DataTransfer()) });
      const end = await page.locator('.star .hole.can').first().getAttribute('data-key');
      await peg.dragTo(page.locator(`[data-key="${end}"]`));
      await page.locator('.star .hole.moved').first().waitFor();
    }
    if (name === 'Chess') await page.locator('.square.moved').first().waitFor();
    await stays();
    if (name === 'Solitaire') {
      // Draw until some card can be dragged onto a column, then drag it there.
      const find = () => page.evaluate(() => [...document.querySelectorAll('.solitaire .pc[draggable="true"]')].map((card) => {
        card.dispatchEvent(new DragEvent('dragstart', { dataTransfer: new DataTransfer() }));
        const end = dragged.ends.find((x) => x.startsWith('column'));
        return end ? { key: card.dataset.key, column: Number(end.slice(6)) } : null;
      }).find(Boolean) || null);
      let move = await find();
      for (let i = 0; i < 60 && !move; i++) {
        await page.getByRole('button', { name: 'Draw a card' }).click();
        move = await find();
      }
      if (move) {
        const before = await page.locator('.solitaire').innerText();
        await page.locator(`[data-key="${move.key}"]`).dragTo(page.locator('.solitaire .column').nth(move.column).locator('button').last());
        await page.waitForFunction((was) => document.querySelector('.solitaire').innerText !== was, before);
      }
    }
    if (shots) await page.screenshot({ path: path.join(shots, `game-${name.split(' ')[0].toLowerCase()}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Give up' }).click();
    await page.getByRole('button', { name: 'Really give up?' }).click();
    await page.getByRole('button', { name: 'Back to games' }).click();
  }
  await page.getByRole('button', { name: 'Hotel', exact: true }).click();
  await page.locator('.guest').getByText('Mira #1').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'hotel.png') });
  await page.getByLabel('tag', { exact: true }).selectOption('cute');
  await page.getByPlaceholder('Search name, artist, tag or series').fill('nobody');
  await page.getByText('0 of 1').waitFor();
  assert.strictEqual(await page.locator('.guest').count(), 0);
  await page.getByPlaceholder('Search name, artist, tag or series').fill('mir');
  await page.getByText('1 of 1').waitFor();
  await page.locator('.guest').click();
  await page.getByRole('heading', { name: /Mira #1 · Lv/ }).waitFor();
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  await page.getByText('Day 1', { exact: true }).waitFor();
  // Build on the first empty plot with a controller. A plot is a drawing rather than
  // a button, and pressing A on one once stopped the controller being read.
  await page.evaluate(() => {
    window.pad.buttons.forEach((b) => { b.pressed = false; });
    navigator.getGamepads = () => [window.pad];
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  const pressA = async () => {
    await page.evaluate(() => { window.pad.buttons[0].pressed = true; });
    await page.waitForTimeout(80);
    await page.evaluate(() => { window.pad.buttons[0].pressed = false; });
    await page.waitForTimeout(80);
  };
  await page.getByRole('button', { name: /^Plot .*: empty$/ }).first().focus();
  await pressA();
  // The list of buildings is away from the map, so choosing a plot goes to it.
  await page.waitForFunction(() => document.activeElement.textContent.includes('House · 20 supplies'));
  await pressA();
  await page.getByText('House · level 1').waitFor();
  await page.evaluate(() => { navigator.getGamepads = () => []; });
  if (shots) await page.screenshot({ path: path.join(shots, 'town.png') });
  // Story: blank and unplayable, then three cards, a line of dialogue, and a walk.
  await page.getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByLabel('Name of the new game').fill('The First Quest');
  await page.getByRole('button', { name: '+ New game' }).click();
  const play = page.getByRole('button', { name: '▶ Playtest' });
  await play.waitFor();
  if (!await play.isDisabled()) throw new Error('an empty story should not be playable');
  const card = (row, column) => page.getByRole('button', { name: new RegExp(`^Card ${row},${column}:`) });
  await page.getByRole('button', { name: /Grass$/ }).click();
  for (const column of [2, 3, 4]) {
    await card(3, column).click();
    await page.getByRole('button', { name: `Card 3,${column}: Grass` }).waitFor();
  }
  await page.getByRole('button', { name: /Start$/ }).click();
  await card(3, 2).click();
  await page.getByRole('button', { name: 'Card 3,2: Grass, start' }).waitFor();
  await page.getByRole('button', { name: /Select$/ }).click();
  await card(3, 3).click();
  await page.getByLabel('Narrator').fill('A quiet field.');
  await page.getByLabel('Character on this card').selectOption({ index: 1 });
  await page.getByLabel('Dialogue').fill('You came after all.');
  await card(3, 4).click();
  await card(3, 3).click();
  if (await page.getByLabel('Dialogue').inputValue() !== 'You came after all.') throw new Error('dialogue was not kept');
  if (shots) await page.screenshot({ path: path.join(shots, 'story-edit.png') });
  await play.click();
  await page.getByRole('button', { name: /^Card 3,2: Grass, your piece/ }).waitFor();
  await page.getByRole('button', { name: 'Card 3,4: face down' }).waitFor();
  await page.keyboard.press('ArrowRight');
  await page.getByText('A quiet field.').waitFor();
  await page.getByRole('button', { name: 'Next ▸' }).click();
  await page.getByText('You came after all.').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'story-play.png') });
  await page.getByRole('button', { name: 'Back to building' }).click();
  await page.getByRole('button', { name: '◀ My games' }).click();
  await page.getByRole('button', { name: 'Mark finished' }).click();
  await page.getByRole('button', { name: '▶ Play', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await page.getByText('A quiet field.').waitFor();
  await stays();
  await page.getByRole('button', { name: '◀ My games' }).click();
  await page.getByRole('button', { name: '▶ Continue' }).waitFor();
  await page.getByLabel('Name of the new game').fill('Second game');
  await page.getByRole('button', { name: '+ New game' }).click();
  // A fight card, a hero, and the battle played out.
  await page.getByRole('button', { name: /Grass$/ }).click();
  for (const column of [2, 3]) {
    await card(3, column).click();
    await page.getByRole('button', { name: `Card 3,${column}: Grass` }).waitFor();
  }
  await page.getByRole('button', { name: /Start$/ }).click();
  await card(3, 2).click();
  await page.getByRole('button', { name: 'Card 3,2: Grass, start' }).waitFor();
  await page.getByRole('button', { name: /Select$/ }).click();
  await card(3, 3).click();
  await page.getByLabel('Enemy 1 card').selectOption({ label: 'Mira' });
  await page.getByRole('button', { name: 'Card 3,3: Grass, fight' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'fight-edit.png') });
  await page.getByRole('button', { name: '▶ Playtest' }).click();
  await page.getByRole('button', { name: 'Add hero' }).click();
  await page.getByRole('button', { name: 'Remove Mira' }).waitFor();
  await page.getByRole('button', { name: '▶ Play', exact: true }).click();
  await page.getByRole('button', { name: /^Card 3,2: Grass, your piece/ }).waitFor();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: /^Target Mira/ }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'fight.png') });
  const strike = page.getByRole('button', { name: 'Strike', exact: true });
  for (let i = 0; i < 12 && await strike.count(); i++) {
    await strike.click();
    await page.waitForTimeout(100);
  }
  await page.getByText('You won the fight.').waitFor();
  await page.getByRole('button', { name: 'Back to building' }).click();
  await page.getByRole('button', { name: '◀ My games' }).click();
  await page.getByText('In development · 2 cards').waitFor();
  // Export the finished game and bring it back in. The file dialogs are stood in for.
  const shared = path.join(data, 'first.owlstory');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, shared);
  await page.getByRole('button', { name: 'Export' }).first().click();
  await page.getByText('Exported The First Quest.').waitFor();
  await page.getByRole('button', { name: 'Import a game' }).click();
  // It opens on the cast, ready to be filled.
  await page.getByText('Imported The First Quest. Choose who plays its roles.').waitFor();
  await page.getByRole('heading', { name: 'Cast of The First Quest' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'cast.png') });
  await page.getByRole('button', { name: '◀ Back' }).click();
  // In the copy the character is unknown until someone takes their place.
  const copy = page.locator('.game').last();
  await copy.getByRole('button', { name: 'Back to development' }).click();
  await copy.getByRole('button', { name: '✎ Build' }).click();
  await page.getByRole('button', { name: 'Card 3,3: Grass with Unknown character' }).click();
  await page.getByRole('button', { name: /Select$/ }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'story-unknown.png') });
  await page.getByLabel('Character on this card').selectOption({ label: 'Mira' });
  await page.getByRole('button', { name: 'Card 3,3: Grass with Mira' }).waitFor();
  await page.getByLabel('Age').fill('25');
  await page.getByLabel('Age').blur();
  await page.getByLabel('Gender', { exact: true }).selectOption('own');
  await page.getByLabel('Your own gender').fill('Moonfolk');
  await page.getByLabel('Your own gender').blur();
  await page.waitForTimeout(200);
  if (await page.getByLabel('Your own gender').inputValue() !== 'Moonfolk') throw new Error('gender was not kept');
  if (await page.getByLabel('Age').inputValue() !== '25') throw new Error('age was not kept');
  await page.getByRole('button', { name: '◀ My games' }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'story-games.png') });
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  // Visual novel: blank, then a Linux export is imported and read to its choice.
  await page.getByRole('button', { name: 'Visual Novel', exact: true }).click();
  await page.getByText('Nothing here yet.').waitFor();
  const novel = path.join(data, 'lantern.run');
  fs.writeFileSync(novel, require('./vnfixture').exports()['lantern-linux.run']);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, novel);
  await page.getByRole('button', { name: 'Import a visual novel' }).click();
  await page.getByRole('button', { name: '▶ Play' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  const box = page.locator('.vnp-box');
  await page.getByText('The lanterns are lit.').waitFor();
  await page.waitForTimeout(400);
  // The pad turns the page, and stays with the novel.
  await stays();
  await page.evaluate(() => { document.querySelector('.vnp').focus(); padDo('press'); });
  await page.getByText('Will you walk with me?').waitFor();
  await page.waitForTimeout(900);
  if (shots) await page.screenshot({ path: path.join(shots, 'vn.png') });
  const shown = await page.locator('.vnp-spr img').evaluate((img) => img.complete && img.naturalWidth > 0);
  if (!shown) throw new Error('the character picture did not load');
  await box.click();
  await page.getByRole('button', { name: 'Yes' }).waitFor();
  await page.getByRole('button', { name: '◀ Visual novels' }).click();
  await page.getByRole('button', { name: '▶ Continue' }).click();
  await page.locator('.vnp-title').getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await page.getByText('Thank you.').waitFor();
  await page.getByRole('button', { name: '◀ Visual novels' }).click();
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  // A second map, joined by a door, with treasure and an ending.
  await page.getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByLabel('Name of the new game').fill('Two Rooms');
  await page.getByRole('button', { name: '+ New game' }).click();
  const at = (cell) => page.getByRole('button', { name: new RegExp(`^Card ${cell}:`) });
  await page.getByRole('button', { name: /Grass$/ }).click();
  await at('1,1').click();
  await at('1,2').click();
  await page.getByRole('button', { name: /Select$/ }).click();
  await at('1,2').click();
  await page.getByLabel('Treasure').fill('Brass key');
  await page.getByLabel('Treasure').press('Tab');
  await page.getByRole('button', { name: /^Card 1,2: Grass, treasure/ }).waitFor();
  await page.getByRole('button', { name: '+ Add map' }).click();
  await page.getByRole('button', { name: 'Map 2', exact: true }).waitFor();
  await page.getByRole('button', { name: /Grass$/ }).click();
  await at('3,3').click();
  await at('3,4').click();
  await page.getByRole('button', { name: /Select$/ }).click();
  await at('3,4').click();
  await page.getByLabel('The story ends here').check();
  await page.getByRole('button', { name: 'Map 1', exact: true }).click();
  await at('1,2').click();
  await page.getByRole('button', { name: 'Pick where it leads' }).click();
  await page.getByRole('button', { name: 'Map 2', exact: true }).click();
  await at('3,3').click();
  await page.getByRole('button', { name: 'Map 1', exact: true }).click();
  await page.getByRole('button', { name: /^Card 1,2: Grass, door, treasure/ }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'story-doors.png'), fullPage: true });
  await page.getByRole('button', { name: /Start$/ }).click();
  await at('1,1').click();
  await page.getByRole('button', { name: '▶ Playtest' }).click();
  await at('1,2').click();
  await page.getByText('Carrying: Brass key').waitFor();
  await page.getByText('Two Rooms · Map 2').waitFor();
  await at('3,4').click();
  await page.getByRole('heading', { name: 'The End' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'story-end.png'), fullPage: true });
  await page.getByRole('button', { name: 'Back to building' }).click();
  await page.getByRole('button', { name: '◀ My games' }).click();
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  // Free Build: paint every home and move someone in.
  await page.getByRole('tab', { name: 'Free Build' }).click();
  const plot = (row, column) => page.getByRole('button', { name: new RegExp(`^Plot ${row},${column}:`) });
  const homes = ['RV', 'Forest Cottage', 'American House', 'Japanese House', 'Mansion', 'Castle'];
  for (const [i, name] of homes.entries()) {
    await page.getByRole('button', { name: new RegExp(`${name}$`) }).click();
    await plot(i + 3, 9 - i).click({ force: true });
    await page.getByRole('button', { name: `Plot ${i + 3},${9 - i}: ${name} level 1` }).waitFor();
  }
  await page.getByRole('button', { name: /Look \/ move in/ }).click();
  await plot(8, 4).click({ force: true });
  await page.getByRole('button', { name: 'Move in', exact: true }).click();
  await page.getByText('1 of 12 living here').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'free.png') });
  await page.locator('.daily').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'daily.png'), fullPage: true });
  // Inside the castle: furniture, wallpaper and whoever is home.
  await page.getByRole('button', { name: 'Go inside' }).click();
  await page.getByRole('button', { name: 'Spot 4,3: empty' }).click();
  await page.getByRole('button', { name: 'Spot 4,3: Bed' }).waitFor();
  for (const [piece, spot] of [['Window', '1,2'], ['Sofa', '4,6'], ['Fireplace', '3,8'], ['Plant', '5,1']]) {
    await page.getByRole('button', { name: piece, exact: true }).click();
    await page.getByRole('button', { name: `Spot ${spot}: empty` }).click();
    await page.getByRole('button', { name: `Spot ${spot}: ${piece}` }).waitFor();
  }
  await page.getByLabel('Wallpaper').selectOption('sage');
  await page.getByRole('button', { name: 'Night', exact: true }).click();
  await page.getByRole('button', { name: 'Morning', exact: true }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'inside.png'), fullPage: true });
  await page.getByRole('button', { name: '◀ Back to the map' }).click();
  await page.getByRole('button', { name: 'Free farm' }).click();
  await page.getByRole('button', { name: /Watermelons$/ }).click();
  await plot(5, 5).click({ force: true });
  await page.getByRole('button', { name: 'Plot 5,5: Field level 1, watermelons ready' }).waitFor();
  // The real farm: a field, planted.
  await page.getByRole('tab', { name: 'Farm', exact: true }).click();
  await plot(6, 6).click({ force: true });
  await page.getByRole('button', { name: /Field · 5 supplies/ }).click();
  await page.getByRole('button', { name: 'Plant lemons' }).click();
  await page.getByRole('button', { name: 'Plot 6,6: Field level 1, lemons growing' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'farm.png') });
  await page.getByRole('tab', { name: 'Town', exact: true }).click();
  await page.getByRole('button', { name: 'Missions' }).click();
  await page.getByRole('button', { name: 'Send on Getting Started' }).click();
  await page.getByRole('button', { name: /End day/ }).click();
  await page.getByText('Day 2', { exact: true }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'missions.png') });
  await page.getByRole('button', { name: 'Battle', exact: true }).click();
  await page.getByRole('button', { name: /Fight/ }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'battle.png') });
  const over = page.getByRole('button', { name: 'Continue' });
  for (let turn = 0; turn < 40 && !(await over.count()); turn++) {
    await page.getByRole('button', { name: 'Strike' }).click();
    await page.waitForTimeout(50);
  }
  await over.click();
  await page.getByText('Highest stage cleared').waitFor();
  await page.getByRole('button', { name: 'Quests' }).click();
  await page.getByText('Win fights').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'quests.png') });
  await page.getByRole('button', { name: 'Prize Wheels' }).click();
  await page.getByRole('button', { name: 'Claim day 1' }).click();
  await page.getByText('You got 200 gold.').waitFor();
  await page.getByRole('button', { name: 'Spin Lucky Wheel 1 time', exact: true }).click();
  await page.getByText(/You won /).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'wheels.png'), fullPage: true });
  await page.getByRole('button', { name: 'My Party' }).click();
  await page.getByRole('button', { name: 'Save game' }).click();
  await page.getByText('Game saved for Tester').waitFor();
  // Cards go out to a file and come back into a new profile's Card Maker.
  const cardFile = path.join(data, 'chosen.owlcards');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file, file] });
  }, cardFile);
  await page.getByRole('button', { name: 'Card Maker', exact: true }).click();
  await page.getByRole('button', { name: 'Choose cards to export' }).click();
  await page.getByRole('button', { name: 'Choose all shown' }).click();
  if (shots) await page.screenshot({ path: path.join(shots, 'export.png'), fullPage: true });
  await page.getByRole('button', { name: /^Export \d+ chosen/ }).click();
  await page.getByText(/^Exported \d+ card/).waitFor();
  const moved = fs.readFileSync(cardFile, 'utf8').trim().split('\n').length - 1;
  await page.evaluate(async () => { await game.leave(); enter(await game.createProfile('Fresh start')); show('cards'); });
  await page.getByRole('button', { name: 'Import cards' }).click();
  await page.getByText(`Imported ${moved} card${moved === 1 ? '' : 's'}. ${moved} already here.`).waitFor();
  await page.evaluate(async () => { await game.leave(); });
  await app.close();
  ({ app, page } = await open(errors));
  await page.getByRole('button', { name: /^Continue as/ }).waitFor();
  await page.evaluate(async () => { enter(await game.openProfile((await game.profiles()).find((p) => p.name === 'Tester').id)); });

  // The menu is dragged into another order, and keeps it.
  const menu = () => page.locator('nav button[data-view]').evaluateAll((all) => all.map((b) => b.dataset.view));
  await page.locator('nav button[data-view="games"]').dragTo(page.locator('nav button[data-view="swiper"]'));
  await page.waitForFunction(() => document.querySelector('nav button[data-view]').dataset.view === 'games');
  const order = await menu();
  assert.deepStrictEqual(order.slice(0, 3), ['games', 'swiper', 'party']);
  // Settings is in the menu too, and Back returns to where you were.
  await page.getByRole('button', { name: 'My Party' }).click();
  await page.locator('#settings').click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  await page.getByRole('tab', { name: 'Hidden users' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel('Interface size').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'menu-settings.png') });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByText('Mira #1 · Lv.').waitFor();
  await app.close();

  ({ app, page } = await open(errors));
  await page.getByRole('button', { name: 'Continue as Tester' }).click();
  await page.waitForFunction(() => document.querySelector('nav button[data-view]').dataset.view === 'games');
  // It reopens where it was left.
  await page.getByText('Mira #1 · Lv.').waitFor();
  await page.getByRole('button', { name: 'Collection' }).click();
  await page.getByText('1 of 1').waitFor();
  await page.getByRole('button', { name: 'My Party' }).click();
  await page.getByText('Mira #1 · Lv.').waitFor();
  await app.close();
  assert.deepStrictEqual(errors, []);
  console.log('app test passed');
})().catch((error) => { console.error(error); process.exit(1); });
