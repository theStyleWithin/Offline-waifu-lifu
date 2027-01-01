// The mini games. The falling blocks are played here, a frame at a time, and
// written down every couple of seconds, as the desktop game does.
(function (g) {
  'use strict';
  const { state, need } = g.__game;
  const Games = need('src/games.js');
  const Stack = need('src/stack.js');

  let live = null;
  const columnMoves = (pos) => [{ pile: 'waste' }, ...pos.home.map((_, i) => ({ pile: 'home', i })),
    ...pos.columns.flatMap((c, i) => c.up.map((_, n) => ({ pile: 'column', i, count: n + 1 })))];

  const view = () => {
    const sides = [live.pos.you, live.pos.them].map((side, n) => {
      let ghost = [];
      if (!n && !side.dead) {
        let low = side.piece;
        while (Stack.fits(side.board, { ...low, y: low.y + 1 })) low = { ...low, y: low.y + 1 };
        ghost = Stack.cells(low);
      }
      return { board: side.board, score: side.score, dead: side.dead, kind: side.piece.kind, heart: side.piece.heart,
        cells: side.dead ? [] : Stack.cells(side.piece), ghost, next: Stack.cells({ ...side.next, rot: 0, x: 0, y: 0 }),
        nextKind: side.next.kind, nextHeart: side.next.heart };
    });
    return { you: sides[0], them: sides[1], left: Math.ceil((Stack.LENGTH - live.pos.ms) / 1000), ms: live.pos.ms,
      said: live.said, over: !!Stack.result(live.pos), wide: Stack.WIDE, tall: Stack.TALL, heartAt: Stack.HEART };
  };
  const talk = (mood, gap) => {
    if (live.pos.ms - live.spoke < gap) return;
    live.spoke = live.pos.ms;
    live.said = Stack.line(mood, Math.random);
  };
  const heard = (events) => {
    for (const e of events) if (e && e.rows) talk(e.who === 'them' ? 'theirClear' : 'yourClear', 3000);
  };

  Object.assign(g.__api, {
    gameKinds: () => Games.KINDS,
    holes: () => Games.HOLES,
    // What can be done on the board in front of the player.
    gameMoves() {
      const match = state().match;
      if (!match || match.over) return [];
      if (match.kind === 'chess') return Games.chessMoves(match.pos);
      if (match.kind === 'checkers') return Games.checkersMoves(match.pos);
      if (match.kind === 'chinese') return Games.chineseMoves(match.pos);
      if (match.kind !== 'solitaire') return [];
      const places = [{ pile: 'home' }, ...match.pos.columns.map((_, i) => ({ pile: 'column', i }))];
      return columnMoves(match.pos).flatMap((from) => places.filter((to) => Games.solitaireMove(match.pos, { from, to })).map((to) => ({ from, to })));
    },
    unsaved() {
      const { match, saved } = state();
      const kept = saved.find((m) => m.kind === match.kind && m.characterId === match.characterId);
      return !kept || JSON.stringify(kept.pos) !== JSON.stringify(match.pos);
    },
    stackView() {
      const match = state().match;
      if (!live || live.stamp !== match.pos.stamp || live.characterId !== match.characterId) {
        live = { stamp: match.pos.stamp, characterId: match.characterId, pos: structuredClone(match.pos), spoke: 0, synced: 0, said: match.line };
      }
      return view();
    },
    stackTick(dt) {
      heard(Stack.tick(live.pos, dt, Math.random));
      if (Stack.height(live.pos.you) > 11) talk('yourDanger', 9000);
      else if (Stack.height(live.pos.them) > 11) talk('theirDanger', 9000);
      else if (live.pos.you.score !== live.pos.them.score) talk(live.pos.them.score > live.pos.you.score ? 'ahead' : 'behind', 18000);
      const out = view();
      out.due = live.pos.ms - live.synced > 2000;
      return out;
    },
    stackDo(name) {
      const side = live.pos.you;
      if (name === 'left') Stack.nudge(side, -1);
      else if (name === 'right') Stack.nudge(side, 1);
      else if (name === 'turn') Stack.nudge(side, 0, 1);
      else if (name === 'down') heard([Stack.fall(side, Math.random)]);
      else if (name === 'drop') heard([Stack.drop(side, Math.random)]);
      return view();
    },
    // The boards as they stand, to be written down or counted.
    stackPos() {
      if (!live) return null;
      live.synced = live.pos.ms;
      return live.pos;
    },
    stackForget() {
      live = null;
    },
  });
})(globalThis);
