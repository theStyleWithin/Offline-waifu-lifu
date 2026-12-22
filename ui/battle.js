/* global artClass, Battle, Core, Items, Quests, state, act, bar, button, el, show */
'use strict';

const battleUi = { stage: null };

function hpBar(who) {
  return bar(`HP ${who.hp}/${who.maxHp}`, who.hp, who.maxHp);
}

function battleLobby() {
  const best = state.stage;
  const stage = Math.min(battleUi.stage || best + 1, best + 1);
  const picker = el('select', { ariaLabel: 'Stage' }, ...Array.from({ length: best + 1 }, (_, i) => i + 1).map((n) =>
    el('option', { value: n, textContent: `Stage ${n}${Battle.isBoss(n) ? ' (boss)' : ''}` })));
  picker.value = stage;
  picker.onchange = () => { battleUi.stage = Number(picker.value); };
  const team = state.party.map((id) => state.characters.find((c) => c.id === id)).filter(Boolean);
  const out = [el('h2', { textContent: 'Battle' }),
    el('p', { textContent: `Highest stage cleared: ${best}. Everyone is healed after each fight. Town defense cuts the damage you take.` })];
  if (!team.length) return [...out, el('p', { textContent: 'Put someone in your party first.' }), button('Open My Party', () => show('party'), 'primary')];
  out.push(el('div', { className: 'filters' }, picker,
    button('Fight ▸', () => { const chosen = Number(picker.value); battleUi.stage = null; act('battleStart', { stage: chosen }); }, 'primary')));
  out.push(el('h3', { textContent: 'What each element is strong against' }),
    el('ul', {}, ...Object.entries(Battle.STRONG).filter(([, list]) => list.length).map(([name, list]) =>
      el('li', { textContent: `${name}: ${list.join(', ')}` }))));
  return out;
}

function battleView() {
  const battle = state.battle;
  if (!battle) return battleLobby();
  const you = battle.team[battle.active];
  const them = battle.foes[battle.target];
  const left = battle.foes.filter((f) => f.hp > 0).length;
  const arena = el('div', { className: 'arena' },
    el('article', { className: 'side' }, el('img', { src: `art://card/${you.art}`, alt: you.name, className: artClass(you.art) }),
      el('strong', { textContent: `${you.name} · Lv.${you.level}` }),
      el('small', { textContent: `${you.element} · PP ${you.pp}/${Battle.PP}${you.poisoned ? ' · poisoned' : ''}` }), hpBar(you)),
    el('b', { textContent: 'VS' }),
    el('article', { className: 'side' }, el('div', { className: 'foe', textContent: them.icon }),
      el('strong', { textContent: them.name }),
      el('small', { textContent: `${them.element} · ${left} left` }), hpBar(them)));
  const log = el('ul', { className: 'log', ariaLabel: 'Battle log' }, ...battle.log.map((line) => el('li', { textContent: line })));
  const head = el('h2', { textContent: `Stage ${battle.stage}` });
  if (battle.over) {
    const won = Battle.rewards(battle.stage);
    const text = {
      won: `Victory! ${won.gold} gold and ${won.xp} XP each${won.item ? `, plus ${Items.byId(won.item).name}` : ''}.`,
      lost: 'Your team was beaten. Nothing is lost.',
      fled: 'You left the fight.',
    }[battle.over];
    return [head, arena, el('h3', { textContent: text }), button('Continue', () => act('battleEnd'), 'primary'), log];
  }
  const send = (args) => () => act('battleMove', args);
  const skill = button(`${you.element === 'None' ? 'Power' : you.element} skill`, send({ move: 'skill' }), 'primary');
  skill.disabled = !you.pp;
  const potions = Items.ITEMS.filter((i) => i.kind === 'combat' && state.inventory[i.id]);
  return [head, arena,
    el('div', { className: 'filters' }, button('Strike', send({ move: 'strike' }), 'primary'), skill,
      button('Guard', send({ move: 'guard' })), button('Flee', send({ move: 'flee' }))),
    el('div', { className: 'filters' }, ...potions.map((i) =>
      button(`${i.icon} ${i.name} (${state.inventory[i.id]})`, send({ move: 'item', itemId: i.id })))),
    el('div', { className: 'filters' }, ...battle.team.map((f, index) => (index !== battle.active && f.hp
      ? button(`Switch to ${f.name} (${f.hp} HP)`, send({ move: 'switch', index })) : null)).filter(Boolean)),
    log];
}

function questView() {
  const rows = Quests.QUESTS.map((quest) => {
    const at = Quests.progress(state, quest);
    const claim = button(`Claim ${quest.name}`, () => act('claim', { questId: quest.id }), at.ready ? 'primary' : '');
    claim.textContent = 'Claim';
    claim.ariaLabel = `Claim ${quest.name}`;
    claim.disabled = !at.ready;
    return el('div', { className: 'item' },
      el('span', { className: 'icon', textContent: at.ready ? '🎁' : '📜' }),
      el('div', {}, el('strong', { textContent: quest.name }),
        el('small', { textContent: `${at.have} / ${at.goal} · ${at.gold} gold${quest.item ? ` and ${Items.byId(quest.item).name}` : ''}` }),
        el('progress', { value: at.have, max: at.goal, ariaLabel: `${quest.name} progress` })),
      claim);
  });
  return [el('h2', { textContent: 'Quests' }), el('p', { textContent: 'No timers and nothing expires. Each claim raises the next goal.' }), ...rows];
}
