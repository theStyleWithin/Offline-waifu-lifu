// What the story screens need to know from the rules.
(function (g) {
  'use strict';
  const { state, need } = g.__game;
  const Story = need('src/story.js');
  const one = (id) => state().stories.find((s) => s.id === id);

  Object.assign(g.__api, {
    storyInfo: () => ({
      kinds: Object.entries(Story.KINDS).map(([id, k]) => ({ id, ...k })),
      moves: Object.entries(Story.MOVES).map(([id, m]) => ({ id, ...m })),
      width: Story.WIDTH, height: Story.HEIGHT, maxMaps: Story.MAX_MAPS, maxHeroes: Story.MAX_HEROES, maxFoes: Story.MAX_FOES,
    }),
    storyList: () => state().stories.map((s) => ({
      id: s.id, title: s.title, done: s.done, cart: !!s.cart, cards: s.tiles.filter(Boolean).length, playable: Story.playable(s),
      fights: Story.hasFights(s), roles: Story.rolesIn(s).length, started: !!s.play, heroes: s.party.length,
    })),
    // Each with the cards its age allows, which are all a picker offers.
    storyRoles: (id) => Story.rolesIn(one(id)).map((role) => ({ ...role, cards: state().cards.filter((c) => Story.fits(role, c)).map((c) => c.id) })),
    // The cards the piece can step to from where it stands.
    storyWays(id, mode) {
      const story = one(id);
      const run = story[mode];
      if (!run || run.ended || run.battle) return [];
      return story.tiles.map((tile, i) => i).filter((i) => Story.adjacent(run.at, i) && Story.walkable(story.tiles[i]));
    },
  });
})(globalThis);
