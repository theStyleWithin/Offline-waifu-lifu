#include "audio.hpp"

#include <SDL.h>

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <memory>
#include <vector>

#define DR_MP3_IMPLEMENTATION
#define DR_WAV_IMPLEMENTATION
#define DR_FLAC_IMPLEMENTATION
#include "audio/dr_flac.h"
#include "audio/dr_mp3.h"
#include "audio/dr_wav.h"
#define STB_VORBIS_NO_PUSHDATA_API
#include "audio/stb_vorbis.c"

namespace audio {
namespace {

struct Sound { std::vector<short> samples; int channels = 0, rate = 0; };
struct Voice { std::shared_ptr<Sound> sound; double at = 0; bool loop = false; float gain = 0, step = 0, target = 1; };

SDL_AudioDeviceID device = 0;
bool tried = false;
int outRate = 48000;
float level = 0.8f;
std::vector<Voice> voices;
std::string musicFile;

std::vector<unsigned char> readAll(const std::string& file) {
  std::vector<unsigned char> bytes;
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return bytes;
  unsigned char chunk[1 << 16];
  size_t got;
  while ((got = fread(chunk, 1, sizeof chunk, f)) > 0 && bytes.size() < (64u << 20)) bytes.insert(bytes.end(), chunk, chunk + got);
  fclose(f);
  return bytes;
}

int kindOf(const std::vector<unsigned char>& b) {
  if (b.size() < 12) return 0;
  if (!memcmp(b.data(), "OggS", 4)) return 1;
  if (!memcmp(b.data(), "RIFF", 4) && !memcmp(b.data() + 8, "WAVE", 4)) return 2;
  if (!memcmp(b.data(), "fLaC", 4)) return 3;
  if (!memcmp(b.data(), "ID3", 3) || (b[0] == 0xff && (b[1] & 0xe0) == 0xe0 && (b[1] & 0x06) == 0x02)) return 4;
  return 0;
}

std::shared_ptr<Sound> decode(const std::string& file) {
  const std::vector<unsigned char> b = readAll(file);
  auto out = std::make_shared<Sound>();
  auto keep = [&](const short* data, unsigned long long frames, int channels, int rate) {
    // Ten minutes is plenty for a track, and keeps a long one from filling the memory.
    frames = std::min<unsigned long long>(frames, static_cast<unsigned long long>(rate) * 600);
    out->samples.assign(data, data + frames * channels);
    out->channels = channels;
    out->rate = rate;
  };
  switch (kindOf(b)) {
    case 1: {
      int channels = 0, rate = 0;
      short* data = nullptr;
      int frames = stb_vorbis_decode_memory(b.data(), static_cast<int>(b.size()), &channels, &rate, &data);
      if (frames > 0) keep(data, frames, channels, rate);
      free(data);
      break;
    }
    case 2: {
      unsigned int channels = 0, rate = 0;
      drwav_uint64 frames = 0;
      short* data = drwav_open_memory_and_read_pcm_frames_s16(b.data(), b.size(), &channels, &rate, &frames, nullptr);
      if (data) keep(data, frames, channels, rate);
      drwav_free(data, nullptr);
      break;
    }
    case 3: {
      unsigned int channels = 0, rate = 0;
      drflac_uint64 frames = 0;
      short* data = drflac_open_memory_and_read_pcm_frames_s16(b.data(), b.size(), &channels, &rate, &frames, nullptr);
      if (data) keep(data, frames, channels, rate);
      drflac_free(data, nullptr);
      break;
    }
    case 4: {
      drmp3_config config{};
      drmp3_uint64 frames = 0;
      short* data = drmp3_open_memory_and_read_pcm_frames_s16(b.data(), b.size(), &config, &frames, nullptr);
      if (data) keep(data, frames, config.channels, config.sampleRate);
      drmp3_free(data, nullptr);
      break;
    }
  }
  return out->samples.empty() || out->channels < 1 || out->rate < 1 ? nullptr : out;
}

void mix(void*, Uint8* stream, int bytes) {
  short* out = reinterpret_cast<short*>(stream);
  const int frames = bytes / 4;
  std::vector<float> sum(static_cast<size_t>(frames) * 2, 0.f);
  for (auto& v : voices) {
    const Sound& s = *v.sound;
    const size_t length = s.samples.size() / s.channels;
    const double step = static_cast<double>(s.rate) / outRate;
    for (int i = 0; i < frames; i++) {
      if (v.at >= length) {
        if (!v.loop) break;
        v.at -= length;
      }
      if (v.gain != v.target) v.gain = v.step > 0 ? std::min(v.target, v.gain + v.step) : std::max(v.target, v.gain + v.step);
      const size_t at = static_cast<size_t>(v.at) * s.channels;
      sum[i * 2] += s.samples[at] * v.gain;
      sum[i * 2 + 1] += s.samples[at + (s.channels > 1 ? 1 : 0)] * v.gain;
      v.at += step;
    }
  }
  for (int i = 0; i < frames * 2; i++) out[i] = static_cast<short>(std::max(-32768.f, std::min(32767.f, sum[i] * level)));
  voices.erase(std::remove_if(voices.begin(), voices.end(),
                              [](const Voice& v) {
                                return (!v.loop && v.at >= v.sound->samples.size() / v.sound->channels) || (v.target == 0 && v.gain <= 0);
                              }),
               voices.end());
}

bool open() {
  if (tried) return device != 0;
  tried = true;
  if (SDL_InitSubSystem(SDL_INIT_AUDIO) != 0) return false;
  SDL_AudioSpec want{}, got{};
  want.freq = 48000;
  want.format = AUDIO_S16SYS;
  want.channels = 2;
  want.samples = 1024;
  want.callback = mix;
  device = SDL_OpenAudioDevice(nullptr, 0, &want, &got, 0);
  if (!device) return false;
  outRate = got.freq;
  SDL_PauseAudioDevice(device, 0);
  return true;
}

void add(Voice v) {
  SDL_LockAudioDevice(device);
  if (voices.size() < 16) voices.push_back(std::move(v));
  SDL_UnlockAudioDevice(device);
}

}

bool playable(const std::string& file) {
  std::vector<unsigned char> head(12);
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return false;
  head.resize(fread(head.data(), 1, head.size(), f));
  fclose(f);
  return kindOf(head) != 0;
}

void music(const std::string& file, float fade) {
  if (file == musicFile || !open()) return;
  musicFile = file;
  const float samples = std::max(1.f, fade * outRate);
  SDL_LockAudioDevice(device);
  for (auto& v : voices)
    if (v.loop) v.target = 0, v.step = -v.gain / samples - 1e-7f;
  SDL_UnlockAudioDevice(device);
  if (file.empty()) return;
  auto sound = decode(file);
  if (sound) add({sound, 0, true, 0, 0.9f / samples, 0.9f});
}

void sfx(const std::string& file) {
  if (!open()) return;
  auto sound = decode(file);
  if (sound) add({sound, 0, false, 0.9f, 0, 0.9f});
}

void volume(float v) { level = std::max(0.f, std::min(1.f, v)); }

void stop() {
  musicFile.clear();
  if (!device) return;
  SDL_LockAudioDevice(device);
  voices.clear();
  SDL_UnlockAudioDevice(device);
}

}
