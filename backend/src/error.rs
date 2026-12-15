use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

pub type Result<T> = std::result::Result<T, AppError>;

pub enum AppError {
    BadRequest(String),
    Unauthorized,
    Forbidden,
    NotFound,
    Conflict(String),
    TooMany,
    Internal(anyhow::Error),
}

pub fn bad<T>(msg: impl Into<String>) -> Result<T> {
    Err(AppError::BadRequest(msg.into()))
}

impl<E: Into<anyhow::Error>> From<E> for AppError {
    fn from(e: E) -> Self {
        AppError::Internal(e.into())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            AppError::Unauthorized => (StatusCode::UNAUTHORIZED, "Please sign in.".into()),
            AppError::Forbidden => (StatusCode::FORBIDDEN, "You don't have access to this.".into()),
            AppError::NotFound => (StatusCode::NOT_FOUND, "Not found.".into()),
            AppError::Conflict(m) => (StatusCode::CONFLICT, m),
            AppError::TooMany => (
                StatusCode::TOO_MANY_REQUESTS,
                "Too many attempts. Try again in 15 minutes.".into(),
            ),
            AppError::Internal(e) => {
                tracing::error!("{e:#}");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Something went wrong on our side. Please try again.".into(),
                )
            }
        };
        (status, Json(json!({ "error": msg }))).into_response()
    }
}

/// Turns a unique/check violation into a message the admin can act on.
pub fn constraint_name(e: &sqlx::Error) -> Option<&str> {
    e.as_database_error().and_then(|d| d.constraint())
}
