// Music and sounds for visual novels: one looping track and short effects.
#pragma once
#include <string>

namespace audio {

bool playable(const std::string& file); // whether the sound is in a form that can be read
void music(const std::string& file, float fade); // "" fades out what is playing
void sfx(const std::string& file);
void volume(float level); // 0 to 1
void stop();              // everything, at once

}
