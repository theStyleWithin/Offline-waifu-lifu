//! Windows: the icon, manifest and version details, and for the portable .exe the assets inside it.
use std::path::Path;
use std::process::Command;
use std::{env, fs};

fn main() {
    println!("cargo:rerun-if-env-changed=OWL_EMBED");
    let out = env::var("OUT_DIR").unwrap();
    if env::var_os("CARGO_FEATURE_PORTABLE").is_some() {
        embed(&out);
    }
    if env::var("CARGO_CFG_TARGET_OS").unwrap() == "windows" {
        resources(&out);
    }
}

/// Lists every file of the folder in OWL_EMBED, to be built into the program.
fn embed(out: &str) {
    let folder = env::var("OWL_EMBED").expect("the portable build needs OWL_EMBED, the folder of assets; use build.sh");
    println!("cargo:rerun-if-changed={folder}");
    let mut files: Vec<_> = fs::read_dir(&folder).unwrap().map(|e| fs::canonicalize(e.unwrap().path()).unwrap()).collect();
    files.sort();
    let mut list = String::from("pub const ASSETS: &[(&str, &[u8])] = &[\n");
    for file in files {
        println!("cargo:rerun-if-changed={}", file.display());
        let name = file.file_name().unwrap().to_str().unwrap();
        list += &format!("    ({name:?}, include_bytes!({:?})),\n", file.to_str().unwrap());
    }
    list += "];\n";
    fs::write(Path::new(out).join("assets.rs"), list).unwrap();
}

fn resources(out: &str) {
    let native = format!("{}/../native/win", env::var("CARGO_MANIFEST_DIR").unwrap().replace('\\', "/"));
    println!("cargo:rerun-if-changed={native}");
    let version = env::var("CARGO_PKG_VERSION").unwrap();
    let numbers = format!("{},0", version.replace('.', ","));
    let short = version.trim_end_matches(".0");
    let rc = format!(
        r#"1 ICON "{native}/owl.ico"
1 24 "{native}/app.manifest"
1 VERSIONINFO
FILEVERSION {numbers}
PRODUCTVERSION {numbers}
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904b0"
    BEGIN
      VALUE "CompanyName", "theStyleWithin"
      VALUE "LegalCopyright", "REE Open Source License 2.0"
      VALUE "ProductName", "Offline Waifu Life Rust"
      VALUE "FileDescription", "Offline Waifu Life Rust"
      VALUE "ProductVersion", "{short}"
      VALUE "FileVersion", "{short}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
"#
    );
    let (script, object) = (format!("{out}/app.rc"), format!("{out}/app.res.o"));
    fs::write(&script, rc).unwrap();
    let windres = env::var("WINDRES").unwrap_or_else(|_| "x86_64-w64-mingw32-windres".into());
    let made = Command::new(windres).args([&script, &object]).status().expect("windres");
    assert!(made.success(), "windres failed");
    println!("cargo:rustc-link-arg-bins={object}");
}
