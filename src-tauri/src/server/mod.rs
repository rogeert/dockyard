//! The llama-server sidecar: launch flags, the process, and its lifecycle.

mod flags;
mod install;
mod locate;
mod manager;
mod presets;
mod process;
mod router;

pub use flags::{
    LaunchExtras, LaunchOptions, RouterLimits, build_args, build_router_args,
    validate as validate_launch,
};
pub use install::{InstallEvent, install as install_binary};
pub use locate::find_binary;
pub use manager::{
    ServedModel, ServerEvent, ServerManager, ServerSnapshot, ServerStatus, Serving, TrayInfo,
};
pub use presets::ModelPreset;
pub use router::{RouterEntry, entries as router_entries, router_holds, write_preset};
