//! Account-managed Card artwork: uploaded images and Card artwork identities.
//!
//! Artwork is presentation metadata bound to one exact published Card revision. Nothing here reads or
//! writes `card_revisions.revision_json`, so changing art never changes gameplay, match or replay data.

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use rune_lanes_core::{CardRevisionId, starter_card_templates};

use super::{CardWorkshop, CardWorkshopError, random_hex_id};

/// Largest accepted artwork upload. Matches Axum's default request body limit.
pub const MAX_ARTWORK_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_ARTWORK_ZOOM: f64 = 4.0;
pub const MAX_ARTWORK_NAME_CHARS: usize = 60;
const SYSTEM_ART_PREFIX: &str = "system:";

/// Crop of the artwork inside the Card frame. The focal point (0..=1 on both axes) stays visible and is the
/// origin of the zoom; zoom 1 shows the artwork covering the frame.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArtworkCrop {
    pub focus_x: f64,
    pub focus_y: f64,
    pub zoom: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardArtworkAsset {
    pub id: String,
    pub path: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardArtworkIdentity {
    pub id: String,
    pub name: String,
    pub card_revision: CardRevisionId,
    pub artwork_asset_id: Option<String>,
    pub crop: ArtworkCrop,
}

/// The Account's managed artwork catalog: its uploaded assets and every Card artwork identity.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardArtworkLibrary {
    pub assets: Vec<CardArtworkAsset>,
    pub identities: Vec<CardArtworkIdentity>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateCardArtworkIdentityRequest {
    pub name: String,
    pub card_revision: CardRevisionId,
    pub artwork_asset_id: Option<String>,
    pub crop: ArtworkCrop,
}

/// The bound revision is fixed when an identity is created; only presentation can change.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateCardArtworkIdentityRequest {
    pub name: String,
    pub artwork_asset_id: Option<String>,
    pub crop: ArtworkCrop,
}

pub struct ArtworkImage {
    pub media_type: &'static str,
    pub bytes: Vec<u8>,
}

impl CardWorkshop<'_> {
    pub fn artwork_library_for_user(
        &self,
        user_id: i64,
    ) -> Result<CardArtworkLibrary, CardWorkshopError> {
        let mut statement = self
            .connection
            .prepare("SELECT id FROM card_artwork_assets WHERE user_id = ?1 ORDER BY rowid")?;
        let assets = statement
            .query_map(params![user_id], |row| row.get::<_, String>(0))?
            .map(|id| id.map(|id| asset_record(&id)))
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut statement = self.connection.prepare(
            "
            SELECT id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom
            FROM card_artwork_identities
            WHERE user_id = ?1
            ORDER BY core_card_id, revision, rowid
            ",
        )?;
        let identities = statement
            .query_map(params![user_id], read_identity_row)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(CardArtworkLibrary { assets, identities })
    }

    pub fn upload_artwork_for_user(
        &mut self,
        user_id: i64,
        declared_media_type: Option<&str>,
        bytes: &[u8],
    ) -> Result<CardArtworkAsset, CardWorkshopError> {
        let media_type = validate_image(declared_media_type, bytes)?;
        let id = random_hex_id("art-");
        self.connection.execute(
            "INSERT INTO card_artwork_assets (id, user_id, media_type, bytes) VALUES (?1, ?2, ?3, ?4)",
            params![id, user_id, media_type, bytes],
        )?;
        Ok(asset_record(&id))
    }

    pub fn create_artwork_identity_for_user(
        &mut self,
        user_id: i64,
        request: CreateCardArtworkIdentityRequest,
    ) -> Result<CardArtworkIdentity, CardWorkshopError> {
        let name = validate_name(&request.name)?;
        validate_crop(request.crop)?;
        if !owns_revision(self.connection, user_id, &request.card_revision)? {
            return Err(CardWorkshopError::NotFound);
        }
        validate_asset_reference(
            self.connection,
            user_id,
            request.artwork_asset_id.as_deref(),
        )?;
        let id = random_hex_id("visual-");
        self.connection.execute(
            "
            INSERT INTO card_artwork_identities
                (id, user_id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ",
            params![
                id,
                user_id,
                name,
                request.card_revision.card_id(),
                request.card_revision.revision(),
                request.artwork_asset_id,
                request.crop.focus_x,
                request.crop.focus_y,
                request.crop.zoom
            ],
        )?;
        load_identity(self.connection, user_id, &id)?.ok_or(CardWorkshopError::NotFound)
    }

    pub fn update_artwork_identity_for_user(
        &mut self,
        user_id: i64,
        identity_id: &str,
        request: UpdateCardArtworkIdentityRequest,
    ) -> Result<CardArtworkIdentity, CardWorkshopError> {
        let name = validate_name(&request.name)?;
        validate_crop(request.crop)?;
        validate_asset_reference(
            self.connection,
            user_id,
            request.artwork_asset_id.as_deref(),
        )?;
        let changed = self.connection.execute(
            "
            UPDATE card_artwork_identities
            SET name = ?3, artwork_asset_id = ?4, focus_x = ?5, focus_y = ?6, zoom = ?7,
                updated_at = unixepoch()
            WHERE id = ?1 AND user_id = ?2
            ",
            params![
                identity_id,
                user_id,
                name,
                request.artwork_asset_id,
                request.crop.focus_x,
                request.crop.focus_y,
                request.crop.zoom
            ],
        )?;
        if changed == 0 {
            return Err(CardWorkshopError::NotFound);
        }
        load_identity(self.connection, user_id, identity_id)?.ok_or(CardWorkshopError::NotFound)
    }
}

/// Uploaded artwork is served by its unguessable ID so `<img>` elements can load it without a bearer token.
pub fn load_artwork_image(
    connection: &Connection,
    asset_id: &str,
) -> Result<Option<ArtworkImage>, CardWorkshopError> {
    let row: Option<(String, Vec<u8>)> = connection
        .query_row(
            "SELECT media_type, bytes FROM card_artwork_assets WHERE id = ?1",
            params![asset_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    Ok(row.and_then(|(media_type, bytes)| {
        MEDIA_TYPES
            .iter()
            .find(|(known, _)| *known == media_type)
            .map(|(media_type, _)| ArtworkImage { media_type, bytes })
    }))
}

/// Checks an image's leading signature bytes.
type ImageSniffer = fn(&[u8]) -> bool;

/// Accepted artwork types. SVG is refused because it can carry script.
const MEDIA_TYPES: [(&str, ImageSniffer); 3] = [
    ("image/png", |bytes| bytes.starts_with(b"\x89PNG\r\n\x1a\n")),
    ("image/jpeg", |bytes| bytes.starts_with(&[0xff, 0xd8, 0xff])),
    ("image/webp", |bytes| {
        bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP"
    }),
];

pub(super) fn validate_image(
    declared_media_type: Option<&str>,
    bytes: &[u8],
) -> Result<&'static str, CardWorkshopError> {
    if bytes.is_empty() {
        return Err(invalid("Artwork upload is empty."));
    }
    if bytes.len() > MAX_ARTWORK_BYTES {
        return Err(invalid("Artwork must be 2 MiB or smaller."));
    }
    let declared = declared_media_type
        .and_then(|value| value.split(';').next())
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let Some((media_type, sniff)) = MEDIA_TYPES.iter().find(|(known, _)| *known == declared) else {
        return Err(invalid("Artwork must be a PNG, JPEG or WebP image."));
    };
    if !sniff(bytes) {
        return Err(invalid("Artwork content does not match its image type."));
    }
    Ok(media_type)
}

pub(super) fn validate_name(name: &str) -> Result<String, CardWorkshopError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_ARTWORK_NAME_CHARS {
        return Err(invalid("Artwork name must be between 1 and 60 characters."));
    }
    Ok(name.to_string())
}

pub(super) fn validate_crop(crop: ArtworkCrop) -> Result<(), CardWorkshopError> {
    let unit = 0.0..=1.0;
    if !unit.contains(&crop.focus_x)
        || !unit.contains(&crop.focus_y)
        || !(1.0..=MAX_ARTWORK_ZOOM).contains(&crop.zoom)
    {
        return Err(invalid(
            "Artwork focal point must be within the image and zoom between 1 and 4.",
        ));
    }
    Ok(())
}

fn validate_asset_reference(
    connection: &Connection,
    user_id: i64,
    asset_id: Option<&str>,
) -> Result<(), CardWorkshopError> {
    let Some(asset_id) = asset_id else {
        return Ok(());
    };
    let known = if is_system_artwork_reference(asset_id) {
        is_known_system_artwork(asset_id)
    } else {
        connection
            .query_row(
                "SELECT 1 FROM card_artwork_assets WHERE id = ?1 AND user_id = ?2",
                params![asset_id, user_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some()
    };
    if known {
        Ok(())
    } else {
        Err(invalid("Artwork asset was not found."))
    }
}

pub(super) fn is_system_artwork_reference(asset_id: &str) -> bool {
    asset_id.starts_with(SYSTEM_ART_PREFIX)
}

/// Whether `asset_id` names built-in Card art (`system:<templateId>`) of an existing starter template.
pub(super) fn is_known_system_artwork(asset_id: &str) -> bool {
    asset_id
        .strip_prefix(SYSTEM_ART_PREFIX)
        .is_some_and(|template_id| {
            starter_card_templates()
                .iter()
                .any(|template| template.template_id == template_id)
        })
}

fn owns_revision(
    connection: &Connection,
    user_id: i64,
    revision: &CardRevisionId,
) -> Result<bool, CardWorkshopError> {
    Ok(connection
        .query_row(
            "
            SELECT 1 FROM card_revisions WHERE user_id = ?1 AND core_card_id = ?2 AND revision = ?3
            UNION ALL
            SELECT 1 FROM card_imports WHERE user_id = ?1 AND core_card_id = ?2 AND revision = ?3
            LIMIT 1
            ",
            params![user_id, revision.card_id(), revision.revision()],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

fn load_identity(
    connection: &Connection,
    user_id: i64,
    identity_id: &str,
) -> Result<Option<CardArtworkIdentity>, CardWorkshopError> {
    Ok(connection
        .query_row(
            "
            SELECT id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom
            FROM card_artwork_identities
            WHERE id = ?1 AND user_id = ?2
            ",
            params![identity_id, user_id],
            read_identity_row,
        )
        .optional()?)
}

pub(super) fn read_identity_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CardArtworkIdentity> {
    let card_id: String = row.get(2)?;
    let revision: u32 = row.get(3)?;
    let card_revision = serde_json::from_value(serde_json::json!({
        "cardId": card_id,
        "revision": revision,
    }))
    .map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(error))
    })?;
    Ok(CardArtworkIdentity {
        id: row.get(0)?,
        name: row.get(1)?,
        card_revision,
        artwork_asset_id: row.get(4)?,
        crop: ArtworkCrop {
            focus_x: row.get(5)?,
            focus_y: row.get(6)?,
            zoom: row.get(7)?,
        },
    })
}

fn asset_record(id: &str) -> CardArtworkAsset {
    CardArtworkAsset {
        id: id.to_string(),
        path: format!("/api/card-artwork/{id}"),
    }
}

fn invalid(message: &str) -> CardWorkshopError {
    CardWorkshopError::InvalidArtwork(message.to_string())
}

pub(super) fn migrate(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS card_artwork_assets (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            media_type TEXT NOT NULL,
            bytes BLOB NOT NULL,
            created_at INTEGER NOT NULL DEFAULT (unixepoch()),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS card_artwork_assets_user_idx
            ON card_artwork_assets(user_id);

        CREATE TABLE IF NOT EXISTS card_artwork_identities (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            core_card_id TEXT NOT NULL,
            revision INTEGER NOT NULL,
            artwork_asset_id TEXT,
            focus_x REAL NOT NULL,
            focus_y REAL NOT NULL,
            zoom REAL NOT NULL,
            created_at INTEGER NOT NULL DEFAULT (unixepoch()),
            updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS card_artwork_identities_user_idx
            ON card_artwork_identities(user_id, core_card_id, revision);
        ",
    )?;
    // Artwork installed from a Card pack transfer remembers its transfer identity (#231).
    for table in ["card_artwork_assets", "card_artwork_identities"] {
        let mut statement = connection.prepare(&format!("PRAGMA table_info({table})"))?;
        let has_source = statement
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<rusqlite::Result<Vec<_>>>()?
            .iter()
            .any(|column| column == "source_id");
        if !has_source {
            connection.execute(
                &format!("ALTER TABLE {table} ADD COLUMN source_id TEXT"),
                [],
            )?;
        }
        connection.execute(
            &format!(
                "CREATE UNIQUE INDEX IF NOT EXISTS {table}_source_idx ON {table}(user_id, source_id)"
            ),
            [],
        )?;
    }
    Ok(())
}
