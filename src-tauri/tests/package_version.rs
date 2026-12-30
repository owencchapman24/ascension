//! Cargo checks the Rust lockfile with --locked. Check the independent package
//! identities used by the UI, the installer and the npm lockfile here.
use serde_json::Value;

#[test]
fn windows_and_frontend_versions_match_the_rust_package() {
    let package: Value = serde_json::from_str(include_str!("../../package.json")).unwrap();
    let lock: Value = serde_json::from_str(include_str!("../../package-lock.json")).unwrap();
    let tauri: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let version = env!("CARGO_PKG_VERSION");
    assert_eq!(package["version"], version, "package.json");
    assert_eq!(lock["version"], version, "package-lock.json");
    assert_eq!(lock["packages"][""]["version"], version, "root npm package");
    assert_eq!(tauri["version"], version, "tauri.conf.json");
    // The normal application must continue to find its existing workspace.
    assert_eq!(tauri["identifier"], "io.ascension.work");
}
