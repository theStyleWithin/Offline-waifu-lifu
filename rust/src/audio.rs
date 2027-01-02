//! Music and sounds for visual novels: one looping track and short effects.

use sdl2::audio::{AudioCallback, AudioDevice, AudioSpecDesired};
use std::io::{Cursor, Read};
use std::sync::Arc;

struct Sound {
    samples: Vec<i16>,
    channels: usize,
    rate: u32,
}

struct Voice {
    sound: Arc<Sound>,
    at: f64,
    looped: bool,
    gain: f32,
    step: f32,
    target: f32,
}

struct Mixer {
    voices: Vec<Voice>,
    level: f32,
    rate: i32,
}

impl AudioCallback for Mixer {
    type Channel = i16;
    fn callback(&mut self, out: &mut [i16]) {
        let mut sum = vec![0f32; out.len()];
        for v in &mut self.voices {
            let s = &v.sound;
            let length = s.samples.len() / s.channels;
            let step = s.rate as f64 / self.rate as f64;
            for pair in sum.chunks_exact_mut(2) {
                if v.at >= length as f64 {
                    if !v.looped {
                        break;
                    }
                    v.at %= length as f64; // one step can pass a very short sound many times
                }
                if v.gain != v.target {
                    v.gain = if v.step > 0.0 { v.target.min(v.gain + v.step) } else { v.target.max(v.gain + v.step) };
                }
                let at = v.at as usize * s.channels;
                pair[0] += s.samples[at] as f32 * v.gain;
                pair[1] += s.samples[at + usize::from(s.channels > 1)] as f32 * v.gain;
                v.at += step;
            }
        }
        for (to, from) in out.iter_mut().zip(&sum) {
            *to = (from * self.level).clamp(-32768.0, 32767.0) as i16;
        }
        self.voices.retain(|v| !((!v.looped && v.at >= (v.sound.samples.len() / v.sound.channels) as f64) || (v.target == 0.0 && v.gain <= 0.0)));
    }
}

#[derive(Default)]
pub struct Audio {
    device: Option<AudioDevice<Mixer>>,
    tried: bool,
    level: Option<f32>,
    music: String,
}

/// A file of more than this is not read further.
const MOST_BYTES: u64 = 64 << 20;

fn read_all(file: &str) -> Vec<u8> {
    let mut bytes = Vec::new();
    if let Ok(f) = std::fs::File::open(file) {
        let _ = f.take(MOST_BYTES).read_to_end(&mut bytes);
    }
    bytes
}

#[derive(PartialEq)]
enum Form {
    Ogg,
    Wav,
    Flac,
    Mp3,
    Other,
}

fn form_of(b: &[u8]) -> Form {
    if b.len() < 12 {
        Form::Other
    } else if b.starts_with(b"OggS") {
        Form::Ogg
    } else if b.starts_with(b"RIFF") && &b[8..12] == b"WAVE" {
        Form::Wav
    } else if b.starts_with(b"fLaC") {
        Form::Flac
    } else if b.starts_with(b"ID3") || (b[0] == 0xff && b[1] & 0xe0 == 0xe0 && b[1] & 0x06 == 0x02) {
        Form::Mp3
    } else {
        Form::Other
    }
}

/// Unpacks a piece at a time and stops at the cap, so a tiny file that claims hours of sound never
/// takes more memory than a real track. `read` adds a piece, and says false at the end.
fn take(channels: usize, rate: u32, mut read: impl FnMut(&mut Vec<i16>) -> bool) -> Option<Sound> {
    if !(1..=8).contains(&channels) || rate < 1 {
        return None;
    }
    // Ten minutes is plenty for a track; the second limit holds for absurd sample rates.
    let cap = (rate as u64 * 600).min(600 * 96000 * 2 / channels as u64) as usize * channels;
    let mut samples = Vec::new();
    while samples.len() < cap && read(&mut samples) {}
    samples.truncate(cap.min(samples.len() / channels * channels));
    (!samples.is_empty()).then_some(Sound { samples, channels, rate })
}

fn decode(file: &str) -> Option<Sound> {
    let b = read_all(file);
    match form_of(&b) {
        Form::Ogg => {
            let mut v = lewton::inside_ogg::OggStreamReader::new(Cursor::new(b)).ok()?;
            let (channels, rate) = (v.ident_hdr.audio_channels as usize, v.ident_hdr.audio_sample_rate);
            take(channels, rate, |to| match v.read_dec_packet_itl() {
                Ok(Some(piece)) => {
                    to.extend(piece);
                    true
                }
                _ => false,
            })
        }
        Form::Wav => {
            let mut wav = hound::WavReader::new(Cursor::new(b)).ok()?;
            let spec = wav.spec();
            let (channels, rate) = (spec.channels as usize, spec.sample_rate);
            if spec.sample_format == hound::SampleFormat::Float {
                let mut all = wav.samples::<f32>();
                take(channels, rate, |to| {
                    let before = to.len();
                    to.extend(all.by_ref().take(4096).map_while(Result::ok).map(|s| (s * 32767.0).clamp(-32768.0, 32767.0) as i16));
                    to.len() > before
                })
            } else {
                let bits = spec.bits_per_sample as i32;
                let mut all = wav.samples::<i32>();
                take(channels, rate, |to| {
                    let before = to.len();
                    to.extend(all.by_ref().take(4096).map_while(Result::ok).map(|s| to_16(s, bits)));
                    to.len() > before
                })
            }
        }
        Form::Flac => {
            let mut flac = claxon::FlacReader::new(Cursor::new(b)).ok()?;
            let info = flac.streaminfo();
            let bits = info.bits_per_sample as i32;
            let mut all = flac.samples();
            take(info.channels as usize, info.sample_rate, |to| {
                let before = to.len();
                to.extend(all.by_ref().take(4096).map_while(Result::ok).map(|s| to_16(s, bits)));
                to.len() > before
            })
        }
        Form::Mp3 => {
            let mut mp3 = nanomp3::SliceReader::<i16>::new(&b);
            let channels = mp3.channels()?.num() as usize;
            let rate = mp3.sample_rate();
            let mut piece = vec![0i16; 4096 * channels];
            take(channels, rate, |to| match mp3.read(&mut piece) {
                Ok(n) if n > 0 => {
                    to.extend_from_slice(&piece[..n]);
                    true
                }
                _ => false,
            })
        }
        Form::Other => None,
    }
}

fn to_16(s: i32, bits: i32) -> i16 {
    if bits > 16 {
        (s >> (bits - 16)) as i16
    } else {
        (s << (16 - bits)) as i16
    }
}

/// Whether the sound is in a form that can be read.
pub fn playable(file: &str) -> bool {
    let mut head = Vec::new();
    if let Ok(f) = std::fs::File::open(file) {
        let _ = f.take(12).read_to_end(&mut head);
    }
    form_of(&head) != Form::Other
}

impl Audio {
    /// The sound device, opened the first time something is to be heard.
    fn open(&mut self) -> Option<&mut AudioDevice<Mixer>> {
        if !self.tried {
            self.tried = true;
            let level = self.level.unwrap_or(0.8);
            self.device = sdl2::init().and_then(|sdl| sdl.audio()).ok().and_then(|audio| {
                let want = AudioSpecDesired { freq: Some(48000), channels: Some(2), samples: Some(1024) };
                audio.open_playback(None, &want, |spec| Mixer { voices: Vec::new(), level, rate: spec.freq }).ok()
            });
            if let Some(device) = &self.device {
                device.resume();
            }
        }
        self.device.as_mut()
    }

    fn add(&mut self, voice: Voice) {
        if let Some(device) = &mut self.device {
            let mut mixer = device.lock();
            if mixer.voices.len() < 16 {
                mixer.voices.push(voice);
            }
        }
    }

    /// "" fades out what is playing.
    pub fn music(&mut self, file: &str, fade: f32) {
        if file == self.music {
            return;
        }
        let Some(device) = self.open() else { return };
        let samples = {
            let mut mixer = device.lock();
            let samples = (fade * mixer.rate as f32).max(1.0);
            for v in mixer.voices.iter_mut().filter(|v| v.looped) {
                v.target = 0.0;
                v.step = -v.gain / samples - 1e-7;
            }
            samples
        };
        self.music = file.into();
        if file.is_empty() {
            return;
        }
        if let Some(sound) = decode(file) {
            self.add(Voice { sound: Arc::new(sound), at: 0.0, looped: true, gain: 0.0, step: 0.9 / samples, target: 0.9 });
        }
    }

    pub fn sfx(&mut self, file: &str) {
        if self.open().is_none() {
            return;
        }
        if let Some(sound) = decode(file) {
            self.add(Voice { sound: Arc::new(sound), at: 0.0, looped: false, gain: 0.9, step: 0.0, target: 0.9 });
        }
    }

    /// 0 to 1.
    pub fn volume(&mut self, level: f32) {
        let level = level.clamp(0.0, 1.0);
        self.level = Some(level);
        if let Some(device) = &mut self.device {
            device.lock().level = level;
        }
    }

    /// Everything, at once.
    pub fn stop(&mut self) {
        self.music.clear();
        if let Some(device) = &mut self.device {
            device.lock().voices.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A second of a tone, written as the game's players would find it.
    #[test]
    fn a_wav_is_read_and_other_files_are_not() {
        let dir = std::env::temp_dir().join(format!("owl-audio-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("tone.wav").to_string_lossy().into_owned();
        let spec = hound::WavSpec { channels: 2, sample_rate: 8000, bits_per_sample: 8, sample_format: hound::SampleFormat::Int };
        let mut wav = hound::WavWriter::create(&file, spec).unwrap();
        for i in 0..16000 {
            wav.write_sample((i % 50) as i8).unwrap();
        }
        wav.finalize().unwrap();
        assert!(playable(&file));
        let sound = decode(&file).unwrap();
        assert_eq!((sound.channels, sound.rate, sound.samples.len()), (2, 8000, 16000));
        let other = dir.join("notes.mp3").to_string_lossy().into_owned();
        std::fs::write(&other, "not sound at all, only words").unwrap();
        assert!(!playable(&other) && decode(&other).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
