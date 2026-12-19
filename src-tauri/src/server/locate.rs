use std::path::{Path, PathBuf};

const EXE: &str = if cfg!(windows) {
    "llama-server.exe"
} else {
    "llama-server"
};

/// Finds the llama-server to run, first match wins:
/// 1. `DOCKYARD_LLAMA_SERVER`, for testing another build;
/// 2. `llama-server/` in the app's resources, where installers put it;
/// 3. in development builds, what `bun run fetch:llama` unpacked.
pub fn find_binary(resource_dir: Option<&Path>) -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("DOCKYARD_LLAMA_SERVER").map(PathBuf::from) {
        return path.is_file().then_some(path);
    }
    if let Some(path) = resource_dir.map(|dir| dir.join("llama-server").join(EXE))
        && path.is_file()
    {
        return Some(path);
    }
    if cfg!(debug_assertions) {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("llama-server")
            .join(env!("DOCKYARD_TARGET"))
            .join(EXE);
        if path.is_file() {
            return Some(path);
        }
    }
    None
}
