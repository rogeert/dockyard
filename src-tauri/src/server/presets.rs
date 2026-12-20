//! Per-model settings that override the global launch options: context size,
//! GPU layers and sampling defaults. Single-model mode turns them into
//! arguments; router mode writes them into the model's section of the preset.

use super::flags::{GpuLayers, LaunchOptions};
use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;

const MAX_CONTEXT: u32 = 16_777_216;
const MAX_TOP_K: u32 = 1_000_000;

/// Everything is optional: a missing value uses the global option, or
/// llama-server's own default for sampling.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelPreset {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_size: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpu_layers: Option<GpuLayers>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_p: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_k: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_p: Option<f32>,
}

impl ModelPreset {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub fn validate(&self) -> AppResult<()> {
        let bad = |what: &str| Err(AppError::InvalidInput(what.to_owned()));
        if self.context_size.is_some_and(|c| c == 0 || c > MAX_CONTEXT) {
            return bad("The context size of a model must be between 1 and 16,777,216 tokens.");
        }
        // `contains` is false for NaN, so it is rejected too.
        if self.temperature.is_some_and(|t| !(0.0..=2.0).contains(&t)) {
            return bad("Temperature must be between 0 and 2.");
        }
        if self.top_p.is_some_and(|p| !(0.0..=1.0).contains(&p)) {
            return bad("Top P must be between 0 and 1.");
        }
        if self.min_p.is_some_and(|p| !(0.0..=1.0).contains(&p)) {
            return bad("Min P must be between 0 and 1.");
        }
        if self.top_k.is_some_and(|k| k > MAX_TOP_K) {
            return bad("Top K is too large.");
        }
        Ok(())
    }

    /// The launch options with this preset's context size and GPU layers.
    pub fn apply_to(&self, base: &LaunchOptions) -> LaunchOptions {
        let mut options = base.clone();
        if let Some(context) = self.context_size {
            options.context_size = context;
        }
        if let Some(layers) = self.gpu_layers {
            options.gpu_layers = layers;
        }
        options
    }

    /// The sampling defaults as llama-server's argument names and values.
    fn sampling(&self) -> Vec<(&'static str, String)> {
        let mut out = Vec::new();
        if let Some(v) = self.temperature {
            out.push(("temp", v.to_string()));
        }
        if let Some(v) = self.top_p {
            out.push(("top-p", v.to_string()));
        }
        if let Some(v) = self.top_k {
            out.push(("top-k", v.to_string()));
        }
        if let Some(v) = self.min_p {
            out.push(("min-p", v.to_string()));
        }
        out
    }

    /// Typed arguments for single-model mode.
    pub fn sampling_args(&self) -> Vec<OsString> {
        self.sampling()
            .into_iter()
            .flat_map(|(name, value)| [OsString::from(format!("--{name}")), OsString::from(value)])
            .collect()
    }

    /// `key = value` lines for a section of the router's preset file. The
    /// keys are llama-server's long option names without the dashes.
    pub fn ini_lines(&self) -> Vec<(&'static str, String)> {
        let mut out = Vec::new();
        if let Some(context) = self.context_size {
            out.push(("ctx-size", context.to_string()));
        }
        if let Some(layers) = self.gpu_layers {
            out.push(("n-gpu-layers", String::from(layers)));
        }
        out.extend(self.sampling());
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn full() -> ModelPreset {
        ModelPreset {
            context_size: Some(32_768),
            gpu_layers: Some(GpuLayers::Count(12)),
            temperature: Some(0.7),
            top_p: Some(0.9),
            top_k: Some(40),
            min_p: Some(0.05),
        }
    }

    #[test]
    fn overrides_only_what_is_set() {
        let base = LaunchOptions {
            context_size: 4096,
            gpu_layers: GpuLayers::All,
            threads: 6,
            ..Default::default()
        };
        let merged = full().apply_to(&base);
        assert_eq!(merged.context_size, 32_768);
        assert_eq!(merged.gpu_layers, GpuLayers::Count(12));
        assert_eq!(merged.threads, 6);
        assert_eq!(ModelPreset::default().apply_to(&base), base);
    }

    #[test]
    fn builds_sampling_arguments_and_ini_lines() {
        let args: Vec<String> = full()
            .sampling_args()
            .into_iter()
            .map(|a| a.into_string().unwrap())
            .collect();
        assert_eq!(
            args,
            [
                "--temp", "0.7", "--top-p", "0.9", "--top-k", "40", "--min-p", "0.05"
            ]
        );
        let ini = full().ini_lines();
        assert_eq!(ini[0], ("ctx-size", "32768".to_owned()));
        assert_eq!(ini[1], ("n-gpu-layers", "12".to_owned()));
        assert_eq!(ini[2], ("temp", "0.7".to_owned()));
        assert!(ModelPreset::default().sampling_args().is_empty());
        assert!(ModelPreset::default().ini_lines().is_empty());
    }

    #[test]
    fn validates_ranges() {
        assert!(full().validate().is_ok());
        for bad in [
            ModelPreset {
                temperature: Some(2.5),
                ..Default::default()
            },
            ModelPreset {
                temperature: Some(-0.1),
                ..Default::default()
            },
            ModelPreset {
                top_p: Some(1.5),
                ..Default::default()
            },
            ModelPreset {
                min_p: Some(f32::NAN),
                ..Default::default()
            },
            ModelPreset {
                context_size: Some(0),
                ..Default::default()
            },
        ] {
            assert!(bad.validate().is_err(), "{bad:?}");
        }
    }

    #[test]
    fn reads_and_writes_camel_case_without_empty_fields() {
        let preset: ModelPreset =
            serde_json::from_str(r#"{ "contextSize": 8192, "gpuLayers": "all", "topK": 20 }"#)
                .unwrap();
        assert_eq!(preset.gpu_layers, Some(GpuLayers::All));
        let json = serde_json::to_value(&preset).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "contextSize": 8192, "gpuLayers": "all", "topK": 20 })
        );
        assert!(
            serde_json::from_str::<ModelPreset>("{}")
                .unwrap()
                .is_empty()
        );
    }
}
