use super::*;
use crate::{CardCatalog, CardDefinition, PublishedCardRevision};

fn sequence_spell(
    id: &str,
    range: u8,
    steps: impl IntoIterator<Item = impl Into<EffectStep>>,
) -> CardDefinition {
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
            effect: SpellEffect::Sequence {
                steps: steps.into_iter().map(Into::into).collect(),
            },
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

fn game_with_enemy(armor: i32) -> MatchState {
    let mut game = MatchState::new_with_seed(7);
    game.player.hero.ap_remaining = 3;
    let enemy_position = game.player.hero.position;
    let enemy_position = hex(enemy_position.q, enemy_position.r - 1);
    game.board
        .units
        .retain(|unit| unit.position != enemy_position);
    game.board.units.push(board_unit(
        "enemy",
        Side::Opponent,
        enemy_position,
        1,
        1,
        armor,
    ));
    game
}

fn play_on(
    game: &mut MatchState,
    card: Card,
    target: &str,
) -> Result<Vec<RecordedReplayFrame>, MatchError> {
    let card_id = put_card_in_hand(game, card);
    game.apply_action_recording(
        MatchActionRequest::PlayCard {
            card_id,
            target: ActionTarget::Piece {
                piece_id: target.to_string(),
            },
        },
        50,
    )
}

#[test]
fn sequence_steps_resolve_in_authored_order() {
    let damage = SpellEffect::Damage { amount: 1 };
    let draw = SpellEffect::Draw { amount: 1 };

    let mut damage_first = game_with_enemy(3);
    let hand_before = damage_first.player.hand.len();
    let frames = play_on(
        &mut damage_first,
        published(sequence_spell(
            "strike-then-study",
            1,
            vec![damage.clone(), draw.clone()],
        )),
        "enemy",
    )
    .expect("damage-then-draw should resolve");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged", "cardDrawn"]
    );
    assert_eq!(unit_armor(&damage_first, "enemy"), Some(2));
    assert_eq!(damage_first.player.hand.len(), hand_before + 1);

    let mut draw_first = game_with_enemy(3);
    let frames = play_on(
        &mut draw_first,
        published(sequence_spell("study-then-strike", 1, vec![draw, damage])),
        "enemy",
    )
    .expect("draw-then-damage should resolve");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "cardDrawn", "pieceDamaged"]
    );
    assert_eq!(unit_armor(&draw_first, "enemy"), Some(2));
}

#[test]
fn later_steps_observe_earlier_results_and_skip_a_departed_target() {
    let mut game = game_with_enemy(2);
    let hand_before = game.player.hand.len();
    let frames = play_on(
        &mut game,
        published(sequence_spell(
            "overkill",
            1,
            vec![
                SpellEffect::Damage { amount: 2 },
                SpellEffect::Damage { amount: 2 },
                SpellEffect::Draw { amount: 1 },
            ],
        )),
        "enemy",
    )
    .expect("sequence should resolve");

    assert!(!game.board.units.iter().any(|unit| unit.id == "enemy"));
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "pieceDamaged", "cardDrawn"]
    );
    assert!(
        game.log
            .iter()
            .any(|line| line == "overkill had no legal target.")
    );
    assert_eq!(game.player.hand.len(), hand_before + 1);
}

#[test]
fn single_step_sequence_matches_the_plain_effect() {
    let plain = CardDefinition {
        kind: CardKind::Spell {
            range: 1,
            priority: 1,
            effect: SpellEffect::Damage { amount: 2 },
        },
        ..sequence_spell("plain-bolt", 1, Vec::<EffectStep>::new())
    };
    let mut plain_game = game_with_enemy(3);
    let plain_frames =
        play_on(&mut plain_game, published(plain), "enemy").expect("plain bolt resolves");

    let mut sequence_game = game_with_enemy(3);
    let sequence_frames = play_on(
        &mut sequence_game,
        published(sequence_spell(
            "plain-bolt",
            1,
            vec![SpellEffect::Damage { amount: 2 }],
        )),
        "enemy",
    )
    .expect("one-step sequence resolves");

    assert_eq!(
        card_play_event_names(&plain_frames),
        card_play_event_names(&sequence_frames)
    );
    assert_eq!(
        unit_armor(&plain_game, "enemy"),
        unit_armor(&sequence_game, "enemy")
    );
    assert_eq!(plain_game.log.first(), sequence_game.log.first());
}

#[test]
fn malformed_sequences_have_no_legal_target_and_never_execute() {
    let damage = SpellEffect::Damage { amount: 1 };
    let malformed = [
        Vec::new(),
        vec![damage.clone(); MAX_SPELL_EFFECT_SEQUENCE_STEPS + 1],
        vec![SpellEffect::Sequence {
            steps: vec![damage.clone().into()],
        }],
    ];

    for steps in malformed {
        let definition = sequence_spell("unsafe-chain", 1, steps.clone());
        assert!(definition.validate().is_err(), "{steps:?} must not publish");
        let mut game = game_with_enemy(3);
        let hand_before = game.player.hand.len();
        // Bypass publication to prove the core itself refuses to run it.
        let result = play_on(&mut game, definition.instantiate("player-unsafe"), "enemy");
        assert_eq!(result.err(), Some(MatchError::InvalidTarget), "{steps:?}");
        assert_eq!(unit_armor(&game, "enemy"), Some(3));
        assert_eq!(game.player.hand.len(), hand_before + 1);
    }
}

#[test]
fn draw_only_sequences_target_the_caster_like_draw() {
    let mut game = game_with_enemy(3);
    let deck_before = game.player.deck_count;
    let card = published(sequence_spell(
        "double-study",
        0,
        vec![
            SpellEffect::Draw { amount: 1 },
            SpellEffect::Draw { amount: 1 },
        ],
    ));
    let hero_id = game.player.hero.id.clone();

    assert_eq!(
        play_on(&mut game, card.clone(), "enemy").err(),
        Some(MatchError::InvalidTarget)
    );
    game.player.hand.retain(|held| held.id != card.id);
    let frames = play_on(&mut game, card, &hero_id).expect("caster can be targeted");
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "cardDrawn", "cardDrawn"]
    );
    assert_eq!(game.player.deck_count, deck_before - 2);
}
