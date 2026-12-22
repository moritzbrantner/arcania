//! Typed target selectors and conditions on effect-sequence steps, played
//! through the real command path.

use super::*;
use crate::{CardCatalog, CardDefinition, PublishedCardRevision};

fn sequence_spell(id: &str, range: u8, steps: Vec<EffectStep>) -> CardDefinition {
    CardDefinition {
        taxonomy: Default::default(),
        id: id.to_string(),
        name: id.to_string(),
        rarity: Rarity::Basic,
        cost: 0,
        text: String::new(),
        kind: CardKind::Spell {
            range,
            priority: 1,
            effect: SpellEffect::Sequence { steps },
        },
    }
}

fn published(definition: CardDefinition) -> Card {
    let card_id = definition.id.clone();
    let revision = PublishedCardRevision::new(definition, 1).expect("sequence should publish");
    CardCatalog::new([revision])
        .expect("catalog should be valid")
        .instantiate_latest(&card_id, format!("player-{card_id}"))
        .expect("published card should instantiate")
}

fn step(effect: SpellEffect) -> EffectStep {
    effect.into()
}

const DAMAGE_1: SpellEffect = SpellEffect::Damage { amount: 1 };
const DAMAGE_2: SpellEffect = SpellEffect::Damage { amount: 2 };
const DRAW_1: SpellEffect = SpellEffect::Draw { amount: 1 };

/// A match with an enemy Unit and an allied Unit next to the player's Hero,
/// and the player's Hero below max HP.
fn game_with_pieces(enemy_armor: i32) -> MatchState {
    let mut game = MatchState::new_with_seed(7);
    game.player.hero.ap_remaining = 3;
    game.player.hero.hp = game.player.hero.max_hp - 3;
    let hero = game.player.hero.position;
    let enemy_position = hex(hero.q, hero.r - 1);
    let ally_position = hex(hero.q + 1, hero.r - 1);
    game.board
        .units
        .retain(|unit| unit.position != enemy_position && unit.position != ally_position);
    game.board.units.push(board_unit(
        "enemy",
        Side::Opponent,
        enemy_position,
        1,
        1,
        enemy_armor,
    ));
    game.board
        .units
        .push(board_unit("ally", Side::Player, ally_position, 1, 1, 2));
    game
}

fn play_on(
    game: &mut MatchState,
    card: Card,
    target: &str,
) -> Result<Vec<RecordedReplayFrame>, MatchError> {
    let card_id = put_card_in_hand(game, card.clone());
    let result = game.apply_action_recording(
        MatchActionRequest::PlayCard {
            card_id,
            target: ActionTarget::Piece {
                piece_id: target.to_string(),
            },
        },
        50,
    );
    if result.is_err() {
        game.player.hand.retain(|held| held.id != card.id);
    }
    result
}

fn unit_attack(game: &MatchState, unit_id: &str) -> Option<i32> {
    game.board
        .units
        .iter()
        .find(|unit| unit.id == unit_id)
        .map(|unit| unit.attack)
}

#[test]
fn caster_hero_selector_acts_on_the_caster_while_the_chosen_target_takes_the_rest() {
    let card = published(sequence_spell(
        "drain",
        1,
        vec![
            step(DAMAGE_2),
            step(SpellEffect::Heal { amount: 2 }).with_selector(EffectTargetSelector::CasterHero),
        ],
    ));
    let mut game = game_with_pieces(3);
    let hp_before = game.player.hero.hp;
    let hero_id = game.player.hero.id.clone();

    // The caster-scoped Heal does not make allies legal for the Damage step.
    assert_eq!(
        play_on(&mut game, card.clone(), "ally").err(),
        Some(MatchError::InvalidTarget)
    );
    assert_eq!(
        play_on(&mut game, card.clone(), &hero_id).err(),
        Some(MatchError::InvalidTarget)
    );

    let frames = play_on(&mut game, card, "enemy").expect("drain targets the enemy");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged", "pieceHealed"]
    );
    assert_eq!(unit_armor(&game, "enemy"), Some(1));
    assert_eq!(game.player.hero.hp, hp_before + 2);
}

#[test]
fn class_conditions_widen_and_narrow_legal_targets() {
    // Buff never targets Heroes, but gated to Units it no longer blocks a Hero target.
    let mend = published(sequence_spell(
        "mend",
        1,
        vec![
            step(SpellEffect::Heal { amount: 1 }),
            step(SpellEffect::Buff {
                attack: 1,
                armor: 0,
            })
            .when(EffectCondition::TargetIsUnit),
        ],
    ));
    let mut game = game_with_pieces(3);
    let hero_id = game.player.hero.id.clone();
    let hp_before = game.player.hero.hp;
    let frames = play_on(&mut game, mend.clone(), &hero_id).expect("a Hero is a legal target");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceHealed"]
    );
    assert_eq!(game.player.hero.hp, hp_before + 1);
    assert!(
        game.log
            .iter()
            .any(|line| line == "mend step 2 skipped: condition not met.")
    );

    let attack_before = unit_attack(&game, "ally").expect("ally on board");
    let frames = play_on(&mut game, mend, "ally").expect("a Unit is a legal target");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceHealed", "pieceBuffed"]
    );
    assert_eq!(unit_attack(&game, "ally"), Some(attack_before + 1));

    // A sequence whose only chosen-target step is gated to Units cannot target a Hero.
    let unit_bolt = published(sequence_spell(
        "unit-bolt",
        1,
        vec![step(DAMAGE_1).when(EffectCondition::TargetIsUnit)],
    ));
    let mut game = game_with_pieces(3);
    let enemy_hero = game.opponent.hero.clone();
    game.player.hero.position = hex(enemy_hero.position.q, enemy_hero.position.r + 1);
    assert_eq!(
        play_on(&mut game, unit_bolt.clone(), &enemy_hero.id).err(),
        Some(MatchError::InvalidTarget)
    );
    assert_eq!(game.opponent.hero.hp, enemy_hero.hp);
    // Control: the same reach without the gate hits the enemy Hero.
    play_on(
        &mut game,
        published(sequence_spell("bolt", 1, vec![step(DAMAGE_1)])),
        &enemy_hero.id,
    )
    .expect("an ungated bolt reaches the enemy Hero");
    assert_eq!(game.opponent.hero.hp, enemy_hero.hp - 1);
}

#[test]
fn destroyed_condition_follows_the_earlier_steps_outcome() {
    let card = || {
        published(sequence_spell(
            "reap",
            1,
            vec![
                step(DAMAGE_2),
                step(DRAW_1).when(EffectCondition::TargetDestroyed),
            ],
        ))
    };

    let mut killed = game_with_pieces(2);
    let hand_before = killed.player.hand.len();
    let frames = play_on(&mut killed, card(), "enemy").expect("reap resolves");
    assert_eq!(unit_armor(&killed, "enemy"), None);
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged", "cardDrawn"]
    );
    assert_eq!(killed.player.hand.len(), hand_before + 1);

    let mut survived = game_with_pieces(3);
    let hand_before = survived.player.hand.len();
    let frames = play_on(&mut survived, card(), "enemy").expect("reap resolves");
    assert_eq!(unit_armor(&survived, "enemy"), Some(1));
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged"]
    );
    assert_eq!(survived.player.hand.len(), hand_before);
    assert!(
        survived
            .log
            .iter()
            .any(|line| line == "reap step 2 skipped: condition not met.")
    );
}

#[test]
fn damaged_condition_sees_state_left_by_earlier_steps() {
    let gated = step(DAMAGE_1).when(EffectCondition::TargetDamaged);

    // Gate first: the enemy is undamaged when the gated step is reached.
    let mut gate_first = game_with_pieces(3);
    play_on(
        &mut gate_first,
        published(sequence_spell(
            "gate-first",
            1,
            vec![gated.clone(), step(DAMAGE_1)],
        )),
        "enemy",
    )
    .expect("sequence resolves");
    assert_eq!(unit_armor(&gate_first, "enemy"), Some(2));

    // Gate second: the first step damaged it, so the gated step runs.
    let mut gate_second = game_with_pieces(3);
    play_on(
        &mut gate_second,
        published(sequence_spell(
            "gate-second",
            1,
            vec![step(DAMAGE_1), gated],
        )),
        "enemy",
    )
    .expect("sequence resolves");
    assert_eq!(unit_armor(&gate_second, "enemy"), Some(1));
}

#[test]
fn unreachable_conditions_fail_publication_and_never_run() {
    let definition = sequence_spell(
        "premature",
        1,
        vec![
            step(DRAW_1).when(EffectCondition::TargetDestroyed),
            step(DAMAGE_2),
        ],
    );
    assert!(definition.validate().is_err());

    // Bypass publication: the core still checks the condition at resolution.
    let mut game = game_with_pieces(2);
    let hand_before = game.player.hand.len();
    let frames = play_on(
        &mut game,
        definition.instantiate("player-premature"),
        "enemy",
    )
    .expect("legal target");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged"]
    );
    assert_eq!(game.player.hand.len(), hand_before);
}
