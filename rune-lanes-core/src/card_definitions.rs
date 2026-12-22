use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::match_session::{
    BuffTargetPolicy, BuildingEffect, Card, CardHook, CardKind, EffectStep, EffectTargetSelector,
    ItemActiveEffect, ItemPassiveEffect, MAX_SPELL_EFFECT_SEQUENCE_STEPS, Rarity, SpellEffect,
    effect_can_target_caster_hero, hook_step_condition_is_reachable, hook_steps_accept_subject,
    sequence_has_reachable_target, step_condition_is_reachable,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CardDefinition {
    pub id: String,
    pub name: String,
    pub rarity: Rarity,
    pub cost: u8,
    pub text: String,
    pub kind: CardKind,
    #[serde(default, skip_serializing_if = "CardTaxonomy::is_empty")]
    pub taxonomy: CardTaxonomy,
}

/// Authoring and discovery metadata; it never contributes match Card mechanics.
/// Tags use lowercase letters, digits and single interior hyphens. Drafts may
/// retain invalid values, but publication validates them without normalization.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CardTaxonomy {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub faction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub traits: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub families: Vec<String>,
}

impl CardTaxonomy {
    pub fn is_empty(&self) -> bool {
        self.faction.is_none()
            && self.element.is_none()
            && self.traits.is_empty()
            && self.families.is_empty()
    }

    fn validation_errors(&self) -> Vec<CardDefinitionValidationError> {
        let mut errors = Vec::new();
        for (field, tag) in [("faction", &self.faction), ("element", &self.element)] {
            if let Some(tag) = tag {
                validate_taxonomy_tag(&format!("taxonomy.{field}"), tag, &mut errors);
            }
        }
        for (field, tags) in [("traits", &self.traits), ("families", &self.families)] {
            let mut seen = BTreeSet::new();
            for (index, tag) in tags.iter().enumerate() {
                let path = format!("taxonomy.{field}[{index}]");
                validate_taxonomy_tag(&path, tag, &mut errors);
                if !seen.insert(tag) {
                    errors.push(CardDefinitionValidationError::DuplicateTaxonomyTag {
                        field: path,
                        value: tag.clone(),
                    });
                }
            }
        }
        errors
    }
}

fn validate_taxonomy_tag(field: &str, tag: &str, errors: &mut Vec<CardDefinitionValidationError>) {
    if !valid_card_id(tag) {
        errors.push(CardDefinitionValidationError::InvalidTaxonomyTag {
            field: field.to_string(),
            value: tag.to_string(),
        });
    }
}

impl CardDefinition {
    pub fn instantiate(&self, instance_id: impl Into<String>) -> Card {
        Card {
            id: instance_id.into(),
            template_id: self.id.clone(),
            name: self.name.clone(),
            rarity: self.rarity,
            cost: self.cost,
            text: self.text.clone(),
            kind: self.kind.clone(),
        }
    }

    pub fn validation_errors(&self) -> Vec<CardDefinitionValidationError> {
        let mut errors = self.taxonomy.validation_errors();

        if !valid_card_id(&self.id) {
            errors.push(CardDefinitionValidationError::InvalidId {
                value: self.id.clone(),
            });
        }
        if self.name.trim().is_empty() {
            errors.push(CardDefinitionValidationError::BlankName);
        }

        match &self.kind {
            CardKind::Unit {
                attack,
                armor,
                max_ap,
                hooks,
            } => {
                if *attack < 0 {
                    errors.push(CardDefinitionValidationError::NegativeValue {
                        field: "kind.attack".to_string(),
                        value: *attack,
                    });
                }
                if *armor <= 0 {
                    errors.push(CardDefinitionValidationError::NonPositiveValue {
                        field: "kind.armor".to_string(),
                        value: *armor,
                    });
                }
                if *max_ap == 0 {
                    errors.push(CardDefinitionValidationError::ZeroValue {
                        field: "kind.maxAp".to_string(),
                    });
                }
                validate_card_hooks(hooks, &mut errors);
            }
            CardKind::Spell { range, effect, .. } => {
                validate_spell_effect(*range, effect, &mut errors);
            }
            CardKind::Item {
                range,
                targets,
                passive,
                active,
            } => {
                if *range == 0
                    && (matches!(targets, BuffTargetPolicy::UnitsOnly)
                        || (matches!(targets, BuffTargetPolicy::UnitsAndHeroes)
                            && !item_has_effect_on_hero(passive, active.as_ref())))
                {
                    errors.push(CardDefinitionValidationError::ZeroValue {
                        field: "kind.range".to_string(),
                    });
                }
                let passive_is_noop = item_passive_is_noop(passive, *targets);
                if passive_is_noop && active.is_none() {
                    errors.push(CardDefinitionValidationError::EmptyStatChange {
                        field: "kind.passive".to_string(),
                    });
                }
                if let Some(active) = active {
                    validate_item_active_effect(active, *targets, &mut errors);
                }
            }
            CardKind::Building { effect } => validate_building_effect(effect, &mut errors),
            CardKind::ManaSource => {}
        }

        errors
    }

    pub fn validate(&self) -> Result<(), Vec<CardDefinitionValidationError>> {
        let errors = self.validation_errors();
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors)
        }
    }
}

impl From<Card> for CardDefinition {
    fn from(card: Card) -> Self {
        Self {
            id: card.template_id,
            name: card.name,
            rarity: card.rarity,
            cost: card.cost,
            text: card.text,
            kind: card.kind,
            taxonomy: CardTaxonomy::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardRevisionId {
    card_id: String,
    revision: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UncheckedCardRevisionId {
    card_id: String,
    revision: u32,
}

impl<'de> Deserialize<'de> for CardRevisionId {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let unchecked = UncheckedCardRevisionId::deserialize(deserializer)?;
        if unchecked.revision == 0 {
            return Err(serde::de::Error::custom("card revisions start at 1"));
        }
        if !valid_card_id(&unchecked.card_id) {
            return Err(serde::de::Error::custom(
                "card revision has an invalid card id",
            ));
        }

        Ok(Self {
            card_id: unchecked.card_id,
            revision: unchecked.revision,
        })
    }
}

impl CardRevisionId {
    pub fn card_id(&self) -> &str {
        &self.card_id
    }

    pub fn revision(&self) -> u32 {
        self.revision
    }
}

impl fmt::Display for CardRevisionId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}@{}", self.card_id, self.revision)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishedCardRevision {
    id: CardRevisionId,
    definition: CardDefinition,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UncheckedPublishedCardRevision {
    id: CardRevisionId,
    definition: CardDefinition,
}

impl<'de> Deserialize<'de> for PublishedCardRevision {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let unchecked = UncheckedPublishedCardRevision::deserialize(deserializer)?;
        let published = Self {
            id: unchecked.id,
            definition: unchecked.definition,
        };
        published
            .validate()
            .map_err(|error| serde::de::Error::custom(error.to_string()))?;
        Ok(published)
    }
}

impl PublishedCardRevision {
    pub fn new(
        definition: CardDefinition,
        revision: u32,
    ) -> Result<Self, PublishedCardRevisionError> {
        let id = CardRevisionId {
            card_id: definition.id.clone(),
            revision,
        };
        let published = Self { id, definition };
        published.validate()?;
        Ok(published)
    }

    pub fn id(&self) -> &CardRevisionId {
        &self.id
    }

    pub fn definition(&self) -> &CardDefinition {
        &self.definition
    }

    pub fn validate(&self) -> Result<(), PublishedCardRevisionError> {
        if self.id.revision == 0 {
            return Err(PublishedCardRevisionError::ZeroRevision);
        }
        if self.id.card_id != self.definition.id {
            return Err(PublishedCardRevisionError::CardIdMismatch {
                revision_card_id: self.id.card_id.clone(),
                definition_card_id: self.definition.id.clone(),
            });
        }

        let errors = self.definition.validation_errors();
        if errors.is_empty() {
            Ok(())
        } else {
            Err(PublishedCardRevisionError::InvalidDefinition {
                card_id: self.definition.id.clone(),
                errors,
            })
        }
    }
}

#[derive(Clone, Debug)]
pub struct CardCatalog {
    revisions: BTreeMap<CardRevisionId, PublishedCardRevision>,
    latest: BTreeMap<String, CardRevisionId>,
}

impl CardCatalog {
    pub fn new(
        revisions: impl IntoIterator<Item = PublishedCardRevision>,
    ) -> Result<Self, CardCatalogError> {
        let mut catalog = Self {
            revisions: BTreeMap::new(),
            latest: BTreeMap::new(),
        };

        for revision in revisions {
            revision
                .validate()
                .map_err(CardCatalogError::InvalidRevision)?;
            let id = revision.id().clone();
            if catalog.revisions.contains_key(&id) {
                return Err(CardCatalogError::DuplicateRevision(id));
            }

            let latest = catalog
                .latest
                .entry(id.card_id.clone())
                .or_insert_with(|| id.clone());
            if id.revision > latest.revision {
                *latest = id.clone();
            }
            catalog.revisions.insert(id, revision);
        }

        Ok(catalog)
    }

    /// Every exact published revision, in stable identity order.
    pub fn revisions(&self) -> impl Iterator<Item = &PublishedCardRevision> {
        self.revisions.values()
    }

    pub fn resolve(&self, id: &CardRevisionId) -> Option<&PublishedCardRevision> {
        self.revisions.get(id)
    }

    pub fn latest(&self, card_id: &str) -> Option<&PublishedCardRevision> {
        self.latest
            .get(card_id)
            .and_then(|revision_id| self.revisions.get(revision_id))
    }

    /// Discover exact revisions in stable identity order. Every supplied field
    /// must match; trait and family lists require all listed tags, regardless of
    /// order. Empty taxonomy selects all revisions, without a latest fallback.
    pub fn discover<'a>(
        &'a self,
        taxonomy: &'a CardTaxonomy,
    ) -> impl Iterator<Item = &'a PublishedCardRevision> {
        self.revisions.values().filter(move |revision| {
            let candidate = &revision.definition().taxonomy;
            taxonomy
                .faction
                .as_ref()
                .is_none_or(|tag| candidate.faction.as_ref() == Some(tag))
                && taxonomy
                    .element
                    .as_ref()
                    .is_none_or(|tag| candidate.element.as_ref() == Some(tag))
                && taxonomy
                    .traits
                    .iter()
                    .all(|tag| candidate.traits.contains(tag))
                && taxonomy
                    .families
                    .iter()
                    .all(|tag| candidate.families.contains(tag))
        })
    }

    pub fn instantiate_latest(
        &self,
        card_id: &str,
        instance_id: impl Into<String>,
    ) -> Option<Card> {
        self.latest(card_id)
            .map(|revision| revision.definition().instantiate(instance_id))
    }

    pub fn len(&self) -> usize {
        self.revisions.len()
    }

    pub fn is_empty(&self) -> bool {
        self.revisions.is_empty()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CardDefinitionValidationError {
    InvalidId {
        value: String,
    },
    BlankName,
    InvalidTaxonomyTag {
        field: String,
        value: String,
    },
    DuplicateTaxonomyTag {
        field: String,
        value: String,
    },
    NegativeValue {
        field: String,
        value: i32,
    },
    NonPositiveValue {
        field: String,
        value: i32,
    },
    ZeroValue {
        field: String,
    },
    EmptyStatChange {
        field: String,
    },
    EmptyEffectSequence {
        field: String,
    },
    TooManyEffectSteps {
        field: String,
        max: usize,
    },
    NestedEffectSequence {
        field: String,
    },
    /// No single target satisfies every targeted step (e.g. heal an ally, then damage an enemy).
    IncompatibleEffectSteps {
        field: String,
    },
    /// A step's selector names a piece its effect may not act on (e.g. damage the caster's Hero).
    IllegalStepSelector {
        field: String,
    },
    /// A step's condition can never hold when the step is reached (e.g. a Buff only if the target is a Hero).
    UnreachableStepCondition {
        field: String,
    },
    /// A Unit card has a second hook for the same event.
    DuplicateCardHook {
        field: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PublishedCardRevisionError {
    ZeroRevision,
    CardIdMismatch {
        revision_card_id: String,
        definition_card_id: String,
    },
    InvalidDefinition {
        card_id: String,
        errors: Vec<CardDefinitionValidationError>,
    },
}

impl fmt::Display for PublishedCardRevisionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::ZeroRevision => formatter.write_str("card revisions start at 1"),
            Self::CardIdMismatch {
                revision_card_id,
                definition_card_id,
            } => write!(
                formatter,
                "revision card id {revision_card_id} does not match definition id {definition_card_id}"
            ),
            Self::InvalidDefinition { card_id, errors } => {
                write!(
                    formatter,
                    "card {card_id} has {} validation error(s)",
                    errors.len()
                )
            }
        }
    }
}

impl std::error::Error for PublishedCardRevisionError {}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CardCatalogError {
    InvalidRevision(PublishedCardRevisionError),
    DuplicateRevision(CardRevisionId),
}

impl fmt::Display for CardCatalogError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidRevision(error) => error.fmt(formatter),
            Self::DuplicateRevision(id) => write!(formatter, "duplicate card revision {id}"),
        }
    }
}

impl std::error::Error for CardCatalogError {}

fn valid_card_id(id: &str) -> bool {
    !id.is_empty()
        && !id.starts_with('-')
        && !id.ends_with('-')
        && !id.contains("--")
        && id
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn validate_spell_effect(
    range: u8,
    effect: &SpellEffect,
    errors: &mut Vec<CardDefinitionValidationError>,
) {
    if spell_requires_positive_range(effect) {
        require_positive_u8(errors, "kind.range", range);
    }

    validate_spell_effect_parameters(effect, "kind.effect", errors);
}

fn validate_spell_effect_parameters(
    effect: &SpellEffect,
    field: &str,
    errors: &mut Vec<CardDefinitionValidationError>,
) {
    let amount_field = format!("{field}.amount");
    match effect {
        SpellEffect::Heal { amount } | SpellEffect::Damage { amount } => {
            require_positive_i32(errors, &amount_field, *amount);
        }
        SpellEffect::Buff { attack, armor } => {
            require_nonzero_stats(errors, field, *attack, *armor, 0);
        }
        SpellEffect::StatBuff {
            attack,
            armor,
            max_ap,
            targets,
        } => {
            require_effective_stats(errors, field, *attack, *armor, *max_ap, *targets);
        }
        SpellEffect::Draw { amount } => {
            require_positive_u8(errors, &amount_field, *amount);
        }
        SpellEffect::AreaDamage { amount, radius } => {
            require_positive_i32(errors, &amount_field, *amount);
            require_positive_u8(errors, &format!("{field}.radius"), *radius);
        }
        SpellEffect::LineDamage { amount } => {
            require_positive_i32(errors, &amount_field, *amount);
        }
        SpellEffect::Sequence { steps } => validate_effect_sequence(steps, field, errors),
    }
}

fn validate_effect_sequence(
    steps: &[EffectStep],
    field: &str,
    errors: &mut Vec<CardDefinitionValidationError>,
) {
    let steps_field = format!("{field}.steps");
    if !validate_effect_step_shapes(steps, &steps_field, errors) {
        return;
    }
    if !sequence_has_reachable_target(steps) {
        errors.push(CardDefinitionValidationError::IncompatibleEffectSteps { field: steps_field });
        return;
    }
    for index in 0..steps.len() {
        if !step_condition_is_reachable(steps, index) {
            errors.push(CardDefinitionValidationError::UnreachableStepCondition {
                field: format!("{steps_field}[{index}].condition"),
            });
        }
    }
}

/// Hooks follow the effect-sequence rules with the summoned Unit as the chosen
/// target, and a Unit card has at most one hook per event.
fn validate_card_hooks(hooks: &[CardHook], errors: &mut Vec<CardDefinitionValidationError>) {
    let mut seen = BTreeSet::new();
    for (index, hook) in hooks.iter().enumerate() {
        let hook_field = format!("kind.hooks[{index}]");
        if !seen.insert(hook.on) {
            errors.push(CardDefinitionValidationError::DuplicateCardHook {
                field: format!("{hook_field}.on"),
            });
        }
        let steps_field = format!("{hook_field}.steps");
        if !validate_effect_step_shapes(&hook.steps, &steps_field, errors) {
            continue;
        }
        if !hook_steps_accept_subject(&hook.steps) {
            errors.push(CardDefinitionValidationError::IncompatibleEffectSteps {
                field: steps_field,
            });
            continue;
        }
        for (step_index, step) in hook.steps.iter().enumerate() {
            if !hook_step_condition_is_reachable(step) {
                errors.push(CardDefinitionValidationError::UnreachableStepCondition {
                    field: format!("{steps_field}[{step_index}].condition"),
                });
            }
        }
    }
}

/// Checks bounds, nesting, step parameters and selectors. Returns whether the
/// steps are a bounded flat list whose targets are worth judging.
fn validate_effect_step_shapes(
    steps: &[EffectStep],
    steps_field: &str,
    errors: &mut Vec<CardDefinitionValidationError>,
) -> bool {
    let steps_field = steps_field.to_string();
    if steps.is_empty() {
        errors.push(CardDefinitionValidationError::EmptyEffectSequence { field: steps_field });
        return false;
    }
    if steps.len() > MAX_SPELL_EFFECT_SEQUENCE_STEPS {
        errors.push(CardDefinitionValidationError::TooManyEffectSteps {
            field: steps_field.clone(),
            max: MAX_SPELL_EFFECT_SEQUENCE_STEPS,
        });
    }
    let mut flat = true;
    for (index, step) in steps.iter().enumerate() {
        let step_field = format!("{steps_field}[{index}]");
        if matches!(step.effect, SpellEffect::Sequence { .. }) {
            flat = false;
            errors.push(CardDefinitionValidationError::NestedEffectSequence { field: step_field });
            continue;
        }
        validate_spell_effect_parameters(&step.effect, &step_field, errors);
        if step.selector == EffectTargetSelector::CasterHero
            && !effect_can_target_caster_hero(&step.effect)
        {
            errors.push(CardDefinitionValidationError::IllegalStepSelector {
                field: format!("{step_field}.selector"),
            });
        }
    }
    flat && steps.len() <= MAX_SPELL_EFFECT_SEQUENCE_STEPS
}

fn spell_requires_positive_range(effect: &SpellEffect) -> bool {
    match effect {
        SpellEffect::Sequence { steps } => steps
            .iter()
            .filter(|step| step.acts_on_chosen_target())
            .any(|step| spell_requires_positive_range(&step.effect)),
        SpellEffect::Damage { .. }
        | SpellEffect::AreaDamage { .. }
        | SpellEffect::LineDamage { .. }
        | SpellEffect::Buff { .. } => true,
        SpellEffect::StatBuff {
            targets: BuffTargetPolicy::UnitsOnly,
            ..
        } => true,
        SpellEffect::StatBuff {
            targets: BuffTargetPolicy::UnitsAndHeroes,
            attack,
            armor,
            max_ap,
        } => !stat_change_has_effect_on_hero(*attack, *armor, *max_ap),
        SpellEffect::Heal { .. } | SpellEffect::Draw { .. } | SpellEffect::StatBuff { .. } => false,
    }
}

fn item_passive_is_noop(passive: &ItemPassiveEffect, targets: BuffTargetPolicy) -> bool {
    match passive {
        ItemPassiveEffect::StatBonus {
            attack,
            armor,
            max_ap,
        } => !stat_change_has_effect(*attack, *armor, *max_ap, targets),
    }
}

fn item_has_effect_on_hero(passive: &ItemPassiveEffect, active: Option<&ItemActiveEffect>) -> bool {
    let passive_has_effect = match passive {
        ItemPassiveEffect::StatBonus {
            attack,
            armor,
            max_ap,
        } => stat_change_has_effect_on_hero(*attack, *armor, *max_ap),
    };
    passive_has_effect
        || active.is_some_and(|active| match active {
            ItemActiveEffect::HealCarrier { .. }
            | ItemActiveEffect::DamageTarget { .. }
            | ItemActiveEffect::Draw { .. } => true,
            ItemActiveEffect::StatMarker {
                attack,
                armor,
                max_ap,
                ..
            } => stat_change_has_effect_on_hero(*attack, *armor, *max_ap),
        })
}

fn validate_item_active_effect(
    active: &ItemActiveEffect,
    targets: BuffTargetPolicy,
    errors: &mut Vec<CardDefinitionValidationError>,
) {
    match active {
        ItemActiveEffect::HealCarrier { amount, .. } => {
            require_positive_i32(errors, "kind.active.amount", *amount);
        }
        ItemActiveEffect::DamageTarget { amount, range, .. } => {
            require_positive_i32(errors, "kind.active.amount", *amount);
            require_positive_u8(errors, "kind.active.range", *range);
        }
        ItemActiveEffect::Draw { amount, .. } => {
            require_positive_u8(errors, "kind.active.amount", *amount);
        }
        ItemActiveEffect::StatMarker {
            attack,
            armor,
            max_ap,
            ..
        } => {
            require_effective_stats(errors, "kind.active", *attack, *armor, *max_ap, targets);
        }
    }
}

fn validate_building_effect(
    effect: &BuildingEffect,
    errors: &mut Vec<CardDefinitionValidationError>,
) {
    match effect {
        BuildingEffect::TurnStartMana { amount } => {
            require_positive_u8(errors, "kind.effect.amount", *amount);
        }
        BuildingEffect::AuraStatBonus {
            targets,
            attack,
            armor,
            max_ap,
            ..
        }
        | BuildingEffect::ActivatedStatBonus {
            targets,
            attack,
            armor,
            max_ap,
            ..
        } => {
            require_effective_stats(errors, "kind.effect", *attack, *armor, *max_ap, *targets);
        }
        BuildingEffect::ActivatedDamageLine { range, amount } => {
            require_positive_u8(errors, "kind.effect.range", *range);
            require_positive_i32(errors, "kind.effect.amount", *amount);
        }
        BuildingEffect::ActivatedHeal { amount, .. } => {
            require_positive_i32(errors, "kind.effect.amount", *amount);
        }
    }
}

fn require_positive_i32(errors: &mut Vec<CardDefinitionValidationError>, field: &str, value: i32) {
    if value <= 0 {
        errors.push(CardDefinitionValidationError::NonPositiveValue {
            field: field.to_string(),
            value,
        });
    }
}

fn require_positive_u8(errors: &mut Vec<CardDefinitionValidationError>, field: &str, value: u8) {
    if value == 0 {
        errors.push(CardDefinitionValidationError::ZeroValue {
            field: field.to_string(),
        });
    }
}

fn require_nonzero_stats(
    errors: &mut Vec<CardDefinitionValidationError>,
    field: &str,
    attack: i32,
    armor: i32,
    max_ap: i8,
) {
    if attack == 0 && armor == 0 && max_ap == 0 {
        errors.push(CardDefinitionValidationError::EmptyStatChange {
            field: field.to_string(),
        });
    }
}

fn require_effective_stats(
    errors: &mut Vec<CardDefinitionValidationError>,
    field: &str,
    attack: i32,
    armor: i32,
    max_ap: i8,
    targets: BuffTargetPolicy,
) {
    if !stat_change_has_effect(attack, armor, max_ap, targets) {
        errors.push(CardDefinitionValidationError::EmptyStatChange {
            field: field.to_string(),
        });
    }
}

fn stat_change_has_effect(attack: i32, armor: i32, max_ap: i8, targets: BuffTargetPolicy) -> bool {
    attack != 0
        || max_ap != 0
        || armor > 0
        || (armor < 0 && !matches!(targets, BuffTargetPolicy::HeroesOnly))
}

fn stat_change_has_effect_on_hero(attack: i32, armor: i32, max_ap: i8) -> bool {
    attack != 0 || max_ap != 0 || armor > 0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::match_session::EffectCondition;

    fn unit_definition() -> CardDefinition {
        CardDefinition {
            taxonomy: Default::default(),
            id: "ash-duelist".to_string(),
            name: "Ash Duelist".to_string(),
            rarity: Rarity::Advanced,
            cost: 2,
            text: "2 attack / 3 armor / 2 AP.".to_string(),
            kind: CardKind::Unit {
                attack: 2,
                armor: 3,
                max_ap: 2,
                hooks: Vec::new(),
            },
        }
    }

    #[test]
    fn taxonomy_survives_published_revision_round_trip_without_changing_match_cards() {
        let definition = unit_definition();
        let original_card = serde_json::to_value(definition.instantiate("player-1")).unwrap();
        let mut authored = serde_json::to_value(&definition).unwrap();
        let taxonomy = serde_json::json!({
            "faction": "ember-court",
            "element": "fire",
            "traits": ["soldier", "veteran"],
            "families": ["duelist", "starter"]
        });
        authored["taxonomy"] = taxonomy.clone();
        let tagged: CardDefinition = serde_json::from_value(authored).unwrap();
        let published = PublishedCardRevision::new(tagged, 3).unwrap();
        let encoded = serde_json::to_value(&published).unwrap();
        assert_eq!(encoded["definition"]["taxonomy"], taxonomy);
        let restored: PublishedCardRevision = serde_json::from_value(encoded).unwrap();
        let catalog = CardCatalog::new([restored]).unwrap();
        let exact = catalog.resolve(published.id()).unwrap();
        assert_eq!(
            serde_json::to_value(exact.definition()).unwrap()["taxonomy"],
            taxonomy
        );
        assert_eq!(
            serde_json::to_value(exact.definition().instantiate("player-1")).unwrap(),
            original_card
        );
    }

    #[test]
    fn invalid_taxonomy_remains_editable_but_cannot_be_published() {
        for (field, value) in [
            ("faction", serde_json::json!(" Bad Faction ")),
            ("element", serde_json::json!("")),
            ("traits", serde_json::json!(["soldier", "soldier"])),
            ("families", serde_json::json!(["parent--family"])),
        ] {
            let mut json = serde_json::to_value(unit_definition()).unwrap();
            json["taxonomy"] = serde_json::json!({ field: value });
            let draft: CardDefinition = serde_json::from_value(json).unwrap();
            assert!(!draft.validation_errors().is_empty(), "{field}");
            assert!(PublishedCardRevision::new(draft, 1).is_err(), "{field}");
        }
    }

    #[test]
    fn catalog_discovers_exact_revisions_by_all_requested_taxonomy_fields() {
        let mut revisions = Vec::new();
        for (id, revision, faction, element, traits, families) in [
            (
                "ash-duelist",
                1,
                "ember-court",
                "fire",
                vec!["soldier", "veteran"],
                vec!["duelist", "starter"],
            ),
            (
                "ash-duelist",
                2,
                "neutral",
                "fire",
                vec!["soldier", "veteran"],
                vec!["duelist", "starter"],
            ),
            (
                "cold-duelist",
                1,
                "ember-court",
                "ice",
                vec!["soldier", "veteran"],
                vec!["duelist", "starter"],
            ),
            (
                "new-duelist",
                1,
                "ember-court",
                "fire",
                vec!["soldier"],
                vec!["duelist", "starter"],
            ),
            (
                "ash-mage",
                1,
                "ember-court",
                "fire",
                vec!["soldier", "veteran"],
                vec!["mage"],
            ),
            (
                "partial-duelist",
                1,
                "ember-court",
                "fire",
                vec!["soldier", "veteran"],
                vec!["duelist"],
            ),
        ] {
            let mut definition = unit_definition();
            definition.id = id.to_string();
            definition.taxonomy = serde_json::from_value(serde_json::json!({
                "faction": faction, "element": element, "traits": traits, "families": families
            }))
            .unwrap();
            revisions.push(PublishedCardRevision::new(definition, revision).unwrap());
        }
        let catalog = CardCatalog::new(revisions).unwrap();
        let query: CardTaxonomy = serde_json::from_value(serde_json::json!({
            "faction": "ember-court", "element": "fire",
            "traits": ["veteran", "soldier"], "families": ["starter", "duelist"]
        }))
        .unwrap();
        let found: Vec<_> = catalog
            .discover(&query)
            .map(|r| r.id().to_string())
            .collect();
        assert_eq!(found, ["ash-duelist@1"]);
        assert_eq!(catalog.latest("ash-duelist").unwrap().id().revision(), 2);
        assert_eq!(catalog.discover(&CardTaxonomy::default()).count(), 6);
        let element = CardTaxonomy {
            element: Some("fire".to_string()),
            ..Default::default()
        };
        let fire: Vec<_> = catalog
            .discover(&element)
            .map(|r| r.id().to_string())
            .collect();
        assert_eq!(
            fire,
            [
                "ash-duelist@1",
                "ash-duelist@2",
                "ash-mage@1",
                "new-duelist@1",
                "partial-duelist@1"
            ]
        );
        let unknown = CardTaxonomy {
            traits: vec!["unknown".to_string()],
            ..Default::default()
        };
        assert_eq!(catalog.discover(&unknown).count(), 0);
    }

    #[test]
    fn taxonomy_validation_reports_exact_fields_and_preserves_draft_values() {
        let mut json = serde_json::to_value(unit_definition()).unwrap();
        let invalid = serde_json::json!({
            "faction": " Ember Court ", "element": "fire--storm",
            "traits": ["soldier", "soldier", ""],
            "families": ["duelist", "duelist"]
        });
        json["taxonomy"] = invalid.clone();
        let draft: CardDefinition = serde_json::from_value(json).unwrap();
        let errors = serde_json::to_value(draft.validation_errors()).unwrap();
        assert_eq!(
            errors,
            serde_json::json!([
                {"code": "invalidTaxonomyTag", "field": "taxonomy.faction", "value": " Ember Court "},
                {"code": "invalidTaxonomyTag", "field": "taxonomy.element", "value": "fire--storm"},
                {"code": "duplicateTaxonomyTag", "field": "taxonomy.traits[1]", "value": "soldier"},
                {"code": "invalidTaxonomyTag", "field": "taxonomy.traits[2]", "value": ""},
                {"code": "duplicateTaxonomyTag", "field": "taxonomy.families[1]", "value": "duelist"}
            ])
        );
        assert_eq!(serde_json::to_value(&draft).unwrap()["taxonomy"], invalid);
        let mut valid =
            serde_json::to_value(PublishedCardRevision::new(unit_definition(), 1).unwrap())
                .unwrap();
        valid["definition"]["taxonomy"] = invalid;
        assert!(serde_json::from_value::<PublishedCardRevision>(valid).is_err());
    }

    #[test]
    fn taxonomy_rejects_unknown_fields_and_malformed_shapes() {
        for taxonomy in [
            serde_json::json!({"inherits": "parent-card"}),
            serde_json::json!({"faction": ["ember-court"]}),
            serde_json::json!({"traits": "soldier"}),
            serde_json::json!({"families": [42]}),
        ] {
            let mut json = serde_json::to_value(unit_definition()).unwrap();
            json["taxonomy"] = taxonomy;
            assert!(serde_json::from_value::<CardDefinition>(json).is_err());
        }
    }

    #[test]
    fn legacy_definitions_keep_their_serialized_shape_and_empty_taxonomy() {
        let legacy = serde_json::json!({
            "id": "ash-duelist", "name": "Ash Duelist", "rarity": "advanced", "cost": 2,
            "text": "2 attack / 3 armor / 2 AP.",
            "kind": {"type": "unit", "attack": 2, "armor": 3, "maxAp": 2}
        });
        let restored: CardDefinition = serde_json::from_value(legacy.clone()).unwrap();
        assert!(restored.taxonomy.is_empty());
        assert_eq!(serde_json::to_value(restored).unwrap(), legacy);
        let catalog = crate::starter_card_catalog();
        assert_eq!(
            catalog.discover(&CardTaxonomy::default()).count(),
            catalog.len()
        );
        let query = CardTaxonomy {
            element: Some("fire".to_string()),
            ..Default::default()
        };
        assert_eq!(catalog.discover(&query).count(), 0);
    }

    #[test]
    fn card_definition_instantiates_match_card_without_losing_stable_identity() {
        let definition = unit_definition();
        let card = definition.instantiate("player-17-ash-duelist");

        assert_eq!(card.id, "player-17-ash-duelist");
        assert_eq!(card.template_id, "ash-duelist");
        assert_eq!(card.name, "Ash Duelist");
        assert_eq!(card.cost, 2);
    }

    #[test]
    fn validation_reports_multiple_editor_friendly_errors() {
        let definition = CardDefinition {
            taxonomy: Default::default(),
            id: " Bad ID ".to_string(),
            name: "   ".to_string(),
            rarity: Rarity::Basic,
            cost: 0,
            text: String::new(),
            kind: CardKind::Unit {
                attack: -1,
                armor: 0,
                max_ap: 0,
                hooks: Vec::new(),
            },
        };

        assert_eq!(
            definition.validation_errors(),
            vec![
                CardDefinitionValidationError::InvalidId {
                    value: " Bad ID ".to_string(),
                },
                CardDefinitionValidationError::BlankName,
                CardDefinitionValidationError::NegativeValue {
                    field: "kind.attack".to_string(),
                    value: -1,
                },
                CardDefinitionValidationError::NonPositiveValue {
                    field: "kind.armor".to_string(),
                    value: 0,
                },
                CardDefinitionValidationError::ZeroValue {
                    field: "kind.maxAp".to_string(),
                },
            ]
        );
    }

    #[test]
    fn validation_rejects_noop_and_unbounded_effect_parameters() {
        let mut definition = unit_definition();
        definition.kind = CardKind::Spell {
            range: 3,
            priority: 2,
            effect: SpellEffect::AreaDamage {
                amount: 0,
                radius: 0,
            },
        };
        assert_eq!(definition.validation_errors().len(), 2);

        definition.kind = CardKind::Item {
            range: 2,
            targets: BuffTargetPolicy::UnitsAndHeroes,
            passive: ItemPassiveEffect::StatBonus {
                attack: 0,
                armor: 0,
                max_ap: 0,
            },
            active: None,
        };
        assert_eq!(
            definition.validation_errors(),
            vec![CardDefinitionValidationError::EmptyStatChange {
                field: "kind.passive".to_string(),
            }]
        );
    }

    fn sequence_definition(
        range: u8,
        steps: impl IntoIterator<Item = impl Into<EffectStep>>,
    ) -> CardDefinition {
        CardDefinition {
            kind: CardKind::Spell {
                range,
                priority: 1,
                effect: SpellEffect::Sequence {
                    steps: steps.into_iter().map(Into::into).collect(),
                },
            },
            ..unit_definition()
        }
    }

    #[test]
    fn effect_sequences_round_trip_as_ordered_typed_steps() {
        let definition = sequence_definition(
            2,
            vec![
                SpellEffect::Damage { amount: 2 },
                SpellEffect::Draw { amount: 1 },
            ],
        );
        assert_eq!(definition.validation_errors(), Vec::new());
        let json = serde_json::to_value(&definition.kind).unwrap();
        assert_eq!(
            json["effect"],
            serde_json::json!({"type": "sequence", "steps": [
                {"type": "damage", "amount": 2},
                {"type": "draw", "amount": 1}
            ]})
        );
        assert_eq!(
            serde_json::from_value::<CardKind>(json).unwrap(),
            definition.kind
        );
    }

    fn hooked_unit_definition(hooks: Vec<CardHook>) -> CardDefinition {
        CardDefinition {
            kind: CardKind::Unit {
                attack: 2,
                armor: 3,
                max_ap: 2,
                hooks,
            },
            ..unit_definition()
        }
    }

    fn summon_hook(steps: impl IntoIterator<Item = impl Into<EffectStep>>) -> CardHook {
        CardHook {
            on: crate::match_session::CardHookEvent::Summon,
            steps: steps.into_iter().map(Into::into).collect(),
        }
    }

    #[test]
    fn card_hooks_round_trip_and_hookless_units_keep_their_json() {
        let unit_json = serde_json::to_value(&unit_definition().kind).unwrap();
        assert_eq!(
            unit_json,
            serde_json::json!({"type": "unit", "attack": 2, "armor": 3, "maxAp": 2})
        );

        let definition = hooked_unit_definition(vec![
            summon_hook([EffectStep::from(SpellEffect::Heal { amount: 2 })
                .with_selector(EffectTargetSelector::CasterHero)]),
            CardHook {
                on: crate::match_session::CardHookEvent::Play,
                steps: vec![SpellEffect::Draw { amount: 1 }.into()],
            },
        ]);
        assert_eq!(definition.validation_errors(), Vec::new());
        let json = serde_json::to_value(&definition.kind).unwrap();
        assert_eq!(
            json["hooks"],
            serde_json::json!([
                {"on": "summon", "steps": [{"type": "heal", "amount": 2, "selector": "casterHero"}]},
                {"on": "play", "steps": [{"type": "draw", "amount": 1}]}
            ])
        );
        assert_eq!(
            serde_json::from_value::<CardKind>(json).unwrap(),
            definition.kind
        );
        assert!(
            serde_json::from_value::<CardKind>(serde_json::json!({
                "type": "unit", "attack": 1, "armor": 1, "maxAp": 1,
                "hooks": [{"on": "death", "steps": [{"type": "draw", "amount": 1}]}]
            }))
            .is_err()
        );
        assert!(
            serde_json::from_value::<CardKind>(serde_json::json!({
                "type": "unit", "attack": 1, "armor": 1, "maxAp": 1,
                "hooks": [{"on": "summon", "steps": [], "depth": 2}]
            }))
            .is_err()
        );
    }

    #[test]
    fn card_hook_validation_rejects_unsafe_and_unreachable_hooks() {
        let field = |name: &str| name.to_string();
        let draw = SpellEffect::Draw { amount: 1 };
        let errors = |hooks| hooked_unit_definition(hooks).validation_errors();

        assert_eq!(
            errors(vec![
                summon_hook([draw.clone()]),
                summon_hook([draw.clone()])
            ]),
            vec![CardDefinitionValidationError::DuplicateCardHook {
                field: field("kind.hooks[1].on")
            }]
        );
        assert_eq!(
            errors(vec![summon_hook(Vec::<EffectStep>::new())]),
            vec![CardDefinitionValidationError::EmptyEffectSequence {
                field: field("kind.hooks[0].steps")
            }]
        );
        assert_eq!(
            errors(vec![summon_hook(vec![
                draw.clone();
                MAX_SPELL_EFFECT_SEQUENCE_STEPS + 1
            ])]),
            vec![CardDefinitionValidationError::TooManyEffectSteps {
                field: field("kind.hooks[0].steps"),
                max: MAX_SPELL_EFFECT_SEQUENCE_STEPS,
            }]
        );
        assert_eq!(
            errors(vec![summon_hook([SpellEffect::Sequence {
                steps: vec![draw.clone().into()]
            }])]),
            vec![CardDefinitionValidationError::NestedEffectSequence {
                field: field("kind.hooks[0].steps[0]")
            }]
        );
        // The summoned Unit is an ally: a hook cannot damage it.
        assert_eq!(
            errors(vec![summon_hook([SpellEffect::Damage { amount: 1 }])]),
            vec![CardDefinitionValidationError::IncompatibleEffectSteps {
                field: field("kind.hooks[0].steps")
            }]
        );
        assert_eq!(
            errors(vec![summon_hook([EffectStep::from(SpellEffect::Damage {
                amount: 1
            })
            .with_selector(EffectTargetSelector::CasterHero)])]),
            vec![CardDefinitionValidationError::IllegalStepSelector {
                field: field("kind.hooks[0].steps[0].selector")
            }]
        );
        // The subject is a fresh Unit: it is never a Hero, damaged or destroyed.
        for condition in [
            EffectCondition::TargetIsHero,
            EffectCondition::TargetDamaged,
            EffectCondition::TargetDestroyed,
        ] {
            assert_eq!(
                errors(vec![summon_hook([
                    SpellEffect::Heal { amount: 1 }.into(),
                    EffectStep::from(draw.clone()).when(condition)
                ])]),
                vec![CardDefinitionValidationError::UnreachableStepCondition {
                    field: field("kind.hooks[0].steps[1].condition")
                }],
                "{condition:?}"
            );
        }
        assert_eq!(
            errors(vec![summon_hook([EffectStep::from(SpellEffect::Buff {
                attack: 1,
                armor: 0
            })
            .when(EffectCondition::TargetIsUnit)])]),
            Vec::new()
        );
    }

    #[test]
    fn effect_sequence_validation_bounds_shape_and_reports_step_fields() {
        let field = |name: &str| name.to_string();
        let damage = SpellEffect::Damage { amount: 1 };

        assert_eq!(
            sequence_definition(1, Vec::<EffectStep>::new()).validation_errors(),
            vec![CardDefinitionValidationError::EmptyEffectSequence {
                field: field("kind.effect.steps")
            }]
        );
        assert_eq!(
            sequence_definition(1, vec![damage.clone(); MAX_SPELL_EFFECT_SEQUENCE_STEPS + 1])
                .validation_errors(),
            vec![CardDefinitionValidationError::TooManyEffectSteps {
                field: field("kind.effect.steps"),
                max: MAX_SPELL_EFFECT_SEQUENCE_STEPS,
            }]
        );
        assert!(
            sequence_definition(1, vec![damage.clone(); MAX_SPELL_EFFECT_SEQUENCE_STEPS])
                .validate()
                .is_ok()
        );
        assert_eq!(
            sequence_definition(
                1,
                vec![
                    damage.clone(),
                    SpellEffect::Sequence {
                        steps: vec![damage.clone().into()]
                    }
                ]
            )
            .validation_errors(),
            vec![CardDefinitionValidationError::NestedEffectSequence {
                field: field("kind.effect.steps[1]")
            }]
        );
        assert_eq!(
            sequence_definition(
                0,
                vec![
                    SpellEffect::Draw { amount: 1 },
                    SpellEffect::AreaDamage {
                        amount: 0,
                        radius: 1
                    }
                ]
            )
            .validation_errors(),
            vec![
                CardDefinitionValidationError::ZeroValue {
                    field: field("kind.range")
                },
                CardDefinitionValidationError::NonPositiveValue {
                    field: field("kind.effect.steps[1].amount"),
                    value: 0,
                },
            ]
        );
    }

    #[test]
    fn effect_sequences_reject_steps_no_single_target_satisfies() {
        assert_eq!(
            sequence_definition(
                1,
                vec![
                    SpellEffect::Heal { amount: 1 },
                    SpellEffect::Damage { amount: 1 }
                ]
            )
            .validation_errors(),
            vec![CardDefinitionValidationError::IncompatibleEffectSteps {
                field: "kind.effect.steps".to_string()
            }]
        );
        // Heal reaches heroes but Buff never does: the allied Unit satisfies both.
        assert!(
            sequence_definition(
                1,
                vec![
                    SpellEffect::Heal { amount: 1 },
                    SpellEffect::Buff {
                        attack: 1,
                        armor: 0
                    }
                ]
            )
            .validate()
            .is_ok()
        );
        assert!(
            sequence_definition(
                1,
                vec![
                    SpellEffect::Buff {
                        attack: 1,
                        armor: 0
                    },
                    SpellEffect::StatBuff {
                        attack: 1,
                        armor: 0,
                        max_ap: 0,
                        targets: BuffTargetPolicy::HeroesOnly
                    }
                ]
            )
            .validation_errors()
            .contains(&CardDefinitionValidationError::IncompatibleEffectSteps {
                field: "kind.effect.steps".to_string()
            })
        );
    }

    #[test]
    fn step_selectors_and_conditions_serialize_flat_beside_the_effect() {
        let definition = sequence_definition(
            1,
            vec![
                EffectStep::from(SpellEffect::Damage { amount: 2 }),
                EffectStep::from(SpellEffect::Heal { amount: 1 })
                    .with_selector(EffectTargetSelector::CasterHero)
                    .when(EffectCondition::TargetDestroyed),
            ],
        );
        assert_eq!(definition.validation_errors(), Vec::new());
        let json = serde_json::to_value(&definition.kind).unwrap();
        assert_eq!(
            json["effect"]["steps"],
            serde_json::json!([
                {"type": "damage", "amount": 2},
                {"type": "heal", "amount": 1, "selector": "casterHero",
                 "condition": {"type": "targetDestroyed"}}
            ])
        );
        assert_eq!(
            serde_json::from_value::<CardKind>(json).unwrap(),
            definition.kind
        );

        let step = |value| serde_json::from_value::<EffectStep>(value);
        assert!(step(serde_json::json!({"type": "damage", "amount": 1, "bogus": 1})).is_err());
        assert!(
            step(serde_json::json!({"type": "damage", "amount": 1, "selector": "anyone"})).is_err()
        );
        assert!(
            step(serde_json::json!({"type": "damage", "amount": 1, "condition": {"type": "targetIsBig"}}))
                .is_err()
        );
    }

    #[test]
    fn step_selectors_must_name_a_piece_the_effect_may_act_on() {
        let on_caster = |effect: SpellEffect| {
            EffectStep::from(effect).with_selector(EffectTargetSelector::CasterHero)
        };
        let damage = EffectStep::from(SpellEffect::Damage { amount: 1 });

        assert_eq!(
            sequence_definition(
                1,
                vec![damage.clone(), on_caster(SpellEffect::Damage { amount: 1 })]
            )
            .validation_errors(),
            vec![CardDefinitionValidationError::IllegalStepSelector {
                field: "kind.effect.steps[1].selector".to_string()
            }]
        );
        assert_eq!(
            sequence_definition(
                1,
                vec![
                    damage.clone(),
                    on_caster(SpellEffect::Buff {
                        attack: 1,
                        armor: 0
                    })
                ]
            )
            .validation_errors(),
            vec![CardDefinitionValidationError::IllegalStepSelector {
                field: "kind.effect.steps[1].selector".to_string()
            }]
        );
        for effect in [
            SpellEffect::Heal { amount: 1 },
            SpellEffect::Draw { amount: 1 },
            SpellEffect::StatBuff {
                attack: 1,
                armor: 0,
                max_ap: 0,
                targets: BuffTargetPolicy::HeroesOnly,
            },
        ] {
            assert!(
                sequence_definition(1, vec![damage.clone(), on_caster(effect.clone())])
                    .validate()
                    .is_ok(),
                "{effect:?} may act on the caster's Hero"
            );
        }
        // Only caster-scoped steps: no range needed, like Draw.
        assert!(
            sequence_definition(0, vec![on_caster(SpellEffect::Heal { amount: 1 })])
                .validate()
                .is_ok()
        );
    }

    #[test]
    fn step_conditions_that_can_never_hold_are_rejected() {
        let damage = || EffectStep::from(SpellEffect::Damage { amount: 1 });
        let draw = || EffectStep::from(SpellEffect::Draw { amount: 1 });
        let unreachable = |index: usize| CardDefinitionValidationError::UnreachableStepCondition {
            field: format!("kind.effect.steps[{index}].condition"),
        };

        // Destroyed needs an earlier step that damages the chosen target...
        assert_eq!(
            sequence_definition(
                1,
                vec![draw().when(EffectCondition::TargetDestroyed), damage()]
            )
            .validation_errors(),
            vec![unreachable(0)]
        );
        assert!(
            sequence_definition(
                1,
                vec![damage(), draw().when(EffectCondition::TargetDestroyed)]
            )
            .validate()
            .is_ok()
        );
        // ...and cannot gate a step on the departed target itself.
        assert_eq!(
            sequence_definition(
                1,
                vec![damage(), damage().when(EffectCondition::TargetDestroyed)]
            )
            .validation_errors(),
            vec![unreachable(1)]
        );
        // A Buff only on Heroes never runs: Buff never targets Heroes.
        assert_eq!(
            sequence_definition(
                1,
                vec![
                    EffectStep::from(SpellEffect::Heal { amount: 1 }),
                    EffectStep::from(SpellEffect::Buff {
                        attack: 1,
                        armor: 0
                    })
                    .when(EffectCondition::TargetIsHero),
                ]
            )
            .validation_errors(),
            vec![unreachable(1)]
        );
        // A class no legal target has: damage only reaches enemies, all of them Units here.
        assert!(
            sequence_definition(
                1,
                vec![
                    damage().when(EffectCondition::TargetIsUnit),
                    draw().when(EffectCondition::TargetIsHero),
                ]
            )
            .validation_errors()
            .contains(&unreachable(1))
        );
        assert!(
            sequence_definition(
                1,
                vec![
                    damage(),
                    draw().when(EffectCondition::TargetIsHero),
                    draw().when(EffectCondition::TargetDamaged)
                ]
            )
            .validate()
            .is_ok()
        );
    }

    #[test]
    fn validation_rejects_hero_only_negative_armor_noops() {
        let mut definition = unit_definition();
        definition.kind = CardKind::Spell {
            range: 0,
            priority: 1,
            effect: SpellEffect::StatBuff {
                attack: 0,
                armor: -1,
                max_ap: 0,
                targets: BuffTargetPolicy::HeroesOnly,
            },
        };
        assert_eq!(
            definition.validation_errors(),
            vec![CardDefinitionValidationError::EmptyStatChange {
                field: "kind.effect".to_string(),
            }]
        );

        definition.kind = CardKind::Item {
            range: 0,
            targets: BuffTargetPolicy::HeroesOnly,
            passive: ItemPassiveEffect::StatBonus {
                attack: 0,
                armor: -1,
                max_ap: 0,
            },
            active: None,
        };
        assert_eq!(
            definition.validation_errors(),
            vec![CardDefinitionValidationError::EmptyStatChange {
                field: "kind.passive".to_string(),
            }]
        );

        definition.kind = CardKind::Building {
            effect: BuildingEffect::ActivatedStatBonus {
                range: 0,
                targets: BuffTargetPolicy::HeroesOnly,
                attack: 0,
                armor: -1,
                max_ap: 0,
            },
        };
        assert_eq!(
            definition.validation_errors(),
            vec![CardDefinitionValidationError::EmptyStatChange {
                field: "kind.effect".to_string(),
            }]
        );
    }

    #[test]
    fn zero_range_mixed_target_penalties_require_a_reachable_effect() {
        let mut definition = unit_definition();
        definition.kind = CardKind::Spell {
            range: 0,
            priority: 1,
            effect: SpellEffect::StatBuff {
                attack: 0,
                armor: -1,
                max_ap: 0,
                targets: BuffTargetPolicy::UnitsAndHeroes,
            },
        };
        assert!(definition.validation_errors().iter().any(|error| {
            error
                == &CardDefinitionValidationError::ZeroValue {
                    field: "kind.range".to_string(),
                }
        }));

        definition.kind = CardKind::Item {
            range: 0,
            targets: BuffTargetPolicy::UnitsAndHeroes,
            passive: ItemPassiveEffect::StatBonus {
                attack: 0,
                armor: -1,
                max_ap: 0,
            },
            active: None,
        };
        assert!(definition.validation_errors().iter().any(|error| {
            error
                == &CardDefinitionValidationError::ZeroValue {
                    field: "kind.range".to_string(),
                }
        }));

        definition.kind = CardKind::Spell {
            range: 0,
            priority: 1,
            effect: SpellEffect::StatBuff {
                attack: -1,
                armor: 0,
                max_ap: 0,
                targets: BuffTargetPolicy::UnitsAndHeroes,
            },
        };
        assert!(
            !definition.validation_errors().iter().any(|error| {
                error
                    == &CardDefinitionValidationError::ZeroValue {
                        field: "kind.range".to_string(),
                    }
            }),
            "attack penalties affect the caster and are reachable at range zero"
        );
    }

    #[test]
    fn validation_accepts_negative_armor_when_units_can_be_targeted() {
        let mut definition = unit_definition();
        definition.kind = CardKind::Spell {
            range: 1,
            priority: 1,
            effect: SpellEffect::StatBuff {
                attack: 0,
                armor: -1,
                max_ap: 0,
                targets: BuffTargetPolicy::UnitsAndHeroes,
            },
        };

        assert!(definition.validation_errors().is_empty());
    }

    #[test]
    fn validation_rejects_zero_range_for_unit_only_items() {
        let mut definition = unit_definition();
        definition.kind = CardKind::Item {
            range: 0,
            targets: BuffTargetPolicy::UnitsOnly,
            passive: ItemPassiveEffect::StatBonus {
                attack: 1,
                armor: 0,
                max_ap: 0,
            },
            active: None,
        };

        assert!(definition.validation_errors().iter().any(|error| {
            error
                == &CardDefinitionValidationError::ZeroValue {
                    field: "kind.range".to_string(),
                }
        }));

        definition.kind = CardKind::Item {
            range: 0,
            targets: BuffTargetPolicy::UnitsAndHeroes,
            passive: ItemPassiveEffect::StatBonus {
                attack: 1,
                armor: 0,
                max_ap: 0,
            },
            active: None,
        };
        assert!(
            !definition.validation_errors().iter().any(|error| {
                error
                    == &CardDefinitionValidationError::ZeroValue {
                        field: "kind.range".to_string(),
                    }
            }),
            "hero-targetable items may target the caster at range zero"
        );
    }

    #[test]
    fn validation_rejects_zero_range_for_spells_that_need_another_piece() {
        let effects = [
            SpellEffect::Damage { amount: 1 },
            SpellEffect::AreaDamage {
                amount: 1,
                radius: 1,
            },
            SpellEffect::LineDamage { amount: 1 },
            SpellEffect::Buff {
                attack: 1,
                armor: 0,
            },
            SpellEffect::StatBuff {
                attack: 1,
                armor: 0,
                max_ap: 0,
                targets: BuffTargetPolicy::UnitsOnly,
            },
        ];

        for effect in effects {
            let mut definition = unit_definition();
            definition.kind = CardKind::Spell {
                range: 0,
                priority: 2,
                effect,
            };

            assert!(
                definition.validation_errors().iter().any(|error| {
                    error
                        == &CardDefinitionValidationError::ZeroValue {
                            field: "kind.range".to_string(),
                        }
                }),
                "{} should require positive range",
                definition.id
            );
        }
    }

    #[test]
    fn validation_allows_zero_range_for_self_targetable_spells() {
        let effects = [
            SpellEffect::Heal { amount: 1 },
            SpellEffect::Draw { amount: 1 },
            SpellEffect::StatBuff {
                attack: 1,
                armor: 0,
                max_ap: 0,
                targets: BuffTargetPolicy::HeroesOnly,
            },
            SpellEffect::StatBuff {
                attack: 1,
                armor: 0,
                max_ap: 0,
                targets: BuffTargetPolicy::UnitsAndHeroes,
            },
        ];

        for effect in effects {
            let mut definition = unit_definition();
            definition.kind = CardKind::Spell {
                range: 0,
                priority: 2,
                effect,
            };

            assert!(
                !definition.validation_errors().iter().any(|error| {
                    error
                        == &CardDefinitionValidationError::ZeroValue {
                            field: "kind.range".to_string(),
                        }
                }),
                "{} should allow self-targeting at range zero",
                definition.id
            );
        }
    }

    #[test]
    fn revision_id_deserialization_rejects_invalid_identity() {
        let zero_revision = serde_json::json!({
            "cardId": "ash-duelist",
            "revision": 0
        });
        assert!(
            serde_json::from_value::<CardRevisionId>(zero_revision)
                .expect_err("zero revision id must fail")
                .to_string()
                .contains("start at 1")
        );

        let invalid_card_id = serde_json::json!({
            "cardId": "Ash Duelist",
            "revision": 1
        });
        assert!(
            serde_json::from_value::<CardRevisionId>(invalid_card_id)
                .expect_err("invalid card id must fail")
                .to_string()
                .contains("invalid card id")
        );
    }

    #[test]
    fn published_revision_identity_is_stable_and_serializable() {
        let revision = PublishedCardRevision::new(unit_definition(), 3).expect("valid revision");
        let json = serde_json::to_string(revision.id()).expect("revision id should serialize");
        let restored: CardRevisionId =
            serde_json::from_str(&json).expect("revision id should deserialize");

        assert_eq!(revision.id(), &restored);
        assert_eq!(revision.id().to_string(), "ash-duelist@3");
    }

    #[test]
    fn published_revision_rejects_zero_revision() {
        let error = PublishedCardRevision::new(unit_definition(), 0)
            .expect_err("published revisions must start at one");

        assert_eq!(error, PublishedCardRevisionError::ZeroRevision);
    }

    #[test]
    fn published_revision_deserialization_preserves_invariants() {
        let revision = PublishedCardRevision::new(unit_definition(), 2).expect("valid revision");
        let mut json =
            serde_json::to_value(&revision).expect("published revision should serialize");

        json["id"]["revision"] = serde_json::json!(0);
        let error = serde_json::from_value::<PublishedCardRevision>(json)
            .expect_err("zero revision must fail while deserializing");
        assert!(error.to_string().contains("card revisions start at 1"));

        let revision = PublishedCardRevision::new(unit_definition(), 2).expect("valid revision");
        let mut json =
            serde_json::to_value(&revision).expect("published revision should serialize");
        json["id"]["cardId"] = serde_json::json!("different-card");
        let error = serde_json::from_value::<PublishedCardRevision>(json)
            .expect_err("mismatched card ids must fail while deserializing");
        assert!(error.to_string().contains("does not match definition id"));

        let revision = PublishedCardRevision::new(unit_definition(), 2).expect("valid revision");
        let mut json =
            serde_json::to_value(&revision).expect("published revision should serialize");
        json["definition"]["name"] = serde_json::json!(" ");
        let error = serde_json::from_value::<PublishedCardRevision>(json)
            .expect_err("invalid definitions must fail while deserializing");
        assert!(error.to_string().contains("validation error"));
    }

    #[test]
    fn valid_published_revision_round_trips_through_json() {
        let revision = PublishedCardRevision::new(unit_definition(), 4).expect("valid revision");
        let json = serde_json::to_string(&revision).expect("published revision should serialize");
        let restored: PublishedCardRevision =
            serde_json::from_str(&json).expect("valid published revision should deserialize");

        assert_eq!(restored.id().to_string(), "ash-duelist@4");
        assert_eq!(restored.definition().name, "Ash Duelist");
    }

    #[test]
    fn catalog_resolves_exact_and_latest_revision() {
        let first = PublishedCardRevision::new(unit_definition(), 1).expect("valid first revision");
        let mut second_definition = unit_definition();
        second_definition.cost = 3;
        let second =
            PublishedCardRevision::new(second_definition, 2).expect("valid second revision");
        let first_id = first.id().clone();
        let catalog = CardCatalog::new([second, first]).expect("catalog should be valid");

        assert_eq!(
            catalog
                .resolve(&first_id)
                .expect("exact revision should resolve")
                .definition()
                .cost,
            2
        );
        assert_eq!(
            catalog
                .latest("ash-duelist")
                .expect("latest revision should resolve")
                .definition()
                .cost,
            3
        );
        assert_eq!(catalog.len(), 2);
    }

    #[test]
    fn catalog_rejects_duplicate_revision_identity() {
        let first = PublishedCardRevision::new(unit_definition(), 1).expect("valid revision");
        let duplicate = first.clone();
        let expected_id = first.id().clone();

        assert_eq!(
            CardCatalog::new([first, duplicate]).expect_err("duplicate should fail"),
            CardCatalogError::DuplicateRevision(expected_id)
        );
    }
}
