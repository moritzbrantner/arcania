//! Summon and play hooks on custom Unit cards, played through the real command
//! path.

use super::*;
use crate::commands::GameCommand;
use crate::event_sourcing::{
    AggregateVersion, CommandDecision, CommandId, CommandMetadata, EventSourcedMatch,
};
use crate::{CardCatalog, CardDefinition, PublishedCardRevision};

fn hooked_unit(id: &str, hooks: Vec<CardHook>) -> CardDefinition {
    CardDefinition {
        taxonomy: Default::default(),
        id: id.to_string(),
        name: id.to_string(),
        rarity: Rarity::Basic,
        cost: 0,
        text: String::new(),
        kind: CardKind::Unit {
            attack: 1,
            armor: 2,
            max_ap: 2,
            hooks,
        },
    }
}

fn hook(on: CardHookEvent, steps: Vec<EffectStep>) -> CardHook {
    CardHook { on, steps }
}

fn published(definition: CardDefinition) -> Card {
    let card_id = definition.id.clone();
    let revision = PublishedCardRevision::new(definition, 1).expect("hooked Unit should publish");
    CardCatalog::new([revision])
        .expect("catalog should be valid")
        .instantiate_latest(&card_id, format!("player-{card_id}"))
        .expect("published card should instantiate")
}

const SUMMON_HEX: HexCoord = HexCoord { q: 0, r: 2 };
const BUFF_ATTACK: SpellEffect = SpellEffect::Buff {
    attack: 1,
    armor: 0,
};
const HEAL_2: SpellEffect = SpellEffect::Heal { amount: 2 };
const DRAW_1: SpellEffect = SpellEffect::Draw { amount: 1 };

/// The player's Hero below max HP, so caster heals show.
fn wounded_game() -> MatchState {
    let mut game = MatchState::new_with_seed(7);
    game.player.hero.hp = game.player.hero.max_hp - 3;
    game
}

fn summon(game: &mut MatchState, card: Card) -> Result<Vec<RecordedReplayFrame>, MatchError> {
    let card_id = put_card_in_hand(game, card);
    game.apply_action_recording(
        MatchActionRequest::PlayCard {
            card_id,
            target: ActionTarget::Hex { coord: SUMMON_HEX },
        },
        50,
    )
}

fn summoned(game: &MatchState) -> &Unit {
    game.board
        .units
        .iter()
        .find(|unit| unit.position == SUMMON_HEX)
        .expect("the Unit should be on the board")
}

/// Summon: buff the Unit, then heal the caster's Hero. Play: draw.
fn acolyte_hooks() -> Vec<CardHook> {
    vec![
        hook(CardHookEvent::Play, vec![DRAW_1.into()]),
        hook(
            CardHookEvent::Summon,
            vec![
                BUFF_ATTACK.into(),
                EffectStep::from(HEAL_2).with_selector(EffectTargetSelector::CasterHero),
            ],
        ),
    ]
}

#[test]
fn summon_hook_then_play_hook_run_after_the_unit_enters() {
    let mut game = wounded_game();
    let hp_before = game.player.hero.hp;
    let deck_before = game.player.deck_count;

    // Listed play-first, but summon hooks always resolve before play hooks.
    let frames = summon(
        &mut game,
        published(hooked_unit("acolyte", acolyte_hooks())),
    )
    .expect("the hooked Unit is playable");

    assert_eq!(
        card_play_event_names(&frames),
        vec![
            "cardPlayed",
            "actionQueued",
            "unitSummoned",
            "pieceBuffed",
            "pieceHealed",
            "cardDrawn"
        ]
    );
    let unit = summoned(&game);
    assert_eq!(unit.attack, 2);
    let unit_id = unit.id.clone();
    let buffed = frames
        .iter()
        .find_map(|frame| match &frame.event {
            ReplayEvent::PieceBuffed { piece_id, .. } => Some(piece_id.clone()),
            _ => None,
        })
        .expect("the summon hook buffs");
    assert_eq!(
        buffed, unit_id,
        "the chosen selector acts on the summoned Unit"
    );
    assert_eq!(game.player.hero.hp, hp_before + 2);
    assert_eq!(game.player.deck_count, deck_before - 1);
}

#[test]
fn units_without_hooks_resolve_exactly_as_before() {
    let mut game = wounded_game();
    let frames = summon(&mut game, published(hooked_unit("plain", Vec::new()))).unwrap();
    assert_eq!(
        card_play_event_names(&frames),
        vec!["cardPlayed", "actionQueued", "unitSummoned"]
    );
    assert_eq!(
        game.log.first().map(String::as_str),
        Some("Player 1 summoned plain.")
    );
}

#[test]
fn hook_step_conditions_check_the_summoned_unit() {
    let mut game = wounded_game();
    let card = published(hooked_unit(
        "drillmaster",
        vec![hook(
            CardHookEvent::Summon,
            vec![EffectStep::from(BUFF_ATTACK).when(EffectCondition::TargetIsUnit)],
        )],
    ));
    summon(&mut game, card).unwrap();
    assert_eq!(summoned(&game).attack, 2);
}

#[test]
fn a_unit_that_cannot_resolve_runs_no_hook() {
    let mut game = wounded_game();
    let card = published(hooked_unit("acolyte", acolyte_hooks()));
    let hp_before = game.player.hero.hp;
    let deck_before = game.player.deck_count;
    game.push_stack_item(
        Side::Player,
        0,
        StackAction::PlayUnit {
            card: CardSummary::from(&card),
            coord: SUMMON_HEX,
        },
    );
    // Something took the hex before the Unit card resolved.
    game.board
        .units
        .push(board_unit("blocker", Side::Opponent, SUMMON_HEX, 1, 1, 1));
    let mut frames = Vec::new();
    game.resolve_all_stack(&mut frames, Some(1));

    assert!(card_play_event_names(&frames).is_empty());
    assert_eq!(game.player.hero.hp, hp_before);
    assert_eq!(game.player.deck_count, deck_before);
}

#[test]
fn malformed_hooks_never_execute() {
    let nested = SpellEffect::Sequence {
        steps: vec![DRAW_1.into()],
    };
    let malformed = [
        Vec::new(),
        vec![EffectStep::from(DRAW_1); MAX_SPELL_EFFECT_SEQUENCE_STEPS + 1],
        vec![nested.into()],
    ];

    for steps in malformed {
        let definition = hooked_unit(
            "unsafe-chain",
            vec![hook(CardHookEvent::Summon, steps.clone())],
        );
        assert!(definition.validate().is_err(), "{steps:?} must not publish");
        let mut game = wounded_game();
        let deck_before = game.player.deck_count;
        // Bypass publication to prove the core itself refuses to run it.
        let frames = summon(&mut game, definition.instantiate("player-unsafe")).unwrap();
        assert_eq!(
            card_play_event_names(&frames),
            vec!["cardPlayed", "actionQueued", "unitSummoned"],
            "{steps:?}"
        );
        assert_eq!(game.player.deck_count, deck_before);
        assert_eq!(
            game.log.first().map(String::as_str),
            Some("unsafe-chain summon hook is malformed.")
        );
    }
}

#[test]
fn hooked_summons_replay_deterministically_from_the_event_stream() {
    let mut runs = Vec::new();
    for _ in 0..2 {
        let mut initial = wounded_game();
        let card_id = put_card_in_hand(
            &mut initial,
            published(hooked_unit("acolyte", acolyte_hooks())),
        );
        let (mut aggregate, genesis) = EventSourcedMatch::create(initial).unwrap();
        let mut events = vec![genesis];
        let decision = aggregate
            .decide(
                CommandMetadata {
                    command_id: CommandId::new("summon-acolyte").unwrap(),
                    expected_version: aggregate.version(),
                    side: Side::Player,
                    action_index: 1,
                },
                GameCommand::PlayCard {
                    card_id,
                    target: ActionTarget::Hex { coord: SUMMON_HEX },
                },
            )
            .unwrap();
        let CommandDecision::Append(event) = decision else {
            panic!("the command should append");
        };
        aggregate.evolve(&event).unwrap();
        events.push(event);
        assert_eq!(aggregate.version(), AggregateVersion(2));

        let final_state = aggregate.state().to_snapshot_json().unwrap();
        assert_eq!(summoned(aggregate.state()).attack, 2);
        let replayed = EventSourcedMatch::rehydrate(&events).unwrap();
        assert_eq!(replayed.state().to_snapshot_json().unwrap(), final_state);
        runs.push(final_state);
    }
    assert_eq!(runs[0], runs[1]);
}
