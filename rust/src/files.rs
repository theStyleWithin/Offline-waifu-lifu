//! The player's own files: pictures to import and places to export to.
//! Also tells a link from the folder or file it points to, so that deleting never follows one.

use std::fs;
use std::io;
use std::path::Path;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    None,
    Folder,
    File,
    Link,
}

pub fn kind_of(path: &str) -> Kind {
    let Ok(meta) = fs::symlink_metadata(path) else { return Kind::None };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Any reparse point counts as a link, junctions included.
        if meta.file_attributes() & 0x400 != 0 {
            return Kind::Link;
        }
    }
    if meta.file_type().is_symlink() {
        Kind::Link
    } else if meta.is_dir() {
        Kind::Folder
    } else {
        Kind::File
    }
}

/// Removes the game's own folders. A link is removed, never what it points to.
pub fn remove_tree(path: &str) {
    match kind_of(path) {
        Kind::Folder => {
            if let Ok(entries) = fs::read_dir(path) {
                let names: Vec<String> = entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
                for name in names {
                    remove_tree(&format!("{path}/{name}"));
                }
            }
            let _ = fs::remove_dir(path);
        }
        Kind::None => {}
        _kind => {
            // A linked folder on Windows is removed as a folder, which takes the link only.
            #[cfg(windows)]
            if _kind == Kind::Link && fs::remove_dir(path).is_ok() {
                return;
            }
            let _ = fs::remove_file(path);
        }
    }
}

/// Creates an empty file only if nothing has the name.
pub fn create_new(file: &str) -> io::Result<()> {
    fs::OpenOptions::new().write(true).create_new(true).open(file).map(|_| ())
}

/// Puts a file, and where the system allows it its folder, on the disk.
pub fn flush_to_disk(file: &str) -> io::Result<()> {
    fs::OpenOptions::new().read(true).write(true).open(file)?.sync_all()?;
    #[cfg(unix)]
    {
        // The folder too, so that the file's name is kept. Not every file system allows it.
        let folder = file.rfind('/').map_or(".", |at| &file[..=at]);
        if let Ok(folder) = fs::File::open(folder) {
            let _ = folder.sync_all();
        }
    }
    Ok(())
}

#[derive(Default)]
pub struct Places {
    /// Profiles and settings.
    pub data: String,
    /// Where pictures, card files and stories are found.
    pub folders: Vec<String>,
    /// Where exported files are written.
    pub exports: String,
}

pub fn make_dirs(dir: &str) {
    let _ = fs::create_dir_all(dir);
}

pub fn exists(file: &str) -> bool {
    Path::new(file).exists()
}

/// Names in a folder, sorted, hidden ones left out.
fn names(dir: &str) -> Vec<String> {
    let mut out: Vec<String> = match fs::read_dir(dir) {
        Ok(entries) => entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| !n.starts_with('.')).collect(),
        Err(_) => Vec::new(),
    };
    out.sort();
    out
}

impl Places {
    /// Also looks in the player's Downloads and Pictures, and on an SD card. Nothing is made there.
    pub fn add_player_folders(&mut self) {
        let mut add = |dir: String| {
            if Path::new(&dir).is_dir() && !self.folders.contains(&dir) {
                self.folders.push(dir);
            }
        };
        let both = |root: &str, add: &mut dyn FnMut(String)| {
            add(format!("{root}/Downloads"));
            add(format!("{root}/Pictures"));
        };
        if let Ok(home) = std::env::var("HOME") {
            both(&home, &mut add);
        }
        #[cfg(windows)]
        if let Ok(user) = std::env::var("USERPROFILE") {
            both(&user, &mut add);
        }
        // Where SteamOS and other Linux desktops mount cards.
        let mut cards = vec!["/run/media/mmcblk0p1".to_string()];
        if let Ok(user) = std::env::var("USER") {
            for n in names(&format!("/run/media/{user}")) {
                cards.push(format!("/run/media/{user}/{n}"));
            }
        }
        for card in cards {
            add(card.clone());
            both(&card, &mut add);
        }
    }

    /// Files in the player's folders ending in one of these, as full paths.
    pub fn list(&self, endings: &[&str], deep: bool) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        let mut look: Vec<(String, u32)> = self.folders.iter().map(|d| (d.clone(), 0)).collect();
        // Folders inside are looked in nearest first, a few deep, and links are not followed.
        let mut seen = 0;
        let mut at = 0;
        while at < look.len() && seen < 5000 {
            let (dir, depth) = look[at].clone();
            at += 1;
            for name in names(&dir) {
                if deep {
                    seen += 1;
                    if seen > 5000 {
                        break;
                    }
                }
                let full = format!("{dir}/{name}");
                if deep && kind_of(&full) == Kind::Folder {
                    if depth < 4 {
                        look.push((full, depth + 1));
                    }
                    continue;
                }
                let low = name.to_ascii_lowercase();
                if endings.iter().any(|end| low.len() > end.len() && low.ends_with(end)) && !out.contains(&full) {
                    out.push(full);
                }
            }
        }
        out
    }

    /// A name in the export folder that nothing is using yet.
    pub fn fresh(&self, name: &str, ending: &str) -> String {
        let mut safe: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || " -_".contains(*c) || !c.is_ascii()).collect();
        if safe.is_empty() {
            safe = "file".into();
        }
        make_dirs(&self.exports);
        let mut file = format!("{}/{safe}{ending}", self.exports);
        let mut i = 2;
        while exists(&file) {
            file = format!("{}/{safe} {i}{ending}", self.exports);
            i += 1;
        }
        file
    }

    /// The first time, brings profiles over from another data folder. The originals are only read.
    pub fn adopt(&self, from: &str) -> usize {
        if exists(&format!("{}/adopted", self.data)) {
            return 0;
        }
        let mut count = 0;
        for id in names(&format!("{from}/profiles")) {
            let there = format!("{from}/profiles/{id}");
            let here = format!("{}/profiles/{id}", self.data);
            if !exists(&format!("{there}/profile.json")) || exists(&here) {
                continue;
            }
            copy_tree(&there, &here);
            count += 1;
        }
        if count > 0 {
            let _ = fs::File::create(format!("{}/adopted", self.data));
        }
        count
    }
}

fn copy_tree(from: &str, to: &str) {
    let Ok(meta) = fs::metadata(from) else { return };
    if meta.is_dir() {
        let _ = fs::create_dir(to);
        for n in names(from) {
            copy_tree(&format!("{from}/{n}"), &format!("{to}/{n}"));
        }
    } else {
        let _ = fs::copy(from, to);
    }
}

/// The folder it is in and its name, to tell files apart.
pub fn short_name(file: &str) -> &str {
    let mut slashes = file.rmatch_indices('/').map(|(i, _)| i);
    slashes.next();
    slashes.next().map_or(file, |i| &file[i + 1..])
}

pub fn base_name(file: &str) -> &str {
    file.rsplit('/').next().unwrap_or(file)
}

/// The player's Documents folder, or "" if there is none to be had.
pub fn documents() -> String {
    #[cfg(windows)]
    {
        // Asked of Windows, as Documents is often moved (to OneDrive, say).
        #[link(name = "shell32")]
        extern "system" {
            fn SHGetFolderPathW(hwnd: *mut u8, csidl: i32, token: *mut u8, flags: u32, path: *mut u16) -> i32;
        }
        let mut at = [0u16; 261];
        // SAFETY: the buffer holds MAX_PATH characters, as the call asks.
        if unsafe { SHGetFolderPathW(std::ptr::null_mut(), 5, std::ptr::null_mut(), 0, at.as_mut_ptr()) } != 0 {
            return String::new();
        }
        let n = at.iter().position(|&c| c == 0).unwrap_or(0);
        String::from_utf16_lossy(&at[..n]).replace('\\', "/")
    }
    #[cfg(not(windows))]
    {
        let Ok(home) = std::env::var("HOME") else { return String::new() };
        let dir = format!("{home}/Documents");
        if Path::new(&dir).is_dir() {
            dir
        } else {
            home // not every system has one
        }
    }
}
