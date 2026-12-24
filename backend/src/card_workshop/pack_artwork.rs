//! Managed Card artwork carried inside complete Card pack transfers (#231).
//!
//! The portable document is the core Card pack transfer plus an optional `artwork` member. Artwork stays
//! presentation metadata: identities bind exact Card revisions inside the pack, and installing artwork only ever
//! inserts new Account-owned rows. Existing identities and assets, including ones other Cards use, are compared
//! and reported but never changed.

use std::collections::{BTreeMap, BTreeSet};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use rune_lanes_core::{CardPackImportPreview, CardPackTransfer, CardRevisionId};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::artwork::{
    ArtworkCrop, is_known_system_artwork, is_system_artwork_reference, read_identity_row,
    validate_crop, validate_image, validate_name,
};
use super::{CardWorkshopError, random_hex_id};

/// Request body limit of pack preview and import: room for several full-size (2 MiB) base64 artwork assets.
pub const MAX_PACK_TRANSFER_BYTES: usize = 24 * 1024 * 1024;
const MAX_TRANSFER_ID_CHARS: usize = 80;
const ARTWORK_MEMBER: &str = "artwork";

/// A complete Card pack transfer with the exporter's managed artwork for the pack's Cards.
#[derive(Clone, Debug)]
pub struct CardPackArtworkTransfer {
    pack: CardPackTransfer,
    artwork: ArtworkTransfer,
}

/// Artwork identities and uploaded assets, addressed by stable transfer IDs rather than Account-local IDs.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArtworkTransfer {
    pub identities: Vec<TransferredArtworkIdentity>,
    pub assets: Vec<TransferredArtworkAsset>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransferredArtworkIdentity {
    pub id: String,
    pub name: String,
    pub card_revision: CardRevisionId,
    /// A transfer asset ID from `assets`, built-in `system:<templateId>` art, or none.
    pub artwork_asset_id: Option<String>,
    pub crop: ArtworkCrop,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransferredArtworkAsset {
    pub id: String,
    pub media_type: String,
    #[serde(with = "base64_bytes")]
    pub data: Vec<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ArtworkImportStatus {
    New,
    AlreadyPresent,
    IdentityConflict,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkIdentityImportPreview {
    pub id: String,
    pub card_revision: CardRevisionId,
    pub status: ArtworkImportStatus,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkAssetImportPreview {
    pub id: String,
    pub status: ArtworkImportStatus,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkImportPreview {
    pub identities: Vec<ArtworkIdentityImportPreview>,
    pub assets: Vec<ArtworkAssetImportPreview>,
}

impl ArtworkImportPreview {
    fn has_conflict(&self) -> bool {
        self.identities
            .iter()
            .map(|identity| identity.status)
            .chain(self.assets.iter().map(|asset| asset.status))
            .any(|status| status == ArtworkImportStatus::IdentityConflict)
    }
}

/// Pack preview: the core Card and manifest dispositions plus artwork dispositions.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardPackArtworkImportPreview {
    #[serde(flatten)]
    pub pack: CardPackImportPreview,
    pub artwork: ArtworkImportPreview,
}

impl CardPackArtworkTransfer {
    pub fn new(pack: CardPackTransfer, artwork: ArtworkTransfer) -> Result<Self, String> {
        validate_artwork(&pack, &artwork)?;
        Ok(Self { pack, artwork })
    }

    pub fn pack(&self) -> &CardPackTransfer {
        &self.pack
    }

    pub fn artwork(&self) -> &ArtworkTransfer {
        &self.artwork
    }
}

impl Serialize for CardPackArtworkTransfer {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        use serde::ser::Error;
        let mut document = serde_json::to_value(&self.pack).map_err(S::Error::custom)?;
        // Packs without artwork keep the plain core document shape.
        if self.artwork != ArtworkTransfer::default() {
            let artwork = serde_json::to_value(&self.artwork).map_err(S::Error::custom)?;
            document
                .as_object_mut()
                .ok_or_else(|| S::Error::custom("Card pack transfer must be an object"))?
                .insert(ARTWORK_MEMBER.to_string(), artwork);
        }
        document.serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for CardPackArtworkTransfer {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        use serde::de::Error;
        let mut document = serde_json::Map::deserialize(deserializer)?;
        let artwork = match document.remove(ARTWORK_MEMBER) {
            Some(artwork) => serde_json::from_value(artwork).map_err(D::Error::custom)?,
            None => ArtworkTransfer::default(),
        };
        let pack = serde_json::from_value(serde_json::Value::Object(document))
            .map_err(D::Error::custom)?;
        Self::new(pack, artwork).map_err(D::Error::custom)
    }
}

fn validate_artwork(pack: &CardPackTransfer, artwork: &ArtworkTransfer) -> Result<(), String> {
    let mut asset_ids = BTreeSet::new();
    for asset in &artwork.assets {
        validate_transfer_id("asset", &asset.id)?;
        if !asset_ids.insert(asset.id.as_str()) {
            return Err(format!("Artwork asset {} is listed twice.", asset.id));
        }
        validate_image(Some(&asset.media_type), &asset.data)
            .map_err(|error| format!("Artwork asset {}: {error}", asset.id))?;
    }
    let mut identity_ids = BTreeSet::new();
    let mut referenced_assets = BTreeSet::new();
    for identity in &artwork.identities {
        validate_transfer_id("identity", &identity.id)?;
        if !identity_ids.insert(identity.id.as_str()) {
            return Err(format!("Artwork identity {} is listed twice.", identity.id));
        }
        let name = validate_name(&identity.name)
            .map_err(|error| format!("Artwork identity {}: {error}", identity.id))?;
        if name != identity.name {
            return Err(format!(
                "Artwork identity {} name must not have surrounding whitespace.",
                identity.id
            ));
        }
        validate_crop(identity.crop)
            .map_err(|error| format!("Artwork identity {}: {error}", identity.id))?;
        if pack.cards().resolve(&identity.card_revision).is_none() {
            return Err(format!(
                "Artwork identity {} binds Card revision {} outside the pack.",
                identity.id, identity.card_revision
            ));
        }
        match identity.artwork_asset_id.as_deref() {
            None => {}
            Some(asset_id) if is_system_artwork_reference(asset_id) => {
                if !is_known_system_artwork(asset_id) {
                    return Err(format!(
                        "Artwork identity {} refers to unknown built-in art {asset_id}.",
                        identity.id
                    ));
                }
            }
            Some(asset_id) => {
                if !asset_ids.contains(asset_id) {
                    return Err(format!(
                        "Artwork identity {} refers to missing asset {asset_id}.",
                        identity.id
                    ));
                }
                referenced_assets.insert(asset_id);
            }
        }
    }
    if let Some(unused) = asset_ids.difference(&referenced_assets).next() {
        return Err(format!(
            "Artwork asset {unused} is not used by any identity."
        ));
    }
    Ok(())
}

fn validate_transfer_id(kind: &str, id: &str) -> Result<(), String> {
    let valid = !id.is_empty()
        && id.len() <= MAX_TRANSFER_ID_CHARS
        && id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-');
    if valid {
        Ok(())
    } else {
        Err(format!(
            "Artwork {kind} id {id:?} is not a valid transfer id."
        ))
    }
}

/// Exports the Account's artwork identities bound to Cards of `pack`, with every uploaded asset they use.
pub(super) fn export_artwork(
    connection: &Connection,
    user_id: i64,
    pack: &CardPackTransfer,
) -> Result<ArtworkTransfer, CardWorkshopError> {
    let mut statement = connection.prepare(
        "
        SELECT id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom,
               coalesce(source_id, id)
        FROM card_artwork_identities
        WHERE user_id = ?1
        ",
    )?;
    let rows = statement.query_map(params![user_id], |row| {
        Ok((read_identity_row(row)?, row.get::<_, String>(8)?))
    })?;
    let mut identities = Vec::new();
    let mut assets = BTreeMap::new();
    for row in rows {
        let (identity, transfer_id) = row?;
        if pack.cards().resolve(&identity.card_revision).is_none() {
            continue;
        }
        let artwork_asset_id = match identity.artwork_asset_id {
            Some(asset_id) if !is_system_artwork_reference(&asset_id) => {
                let asset = load_local_asset(connection, user_id, &asset_id)?
                    .ok_or(CardWorkshopError::NotFound)?;
                let id = asset.id.clone();
                assets.insert(id.clone(), asset);
                Some(id)
            }
            asset_id => asset_id,
        };
        identities.push(TransferredArtworkIdentity {
            id: transfer_id,
            name: identity.name,
            card_revision: identity.card_revision,
            artwork_asset_id,
            crop: identity.crop,
        });
    }
    identities.sort_by(|left, right| {
        (&left.card_revision, &left.id).cmp(&(&right.card_revision, &right.id))
    });
    Ok(ArtworkTransfer {
        identities,
        assets: assets.into_values().collect(),
    })
}

/// Compares incoming artwork with the Account's existing artwork by transfer identity, without writing.
pub(super) fn preview_artwork(
    connection: &Connection,
    user_id: i64,
    artwork: &ArtworkTransfer,
) -> Result<ArtworkImportPreview, CardWorkshopError> {
    let mut preview = ArtworkImportPreview::default();
    for asset in &artwork.assets {
        let status = match find_asset(connection, user_id, &asset.id)? {
            None => ArtworkImportStatus::New,
            Some((_, existing)) if &existing == asset => ArtworkImportStatus::AlreadyPresent,
            Some(_) => ArtworkImportStatus::IdentityConflict,
        };
        preview.assets.push(ArtworkAssetImportPreview {
            id: asset.id.clone(),
            status,
        });
    }
    for identity in &artwork.identities {
        let status = match find_identity(connection, user_id, &identity.id)? {
            None => ArtworkImportStatus::New,
            Some(existing) if &existing == identity => ArtworkImportStatus::AlreadyPresent,
            Some(_) => ArtworkImportStatus::IdentityConflict,
        };
        preview.identities.push(ArtworkIdentityImportPreview {
            id: identity.id.clone(),
            card_revision: identity.card_revision.clone(),
            status,
        });
    }
    Ok(preview)
}

/// Inserts new artwork after the pack's Cards are accessible. Conflicts reject the whole installation.
pub(super) fn install_artwork(
    connection: &Connection,
    user_id: i64,
    artwork: &ArtworkTransfer,
    preview: &ArtworkImportPreview,
) -> Result<(), CardWorkshopError> {
    if preview.has_conflict() {
        return Err(CardWorkshopError::ArtworkConflict);
    }
    let mut local_assets = BTreeMap::new();
    for asset in &artwork.assets {
        let local_id = match find_asset(connection, user_id, &asset.id)? {
            Some((local_id, _)) => local_id,
            None => {
                let local_id = random_hex_id("art-");
                connection.execute(
                    "INSERT INTO card_artwork_assets (id, user_id, media_type, bytes, source_id) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![local_id, user_id, asset.media_type, asset.data, asset.id],
                )?;
                local_id
            }
        };
        local_assets.insert(asset.id.as_str(), local_id);
    }
    for (identity, disposition) in artwork.identities.iter().zip(&preview.identities) {
        if disposition.status != ArtworkImportStatus::New {
            continue;
        }
        let asset_id = identity
            .artwork_asset_id
            .as_deref()
            .map(|asset_id| local_assets.get(asset_id).map_or(asset_id, String::as_str));
        connection.execute(
            "
            INSERT INTO card_artwork_identities
                (id, user_id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom, source_id)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ",
            params![
                random_hex_id("visual-"),
                user_id,
                identity.name,
                identity.card_revision.card_id(),
                identity.card_revision.revision(),
                asset_id,
                identity.crop.focus_x,
                identity.crop.focus_y,
                identity.crop.zoom,
                identity.id
            ],
        )?;
    }
    Ok(())
}

/// Finds the Account's asset whose transfer identity is `transfer_id`, returning its local ID and transfer form.
fn find_asset(
    connection: &Connection,
    user_id: i64,
    transfer_id: &str,
) -> Result<Option<(String, TransferredArtworkAsset)>, CardWorkshopError> {
    Ok(connection
        .query_row(
            "
            SELECT id, coalesce(source_id, id), media_type, bytes FROM card_artwork_assets
            WHERE user_id = ?1 AND (source_id = ?2 OR (source_id IS NULL AND id = ?2))
            ",
            params![user_id, transfer_id],
            |row| {
                Ok((
                    row.get(0)?,
                    TransferredArtworkAsset {
                        id: row.get(1)?,
                        media_type: row.get(2)?,
                        data: row.get(3)?,
                    },
                ))
            },
        )
        .optional()?)
}

fn load_local_asset(
    connection: &Connection,
    user_id: i64,
    local_id: &str,
) -> Result<Option<TransferredArtworkAsset>, CardWorkshopError> {
    Ok(connection
        .query_row(
            "SELECT coalesce(source_id, id), media_type, bytes FROM card_artwork_assets WHERE user_id = ?1 AND id = ?2",
            params![user_id, local_id],
            |row| {
                Ok(TransferredArtworkAsset {
                    id: row.get(0)?,
                    media_type: row.get(1)?,
                    data: row.get(2)?,
                })
            },
        )
        .optional()?)
}

/// Finds the Account's identity whose transfer identity is `transfer_id`, in transfer form.
fn find_identity(
    connection: &Connection,
    user_id: i64,
    transfer_id: &str,
) -> Result<Option<TransferredArtworkIdentity>, CardWorkshopError> {
    let found = connection
        .query_row(
            "
            SELECT id, name, core_card_id, revision, artwork_asset_id, focus_x, focus_y, zoom
            FROM card_artwork_identities
            WHERE user_id = ?1 AND (source_id = ?2 OR (source_id IS NULL AND id = ?2))
            ",
            params![user_id, transfer_id],
            read_identity_row,
        )
        .optional()?;
    let Some(identity) = found else {
        return Ok(None);
    };
    let artwork_asset_id = match identity.artwork_asset_id {
        Some(asset_id) if !is_system_artwork_reference(&asset_id) => {
            load_local_asset(connection, user_id, &asset_id)?.map(|asset| asset.id)
        }
        asset_id => asset_id,
    };
    Ok(Some(TransferredArtworkIdentity {
        id: transfer_id.to_string(),
        name: identity.name,
        card_revision: identity.card_revision,
        artwork_asset_id,
        crop: identity.crop,
    }))
}

mod base64_bytes {
    use super::{BASE64, Engine};
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(bytes: &[u8], serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&BASE64.encode(bytes))
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<u8>, D::Error> {
        let encoded = String::deserialize(deserializer)?;
        BASE64.decode(encoded).map_err(|error| {
            serde::de::Error::custom(format!("artwork data is not base64: {error}"))
        })
    }
}
