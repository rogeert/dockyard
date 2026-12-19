//! Reads the few header fields Dockyard shows from a GGUF file, without
//! touching the tensor data. The header is untrusted input: every length is
//! bounded and the reader stops as soon as it has what it needs.

use serde::Serialize;
use std::io::{self, BufRead, BufReader, Read, Seek};
use std::path::Path;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufInfo {
    pub architecture: Option<String>,
    pub name: Option<String>,
    pub size_label: Option<String>,
    /// llama.cpp's `general.file_type`, mapped to a name in the webview.
    pub file_type: Option<u32>,
    pub context_length: Option<u64>,
}

const MAGIC: &[u8; 4] = b"GGUF";
const MAX_KEY: u64 = 64 * 1024;
const MAX_STRING: u64 = 16 * 1024 * 1024;
const MAX_KV: u64 = 100_000;
const MAX_ARRAY: u64 = 64 * 1024 * 1024;

pub fn read_info(path: &Path) -> io::Result<GgufInfo> {
    let file = std::fs::File::open(path)?;
    read_info_from(BufReader::with_capacity(64 * 1024, file))
}

fn bad(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.to_owned())
}

pub fn read_info_from<R: BufRead + Seek>(mut r: R) -> io::Result<GgufInfo> {
    let mut magic = [0u8; 4];
    r.read_exact(&mut magic)?;
    if &magic != MAGIC {
        return Err(bad("not a GGUF file"));
    }
    let version = read_u32(&mut r)?;
    if !(2..=3).contains(&version) {
        return Err(bad("unsupported GGUF version"));
    }
    let _tensor_count = read_u64(&mut r)?;
    let kv_count = read_u64(&mut r)?;
    if kv_count > MAX_KV {
        return Err(bad("header has too many entries"));
    }

    let mut info = GgufInfo::default();
    // The context length key is named after the architecture, which may not
    // be known yet when it is read, so keep every candidate.
    let mut context_lengths: Vec<(String, u64)> = Vec::new();

    for _ in 0..kv_count {
        let key = read_string(&mut r, MAX_KEY)?;
        // The tokenizer comes after the model's own metadata and can hold
        // hundreds of thousands of entries; nothing past it is needed.
        if key.starts_with("tokenizer.") {
            break;
        }
        let value_type = read_u32(&mut r)?;
        match key.as_str() {
            "general.architecture" if value_type == T_STRING => {
                info.architecture = Some(read_string(&mut r, MAX_STRING)?);
            }
            "general.name" if value_type == T_STRING => {
                info.name = Some(read_string(&mut r, MAX_STRING)?);
            }
            "general.size_label" if value_type == T_STRING => {
                info.size_label = Some(read_string(&mut r, MAX_STRING)?);
            }
            "general.file_type" if value_type == T_U32 || value_type == T_I32 => {
                info.file_type = Some(read_u32(&mut r)?);
            }
            k if k.ends_with(".context_length") && (value_type == T_U32 || value_type == T_U64) => {
                let n = if value_type == T_U32 {
                    u64::from(read_u32(&mut r)?)
                } else {
                    read_u64(&mut r)?
                };
                context_lengths.push((k.trim_end_matches(".context_length").to_owned(), n));
            }
            _ => skip_value(&mut r, value_type, 0)?,
        }

        if let Some(arch) = &info.architecture {
            if info.context_length.is_none() {
                info.context_length = context_lengths
                    .iter()
                    .find(|(a, _)| a == arch)
                    .map(|(_, n)| *n);
            }
            let done = info.context_length.is_some()
                && info.file_type.is_some()
                && info.name.is_some()
                && info.size_label.is_some();
            if done {
                break;
            }
        }
    }
    if info.context_length.is_none()
        && let Some(arch) = &info.architecture
    {
        info.context_length = context_lengths
            .iter()
            .find(|(a, _)| a == arch)
            .map(|(_, n)| *n);
    }
    Ok(info)
}

const T_U8: u32 = 0;
const T_I8: u32 = 1;
const T_U16: u32 = 2;
const T_I16: u32 = 3;
const T_U32: u32 = 4;
const T_I32: u32 = 5;
const T_F32: u32 = 6;
const T_BOOL: u32 = 7;
const T_STRING: u32 = 8;
const T_ARRAY: u32 = 9;
const T_U64: u32 = 10;
const T_I64: u32 = 11;
const T_F64: u32 = 12;

fn fixed_size(value_type: u32) -> Option<i64> {
    match value_type {
        T_U8 | T_I8 | T_BOOL => Some(1),
        T_U16 | T_I16 => Some(2),
        T_U32 | T_I32 | T_F32 => Some(4),
        T_U64 | T_I64 | T_F64 => Some(8),
        _ => None,
    }
}

fn skip_value<R: Read + Seek>(r: &mut R, value_type: u32, depth: u8) -> io::Result<()> {
    if let Some(size) = fixed_size(value_type) {
        return r.seek_relative(size);
    }
    match value_type {
        T_STRING => {
            let len = read_u64(r)?;
            if len > MAX_STRING {
                return Err(bad("string too long"));
            }
            r.seek_relative(len as i64)
        }
        T_ARRAY => {
            if depth > 2 {
                return Err(bad("arrays nested too deeply"));
            }
            let item_type = read_u32(r)?;
            let len = read_u64(r)?;
            if len > MAX_ARRAY {
                return Err(bad("array too long"));
            }
            if let Some(size) = fixed_size(item_type) {
                let bytes = (len as i64)
                    .checked_mul(size)
                    .ok_or_else(|| bad("array too long"))?;
                return r.seek_relative(bytes);
            }
            for _ in 0..len {
                skip_value(r, item_type, depth + 1)?;
            }
            Ok(())
        }
        _ => Err(bad("unknown value type")),
    }
}

fn read_u32<R: Read>(r: &mut R) -> io::Result<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b)?;
    Ok(u32::from_le_bytes(b))
}

fn read_u64<R: Read>(r: &mut R) -> io::Result<u64> {
    let mut b = [0u8; 8];
    r.read_exact(&mut b)?;
    Ok(u64::from_le_bytes(b))
}

fn read_string<R: Read>(r: &mut R, max: u64) -> io::Result<String> {
    let len = read_u64(r)?;
    if len > max {
        return Err(bad("string too long"));
    }
    let mut buf = vec![0u8; len as usize];
    r.read_exact(&mut buf)?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Cursor;

    pub struct Builder {
        kv: Vec<u8>,
        count: u64,
    }

    impl Builder {
        pub fn new() -> Self {
            Self {
                kv: Vec::new(),
                count: 0,
            }
        }
        fn key(&mut self, key: &str, value_type: u32) {
            self.kv.extend((key.len() as u64).to_le_bytes());
            self.kv.extend(key.as_bytes());
            self.kv.extend(value_type.to_le_bytes());
            self.count += 1;
        }
        pub fn string(mut self, key: &str, value: &str) -> Self {
            self.key(key, T_STRING);
            self.kv.extend((value.len() as u64).to_le_bytes());
            self.kv.extend(value.as_bytes());
            self
        }
        pub fn u32(mut self, key: &str, value: u32) -> Self {
            self.key(key, T_U32);
            self.kv.extend(value.to_le_bytes());
            self
        }
        pub fn string_array(mut self, key: &str, values: &[&str]) -> Self {
            self.key(key, T_ARRAY);
            self.kv.extend(T_STRING.to_le_bytes());
            self.kv.extend((values.len() as u64).to_le_bytes());
            for v in values {
                self.kv.extend((v.len() as u64).to_le_bytes());
                self.kv.extend(v.as_bytes());
            }
            self
        }
        pub fn f32_array(mut self, key: &str, n: u64) -> Self {
            self.key(key, T_ARRAY);
            self.kv.extend(T_F32.to_le_bytes());
            self.kv.extend(n.to_le_bytes());
            self.kv.extend(std::iter::repeat_n(0u8, (n * 4) as usize));
            self
        }
        pub fn build(self) -> Vec<u8> {
            let mut out = Vec::new();
            out.extend(MAGIC);
            out.extend(3u32.to_le_bytes());
            out.extend(0u64.to_le_bytes());
            out.extend(self.count.to_le_bytes());
            out.extend(self.kv);
            out
        }
    }

    #[test]
    fn reads_the_fields_shown_in_the_app() {
        let bytes = Builder::new()
            .string("general.architecture", "llama")
            .string_array("general.tags", &["a", "bb", "ccc"])
            .f32_array("llama.rope.freqs", 3)
            .string("general.name", "Llama 3.2 3B Instruct")
            .u32("general.file_type", 15)
            .u32("llama.context_length", 131_072)
            .string_array("tokenizer.ggml.tokens", &["x"])
            .build();
        let info = read_info_from(Cursor::new(bytes)).unwrap();
        assert_eq!(info.architecture.as_deref(), Some("llama"));
        assert_eq!(info.name.as_deref(), Some("Llama 3.2 3B Instruct"));
        assert_eq!(info.file_type, Some(15));
        assert_eq!(info.context_length, Some(131_072));
    }

    #[test]
    fn finds_the_context_length_read_before_the_architecture() {
        let bytes = Builder::new()
            .u32("qwen3.context_length", 40_960)
            .string("general.architecture", "qwen3")
            .build();
        let info = read_info_from(Cursor::new(bytes)).unwrap();
        assert_eq!(info.context_length, Some(40_960));
    }

    #[test]
    fn rejects_other_files_and_absurd_lengths() {
        assert!(read_info_from(Cursor::new(b"PK\x03\x04rest".to_vec())).is_err());
        let mut bytes = Builder::new().string("general.name", "x").build();
        // Corrupt the key length to something huge.
        bytes[24..32].copy_from_slice(&u64::MAX.to_le_bytes());
        assert!(read_info_from(Cursor::new(bytes)).is_err());
    }

    #[test]
    fn a_truncated_header_is_an_error_not_a_panic() {
        let bytes = Builder::new().string("general.name", "abc").build();
        assert!(read_info_from(Cursor::new(bytes[..30].to_vec())).is_err());
    }
}
