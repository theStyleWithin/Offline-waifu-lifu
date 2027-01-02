// The calls the C++ screens make. Rules and files are the desktop game's own code;
// this only holds which game is open and puts answers into plain data.
(function (g) {
  'use strict';
  const need = g.__require;
  const { Profiles } = need('app/profiles.js');
  const Settings = need('app/settings.js');
  const core = need('src/core.js');
  const Items = need('src/items.js');
  const Town = need('src/town.js');
  const Farm = need('src/farm.js');
  const Home = need('src/home.js');
  const Life = need('src/life.js');
  const Battle = need('src/battle.js');
  const Quests = need('src/quests.js');
  const Wheels = need('src/wheels.js');
  const Games = need('src/games.js');
  const Story = need('src/story.js');
  const Stack = need('src/stack.js');

  let profiles = null;
  let store = null;
  let root = '';

  const current = () => {
    if (!store) throw new Error('Choose a profile first.');
    return store;
  };
  const switchTo = (next) => {
    profiles.discard(store);
    store = next;
  };
  const snapshot = () => ({ state: store.state, notice: store.notice, day: store.today(), profile: store.profile, dir: store.dir });

  const api = {
    init(dir) {
      root = dir;
      profiles = new Profiles(dir);
    },
    // Tables that never change while the game runs.
    defs: () => ({
      rarities: core.RARITIES, elements: core.ELEMENTS, traits: core.TRAITS, natures: core.NATURES, stats: core.STATS,
      maxParties: core.MAX_PARTIES, maxBond: core.MAX_BOND, maxLevel: core.MAX_LEVEL,
      items: Items.ITEMS, types: Town.TYPES, missions: Town.MISSIONS, maxTileLevel: Town.MAX_TILE_LEVEL,
      crops: Farm.CROPS, perWorker: Farm.PER_WORKER, quests: Quests.QUESTS, wheels: Wheels.WHEELS, daily: Wheels.DAILY,
      strong: Battle.STRONG, pp: Battle.PP,
      home: { cols: Home.COLS, rows: Home.ROWS, wallRows: Home.WALL_ROWS, walls: Home.WALLS, floors: Home.FLOORS, items: Home.ITEMS },
      phases: Life.PHASES,
    }),

    profiles: () => profiles.list(),
    createProfile(name) {
      switchTo(profiles.open(profiles.create(name)));
      return snapshot();
    },
    openProfile(id) {
      switchTo(profiles.open(id));
      return snapshot();
    },
    guest() {
      switchTo(profiles.guest());
      return snapshot();
    },
    keepGuest(name) {
      store = profiles.keep(current(), name);
      return snapshot();
    },
    leave: () => switchTo(null),
    deleteProfile(id) {
      if (store && store.profile.id === id) throw new Error('Leave that profile first.');
      profiles.remove(id);
    },
    setHidden: (id, hidden) => profiles.setHidden(id, hidden),
    setBlurred: (id, blurred) => profiles.setBlurred(id, blurred),
    save: () => current().write(),
    settings: () => Settings.load(root),
    setSettings: (raw) => Settings.save(root, raw),

    // A picture is handed over as the file it is in.
    act(action, args = {}) {
      const s = current();
      // The file is remembered where it is, not read in and copied.
      const given = { ...args, picked: args.file };
      const state = s.act(action, given);
      return { state, result: s.result === undefined ? '' : s.result, day: s.today() };
    },
    sendCard(cardId, target, move) {
      const to = profiles.send(current(), cardId, target, move);
      return { state: store.state, to };
    },
    backup: (file) => current().backup(file),
    artPlaces: () => current().artPlaces(),
    missingArt: () => current().missingArt(),
    findArt: (file) => ({ ...current().findArt(file), state: store.state }),
    restore(file) {
      const s = current();
      return s.fromZip(file, (plain) => ({ state: s.restore(plain) }));
    },
    exportCards: (file, ids) => current().exportCards(file, ids),
    importCards(file) {
      const s = current();
      return s.fromZip(file, (plain) => ({ ...s.importCards(plain), state: s.state }));
    },
    ejectProfile(id, file) {
      if (store && store.profile.id === id) throw new Error('Leave that profile first.');
      return profiles.ejectProfile(id, file);
    },
    bringBackProfile: (file) => profiles.bringBackProfile(file),
    exportStory: (id, file, extra) => current().exportStory(id, file, extra),
    sharePreview(kind, id, extra) {
      const s = current();
      if (kind !== "vn") return s.sharePreview(kind, id, extra);
      return s.shareLoad(id).then(() => {
        const preview = s.sharePreview(kind, id, extra);
        s.cartText = null;
        return preview;
      });
    },
    vnSlots: (id) => current().vnLoad(id).then(() => current().vnSlots(id)),
    insertCart: (file) => current().insertCart(file).then((got) => ({ ...got, state: store.state })),
    ejectNeedsFile: (kind, id) => current().ejectNeedsFile(kind, id),
    ejectCart: (kind, id, file) => ({ state: current().ejectCart(kind, id, file) }),
    forgetCart: (key) => ({ state: current().forgetCart(key) }),
    cartList: () => current().cartList(),
    importStory(file) {
      const title = current().importStory(file);
      return { title, state: store.state };
    },
    // Takes the colours and choices from another settings file.
    copySettings(file) {
      Settings.save(root, JSON.parse(g.__node["node:fs"].readFileSync(file, "utf8")));
    },
    importVn(file, replace) {
      const s = current();
      return s.importVn(file, replace).then((name) => ({ name, state: s.state }));
    },
    exportVn(id, file, extra) {
      const s = current();
      return s.shareLoad(id).then(() => {
        s.exportVn(id, file, extra);
        s.cartText = null;
      });
    },
    vnStory(id) {
      const s = current();
      return s.vnLoad(id).then(() => {
        const story = s.vnStory(id);
        s.cartText = null;
        return story;
      });
    },
    vnMade: () => current().vnMade(),
    vnOutline: (id) => current().vnOutline(id),
    vnNew(title) {
      const id = current().vnNew(title);
      return { id, state: store.state };
    },
    vnEdit(id, action, args) {
      const given = args.file ? { ...args, file: undefined, bytes: g.__node['node:fs'].readFileSync(args.file) } : args;
      const result = current().vnEdit(id, action, given);
      return { result, state: store.state };
    },
  };
  // Screens add the sums they need here.
  g.__api = api;
  g.__game = { state: () => current().state, today: () => current().today(), need };

  g.__call = (name, packed) => {
    const out = api[name](...JSON.parse(packed));
    if (out && typeof out.then === 'function') return out.then((v) => JSON.stringify(v === undefined ? null : v));
    return JSON.stringify(out === undefined ? null : out);
  };
})(globalThis);
