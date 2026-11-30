use super::err;
use crate::app::AppState;
use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
pub(super) async fn get_eh_settings(State(s): State<Arc<AppState>>) -> Response {
    let settings = match s.eh_settings.lock() {
        Ok(settings) => settings,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable"),
    };
    eh_settings_response(&settings)
}

fn eh_settings_response(settings: &crate::app::EhSettings) -> Response {
    Json(json!({"site":settings.site,"credentialsConfigured":settings.cookie_header.is_some(),"sendCookiesToEHentai":settings.send_cookies_to_e_hentai,"language":settings.language,"useThumbnails":settings.use_thumbnails,"searchGid":settings.search_gid,"preferOriginalTitle":settings.prefer_original_title,"additionalTags":settings.additional_tags,"includeExpunged":settings.include_expunged,"interval":settings.interval})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct EhSettingsInput {
    site: Option<String>,
    cookie_header: Option<String>,
    clear_credentials: Option<bool>,
    send_cookies_to_e_hentai: Option<bool>,
    language: Option<String>,
    use_thumbnails: Option<bool>,
    search_gid: Option<bool>,
    prefer_original_title: Option<bool>,
    additional_tags: Option<bool>,
    include_expunged: Option<bool>,
    interval: Option<u8>,
}

pub(super) async fn put_eh_settings(
    State(s): State<Arc<AppState>>,
    Json(input): Json<EhSettingsInput>,
) -> Response {
    if input
        .site
        .as_deref()
        .is_some_and(|site| !matches!(site, "e-hentai.org" | "exhentai.org"))
    {
        return err(
            StatusCode::BAD_REQUEST,
            "site must be e-hentai.org or exhentai.org",
        );
    }
    if let Some(cookie) = input.cookie_header.as_deref() {
        if cookie.is_empty()
            || cookie.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
            || cookie.split(';').any(|part| {
                let Some((name, value)) = part.trim().split_once('=') else {
                    return true;
                };
                name.trim().is_empty() || value.trim().is_empty()
            })
        {
            return err(
                StatusCode::BAD_REQUEST,
                "Enter a valid Cookie header using name=value pairs",
            );
        }
    }
    if input.interval.is_some_and(|interval| interval > 20) {
        return err(
            StatusCode::BAD_REQUEST,
            "interval must be between 0 and 20 seconds",
        );
    }
    let mut settings = match s.eh_settings.lock() {
        Ok(settings) => settings,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable"),
    };
    let next = crate::app::EhSettings {
        site: input.site.unwrap_or_else(|| settings.site.clone()),
        cookie_header: if input.clear_credentials.unwrap_or(false) {
            None
        } else {
            input
                .cookie_header
                .or_else(|| settings.cookie_header.clone())
        },
        send_cookies_to_e_hentai: input
            .send_cookies_to_e_hentai
            .unwrap_or(settings.send_cookies_to_e_hentai),
        language: input.language.unwrap_or_else(|| settings.language.clone()),
        use_thumbnails: input.use_thumbnails.unwrap_or(settings.use_thumbnails),
        search_gid: input.search_gid.unwrap_or(settings.search_gid),
        prefer_original_title: input
            .prefer_original_title
            .unwrap_or(settings.prefer_original_title),
        additional_tags: input.additional_tags.unwrap_or(settings.additional_tags),
        include_expunged: input.include_expunged.unwrap_or(settings.include_expunged),
        interval: input.interval.unwrap_or(settings.interval),
    };
    if let Err(e) = crate::app::save_eh_settings(&s.data_dir, &next) {
        return err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Could not save EH settings: {e}"),
        );
    }
    *settings = next;
    let response = eh_settings_response(&settings);
    drop(settings);
    response
}
