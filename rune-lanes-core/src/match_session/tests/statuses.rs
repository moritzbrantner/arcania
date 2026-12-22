//! The Rooted status, played through the event-sourced command path so every
//! scenario also checks deterministic replay.

use super::*;
use crate::commands::GameCommand;
use crate::event_sourcing::{
    AggregateVersion, CommandDecision, CommandId, CommandMetadata, EventEnvelope,
    EventSourcedMatch, EventSourcingError,
};
use crate::{CardCatalog, CardDefinition, CardDefinitionValidationError, PublishedCardRevision};

fn root_definition(turns: u8, targets: BuffTargetPolicy) -> CardDefinition {
    CardDefinition {
        taxonomy: Default::default(),
        id: "binding-roots".to_string(),
        name: "Binding Roots".to_string(),
        rarity: Rarity::Basic,
        cost: 0,
        text: String::new(),
        kind: CardKind::Spell {
            range: 4,
            priority: 1,
            effect: SpellEffect::ApplyStatus {
                status: StatusKind::Rooted,
                turns,
                targets,
            },
        },
    }
}

fn root_card(instance_id: &str, turns: u8, targets: BuffTargetPolicy) -> Card {
    let revision = PublishedCardRevision::new(root_definition(turns, targets), 1)
        .expect("root spell should publish");
    CardCatalog::new([revision])
        .expect("catalog should be valid")
        .instantiate_latest("binding-roots", instance_id.to_string())
        .expect("published card should instantiate")
}

const GUARD: &str = "guard";

/// A shared duel in `active`'s Movement Phase: the player's Hero at (0, 2),
/// the opponent's Hero at (0, -1) and an opponent Unit adjacent to the
/// player's Hero at (0, 1).
fn arena(active: Side, player_cards: Vec<Card>, opponent_cards: Vec<Card>) -> MatchState {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.board.units.clear();
    game.player.hero.position = hex(0, 2);
    game.opponent.hero.position = hex(0, -1);
    game.board
        .units
        .push(board_unit(GUARD, Side::Opponent, hex(0, 1), 1, 1, 4));
    for card in player_cards {
        put_card_in_side_hand(&mut game, Side::Player, card);
    }
    for card in opponent_cards {
        put_card_in_side_hand(&mut game, Side::Opponent, card);
    }
    game.active_side = active;
    game.phase = Phase::Movement;
    game
}

/// Runs commands through decide/evolve and keeps the stream for replay.
struct Script {
    aggregate: EventSourcedMatch,
    stream: Vec<EventEnvelope>,
    next_index: u32,
}

impl Script {
    fn new(state: MatchState) -> Self {
        let (aggregate, genesis) = EventSourcedMatch::create(state).expect("create works");
        Self {
            aggregate,
            stream: vec![genesis],
            next_index: 0,
        }
    }

    fn state(&self) -> &MatchState {
        self.aggregate.state()
    }

    fn run(&mut self, side: Side, command: GameCommand) -> Result<Vec<ReplayEvent>, MatchError> {
        let index = self.next_index;
        let metadata = CommandMetadata {
            command_id: CommandId::new(format!("command-{index}")).unwrap(),
            expected_version: self.aggregate.version(),
            side,
            action_index: index,
        };
        let event = match self.aggregate.decide(metadata, command) {
            Ok(CommandDecision::Append(event)) => event,
            Ok(CommandDecision::AlreadyApplied { .. }) => panic!("command ids are unique"),
            Err(EventSourcingError::Rule(error)) => return Err(error),
            Err(error) => panic!("unexpected event-sourcing error: {error}"),
        };
        let outcome = self.aggregate.evolve(&event).expect("event evolves");
        self.stream.push(event);
        self.next_index += 1;
        Ok(outcome
            .replay_frames
            .into_iter()
            .map(|frame| frame.event)
            .collect())
    }

    fn ok(&mut self, side: Side, command: GameCommand) -> Vec<ReplayEvent> {
        self.run(side, command.clone())
            .unwrap_or_else(|error| panic!("{side:?} {command:?} rejected: {error}"))
    }

    /// `side` puts an action on the stack and the other side lets it resolve.
    fn resolved(&mut self, side: Side, command: GameCommand) -> Vec<ReplayEvent> {
        let mut events = self.ok(side, command);
        events.extend(self.ok(other(side), GameCommand::PassPriority));
        events
    }

    fn cast_root(&mut self, side: Side, card_id: &str, target: &str) -> Vec<ReplayEvent> {
        self.resolved(side, play(card_id, target))
    }

    /// Leaves Movement Phase; returns the events of the transition.
    fn start_attack(&mut self, side: Side) -> Vec<ReplayEvent> {
        self.ok(side, GameCommand::StartAttackPhase)
    }

    /// Finishes the turn of `side` from Movement or Attack Phase.
    fn finish_turn(&mut self, side: Side) {
        if self.state().phase == Phase::Movement {
            self.start_attack(side);
        }
        if self.state().phase == Phase::Attack {
            self.ok(side, GameCommand::StartCardPlay);
        }
        self.ok(side, GameCommand::EndTurn);
        assert_eq!(self.state().active_side, other(side));
    }

    fn assert_replays(&self) {
        let rehydrated = EventSourcedMatch::rehydrate(&self.stream).expect("stream rehydrates");
        assert_eq!(rehydrated.version(), self.aggregate.version());
        assert_eq!(
            rehydrated.state().to_snapshot_json().unwrap(),
            self.state().to_snapshot_json().unwrap()
        );
        assert!(self.aggregate.version() > AggregateVersion(1));
    }

    fn guard(&self) -> &Unit {
        self.state()
            .board
            .units
            .iter()
            .find(|unit| unit.id == GUARD)
            .expect("guard on board")
    }

    fn rooted_turns(&self, piece_id: &str) -> Option<u8> {
        let state = self.state();
        let statuses = if state.opponent.hero.id == piece_id {
            &state.opponent.hero.statuses
        } else {
            &self.guard().statuses
        };
        statuses
            .iter()
            .find(|status| status.kind == StatusKind::Rooted)
            .map(|status| status.remaining_turns)
    }

    fn can_move(&self, side: Side, piece_id: &str) -> bool {
        self.state()
            .queries()
            .legal_commands(side)
            .iter()
            .any(|command| matches!(command, GameCommand::MovePiece { piece_id: id, .. } if id == piece_id))
    }
}

fn other(side: Side) -> Side {
    match side {
        Side::Player => Side::Opponent,
        _ => Side::Player,
    }
}

fn play(card_id: &str, target: &str) -> GameCommand {
    GameCommand::PlayCard {
        card_id: card_id.to_string(),
        target: ActionTarget::Piece {
            piece_id: target.to_string(),
        },
    }
}

fn move_to(piece_id: &str, to: HexCoord) -> GameCommand {
    GameCommand::MovePiece {
        piece_id: piece_id.to_string(),
        to,
    }
}

fn applied(events: &[ReplayEvent]) -> Vec<(String, u8)> {
    events
        .iter()
        .filter_map(|event| match event {
            ReplayEvent::StatusApplied {
                piece_id,
                status: StatusKind::Rooted,
                remaining_turns,
                ..
            } => Some((piece_id.clone(), *remaining_turns)),
            _ => None,
        })
        .collect()
}

fn expired(events: &[ReplayEvent]) -> Vec<String> {
    events
        .iter()
        .filter_map(|event| match event {
            ReplayEvent::StatusExpired {
                piece_id,
                status: StatusKind::Rooted,
                ..
            } => Some(piece_id.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn rooted_unit_cannot_move_but_attacks_and_expires_after_its_counted_movement_phases() {
    let mut script = Script::new(arena(
        Side::Player,
        vec![
            root_card("root-2", 2, BuffTargetPolicy::UnitsAndHeroes),
            root_card("root-1", 1, BuffTargetPolicy::UnitsAndHeroes),
        ],
        Vec::new(),
    ));

    let events = script.cast_root(Side::Player, "root-2", GUARD);
    assert_eq!(applied(&events), vec![(GUARD.to_string(), 2)]);
    // Reapplying a shorter duration keeps the longer one and adds no stack.
    let events = script.cast_root(Side::Player, "root-1", GUARD);
    assert_eq!(applied(&events), vec![(GUARD.to_string(), 2)]);
    assert_eq!(script.guard().statuses.len(), 1);

    // The caster's Movement Phase is not the affected player's.
    assert!(expired(&script.start_attack(Side::Player)).is_empty());
    script.finish_turn(Side::Player);
    assert_eq!(script.rooted_turns(GUARD), Some(2));

    // First counted Movement Phase: no voluntary move, and no Action Point spent.
    assert!(!script.can_move(Side::Opponent, GUARD));
    let opponent_hero = script.state().opponent.hero.id.clone();
    assert!(script.can_move(Side::Opponent, &opponent_hero));
    assert_eq!(
        script.run(Side::Opponent, move_to(GUARD, hex(1, 0))).err(),
        Some(MatchError::PieceRooted)
    );
    assert_eq!(script.guard().ap_remaining, 2);
    assert!(expired(&script.start_attack(Side::Opponent)).is_empty());
    assert_eq!(script.rooted_turns(GUARD), Some(1));

    // Still Rooted, the Unit attacks normally.
    let player_hero = script.state().player.hero.id.clone();
    let events = script.resolved(
        Side::Opponent,
        GameCommand::Attack {
            attacker_id: GUARD.to_string(),
            target_id: player_hero,
        },
    );
    assert!(
        events
            .iter()
            .any(|event| matches!(event, ReplayEvent::PieceAttacked { attacker_id, .. } if attacker_id == GUARD))
    );
    script.finish_turn(Side::Opponent);
    script.finish_turn(Side::Player);

    // Second and last counted Movement Phase.
    assert_eq!(
        script.run(Side::Opponent, move_to(GUARD, hex(1, 0))).err(),
        Some(MatchError::PieceRooted)
    );
    assert_eq!(
        expired(&script.start_attack(Side::Opponent)),
        vec![GUARD.to_string()]
    );
    assert_eq!(script.rooted_turns(GUARD), None);
    script.finish_turn(Side::Opponent);
    script.finish_turn(Side::Player);

    assert!(script.can_move(Side::Opponent, GUARD));
    script.resolved(Side::Opponent, move_to(GUARD, hex(1, 0)));
    assert_eq!(script.guard().position, hex(1, 0));
    script.assert_replays();
}

#[test]
fn rooted_in_response_during_the_affected_movement_phase_counts_that_phase() {
    let mut script = Script::new(arena(
        Side::Opponent,
        vec![root_card("root-1", 1, BuffTargetPolicy::UnitsOnly)],
        Vec::new(),
    ));

    // The opponent queues a move; the player answers with a higher-priority Root.
    script.ok(Side::Opponent, move_to(GUARD, hex(1, 0)));
    assert_eq!(script.guard().ap_remaining, 1);
    script.ok(Side::Player, play("root-1", GUARD));
    let events = script.ok(Side::Opponent, GameCommand::PassPriority);
    assert_eq!(applied(&events), vec![(GUARD.to_string(), 1)]);

    // The queued move resolves after the Root and stops.
    let events = script.ok(Side::Player, GameCommand::PassPriority);
    assert!(
        !events
            .iter()
            .any(|event| matches!(event, ReplayEvent::PieceMoved { .. }))
    );
    assert_eq!(script.guard().position, hex(0, 1));
    assert!(script.state().action_stack.is_empty());
    assert_eq!(script.state().phase, Phase::Movement);
    assert_eq!(
        script.run(Side::Opponent, move_to(GUARD, hex(-1, 1))).err(),
        Some(MatchError::PieceRooted)
    );

    // The current Movement Phase was the one counted turn.
    assert_eq!(
        expired(&script.start_attack(Side::Opponent)),
        vec![GUARD.to_string()]
    );
    script.finish_turn(Side::Opponent);
    script.finish_turn(Side::Player);
    assert!(script.can_move(Side::Opponent, GUARD));
    script.assert_replays();
}

#[test]
fn root_cards_declare_unit_and_hero_targets_and_never_target_allies() {
    let mut script = Script::new(arena(
        Side::Player,
        vec![
            root_card("units-only", 1, BuffTargetPolicy::UnitsOnly),
            root_card("heroes-only", 1, BuffTargetPolicy::HeroesOnly),
        ],
        Vec::new(),
    ));
    let opponent_hero = script.state().opponent.hero.id.clone();
    let player_hero = script.state().player.hero.id.clone();

    for (card, target) in [
        ("units-only", opponent_hero.as_str()),
        ("units-only", player_hero.as_str()),
        ("heroes-only", GUARD),
        ("heroes-only", player_hero.as_str()),
    ] {
        assert_eq!(
            script.run(Side::Player, play(card, target)).err(),
            Some(MatchError::InvalidTarget),
            "{card} on {target}"
        );
    }

    // A Rooted Hero cannot move either; Heroes have no blanket immunity.
    let events = script.cast_root(Side::Player, "heroes-only", &opponent_hero);
    assert_eq!(applied(&events), vec![(opponent_hero.clone(), 1)]);
    script.finish_turn(Side::Player);
    assert!(!script.can_move(Side::Opponent, &opponent_hero));
    assert_eq!(
        script
            .run(Side::Opponent, move_to(&opponent_hero, hex(0, -2)))
            .err(),
        Some(MatchError::PieceRooted)
    );
    assert!(script.can_move(Side::Opponent, GUARD));
    assert_eq!(
        expired(&script.start_attack(Side::Opponent)),
        vec![opponent_hero]
    );
    script.assert_replays();
}

#[test]
fn root_definitions_validate_bounded_durations_and_state_their_rules() {
    let field = "kind.effect.turns".to_string();
    assert_eq!(
        root_definition(0, BuffTargetPolicy::UnitsOnly).validation_errors(),
        vec![CardDefinitionValidationError::ZeroValue {
            field: field.clone()
        }]
    );
    assert_eq!(
        root_definition(MAX_STATUS_DURATION_TURNS + 1, BuffTargetPolicy::UnitsOnly)
            .validation_errors(),
        vec![CardDefinitionValidationError::StatusDurationTooLong {
            field,
            max: MAX_STATUS_DURATION_TURNS
        }]
    );
    assert!(
        root_definition(MAX_STATUS_DURATION_TURNS, BuffTargetPolicy::UnitsOnly)
            .validate()
            .is_ok()
    );

    let mut zero_range = root_definition(1, BuffTargetPolicy::UnitsOnly);
    let CardKind::Spell { range, .. } = &mut zero_range.kind else {
        unreachable!()
    };
    *range = 0;
    assert_eq!(
        zero_range.validation_errors(),
        vec![CardDefinitionValidationError::ZeroValue {
            field: "kind.range".to_string()
        }]
    );

    let kind = root_definition(2, BuffTargetPolicy::UnitsAndHeroes).kind;
    assert_eq!(
        serde_json::to_value(&kind).unwrap()["effect"],
        json!({"type": "applyStatus", "status": "rooted", "turns": 2, "targets": "unitsAndHeroes"})
    );
    assert_eq!(
        crate::mechanical_text(&kind),
        "Priority 1. Range 4. Root an enemy unit or hero for 2 turns: it cannot move \
         during 2 of its owner's Movement Phases, starting with the current or next one. It can \
         still attack and act."
    );
    assert_eq!(
        crate::mechanical_text(&root_definition(1, BuffTargetPolicy::HeroesOnly).kind),
        "Priority 1. Range 4. Root an enemy hero for 1 turn: it cannot move during its \
         owner's current or next Movement Phase. It can still attack and act."
    );
}
