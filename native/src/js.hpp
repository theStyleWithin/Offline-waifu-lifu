// The desktop game's own rules and save code, run by a small script engine (QuickJS).
#pragma once
#include <string>
#include "../third_party/json.hpp"

namespace js {
using json = nlohmann::json;

// `rules` is the packed script file. Throws std::runtime_error if it will not load.
void start(const std::string& rules, const std::string& tmpDir);
// Calls one function of the bridge. A refusal by the game is thrown with its message.
json callWith(const std::string& name, const json& args);
// Braces around a single json value would not make a list, so the list is built here.
template <class... A>
json call(const std::string& name, const A&... args) {
  json list = json::array();
  (list.push_back(args), ...);
  return callWith(name, list);
}
void stop();
}
