//! Typed launch options and the llama-server argument list built from them.
//! Arguments are always a list handed to the OS, never a shell string.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::net::IpAddr;
use std::path::Path;

/// How many layers go to the GPU: llama.cpp's `auto`, `all`, or a count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub enum GpuLayers {
    #[default]
    Auto,
    All,
    Count(u32),
}

impl TryFrom<String> for GpuLayers {
    type Error = String;
    fn try_from(value: String) -> Result<Self, String> {
        match value.as_str() {
            "auto" => Ok(Self::Auto),
            "all" => Ok(Self::All),
            n => n
                .parse()
                .map(Self::Count)
                .map_err(|_| format!("GPU layers must be auto, all or a number, not {n:?}.")),
        }
    }
}

impl From<GpuLayers> for String {
    fn from(value: GpuLayers) -> Self {
        match value {
            GpuLayers::Auto => "auto".into(),
            GpuLayers::All => "all".into(),
            GpuLayers::Count(n) => n.to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FlashAttention {
    #[default]
    Auto,
    On,
    Off,
}

/// The launch options a person can set, stored with the settings.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LaunchOptions {
    /// Tokens of context; 0 uses the size the model was trained with.
    pub context_size: u32,
    pub gpu_layers: GpuLayers,
    /// CPU threads; 0 lets llama-server decide.
    pub threads: u32,
    /// Requests served at once; 0 lets llama-server decide.
    pub parallel: u32,
    pub flash_attention: FlashAttention,
    /// More flags for llama-server, one argument per entry.
    pub extra_args: Vec<String>,
}

const MAX_EXTRA_ARGS: usize = 64;
const MAX_ARG_LEN: usize = 512;

/// Flags extra arguments may not use: ones Dockyard sets itself, and ones
/// that would read or write files outside the models folder, serve a folder
/// over HTTP, reach the network or start more processes.
const RESERVED: &[&str] = &[
    "--path",
    "--slot-save-path",
    "-md",
    "--model-draft",
    "-mm",
    "--mmproj",
    "-mmu",
    "--mmproj-url",
    "--lora",
    "--lora-scaled",
    "--control-vector",
    "--control-vector-scaled",
    "--models-dir",
    "--models-preset",
    "--models-max",
    "--models-memory-margin",
    "--models-autoload",
    "--no-models-autoload",
    "--service-sock",
    "--api-key-file",
    "--ssl-key-file",
    "--ssl-cert-file",
    "--chat-template-file",
    "-cdisk",
    "--cache-disk",
    "-hfd",
    "-hfrd",
    "--hf-repo-draft",
    "-hfv",
    "-hfrv",
    "--hf-repo-v",
    "-hffv",
    "--hf-file-v",
    "-m",
    "--model",
    "-mu",
    "--model-url",
    "-hf",
    "-hfr",
    "--hf-repo",
    "-hff",
    "--hf-file",
    "-hft",
    "--hf-token",
    "--host",
    "--port",
    "--offline",
    "--log-file",
    "-a",
    "--alias",
];

pub fn validate(options: &LaunchOptions) -> AppResult<()> {
    if options.extra_args.len() > MAX_EXTRA_ARGS {
        return Err(AppError::InvalidInput(format!(
            "Use at most {MAX_EXTRA_ARGS} extra arguments."
        )));
    }
    for arg in &options.extra_args {
        if arg.len() > MAX_ARG_LEN || arg.contains('\0') || arg.contains('\n') {
            return Err(AppError::InvalidInput(format!(
                "The extra argument {arg:?} is not allowed."
            )));
        }
        let flag = arg.split_once('=').map_or(arg.as_str(), |(flag, _)| flag);
        if RESERVED.contains(&flag) {
            return Err(AppError::InvalidInput(format!(
                "{flag} is set by Dockyard and cannot be an extra argument."
            )));
        }
    }
    Ok(())
}

/// Builds llama-server's arguments for one model.
/// `alias` is the name apps see in `/v1/models`; without it llama-server
/// reports the model's file path.
pub fn build_args(
    model: &Path,
    alias: &str,
    host: IpAddr,
    port: u16,
    options: &LaunchOptions,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--model".into(),
        model.as_os_str().to_owned(),
        "--alias".into(),
        alias.into(),
    ];
    args.extend(common_args(host, port, options));
    args
}

/// How the router decides what stays loaded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RouterLimits {
    /// Most models loaded at once; 0 means no limit.
    pub max_loaded: u32,
    /// GPU memory, in MiB, to keep free on each device; 0 turns it off.
    pub keep_free_mib: u64,
}

/// Builds arguments for llama-server's router mode: no model of its own,
/// the models listed in `preset`, each loaded when a request names it. The
/// launch options become defaults that every model instance inherits.
pub fn build_router_args(
    preset: &Path,
    host: IpAddr,
    port: u16,
    options: &LaunchOptions,
    limits: RouterLimits,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--models-preset".into(),
        preset.as_os_str().to_owned(),
        "--models-max".into(),
        limits.max_loaded.to_string().into(),
        "--models-autoload".into(),
    ];
    if limits.keep_free_mib > 0 {
        args.extend([
            "--models-memory-margin".into(),
            limits.keep_free_mib.to_string().into(),
        ]);
    }
    args.extend(common_args(host, port, options));
    args
}

fn common_args(host: IpAddr, port: u16, options: &LaunchOptions) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--host".into(),
        host.to_string().into(),
        "--port".into(),
        port.to_string().into(),
        // Local first: never fetch anything, and keep log lines plain.
        "--offline".into(),
        "--log-colors".into(),
        "off".into(),
        "--n-gpu-layers".into(),
        String::from(options.gpu_layers).into(),
        "--flash-attn".into(),
        match options.flash_attention {
            FlashAttention::Auto => "auto",
            FlashAttention::On => "on",
            FlashAttention::Off => "off",
        }
        .into(),
    ];
    if options.context_size > 0 {
        args.extend(["--ctx-size".into(), options.context_size.to_string().into()]);
    }
    if options.threads > 0 {
        args.extend(["--threads".into(), options.threads.to_string().into()]);
    }
    if options.parallel > 0 {
        args.extend(["--parallel".into(), options.parallel.to_string().into()]);
    }
    args.extend(options.extra_args.iter().map(OsString::from));
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(args: Vec<OsString>) -> Vec<String> {
        args.into_iter().map(|a| a.into_string().unwrap()).collect()
    }

    #[test]
    fn builds_typed_arguments() {
        let options = LaunchOptions {
            context_size: 16_384,
            gpu_layers: GpuLayers::Count(20),
            threads: 0,
            parallel: 2,
            flash_attention: FlashAttention::On,
            extra_args: vec!["--jinja".into()],
        };
        let args = strings(build_args(
            Path::new("/m/model with space.gguf"),
            "model-Q4_K_M",
            IpAddr::from([127, 0, 0, 1]),
            8080,
            &options,
        ));
        assert_eq!(
            args,
            [
                "--model",
                "/m/model with space.gguf",
                "--alias",
                "model-Q4_K_M",
                "--host",
                "127.0.0.1",
                "--port",
                "8080",
                "--offline",
                "--log-colors",
                "off",
                "--n-gpu-layers",
                "20",
                "--flash-attn",
                "on",
                "--ctx-size",
                "16384",
                "--parallel",
                "2",
                "--jinja",
            ]
        );
    }

    #[test]
    fn leaves_out_automatic_values() {
        let args = strings(build_args(
            Path::new("m.gguf"),
            "m",
            IpAddr::from([127, 0, 0, 1]),
            1,
            &LaunchOptions::default(),
        ));
        assert!(
            !args
                .iter()
                .any(|a| a == "--ctx-size" || a == "--threads" || a == "--parallel")
        );
        assert!(
            args.windows(2)
                .any(|w| w[0] == "--n-gpu-layers" && w[1] == "auto")
        );
    }

    #[test]
    fn rejects_extra_arguments_that_override_dockyard() {
        for bad in [
            "--port",
            "--host=0.0.0.0",
            "-m",
            "--hf-repo",
            "a\nb",
            "--path",
            "--lora",
            "--models-dir",
        ] {
            let options = LaunchOptions {
                extra_args: vec![bad.into()],
                ..Default::default()
            };
            assert!(validate(&options).is_err(), "{bad:?}");
        }
        let ok = LaunchOptions {
            extra_args: vec!["--temp".into(), "0.7".into()],
            ..Default::default()
        };
        assert!(validate(&ok).is_ok());
    }

    #[test]
    fn gpu_layers_round_trip_as_text() {
        for (text, value) in [
            ("auto", GpuLayers::Auto),
            ("all", GpuLayers::All),
            ("12", GpuLayers::Count(12)),
        ] {
            assert_eq!(GpuLayers::try_from(text.to_owned()).unwrap(), value);
            assert_eq!(String::from(value), text);
        }
        assert!(GpuLayers::try_from("many".to_owned()).is_err());
    }
}
