//! The Windows portable .exe carries the game's fonts, pictures and rules inside itself.

include!(concat!(env!("OUT_DIR"), "/assets.rs"));

/// Writes them into folder (which ends in '/') where they are missing or differ.
pub fn unpack(folder: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(folder)?;
    for (name, data) in ASSETS {
        let file = format!("{folder}{name}");
        if std::fs::read(&file).is_ok_and(|have| have == *data) {
            continue;
        }
        std::fs::write(file, data)?;
    }
    Ok(())
}
