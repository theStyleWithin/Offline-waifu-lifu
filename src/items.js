// Every item in the game. `price` is in gold, which only comes from playing.
(function (root) {
  'use strict';
  const FLAVORS = ['Sweet', 'Sour', 'Salty', 'Bitter', 'Spicy', 'Savory', 'Fresh'];

  // icon, name, price, flavor
  const FOOD = [
    ['🫐', 'Blueberries', 15, 'Sour'], ['🍒', 'Cherries', 15, 'Sweet'], ['🍓', 'Strawberry', 15, 'Sweet'], ['🥝', 'Kiwi', 15, 'Sour'],
    ['🍋', 'Lemon', 10, 'Sour'], ['🥑', 'Avocado', 20, 'Fresh'], ['🥗', 'Salad', 25, 'Fresh'], ['🍉', 'Watermelon', 20, 'Fresh'],
    ['🧀', 'Cheese', 20, 'Salty'], ['🍟', 'Fries', 25, 'Salty'], ['🥨', 'Pretzel', 25, 'Salty'], ['🥓', 'Bacon', 30, 'Salty'],
    ['🍫', 'Dark Chocolate', 30, 'Bitter'], ['☕', 'Coffee', 20, 'Bitter'], ['🍵', 'Green Tea', 20, 'Bitter'],
    ['🌶️', 'Chili', 20, 'Spicy'], ['🍛', 'Curry', 45, 'Spicy'], ['🌮', 'Taco', 40, 'Spicy'],
    ['🍞', 'Bread', 20, 'Savory'], ['🥟', 'Dumplings', 40, 'Savory'], ['🍣', 'Sushi', 55, 'Savory'], ['🍔', 'Burger', 45, 'Savory'],
    ['🍕', 'Pizza', 50, 'Savory'], ['🍗', 'Roast Chicken', 60, 'Savory'], ['🍜', 'Ramen', 55, 'Savory'],
    ['🥞', 'Pancakes', 40, 'Sweet'], ['🧇', 'Waffle', 40, 'Sweet'], ['🍪', 'Cookies', 25, 'Sweet'], ['🍮', 'Pudding', 30, 'Sweet'],
    ['🍰', 'Cake', 60, 'Sweet'],
  ];
  // icon, name, price, bond
  const GIFTS = [
    ['🌼', 'Daisy', 30, 3], ['🎀', 'Ribbon', 60, 6], ['🧸', 'Plush Toy', 120, 12], ['📖', 'Novel', 150, 14],
    ['🎧', 'Headphones', 250, 22], ['💐', 'Bouquet', 300, 26], ['💍', 'Keepsake Ring', 900, 60],
  ];
  // icon, name, price, effect, amount, description
  const USABLE = [
    ['🍬', 'Level Candy', 250, 'level', 1, 'One level, straight away.'],
    ['🧪', 'Retraining Tonic', 200, 'retrain', 0, 'Deals the stat points out again.'],
    ['🎴', 'Booster Pack', 200, 'pack', 3, 'Three characters from your own cards.'],
    ['🌟', 'Rare Pack', 900, 'rarepack', 3, 'Three characters, Rare or better if you have such cards.'],
  ];

  // icon, name, price, effect, amount, description
  const COMBAT = [
    ['❤️', 'Health Potion', 80, 'heal', 50, 'Restores 50 HP in a fight.'],
    ['💖', 'Max Potion', 220, 'heal', 100000, 'Restores all HP in a fight.'],
    ['🔷', 'PP Restore', 120, 'pp', 0, 'Refills PP in a fight.'],
    ['💉', 'Antidote', 60, 'antidote', 0, 'Cures poison in a fight.'],
  ];

  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const ITEMS = [
    ...FOOD.map(([icon, name, price, flavor]) => ({ id: slug(name), kind: 'food', icon, name, price, flavor, xp: price })),
    ...GIFTS.map(([icon, name, price, bond]) => ({ id: slug(name), kind: 'gift', icon, name, price, bond })),
    ...COMBAT.map(([icon, name, price, effect, amount, about]) => ({ id: slug(name), kind: 'combat', icon, name, price, effect, amount, about })),
    ...USABLE.map(([icon, name, price, effect, amount, about]) => ({ id: slug(name), kind: 'usable', icon, name, price, effect, amount, about })),
  ];

  const api = { ITEMS, FLAVORS, byId: (id) => ITEMS.find((i) => i.id === id) };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Items = api;
})(this);
