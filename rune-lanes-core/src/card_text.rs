//! Mechanical rules text derived from structured Card mechanics.
//!
//! The text describes what the core executes for a Card kind; authored Card text
//! (flavor/presentation) stays separate on the definition and is never derived.

use serde::Serialize;

use crate::card_definitions::{CardDefinition, CardDefinitionValidationError};
use crate::match_session::{
    BuffTargetPolicy, BuildingEffect, CardHookEvent, CardKind, EffectCondition, EffectStep,
    EffectTargetSelector, ItemActiveEffect, ItemPassiveEffect, SpellEffect,
};

/// What an editor may show for a definition before it is saved: the core's
/// validation errors and, only for a valid (executable) definition, its
/// mechanical rules text.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardDefinitionPreview {
    pub validation_errors: Vec<CardDefinitionValidationError>,
    pub mechanical_text: Option<String>,
}

impl CardDefinition {
    pub fn preview(&self) -> CardDefinitionPreview {
        let validation_errors = self.validation_errors();
        let mechanical_text = validation_errors
            .is_empty()
            .then(|| mechanical_text(&self.kind));
        CardDefinitionPreview {
            validation_errors,
            mechanical_text,
        }
    }
}

/// Deterministic English rules text for a Card kind.
pub fn mechanical_text(kind: &CardKind) -> String {
    match kind {
        CardKind::Unit {
            attack,
            armor,
            max_ap,
            hooks,
        } => {
            let mut text = format!("{attack} attack / {armor} armor / {max_ap} AP.");
            for event in CardHookEvent::RESOLUTION_ORDER {
                if let Some(hook) = hooks.iter().find(|hook| hook.on == event) {
                    let lead = match event {
                        CardHookEvent::Summon => "When summoned",
                        CardHookEvent::Play => "When played",
                    };
                    text.push_str(&format!(
                        " {lead}: {}",
                        effect_steps_text(&hook.steps, hook_step_text)
                    ));
                }
            }
            text
        }
        CardKind::Spell {
            range,
            priority,
            effect,
        } => format!(
            "Priority {priority}. Range {range}. {}",
            spell_effect_text(effect)
        ),
        CardKind::Item {
            range,
            targets,
            passive,
            active,
        } => {
            let mut text = format!(
                "Range {range}. Equip to an allied {}.",
                targets_noun(*targets)
            );
            let ItemPassiveEffect::StatBonus {
                attack,
                armor,
                max_ap,
            } = passive;
            if let Some(stats) = stat_list(*attack, *armor, i32::from(*max_ap)) {
                text.push_str(&format!(" Passive: {stats}."));
            }
            if let Some(active) = active {
                text.push(' ');
                text.push_str(&item_active_text(active));
            }
            text
        }
        CardKind::Building { effect } => format!(
            "Build on an adjacent empty hex. {}",
            building_effect_text(effect)
        ),
        // A Mana source resolves as a +1 turn-start Mana Building.
        CardKind::ManaSource => mechanical_text(&CardKind::Building {
            effect: BuildingEffect::TurnStartMana { amount: 1 },
        }),
    }
}

fn spell_effect_text(effect: &SpellEffect) -> String {
    match effect {
        SpellEffect::Heal { amount } => format!("Heal {amount} to an allied unit or hero."),
        SpellEffect::Buff { attack, armor } => format!(
            "An allied unit gains {}.",
            stat_list(*attack, *armor, 0).unwrap_or_else(|| "no stats".to_string())
        ),
        SpellEffect::StatBuff {
            attack,
            armor,
            max_ap,
            targets,
        } => format!(
            "An allied {} gains {}.",
            targets_noun(*targets),
            stat_list(*attack, *armor, i32::from(*max_ap))
                .unwrap_or_else(|| "no stats".to_string())
        ),
        SpellEffect::Damage { amount } => format!("Deal {amount} damage to an enemy unit or hero."),
        SpellEffect::Draw { amount } => format!("Draw {amount} {}.", plural(*amount, "card")),
        SpellEffect::AreaDamage { amount, radius } => match radius {
            0 => format!("Deal {amount} damage to an enemy."),
            1 => format!("Deal {amount} damage to an enemy and adjacent enemies."),
            _ => {
                format!("Deal {amount} damage to an enemy and enemies within {radius} hexes of it.")
            }
        },
        SpellEffect::LineDamage { amount } => {
            format!("Deal {amount} damage to enemies in a straight line.")
        }
        SpellEffect::Sequence { steps } => effect_steps_text(steps, effect_step_text),
    }
}

/// Joins step texts in resolution order, leading each condition with "If".
fn effect_steps_text(steps: &[EffectStep], step_text: fn(&EffectStep) -> String) -> String {
    steps
        .iter()
        .enumerate()
        .map(|(index, step)| {
            let text = step_text(step);
            let lead = match (index, step.condition) {
                (0, None) => return text,
                (0, Some(condition)) => condition_text(condition).to_string(),
                (_, None) => "Then".to_string(),
                (_, Some(condition)) => {
                    format!("Then, {}", lowercase_first(condition_text(condition)))
                }
            };
            let separator = if step.condition.is_some() { ", " } else { " " };
            format!("{lead}{separator}{}", lowercase_first(&text))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// A hook step on the summoned Unit reads "this Unit" where a Spell step reads
/// "an allied unit"; caster steps read the same as in a Spell.
fn hook_step_text(step: &EffectStep) -> String {
    if !step.acts_on_chosen_target() {
        return effect_step_text(step);
    }
    match &step.effect {
        SpellEffect::Heal { amount } => format!("Heal {amount} to this Unit."),
        SpellEffect::Buff { attack, armor } => format!(
            "This Unit gains {}.",
            stat_list(*attack, *armor, 0).unwrap_or_else(|| "no stats".to_string())
        ),
        SpellEffect::StatBuff {
            attack,
            armor,
            max_ap,
            ..
        } => format!(
            "This Unit gains {}.",
            stat_list(*attack, *armor, i32::from(*max_ap))
                .unwrap_or_else(|| "no stats".to_string())
        ),
        // Validation rejects other effects on the summoned Unit.
        effect => spell_effect_text(effect),
    }
}

fn effect_step_text(step: &EffectStep) -> String {
    if step.selector != EffectTargetSelector::CasterHero {
        return spell_effect_text(&step.effect);
    }
    match &step.effect {
        SpellEffect::Heal { amount } => format!("Heal {amount} to your Hero."),
        SpellEffect::StatBuff {
            attack,
            armor,
            max_ap,
            ..
        } => format!(
            "Your Hero gains {}.",
            stat_list(*attack, *armor, i32::from(*max_ap))
                .unwrap_or_else(|| "no stats".to_string())
        ),
        // Validation rejects other effects on the caster's Hero; Draw is caster-scoped anyway.
        effect => spell_effect_text(effect),
    }
}

fn condition_text(condition: EffectCondition) -> &'static str {
    match condition {
        EffectCondition::TargetIsHero => "If the target is a Hero",
        EffectCondition::TargetIsUnit => "If the target is a Unit",
        EffectCondition::TargetDamaged => "If the target is damaged",
        EffectCondition::TargetDestroyed => "If the target was destroyed",
    }
}

fn lowercase_first(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map_or_else(String::new, |first| {
        format!("{}{}", first.to_ascii_lowercase(), chars.as_str())
    })
}

fn item_active_text(active: &ItemActiveEffect) -> String {
    let (priority, effect) = match active {
        ItemActiveEffect::HealCarrier { amount, priority } => {
            (*priority, format!("heal carrier {amount}"))
        }
        ItemActiveEffect::DamageTarget {
            amount,
            range,
            priority,
        } => (
            *priority,
            format!("deal {amount} damage to an enemy within range {range}"),
        ),
        ItemActiveEffect::Draw { amount, priority } => (
            *priority,
            format!("draw {amount} {}", plural(*amount, "card")),
        ),
        ItemActiveEffect::StatMarker {
            attack,
            armor,
            max_ap,
            priority,
        } => (
            *priority,
            format!(
                "add a {} stat marker",
                stat_list(*attack, *armor, i32::from(*max_ap))
                    .unwrap_or_else(|| "no-stat".to_string())
            ),
        ),
    };
    format!("Active, priority {priority}: spend 1 carrier AP to {effect}.")
}

fn building_effect_text(effect: &BuildingEffect) -> String {
    match effect {
        BuildingEffect::TurnStartMana { amount } => {
            format!("Occupying side gains +{amount} mana at the start of its turn.")
        }
        BuildingEffect::AuraStatBonus {
            range,
            targets,
            attack,
            armor,
            max_ap,
        } => format!(
            "While occupied, allied {} within range {range} gain {}.",
            targets_plural(*targets),
            stat_list(*attack, *armor, i32::from(*max_ap))
                .unwrap_or_else(|| "no stats".to_string())
        ),
        BuildingEffect::ActivatedDamageLine { range, amount } => format!(
            "Activate: occupant spends 1 AP to deal {amount} damage along the best enemy line within range {range}."
        ),
        BuildingEffect::ActivatedHeal {
            range,
            amount,
            targets,
        } => format!(
            "Activate: occupant spends 1 AP to heal an allied {} within range {range} for {amount}.",
            targets_noun(*targets)
        ),
        BuildingEffect::ActivatedStatBonus {
            range,
            targets,
            attack,
            armor,
            max_ap,
        } => format!(
            "Activate: occupant spends 1 AP to give an allied {} within range {range} {}.",
            targets_noun(*targets),
            stat_list(*attack, *armor, i32::from(*max_ap))
                .unwrap_or_else(|| "no stats".to_string())
        ),
    }
}

fn targets_noun(targets: BuffTargetPolicy) -> &'static str {
    match targets {
        BuffTargetPolicy::UnitsOnly => "unit",
        BuffTargetPolicy::HeroesOnly => "hero",
        BuffTargetPolicy::UnitsAndHeroes => "unit or hero",
    }
}

fn targets_plural(targets: BuffTargetPolicy) -> &'static str {
    match targets {
        BuffTargetPolicy::UnitsOnly => "units",
        BuffTargetPolicy::HeroesOnly => "heroes",
        BuffTargetPolicy::UnitsAndHeroes => "units and heroes",
    }
}

fn plural(amount: u8, noun: &str) -> String {
    if amount == 1 {
        noun.to_string()
    } else {
        format!("{noun}s")
    }
}

/// Signed non-zero stat changes, e.g. "+2 attack, -1 armor, and +1 AP".
fn stat_list(attack: i32, armor: i32, max_ap: i32) -> Option<String> {
    let parts: Vec<String> = [(attack, "attack"), (armor, "armor"), (max_ap, "AP")]
        .into_iter()
        .filter(|(value, _)| *value != 0)
        .map(|(value, stat)| format!("{value:+} {stat}"))
        .collect();
    match parts.as_slice() {
        [] => None,
        [one] => Some(one.clone()),
        [first, second] => Some(format!("{first} and {second}")),
        [rest @ .., last] => Some(format!("{}, and {last}", rest.join(", "))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::starter_card_definitions;

    fn definition(id: &str) -> CardDefinition {
        starter_card_definitions()
            .into_iter()
            .find(|definition| definition.id == id)
            .expect("starter card exists")
    }

    #[test]
    fn derives_text_for_representative_card_kinds() {
        let cases = [
            ("ember-squire", "1 attack / 2 armor / 2 AP."),
            (
                "spark-jolt",
                "Priority 3. Range 2. Deal 1 damage to an enemy unit or hero.",
            ),
            (
                "rune-charm",
                "Range 2. Equip to an allied unit. Passive: +1 armor.",
            ),
            (
                "runekeeper-lens",
                "Range 2. Equip to an allied unit or hero. Active, priority 2: spend 1 carrier AP to draw 1 card.",
            ),
            (
                "mana-well",
                "Build on an adjacent empty hex. Occupying side gains +1 mana at the start of its turn.",
            ),
        ];
        for (id, expected) in cases {
            assert_eq!(mechanical_text(&definition(id).kind), expected, "{id}");
        }
    }

    #[test]
    fn sequence_text_lists_steps_in_resolution_order() {
        let kind = CardKind::Spell {
            range: 2,
            priority: 0,
            effect: SpellEffect::Sequence {
                steps: vec![
                    SpellEffect::Damage { amount: 2 }.into(),
                    SpellEffect::Draw { amount: 1 }.into(),
                ],
            },
        };
        assert_eq!(
            mechanical_text(&kind),
            "Priority 0. Range 2. Deal 2 damage to an enemy unit or hero. Then draw 1 card."
        );
    }

    #[test]
    fn sequence_text_names_selectors_and_conditions() {
        let kind = CardKind::Spell {
            range: 1,
            priority: 0,
            effect: SpellEffect::Sequence {
                steps: vec![
                    EffectStep::from(SpellEffect::Damage { amount: 1 })
                        .when(EffectCondition::TargetDamaged),
                    SpellEffect::Damage { amount: 2 }.into(),
                    EffectStep::from(SpellEffect::Heal { amount: 2 })
                        .with_selector(EffectTargetSelector::CasterHero)
                        .when(EffectCondition::TargetDestroyed),
                ],
            },
        };
        assert_eq!(
            mechanical_text(&kind),
            "Priority 0. Range 1. If the target is damaged, deal 1 damage to an enemy unit or hero. \
             Then deal 2 damage to an enemy unit or hero. \
             Then, if the target was destroyed, heal 2 to your Hero."
        );
    }

    #[test]
    fn unit_text_lists_hooks_in_resolution_order() {
        let kind = CardKind::Unit {
            attack: 1,
            armor: 2,
            max_ap: 2,
            hooks: vec![
                crate::match_session::CardHook {
                    on: CardHookEvent::Play,
                    steps: vec![SpellEffect::Draw { amount: 1 }.into()],
                },
                crate::match_session::CardHook {
                    on: CardHookEvent::Summon,
                    steps: vec![
                        SpellEffect::Buff {
                            attack: 1,
                            armor: 0,
                        }
                        .into(),
                        EffectStep::from(SpellEffect::Heal { amount: 2 })
                            .with_selector(EffectTargetSelector::CasterHero),
                    ],
                },
            ],
        };
        assert_eq!(
            mechanical_text(&kind),
            "1 attack / 2 armor / 2 AP. When summoned: This Unit gains +1 attack. \
             Then heal 2 to your Hero. When played: Draw 1 card."
        );
    }

    #[test]
    fn text_follows_edited_mechanics_and_lists_stats() {
        let kind = CardKind::Spell {
            range: 2,
            priority: 1,
            effect: SpellEffect::StatBuff {
                attack: 2,
                armor: -1,
                max_ap: 1,
                targets: BuffTargetPolicy::UnitsAndHeroes,
            },
        };
        assert_eq!(
            mechanical_text(&kind),
            "Priority 1. Range 2. An allied unit or hero gains +2 attack, -1 armor, and +1 AP."
        );
        let building = CardKind::Building {
            effect: BuildingEffect::AuraStatBonus {
                range: 1,
                targets: BuffTargetPolicy::UnitsOnly,
                attack: 0,
                armor: 1,
                max_ap: 0,
            },
        };
        assert_eq!(
            mechanical_text(&building),
            "Build on an adjacent empty hex. While occupied, allied units within range 1 gain +1 armor."
        );
        let item = CardKind::Item {
            range: 1,
            targets: BuffTargetPolicy::HeroesOnly,
            passive: ItemPassiveEffect::StatBonus {
                attack: 0,
                armor: 0,
                max_ap: 0,
            },
            active: Some(ItemActiveEffect::DamageTarget {
                amount: 3,
                range: 2,
                priority: 4,
            }),
        };
        assert_eq!(
            mechanical_text(&item),
            "Range 1. Equip to an allied hero. Active, priority 4: spend 1 carrier AP to deal 3 damage to an enemy within range 2."
        );
    }

    #[test]
    fn preview_withholds_mechanical_text_for_invalid_definitions() {
        let mut card = definition("ember-squire");
        let preview = card.preview();
        assert!(preview.validation_errors.is_empty());
        assert_eq!(
            preview.mechanical_text.as_deref(),
            Some("1 attack / 2 armor / 2 AP.")
        );

        card.kind = CardKind::Unit {
            attack: 1,
            armor: 0,
            max_ap: 2,
            hooks: Vec::new(),
        };
        let preview = card.preview();
        assert_eq!(preview.mechanical_text, None);
        assert_eq!(
            preview.validation_errors,
            vec![CardDefinitionValidationError::NonPositiveValue {
                field: "kind.armor".to_string(),
                value: 0
            }]
        );
    }

    #[test]
    fn every_starter_card_has_mechanical_text() {
        for definition in starter_card_definitions() {
            let preview = definition.preview();
            assert!(
                preview.mechanical_text.is_some_and(|text| !text.is_empty()),
                "{}",
                definition.id
            );
        }
    }
}
