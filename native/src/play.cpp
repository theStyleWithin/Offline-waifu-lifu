// Quests, prize wheels and battles.
#include <algorithm>
#include <cmath>

#include "app.hpp"

void App::quests() {
  heading("Quests");
  ui::text("No timers and nothing expires. Each claim raises the next goal.", 204, 54, 16, ui::theme.muted);
  const json rows = query("quests");
  int y = 82;
  for (const auto& q : rows) {
    const std::string id = str(q, "id");
    const json* item = q.contains("item") && q["item"].is_string() ? this->item(str(q, "item")) : nullptr;
    const bool ready = flag(q, "ready");
    ui::round({204, y, 1064, 50}, ui::theme.card, 10);
    ui::text(ready ? "\xf0\x9f\x8e\x81" : "\xf0\x9f\x93\x9c", 214, y + 12, 24, ui::theme.text);
    ui::text(str(q, "name"), 254, y + 6, 17, ui::theme.text, 300, true);
    ui::text(std::to_string(num(q, "have")) + " / " + std::to_string(num(q, "goal")) + " · " + std::to_string(num(q, "gold")) + " gold" +
                 (item ? " and " + str(*item, "name") : ""),
             254, y + 29, 14, ui::theme.muted, 420);
    ui::bar({690, y + 20, 420, 10}, num(q, "have") / static_cast<double>(std::max(1, num(q, "goal", 1))), ui::theme.accent);
    if (ui::button("claim:" + id, {1130, y + 8, 124, 34}, "Claim", {ready, ready, false, 16, ""})) {
      act("claim", {{"questId", id}});
      return;
    }
    y += 56;
  }
}

static const unsigned SLICE_COLORS[] = {0x8f6fd1, 0x4a89d9, 0xe0588f, 0x4fae8a, 0xd99a3d};

void App::wheels() {
  heading("Prize Wheels");
  const json& daily = list(defs, "daily");
  const json claimedDaily = state.value("daily", json::object());
  const int next = daily.empty() ? 0 : num(claimedDaily, "count") % static_cast<int>(daily.size());
  const bool claimed = str(claimedDaily, "last") == day;
  auto prizeIcon = [this](const std::string& prize) {
    const json* it = item(prize);
    return prize == "gold" || !it ? std::string("\xf0\x9f\xaa\x99") : str(*it, "icon");
  };
  auto prizeName = [this](const std::string& prize, int n) {
    const json* it = item(prize);
    return prize == "gold" || !it ? std::to_string(n) + " gold" : std::to_string(n) + " × " + str(*it, "name");
  };
  for (int i = 0; i < static_cast<int>(daily.size()); i++) {
    SDL_Rect r{204 + i * 180, 50, 172, 66};
    ui::box(r, ui::theme.card, i == next ? ui::theme.accent : ui::theme.card, 10, 2);
    ui::text("Day " + std::to_string(i + 1), r.x + 10, r.y + 6, 13, ui::theme.muted);
    int y = r.y + 24;
    for (const auto& p : daily[i]) {
      const std::string prize = p[0].get<std::string>();
      ui::text(prizeIcon(prize) + " " + prizeName(prize, p[1].get<int>()), r.x + 8, y, 13, ui::theme.text, r.w - 12);
      y += 19;
    }
  }
  if (ui::button("daily", {1110, 62, 160, 42}, claimed ? "Claimed today" : "Claim day " + std::to_string(next + 1), {!claimed, true, false, 16, ""})) {
    act("claimDaily");
    return;
  }
  ui::text("One free reward a day. Missing days costs nothing. The odds are listed; party Luck raises the rare ones. On average a spin pays back less than it costs.",
           204, 124, 14, ui::theme.muted, 1066);

  // A spin was decided and saved before the wheel moved; this only shows it.
  const double length = 2200;
  double progress = spinning.empty() ? 1 : std::min(1.0, (SDL_GetTicks() - spinStart) / length);
  const json odds = query("wheels");
  const json& wheelList = list(defs, "wheels");
  const bool animations = flag(query("settings"), "animations");
  for (int w = 0; w < static_cast<int>(wheelList.size()) && w < static_cast<int>(odds.size()); w++) {
    const json& wheel = wheelList[w];
    const std::string id = str(wheel, "id");
    const int x = 204 + w * 540, cost = num(wheel, "cost");
    double total = 0;
    for (const auto& v : odds[w]) total += v.get<double>();
    std::vector<double> widths;
    for (const auto& v : odds[w]) widths.push_back(v.get<double>() / total * 360);
    std::vector<SDL_Color> colors;
    for (size_t i = 0; i < widths.size(); i++) colors.push_back(ui::rgb(SLICE_COLORS[i % 5]));
    double turn = angle[id];
    if (spinning == id && progress < 1) {
      double eased = 1 - std::pow(1 - progress, 3);
      turn = spinFrom + (angle[id] - spinFrom) * eased;
    }
    ui::text(str(wheel, "name"), x, 150, 20, ui::theme.text, 0, true);
    SDL_Rect disc{x, 192, 280, 280};
    ui::pie(id, disc, widths, colors, turn);
    double start = 0;
    const json& slices = list(wheel, "slices");
    for (size_t i = 0; i < widths.size() && i < slices.size(); i++) {
      double a = (start + widths[i] / 2 + turn) * 3.14159265358979 / 180;
      ui::text(prizeIcon(str(slices[i], "prize")), x + 140 + static_cast<int>(std::sin(a) * 100) - 11, 332 - static_cast<int>(std::cos(a) * 100) - 11, 20,
               ui::theme.text);
      start += widths[i];
    }
    ui::fill({x + 134, 182, 12, 18}, ui::theme.text);
    ui::fill({x + 137, 200, 6, 8}, ui::theme.text);
    for (int t = 0; t < 2; t++) {
      const int times = t ? 10 : 1;
      if (ui::button("spin:" + id + std::to_string(times), {x + t * 142, 486, 138, 42},
                     "Spin " + std::to_string(times) + " · " + std::to_string(cost * times) + "g",
                     {progress >= 1 && num(state, "gold") >= cost * times, true, false, 15, ""})) {
        json result;
        if (act("spin", {{"wheelId", id}, {"times", times}}, &result)) {
          const int last = num(result, "last");
          double before = 0;
          for (int i = 0; i < last && i < static_cast<int>(widths.size()); i++) before += widths[i];
          spinFrom = angle[id];
          angle[id] = spinFrom - std::fmod(spinFrom, 360) + 1800 - (before + (last < static_cast<int>(widths.size()) ? widths[last] / 2 : 0));
          spinMessage = str(result, "message");
          if (times == 1 && animations) {
            spinning = id;
            spinStart = SDL_GetTicks();
          } else {
            say(spinMessage);
          }
        }
        return;
      }
    }
    int y = 192;
    for (size_t i = 0; i < widths.size() && i < slices.size(); i++) {
      char percent[16];
      snprintf(percent, sizeof percent, "%.1f%%", widths[i] / 3.6);
      ui::fill({x + 294, y + 3, 10, 10}, colors[i]);
      ui::text(prizeIcon(str(slices[i], "prize")) + " " + prizeName(str(slices[i], "prize"), num(slices[i], "quantity")) + ": " + percent, x + 310, y, 14,
               ui::theme.text, 225);
      y += 26;
    }
  }
  if (!spinning.empty() && progress >= 1) {
    spinning.clear();
    say(spinMessage);
  }
}

void App::battle() {
  const json battle = state.value("battle", json());
  if (!battle.is_object()) {
    heading("Battle");
    const int best = num(state, "stage");
    ui::text("Highest stage cleared: " + std::to_string(best) + ". Everyone is healed after each fight. Town defense cuts the damage you take.", 204, 56, 16,
             ui::theme.muted, 1060);
    bool team = false;
    for (const auto& id : list(state, "party")) team = team || id.is_string();
    if (!team) {
      ui::text("Put someone in your party first.", 204, 90, 18, ui::theme.text);
      if (ui::button("toparty", {204, 126, 200, 44}, "Open My Party", {true, true, false, 18, ""})) show("party");
      return;
    }
    int stage = std::max(1, std::min(battleStage ? battleStage : best + 1, best + 1));
    if (ui::button("stage:down", {204, 92, 56, 46}, "-", {stage > 1, false, false, 24, ""})) battleStage = stage - 1;
    ui::centered("Stage " + std::to_string(stage) + (stage % 5 == 0 ? " (boss)" : ""), {268, 92, 200, 46}, 20, ui::theme.text, true);
    if (ui::button("stage:up", {476, 92, 56, 46}, "+", {stage < best + 1, false, false, 24, ""})) battleStage = stage + 1;
    if (ui::button("fight", {552, 92, 200, 46}, "Fight \xe2\x96\xb8", {true, true, false, 20, ""})) {
      battleStage = 0;
      act("battleStart", {{"stage", stage}});
      return;
    }
    ui::text("What each element is strong against", 204, 170, 20, ui::theme.text, 0, true);
    int y = 204;
    for (const auto& [name, against] : list(defs, "strong").items()) {
      if (against.empty()) continue;
      std::string line = name + ":";
      for (const auto& a : against) line += " " + a.get<std::string>() + (&a == &against.back() ? "" : ",");
      ui::text(line, 204, y, 17, ui::theme.muted);
      y += 30;
    }
    return;
  }
  const int stage = num(battle, "stage"), active = num(battle, "active"), target = num(battle, "target"), pp = num(defs, "pp", 5);
  heading("Stage " + std::to_string(stage));
  const json& team = list(battle, "team");
  const json& foes = list(battle, "foes");
  if (active >= static_cast<int>(team.size()) || target >= static_cast<int>(foes.size())) return;
  const json you = team[active], them = foes[target];
  auto side = [&](int x, const json& who, const std::string& under) {
    ui::text(str(who, "name"), x, 352, 18, ui::theme.text, 280, true);
    ui::text(under, x, 378, 14, ui::theme.muted, 280);
    ui::text("HP " + std::to_string(num(who, "hp")) + "/" + std::to_string(num(who, "maxHp")), x, 400, 14, ui::theme.text);
    const double part = num(who, "hp") / static_cast<double>(std::max(1, num(who, "maxHp", 1)));
    ui::bar({x, 420, 280, 12}, part, part > 0.3 ? ui::rgb(0x4fae8a) : ui::rgb(0xd9534f));
  };
  ui::box({204, 56, 280, 288}, ui::theme.card, ui::theme.border, 12, 2);
  art(str(you, "art"), {207, 59, 274, 282});
  side(204, you, str(you, "element") + " · PP " + std::to_string(num(you, "pp")) + "/" + std::to_string(pp) + (flag(you, "poisoned") ? " · poisoned" : ""));
  ui::centered("VS", {484, 170, 80, 40}, 24, ui::theme.gold, true);
  ui::box({564, 56, 280, 288}, ui::theme.card, ui::theme.border, 12, 2);
  ui::text(str(them, "icon"), 624, 116, 156, ui::theme.text);
  int left = 0;
  for (const auto& f : foes) left += num(f, "hp") > 0;
  side(564, them, str(them, "element") + " · " + std::to_string(left) + " left");
  // What has happened, newest at the bottom.
  ui::round({860, 56, 410, 376}, ui::theme.panel, 12);
  const json& log = list(battle, "log");
  int y = 68;
  for (size_t i = log.size() > 9 ? log.size() - 9 : 0; i < log.size() && y < 400; i++) y = ui::wrapped(log[i].get<std::string>(), 872, y, 388, 14, ui::theme.text) + 4;

  const std::string over = str(battle, "over");
  if (!over.empty()) {
    std::string text = over == "lost" ? "Your team was beaten. Nothing is lost." : "You left the fight.";
    if (over == "won") {
      const json won = query("rewards", stage);
      const json* prize = won.contains("item") && won["item"].is_string() ? item(str(won, "item")) : nullptr;
      text = "Victory! " + std::to_string(num(won, "gold")) + " gold and " + std::to_string(num(won, "xp")) + " XP each" + (prize ? ", plus " + str(*prize, "name") : "") + ".";
    }
    ui::text(text, 204, 456, 21, ui::theme.text, 1060, true);
    if (ui::button("continue", {204, 496, 220, 46}, "Continue", {true, true, false, 20, ""})) act("battleEnd");
    return;
  }
  auto send = [this](const json& args) { act("battleMove", args); };
  const std::string skill = (str(you, "element") == "None" ? std::string("Power") : str(you, "element")) + " skill";
  if (!ui::shown("strike")) ui::focus("strike"); // a fight opens on an attack
  if (ui::button("strike", {204, 450, 180, 48}, "Strike", {true, true, false, 19, ""})) return send({{"move", "strike"}});
  if (ui::button("skill", {394, 450, 220, 48}, skill, {num(you, "pp") > 0, true, false, 19, ""})) return send({{"move", "skill"}});
  if (ui::button("guard", {624, 450, 130, 48}, "Guard")) return send({{"move", "guard"}});
  if (ui::button("flee", {764, 450, 120, 48}, "Flee")) return send({{"move", "flee"}});
  int x = 204;
  for (const auto& it : list(defs, "items")) {
    const std::string id = str(it, "id");
    if (str(it, "kind") != "combat" || !owned(id)) continue;
    if (ui::button("use:" + id, {x, 508, 258, 42}, str(it, "icon") + " " + str(it, "name") + " (" + std::to_string(owned(id)) + ")", {true, false, false, 16, ""}))
      return send({{"move", "item"}, {"itemId", id}});
    x += 266;
  }
  int k = 0;
  for (int i = 0; i < static_cast<int>(team.size()); i++) {
    if (i == active || num(team[i], "hp") <= 0) continue;
    if (ui::button("switch:" + std::to_string(i), {204 + (k % 3) * 356, 560 + (k / 3) * 50, 348, 42},
                   "Switch to " + str(team[i], "name") + " (" + std::to_string(num(team[i], "hp")) + " HP)", {true, false, false, 16, ""}))
      return send({{"move", "switch"}, {"index", i}});
    k++;
  }
}
