//! Typed launch options and the llama-server argument list built from them.
//! Arguments are always a list handed to the OS, never a shell string.

use super::presets::ModelPreset;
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

/// What Dockyard adds to a launch beyond the person's launch options.
#[derive(Debug, Clone, Copy, Default)]
pub struct LaunchExtras<'a> {
    /// A file of API keys; the server then refuses requests without one.
    pub api_key_file: Option<&'a Path>,
    /// Seconds without requests after which a model is unloaded; 0 is off.
    pub idle_seconds: u32,
}

/// Builds llama-server's arguments for one model.
/// `alias` is the name apps see in `/v1/models`; without it llama-server
/// reports the model's file path. The model's preset overrides the context
/// size and GPU layers and adds sampling defaults. Those come before the
/// person's extra arguments, so an extra argument still wins.
pub fn build_args(
    model: &Path,
    alias: &str,
    host: IpAddr,
    port: u16,
    options: &LaunchOptions,
    preset: Option<&ModelPreset>,
    extras: LaunchExtras<'_>,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--model".into(),
        model.as_os_str().to_owned(),
        "--alias".into(),
        alias.into(),
    ];
    let options = preset.map_or_else(|| options.clone(), |p| p.apply_to(options));
    let sampling = preset.map(ModelPreset::sampling_args).unwrap_or_default();
    args.extend(common_args(host, port, &options, extras, true, sampling));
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
/// launch options become defaults that every model instance inherits. The
/// context size and GPU layers are left out: llama-server lets router
/// arguments beat the preset file, so they go into the file's shared section
/// instead, where a model's own section can override them.
pub fn build_router_args(
    preset: &Path,
    host: IpAddr,
    port: u16,
    options: &LaunchOptions,
    limits: RouterLimits,
    extras: LaunchExtras<'_>,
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
    args.extend(common_args(host, port, options, extras, false, Vec::new()));
    args
}

fn common_args(
    host: IpAddr,
    port: u16,
    options: &LaunchOptions,
    extras: LaunchExtras<'_>,
    with_model_options: bool,
    sampling: Vec<OsString>,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--host".into(),
        host.to_string().into(),
        "--port".into(),
        port.to_string().into(),
        // Local first: never fetch anything, and keep log lines plain.
        "--offline".into(),
        "--log-colors".into(),
        "off".into(),
        "--flash-attn".into(),
        match options.flash_attention {
            FlashAttention::Auto => "auto",
            FlashAttention::On => "on",
            FlashAttention::Off => "off",
        }
        .into(),
    ];
    if with_model_options {
        args.extend([
            "--n-gpu-layers".into(),
            String::from(options.gpu_layers).into(),
        ]);
        if options.context_size > 0 {
            args.extend(["--ctx-size".into(), options.context_size.to_string().into()]);
        }
    }
    if options.threads > 0 {
        args.extend(["--threads".into(), options.threads.to_string().into()]);
    }
    if options.parallel > 0 {
        args.extend(["--parallel".into(), options.parallel.to_string().into()]);
    }
    if let Some(file) = extras.api_key_file {
        args.extend(["--api-key-file".into(), file.as_os_str().to_owned()]);
    }
    if extras.idle_seconds > 0 {
        args.extend([
            "--sleep-idle-seconds".into(),
            extras.idle_seconds.to_string().into(),
        ]);
    }
    args.extend(sampling);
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
            None,
            LaunchExtras::default(),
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
                "--flash-attn",
                "on",
                "--n-gpu-layers",
                "20",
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
            None,
            LaunchExtras::default(),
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

    fn single(preset: Option<&ModelPreset>, extras: LaunchExtras<'_>) -> Vec<String> {
        let options = LaunchOptions {
            context_size: 4096,
            gpu_layers: GpuLayers::All,
            extra_args: vec!["--jinja".into()],
            ..Default::default()
        };
        strings(build_args(
            Path::new("m.gguf"),
            "m",
            IpAddr::from([127, 0, 0, 1]),
            1,
            &options,
            preset,
            extras,
        ))
    }

    fn value_of<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
        args.windows(2)
            .find(|w| w[0] == flag)
            .map(|w| w[1].as_str())
    }

    #[test]
    fn a_model_preset_overrides_global_options_and_adds_sampling() {
        let preset = ModelPreset {
            context_size: Some(32_768),
            gpu_layers: Some(GpuLayers::Count(10)),
            temperature: Some(0.2),
            top_k: Some(20),
            ..Default::default()
        };
        let args = single(Some(&preset), LaunchExtras::default());
        assert_eq!(value_of(&args, "--ctx-size"), Some("32768"));
        assert_eq!(value_of(&args, "--n-gpu-layers"), Some("10"));
        assert_eq!(value_of(&args, "--temp"), Some("0.2"));
        assert_eq!(value_of(&args, "--top-k"), Some("20"));
        assert_eq!(value_of(&args, "--top-p"), None);
        // The person's own extra arguments stay last, so they still win.
        assert_eq!(args.last().map(String::as_str), Some("--jinja"));
        let plain = single(None, LaunchExtras::default());
        assert_eq!(value_of(&plain, "--ctx-size"), Some("4096"));
        assert_eq!(value_of(&plain, "--temp"), None);
    }

    #[test]
    fn adds_the_key_file_and_idle_time_only_when_asked() {
        let file = Path::new("/cfg/api-key");
        let args = single(
            None,
            LaunchExtras {
                api_key_file: Some(file),
                idle_seconds: 600,
            },
        );
        assert_eq!(value_of(&args, "--api-key-file"), Some("/cfg/api-key"));
        assert_eq!(value_of(&args, "--sleep-idle-seconds"), Some("600"));
        assert!(!args.iter().any(|a| a == "--api-key"));
        let off = single(None, LaunchExtras::default());
        assert!(
            !off.iter()
                .any(|a| a == "--api-key-file" || a == "--sleep-idle-seconds")
        );
    }

    #[test]
    fn the_router_leaves_context_and_layers_to_the_preset_file() {
        let options = LaunchOptions {
            context_size: 4096,
            parallel: 2,
            ..Default::default()
        };
        let args = strings(build_router_args(
            Path::new("/d/router-models.ini"),
            IpAddr::from([127, 0, 0, 1]),
            8080,
            &options,
            RouterLimits {
                max_loaded: 2,
                keep_free_mib: 0,
            },
            LaunchExtras {
                api_key_file: Some(Path::new("/cfg/api-key")),
                idle_seconds: 300,
            },
        ));
        assert_eq!(
            value_of(&args, "--models-preset"),
            Some("/d/router-models.ini")
        );
        assert_eq!(value_of(&args, "--parallel"), Some("2"));
        assert_eq!(value_of(&args, "--api-key-file"), Some("/cfg/api-key"));
        assert_eq!(value_of(&args, "--sleep-idle-seconds"), Some("300"));
        assert!(
            !args
                .iter()
                .any(|a| a == "--ctx-size" || a == "--n-gpu-layers")
        );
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
