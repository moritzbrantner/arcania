//! Starting definitions for new Card Workshop Cards, one per buildable Card kind.
//! They are plain data over the existing `CardDefinition` model; clients replace
//! the placeholder `custom-new-*` ID with a fresh custom ID before saving.
use crate::CardDefinition;

/// Shared with the frontend, which imports the same file.
pub const NEW_CARD_TEMPLATES_JSON: &str = include_str!("new-card-templates.json");

pub fn new_card_templates() -> Vec<CardDefinition> {
    serde_json::from_str(NEW_CARD_TEMPLATES_JSON).expect("new-card templates are valid definitions")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CardKind, workshop::validate_card_for_experiment};

    #[test]
    fn templates_cover_each_buildable_kind_with_valid_playable_definitions() {
        let templates = new_card_templates();
        let kinds: Vec<_> = templates
            .iter()
            .map(|card| match card.kind {
                CardKind::Unit { .. } => "unit",
                CardKind::Spell { .. } => "spell",
                CardKind::Item { .. } => "item",
                CardKind::Building { .. } => "building",
                CardKind::ManaSource => "manaSource",
            })
            .collect();
        assert_eq!(kinds, ["unit", "spell", "item", "building"]);
        for card in &templates {
            assert!(card.id.starts_with("custom-new-"), "{}", card.id);
            assert_eq!(card.validate(), Ok(()), "{}", card.name);
            assert_eq!(validate_card_for_experiment(card), Ok(()), "{}", card.name);
        }
    }

    #[test]
    fn templates_round_trip_through_the_definition_model_exactly() {
        let source: serde_json::Value = serde_json::from_str(NEW_CARD_TEMPLATES_JSON).unwrap();
        let reserialized = serde_json::to_value(new_card_templates()).unwrap();
        assert_eq!(reserialized, source);
    }
}
