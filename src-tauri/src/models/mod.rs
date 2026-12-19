//! The local models folder: scanning, reading GGUF headers, deleting, and
//! watching for changes made outside Dockyard.

mod delete;
pub mod gguf;
mod scan;
mod watch;

pub use delete::{DeleteResult, delete_model, delete_partial};
pub use scan::{ModelFile, ScanResult, scan};
pub use watch::{ModelsWatcher, watch};
