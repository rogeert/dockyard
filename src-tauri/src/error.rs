use serde::Serialize;
use std::fmt;

/// Every command returns this error. It reaches the webview as
/// `{ kind, message }`, where `message` is written for the person using the
/// app, not for a developer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum AppError {
    /// The models folder is missing, unreadable or not writable.
    ModelsFolder(String),
    /// A path pointed outside the models folder.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "raised by ModelsDir::resolve, used from phase 1")
    )]
    OutsideModelsFolder(String),
    /// Settings could not be read, parsed or saved.
    Settings(String),
    /// A value sent by the webview failed validation.
    InvalidInput(String),
    /// Anything else on the file system.
    Io(String),
}

impl AppError {
    pub fn message(&self) -> &str {
        match self {
            AppError::ModelsFolder(m)
            | AppError::OutsideModelsFolder(m)
            | AppError::Settings(m)
            | AppError::InvalidInput(m)
            | AppError::Io(m) => m,
        }
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for AppError {}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialises_as_kind_and_message() {
        let json = serde_json::to_value(AppError::OutsideModelsFolder("nope".into())).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "outsideModelsFolder", "message": "nope" })
        );
    }
}
