# Offline Waifu Life

A card collecting game that runs on your own computer. No account, no internet
connection, no shop that takes money. It ships with no cards and no art: you
make every card and add your own pictures. (The name is a working title.)

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm start
```

To build a standalone app for the system you are on (output in `dist/`):

```bash
npm run dist
```

## Playing

1. **Card Maker**: add a picture, name, rarity and the other details.
2. **Swiper**: keep, sell or discard whoever shows up (arrow keys or drag).
3. **Collection**: search, filter and sort what you kept.
4. **My Party**: pick up to six. Their combined Luck, Perception and Charisma
   improve your odds, sale prices and shop prices.
5. **Trader**: spend gold earned by playing. Five items are on sale each day.
6. **Characters**: open one to feed it (XP and levels) or give gifts (bond).
7. **Town**: build on the map, send characters on missions and harvest groves.
   Nothing uses real-time timers: the town moves when you press **End day**.
8. **Battle**: your party fights wild creatures, stage by stage. Elements matter,
   and town defense cuts the damage you take.
9. **Quests**: no timers, nothing expires.
10. **Prize Wheels**: spend gold on spins, with the odds shown, and claim one free
    reward a day.
11. **Backup**: save everything, pictures included, to one file.

Only use pictures you have the right to use, especially if you share a backup.

## Stages

- [x] 1: card maker, swiper, collection, party
- [x] 2: items, daily trader, feeding, gifts, leveling
- [x] 3: quests and battles
- [x] 4: town, farms, missions
- [x] 5: prize wheels, daily rewards

## Tests

```bash
npm test
```

```bash
npm run test:app
```
