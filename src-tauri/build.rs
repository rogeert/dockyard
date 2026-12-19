fn main() {
    // The server module looks for a fetched llama-server build by target triple.
    let target = std::env::var("TARGET").unwrap_or_default();
    println!("cargo:rustc-env=DOCKYARD_TARGET={target}");
    tauri_build::build()
}
