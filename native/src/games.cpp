// Chess, checkers, solitaire, Chinese checkers and Waifu Stack-Off.
#include <algorithm>

#include "app.hpp"
#include "pad.hpp"

static const unsigned BLOCKS[] = {0x000000, 0xff6fa8, 0xffb84d, 0xffe45c, 0x63d98a, 0x4fc3e8, 0x8f8bff, 0xd27bff};

static std::string squareName(int i) { return std::string(1, static_cast<char>('a' + (i & 7))) + std::to_string(8 - (i >> 3)); }

void App::games() {
  const json match = state.value("match", json());
  const json kinds = query("gameKinds");
  auto kindOf = [&](const std::string& id) {
    for (const auto& k : kinds)
      if (str(k, "id") == id) return k;
    return json::object();
  };
  auto start = [this](const std::string& kind, const std::string& who) {
    held = nullptr;
    stackStop();
    act("gameStart", {{"kind", kind}, {"characterId", who}});
  };

  static std::string seated; // the board the cursor has been put on
  // ---- Choosing who to play with, and what ----
  if (!match.is_object()) {
    seated.clear();
    heading("Games");
    const json ids = query("collection", json{{"sort", "bond"}});
    if (ids.empty()) {
      ui::text("Keep a character first, then they can play with you.", 204, 60, 18, ui::theme.muted);
      return;
    }
    auto name = [this](const std::string& id) {
      const json* ch = character(id);
      const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
      return c ? str(*c, "name") + " #" + std::to_string(num(*ch, "serial", 1)) : std::string("?");
    };
    int y = 52;
    const json& saved = list(state, "saved");
    if (!saved.empty() &&
        ui::button("saved", {204, y, 260, 36}, "Saved games (" + std::to_string(saved.size()) + ")", {true, false, false, 15, ""})) {
      std::vector<std::string> options;
      std::vector<std::pair<std::string, std::string>> games_;
      for (const auto& m : saved) {
        options.push_back(str(kindOf(str(m, "kind")), "name") + " with " + name(str(m, "characterId")));
        games_.push_back({str(m, "kind"), str(m, "characterId")});
      }
      pick("Continue which game?", options, -1, [this, games_](int i) {
        held = nullptr;
        act("gameResume", {{"kind", games_[i].first}, {"characterId", games_[i].second}});
      });
      return;
    }
    y += 44;
    if (!opponent.empty() && character(opponent)) {
      ui::text("What will you play with " + name(opponent) + "?  Playing raises their affection.", 204, y, 17, ui::theme.text);
      y += 28;
      int x = 204;
      for (const auto& k : kinds) {
        const std::string id = str(k, "id");
        bool kept = false;
        for (const auto& m : saved) kept = kept || (str(m, "kind") == id && str(m, "characterId") == opponent);
        if (ui::button("play:" + id, {x, y, 206, 42}, str(k, "name"), {true, true, false, 16, ""})) {
          const std::string who = opponent, kind = id;
          if (!kept) return start(kind, who);
          pick("There is a saved game of " + str(k, "name") + ".", {"Continue it", "Start over (the saved game is thrown away)"}, 0, [this, kind, who, start](int i) {
            held = nullptr;
            if (i == 0) act("gameResume", {{"kind", kind}, {"characterId", who}});
            else start(kind, who);
          });
          return;
        }
        ui::wrapped(kept ? "Saved game: press to continue." : str(k, "about") + " Win: " + std::to_string(num(k, "gold")) + " gold.", x + 2, y + 48, 202, 13,
                    ui::theme.muted);
        x += 214;
      }
      y += 100;
    } else {
      ui::text("Pick who to play with. Playing raises their affection.", 204, y, 17, ui::theme.muted);
      y += 34;
    }
    const int per = opponent.empty() ? 12 : 6, total = static_cast<int>(ids.size());
    pager(total, per);
    for (int i = page * per; i < total && i < page * per + per; i++) {
      int k = i - page * per;
      const std::string id = ids[i].get<std::string>();
      const json* ch = character(id);
      const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
      if (!c) continue;
      SDL_Rect r{204 + (k % 6) * 178, y + (k / 6) * 232, 168, 222};
      moving = opponent;
      if (tile("opp:" + id, r, *c, str(*c, "name") + " · " + std::to_string(num(*ch, "bond")) + " \xe2\x99\xa5")) {
        opponent = id, page = 0;
        if (!kinds.empty()) returnFocus = "play:" + str(kinds[0], "id");
      }
      moving.clear();
    }
    return;
  }

  // ---- A match ----
  const std::string kind = str(match, "kind"), over = str(match, "over"), who = str(match, "characterId");
  const json info = kindOf(kind);
  const json* ch = character(who);
  const json* c = ch ? card(str(*ch, "cardId")) : nullptr;
  if (!c) return;
  heading(str(info, "name"));
  const json& pos = list(match, "pos");

  if (kind == "stack" && !stack.is_object()) {
    attempt([&] { stack = js::call("stackView"); });
    stackPaused = true;
  }
  const bool stacking = kind == "stack" && stack.is_object();

  ui::box({204, 56, 220, 260}, ui::theme.card, ui::theme.border, 12, 2);
  art(str(*c, "art"), {207, 59, 214, 254});
  ui::text(str(*c, "name"), 204, 324, 19, ui::theme.text, 220, true);
  ui::text("Affection " + std::to_string(num(*ch, "bond")) + "/" + std::to_string(num(defs, "maxBond", 100)), 204, 350, 14, ui::theme.muted);
  ui::bar({204, 372, 220, 8}, num(*ch, "bond") / static_cast<double>(num(defs, "maxBond", 100)), ui::rgb(0xe0588f));
  int y = ui::wrapped("\"" + (stacking && over.empty() ? str(stack, "said") : str(match, "line")) + "\"", 204, 390, 222, 15, ui::theme.gold) + 10;
  y = std::max(y, 470);
  if (!over.empty()) {
    const std::string verdict = over == "won" ? "You won " + std::to_string(num(info, "gold")) + " gold." : over == "lost" ? "You lost." : "A draw.";
    ui::text(verdict, 204, y, 19, ui::theme.text, 230, true);
    if (ui::button("again", {204, y + 34, 220, 42}, "Play again", {true, true, false, 17, ""})) return start(kind, who);
    if (ui::button("leave", {204, y + 84, 220, 42}, "Back to games")) {
      stackStop();
      act("gameLeave");
      return;
    }
  } else {
    if (ui::button("save", {204, y, 220, 40}, "Save", {true, true, false, 17, ""})) {
      stackPaused = true;
      stackSync();
      act("gameSave");
      return;
    }
    auto quit = [this] {
      held = nullptr;
      // The board on screen is let go, so what was not saved is not kept.
      attempt([] { js::call("stackForget"); });
      stack = nullptr;
      stackPaused = true;
      act("gameExit");
    };
    if (ui::button("exit", {204, y + 48, 220, 40}, "Exit")) {
      stackPaused = true;
      stackSync();
      const json& unsaved = query("unsaved");
      if (unsaved.is_boolean() && unsaved.get<bool>()) sure("Exit without saving?", quit);
      else quit();
      return;
    }
    if (ui::button("giveup", {204, y + 96, 220, 40}, "Give up")) {
      stackPaused = true;
      sure("Really give up?", [this] {
        held = nullptr;
        stackSync();
        act("gameResign");
        stack = nullptr;
      });
      return;
    }
  }

  const json moves = query("gameMoves");
  // A new board of checkers starts the cursor on a piece of yours that can move.
  if (!over.empty()) seated.clear();
  else if ((kind == "checkers" || kind == "chinese") && !moves.empty() && (seated != kind + who || ui::focused().empty())) {
    seated = kind + who;
    ui::focus((kind == "checkers" ? "s:" : "h:") + std::to_string(num(moves[0], "from")));
  }
  auto move = [this](const json& m) {
    held = nullptr;
    act("gameMove", {{"move", m}});
  };
  if (over.empty() && !held.is_null() && back()) held = nullptr;
  // A new board takes the choice from the button that opened it.
  if ((kind == "chess" || kind == "checkers") && over.empty() && moves.is_array() && !moves.empty()) {
    const std::string at = ui::focused();
    if (at.empty() || at == "again" || at.compare(0, 5, "play:") == 0) ui::focus("s:" + std::to_string(num(moves[0], "from")));
  }
  const json& last = list(match, "last");
  auto moved = [&](int i) { return std::find(last.begin(), last.end(), i) != last.end(); };

  // ---- Chess and checkers ----
  if (kind == "chess" || kind == "checkers") {
    const json& board = list(pos, "board");
    const bool chess = kind == "chess";
    // Checkers: what is held is the piece and the landings so far.
    const int from = held.is_array() && !held.empty() ? held[0].get<int>() : -1;
    std::vector<int> path;
    if (from >= 0)
      for (size_t i = 1; i < held.size(); i++) path.push_back(held[i].get<int>());
    std::set<int> targets;
    std::vector<json> open;
    for (const auto& m : moves) {
      if (num(m, "from", -1) != from) continue;
      if (chess) {
        targets.insert(num(m, "to"));
        continue;
      }
      const json& steps = list(m, "path");
      bool fits = steps.size() > path.size();
      for (size_t i = 0; fits && i < path.size(); i++) fits = steps[i].get<int>() == path[i];
      if (!fits) continue;
      open.push_back(m);
      // A jump chain can be finished in one go as well as landing by landing.
      targets.insert(steps[path.size()].get<int>());
      targets.insert(steps.back().get<int>());
    }
    static const char* GLYPH[] = {"k", "\xe2\x99\x9a", "q", "\xe2\x99\x9b", "r", "\xe2\x99\x9c", "b", "\xe2\x99\x9d", "n", "\xe2\x99\x9e", "p", "\xe2\x99\x9f"};
    const int cell = 78, left = 500, top = 56;
    for (int i = 0; i < 64 && i < static_cast<int>(board.size()); i++) {
      SDL_Rect r{left + (i % 8) * cell, top + (i / 8) * cell, cell, cell};
      const std::string piece = board[i].get<std::string>(), id = "s:" + std::to_string(i);
      const bool dark = ((i >> 3) + (i & 7)) % 2 == 1;
      SDL_Color colour = ui::rgb(dark ? 0x7a5a78 : 0xe8d8d0);
      if (moved(i)) colour = ui::rgb(dark ? 0x9a7a40 : 0xf0dc90);
      if (i == from || std::find(path.begin(), path.end(), i) != path.end()) colour = ui::rgb(0xe0588f);
      ui::fill(r, colour);
      bool hit = ui::area(id, r, over.empty());
      if (targets.count(i)) ui::round({r.x + cell / 2 - 12, r.y + cell / 2 - 12, 24, 24}, ui::rgb(0x3fbf7f), 12);
      if (!piece.empty()) {
        if (chess) {
          const bool white = isupper(static_cast<unsigned char>(piece[0]));
          const char* glyph = "";
          for (int k = 0; k < 12; k += 2)
            if (GLYPH[k][0] == tolower(static_cast<unsigned char>(piece[0]))) glyph = GLYPH[k + 1];
          const int x = r.x + (cell - ui::textWidth(glyph, 60)) / 2;
          for (int dx = -2; dx <= 2; dx += 2)
            for (int dy = -2; dy <= 2; dy += 2) ui::text(glyph, x + dx, r.y + 6 + dy, 60, ui::rgb(white ? 0x222028 : 0xf4f0f8));
          ui::text(glyph, x, r.y + 6, 60, ui::rgb(white ? 0xffffff : 0x222028));
        } else {
          const bool mine = tolower(static_cast<unsigned char>(piece[0])) == 'r';
          ui::round({r.x + 10, r.y + 10, cell - 20, cell - 20}, ui::rgb(mine ? 0x222028 : 0xffffff), (cell - 20) / 2);
          ui::round({r.x + 13, r.y + 13, cell - 26, cell - 26}, ui::rgb(mine ? 0xfaf6f8 : 0x3a3044), (cell - 26) / 2);
          if (isupper(static_cast<unsigned char>(piece[0]))) ui::centered("\xe2\x98\x85", {r.x, r.y, cell, cell}, 34, ui::rgb(0xd9a520), true);
        }
      }
      ui::outline(id, {r.x + 4, r.y + 4, cell - 8, cell - 8});
      if (!hit) continue;
      if (targets.count(i) && chess) {
        const std::string p = promo == "knight" ? "n" : promo.substr(0, 1);
        return move({{"from", from}, {"to", i}, {"promo", p}});
      }
      if (targets.count(i)) {
        // A landing on the way is remembered; the end of a chain makes the move.
        std::vector<int> so = path;
        so.push_back(i);
        for (const auto& m : open) {
          const json& steps = list(m, "path");
          if (steps.size() == so.size() && std::equal(so.begin(), so.end(), steps.begin(), [](int a, const json& b) { return b.get<int>() == a; }))
            return move({{"from", from}, {"path", steps}});
        }
        bool onTheWay = false;
        for (const auto& m : open) onTheWay = onTheWay || list(m, "path")[path.size()].get<int>() == i;
        if (!onTheWay)
          for (const auto& m : open)
            if (list(m, "path").back().get<int>() == i) return move({{"from", from}, {"path", list(m, "path")}});
        json next = json::array({from});
        for (int s : so) next.push_back(s);
        held = next;
        return;
      }
      held = nullptr;
      for (const auto& m : moves)
        if (num(m, "from", -1) == i) held = json::array({i});
      return;
    }
    if (chess) {
      ui::wrapped("A pawn that crosses becomes", 1134, 56, 136, 12, ui::theme.muted);
      chooser("promo", {1134, 90, 136, 36}, "", {"queen", "rook", "bishop", "knight"}, promo, "", [this](const std::string& v) { promo = v; });
    }
    ui::text("Press a piece, then where it goes. " + std::string(chess ? "You play white." : "Jumps must be taken."), left, 692, 15, ui::theme.muted);
    return;
  }

  // ---- Chinese checkers ----
  if (kind == "chinese") {
    const json holes = query("holes");
    const json& board = list(pos, "board");
    const int from = held.is_number() ? held.get<int>() : -1;
    std::set<int> targets;
    for (const auto& m : moves)
      if (num(m, "from", -1) == from) targets.insert(num(m, "to"));
    for (int i = 0; i < static_cast<int>(holes.size()) && i < static_cast<int>(board.size()); i++) {
      const int hx = num(holes[i], "x"), hy = num(holes[i], "y"), hz = num(holes[i], "z");
      SDL_Rect r{470 + static_cast<int>((hx - hy + 12) / 26.0 * 760), 56 + static_cast<int>((hz + 8) / 17.0 * 630), 34, 34};
      const std::string peg = board[i].get<std::string>(), id = "h:" + std::to_string(i);
      bool hit = ui::area(id, r, over.empty());
      SDL_Color colour = hz >= 5 || hz <= -5 ? ui::theme.border : ui::theme.line;
      if (targets.count(i)) colour = ui::rgb(0x3fbf7f);
      if (moved(i)) colour = ui::rgb(0xd9a520);
      if (i == from) colour = ui::rgb(0xe0588f);
      ui::round(r, colour, 17);
      if (!peg.empty()) ui::round({r.x + 6, r.y + 6, 22, 22}, ui::rgb(peg == "r" ? 0xffffff : 0x4a89d9), 11);
      ui::outline(id, r);
      if (!hit) continue;
      if (targets.count(i)) return move({{"from", from}, {"to", i}});
      held = nullptr;
      for (const auto& m : moves)
        if (num(m, "from", -1) == i) held = i;
      return;
    }
    ui::text("Your pegs are white. Race them to the far point.", 470, 692, 15, ui::theme.muted);
    return;
  }

  // ---- Solitaire ----
  if (kind == "solitaire") {
    static const char* RANKS[] = {"A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"};
    static const char* SUITS[] = {"\xe2\x99\xa0", "\xe2\x99\xa5", "\xe2\x99\xa6", "\xe2\x99\xa3"};
    const int w = 96, h = 112, left = 500, gapx = 108;
    auto same = [this](const json& from) { return held.is_object() && held == from; };
    auto legal = [&](const json& from, const json& to) {
      for (const auto& m : moves)
        if (m["from"] == from && m["to"] == to) return true;
      return false;
    };
    // Draws one card or gap; true when pressed. A negative card is face down.
    auto draw = [&](const std::string& id, SDL_Rect r, int cardNumber, const std::string& blank, bool chosen, bool reach) {
      bool hit = ui::area(id, reach ? r : SDL_Rect{r.x, r.y, r.w, r.h}, over.empty());
      ui::box(r, ui::rgb(cardNumber >= 0 ? 0xfaf7f2 : cardNumber == -2 ? 0x2a2433 : 0x6d4a7e), ui::rgb(chosen ? 0xe0588f : 0x8a7a92), 8, chosen ? 4 : 1);
      if (cardNumber >= 0) {
        const int suit = cardNumber / 13;
        const SDL_Color ink = ui::rgb(suit == 1 || suit == 2 ? 0xc0303c : 0x222028);
        ui::text(std::string(RANKS[cardNumber % 13]) + SUITS[suit], r.x + 8, r.y + 5, 22, ink, 0, true);
      } else if (!blank.empty()) {
        ui::centered(blank, r, 26, ui::theme.muted, true);
      }
      ui::outline(id, r);
      return hit;
    };
    auto press = [&](const json& from, const json& to) {
      if (held.is_object() && !to.is_null() && legal(held, to)) {
        move({{"from", held}, {"to", to}});
        return true;
      }
      // Pressing the same card twice sends it to its foundation.
      if (!from.is_null() && same(from) && legal(from, {{"pile", "home"}})) {
        move({{"from", from}, {"to", {{"pile", "home"}}}});
        return true;
      }
      held = from.is_null() || same(from) ? json() : from;
      return false;
    };
    const json& stock = list(pos, "stock");
    const json& waste = list(pos, "waste");
    const json& home = list(pos, "home");
    const json& columns = list(pos, "columns");
    if (draw("stock", {left, 56, w, h}, stock.empty() ? -2 : -1, stock.empty() ? "\xe2\x86\xbb" : std::to_string(stock.size()), false, false) || (in.alt && over.empty()))
      return move({{"draw", true}});
    const json fromWaste = {{"pile", "waste"}};
    if (draw("waste", {left + gapx, 56, w, h}, waste.empty() ? -2 : waste.back().get<int>(), "", same(fromWaste), false)) {
      press(waste.empty() ? json() : fromWaste, json());
      return;
    }
    for (int i = 0; i < 4 && i < static_cast<int>(home.size()); i++) {
      const json from = {{"pile", "home"}, {"i", i}};
      if (draw("home:" + std::to_string(i), {left + (3 + i) * gapx, 56, w, h}, home[i].empty() ? -2 : home[i].back().get<int>(), SUITS[i], same(from), false)) {
        press(home[i].empty() ? json() : from, {{"pile", "home"}});
        return;
      }
    }
    for (int i = 0; i < 7 && i < static_cast<int>(columns.size()); i++) {
      const json& down = list(columns[i], "down");
      const json& up = list(columns[i], "up");
      const json to = {{"pile", "column"}, {"i", i}};
      const int x = left + i * gapx;
      int cy = 182;
      for (size_t n = 0; n < down.size(); n++) {
        ui::box({x, cy, w, h}, ui::rgb(0x6d4a7e), ui::rgb(0x8a7a92), 8, 1);
        cy += 11;
      }
      for (int n = 0; n < static_cast<int>(up.size()); n++) {
        const json from = {{"pile", "column"}, {"i", i}, {"count", static_cast<int>(up.size()) - n}};
        const std::string id = "col:" + std::to_string(i) + ":" + std::to_string(n);
        const bool lastOne = n + 1 == static_cast<int>(up.size());
        // Only the strip that shows can be touched on a card under another.
        SDL_Rect r{x, cy + n * 27, w, h};
        bool hit = ui::area(id, {r.x, r.y, r.w, lastOne ? r.h : 27}, over.empty());
        const int number = up[n].get<int>(), suit = number / 13;
        const bool chosen = same(from);
        ui::box(r, ui::rgb(0xfaf7f2), ui::rgb(chosen ? 0xe0588f : 0x8a7a92), 8, chosen ? 4 : 1);
        ui::text(std::string(RANKS[number % 13]) + SUITS[suit], r.x + 8, r.y + 3, 21, ui::rgb(suit == 1 || suit == 2 ? 0xc0303c : 0x222028), 0, true);
        ui::outline(id, {r.x, r.y, r.w, lastOne ? r.h : 27});
        if (hit) {
          press(from, to);
          return;
        }
      }
      if (up.empty() && draw("gap:" + std::to_string(i), {x, cy, w, h}, -2, "", false, false)) {
        press(json(), to);
        return;
      }
    }
    ui::text("Press a card, then where it goes. Press it twice for its foundation. You win once every card is face up. " +
                 std::string(pad::name(pad::Button::Alt)) + " draws.", left, 694, 14, ui::theme.muted, 770);
    return;
  }

  // ---- Waifu Stack-Off ----
  if (!stacking) return;
  const bool finished = !over.empty();
  if (!finished && !stackPaused) {
    // The pad and keys belong to the blocks while they fall.
    auto does = [this](const char* what) { attempt([&] { stack = js::call("stackDo", what); }); };
    if (in.dx < 0) does("left");
    if (in.dx > 0) does("right");
    if (in.dy < 0 || in.accept) does("turn");
    if (in.dy > 0) does("down");
    if (in.alt) does("drop");
    if (back() || in.pause) {
      stackPaused = true;
      ui::focus("stock"); // so that A resumes
    }
    ui::take();
    const Uint32 now = SDL_GetTicks();
    const int passed = std::min<Uint32>(100, now - stackAt);
    stackAt = now;
    if (!stackPaused && passed > 0) {
      attempt([&] { stack = js::call("stackTick", passed); });
      if (flag(stack, "over")) {
        stackPaused = true;
        json posNow;
        attempt([&] { posNow = js::call("stackPos"); });
        act("gameMove", {{"move", {{"pos", posNow}}}});
        return;
      }
      if (flag(stack, "due")) stackSync();
    }
  } else if (!finished && (in.pause || in.alt)) {
    stackPaused = false;
    stackAt = SDL_GetTicks();
  }
  const int size = 33, wide = num(stack, "wide", 9), tall = num(stack, "tall", 17), heartAt = num(stack, "heartAt", 10);
  auto square = [&](int x, int y_, int value, int alpha) {
    SDL_Color colour = ui::rgb(BLOCKS[(value % heartAt) % 8], alpha);
    ui::round({x + 1, y_ + 1, size - 2, size - 2}, colour, alpha == 255 ? 8 : 0);
    if (value > heartAt) ui::centered("\xe2\x99\xa5", {x, y_, size, size}, 22, ui::rgb(0xffffff), true);
  };
  auto side = [&](const json& s, int x, const std::string& label) {
    ui::text(label + ": " + std::to_string(num(s, "score")) + (flag(s, "dead") ? " (out)" : ""), x, 54, 18, ui::theme.text, 0, true);
    const int top = 82;
    ui::fill({x, top, wide * size, tall * size}, ui::rgb(0x000000));
    const json& board = list(s, "board");
    for (int i = 0; i < static_cast<int>(board.size()); i++)
      if (board[i].get<int>()) square(x + (i % wide) * size, top + (i / wide) * size, board[i].get<int>(), 255);
    for (const auto& cellAt : list(s, "ghost")) square(x + cellAt[0].get<int>() * size, top + cellAt[1].get<int>() * size, num(s, "kind") + 1, 70);
    int k = 0;
    for (const auto& cellAt : list(s, "cells")) {
      square(x + cellAt[0].get<int>() * size, top + cellAt[1].get<int>() * size, num(s, "kind") + 1 + (k == num(s, "heart", -1) ? heartAt : 0), 255);
      k++;
    }
  };
  const json you = stack.value("you", json::object()), them = stack.value("them", json::object());
  side(you, 456, "You");
  side(them, 973, "Them");
  const int left = num(stack, "left");
  char clock[32];
  snprintf(clock, sizeof clock, "%d:%02d", left / 60, left % 60);
  ui::centered(clock, {770, 90, 190, 40}, 30, ui::theme.text, true);
  ui::centered(stackPaused && !finished ? "paused" : "", {770, 134, 190, 24}, 15, ui::theme.muted);
  ui::centered("Next", {770, 170, 190, 24}, 15, ui::theme.muted);
  int k = 0;
  for (const auto& cellAt : list(you, "next")) {
    SDL_Color colour = ui::rgb(BLOCKS[(num(you, "nextKind") + 1) % 8]);
    ui::round({833 + cellAt[0].get<int>() * 22, 200 + cellAt[1].get<int>() * 22, 20, 20}, colour, 5);
    if (k++ == num(you, "nextHeart", -1)) ui::text("\xe2\x99\xa5", 836 + cellAt[0].get<int>() * 22, 201 + cellAt[1].get<int>() * 22, 15, ui::rgb(0xffffff));
  }
  if (finished) return;
  if (ui::button("stock", {780, 290, 170, 46}, stackPaused ? (num(stack, "ms") ? "Resume" : "Start") : "Pause", {true, true, false, 19, ""})) {
    stackPaused = !stackPaused;
    stackAt = SDL_GetTicks();
  }
  const char* presses[][2] = {{"left", "\xe2\x97\x80 Left"}, {"turn", "Turn"}, {"right", "Right \xe2\x96\xb6"}, {"down", "Down"}, {"drop", "Drop"}};
  for (int i = 0; i < 5; i++)
    if (ui::button(std::string("do:") + presses[i][0], {780, 352 + i * 52, 170, 44}, presses[i][1], {!stackPaused, false, false, 16, ""})) {
      attempt([&] { stack = js::call("stackDo", presses[i][0]); });
    }
  const std::string help = pad::style() == pad::Style::Keyboard
                               ? "Arrows move, up turns, Space drops, P pauses and resumes."
                               : "Left and right move, " + std::string(pad::name(pad::Button::Accept)) + " or up turns, " + pad::name(pad::Button::Alt) +
                                     " drops, " + pad::name(pad::Button::Back) + " or " + pad::name(pad::Button::Start) +
                                     " pauses, " + pad::name(pad::Button::Alt) + " or " + pad::name(pad::Button::Start) + " resumes.";
  ui::wrapped(help + " Rows with hearts score more.", 204, 640, 236, 12, ui::theme.muted);
}
