// Other languages. Screens are written in English; the words are swapped as they
// are drawn, from plain text files keyed by the English (assets/lang-es.txt, or a
// player's own lang/xx.txt in the data folder). Anything not listed stays English.
#pragma once
#include <string>
#include <utility>
#include <vector>

#include "../third_party/json.hpp"

namespace i18n {

// Reads the chosen language, or the system's on the first run.
void init(const std::string& assets, const std::string& data);
std::vector<std::pair<std::string, std::string>> languages(); // code and own name; English first
std::string current();
void choose(const std::string& code); // remembered in the data folder

const std::string& tr(const std::string& text);
bool translated(const std::string& text); // false for English and for the player's own words
// Names the player wrote, found in the game's data, are never translated.
void forget();
void protect(const nlohmann::json& data);
void report(const char* what, const std::string& text); // to OWL_I18N_LOG, for testing

}
