//! The llama-server sidecar: launch flags, the process, and its lifecycle.

mod flags;
mod locate;
mod manager;
mod process;

pub use flags::{LaunchOptions, build_args, validate as validate_launch};
pub use locate::find_binary;
pub use manager::{ServedModel, ServerEvent, ServerManager, ServerSnapshot, ServerStatus};
