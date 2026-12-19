//! Finding models on Hugging Face and downloading them safely.

pub mod hf;
mod manager;
pub mod space;

pub use manager::{DownloadEvent, DownloadInfo, DownloadManager};
