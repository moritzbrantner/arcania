use super::*;
use crate::commands::{CommandContext, GameCommand, RuleId};

fn context(side: Side) -> CommandContext {
    CommandContext {
        side,
        action_index: 0,
    }
}

fn move_to(piece_id: &str, to: HexCoord) -> GameCommand {
    GameCommand::MovePiece {
        piece_id: piece_id.to_string(),
        to,
    }
}

fn attack(attacker_id: &str, target_id: &str) -> GameCommand {
    GameCommand::Attack {
        attacker_id: attacker_id.to_string(),
        target_id: target_id.to_string(),
    }
}

/// The rule kernel names the broken rule, the real command path rejects with
/// its legacy error, and the rejection leaves authoritative state unchanged.
fn assert_rejected(game: &MatchState, side: Side, command: GameCommand, rule: RuleId) {
    assert_eq!(
        command.validate(game, context(side)).map_err(|v| v.rule),
        Err(rule),
        "{command:?}"
    );
    assert_eq!(
        game.queries().command_availability(side, &command).rule,
        Some(rule),
        "{command:?}"
    );

    let before = game.to_snapshot_json().unwrap();
    let mut executed = game.clone();
    let result = executed.apply_action_recording_for_side(
        side,
        command.clone().into_match_action_request(),
        0,
    );
    assert_eq!(result.err(), Some(rule.legacy_error()), "{command:?}");
    assert_eq!(executed.to_snapshot_json().unwrap(), before, "{command:?}");
}

fn movement_game() -> MatchState {
    let mut game = MatchState::new_with_seed(7);
    game.board
        .units
        .push(board_unit("player-unit", Side::Player, hex(1, 2), 1, 1, 2));
    game
}

fn attack_game() -> MatchState {
    let mut game = movement_game();
    enter_attack_phase(&mut game);
    game.board.units.push(board_unit(
        "adjacent-foe",
        Side::Opponent,
        hex(0, 2),
        1,
        1,
        2,
    ));
    game.board.units.push(board_unit(
        "distant-foe",
        Side::Opponent,
        hex(0, 1),
        1,
        1,
        2,
    ));
    game
}

#[test]
fn turn_window_rules_reject_without_mutation() {
    let game = movement_game();
    assert_rejected(
        &game,
        Side::Opponent,
        GameCommand::StartAttackPhase,
        RuleId::ActiveSideActs,
    );
    assert_rejected(
        &game,
        Side::Player,
        attack("player-hero", "opponent-hero"),
        RuleId::PhaseAllowsCommand,
    );
    assert_rejected(
        &game,
        Side::Player,
        GameCommand::StartCardPlay,
        RuleId::PhaseAllowsCommand,
    );
    assert_rejected(
        &game,
        Side::Player,
        GameCommand::EndTurn,
        RuleId::PhaseAllowsCommand,
    );

    let mut card_play = movement_game();
    enter_card_play(&mut card_play);
    assert_rejected(
        &card_play,
        Side::Player,
        GameCommand::StartAttackPhase,
        RuleId::PhaseAllowsCommand,
    );
    assert_rejected(
        &card_play,
        Side::Player,
        move_to("player-hero", hex(0, 2)),
        RuleId::PhaseAllowsCommand,
    );

    let mut over = movement_game();
    over.phase = Phase::MatchOver;
    assert_rejected(
        &over,
        Side::Player,
        GameCommand::EndTurn,
        RuleId::MatchInProgress,
    );
}

#[test]
fn movement_rules_reject_without_mutation() {
    let game = movement_game();
    assert_rejected(
        &game,
        Side::Player,
        move_to("missing", hex(0, 2)),
        RuleId::PieceExists,
    );
    assert_rejected(
        &game,
        Side::Player,
        move_to("opponent-hero", hex(0, -2)),
        RuleId::PieceOwnership,
    );
    assert_rejected(
        &game,
        Side::Player,
        move_to("player-hero", hex(0, 99)),
        RuleId::ArenaHex,
    );
    assert_rejected(
        &game,
        Side::Player,
        move_to("player-hero", hex(0, 1)),
        RuleId::MovementAdjacency,
    );
    assert_rejected(
        &game,
        Side::Player,
        move_to("player-hero", hex(1, 2)),
        RuleId::UnoccupiedHex,
    );

    let mut tired = movement_game();
    tired.player.hero.ap_remaining = 0;
    assert_rejected(
        &tired,
        Side::Player,
        move_to("player-hero", hex(0, 2)),
        RuleId::ActionPointCost,
    );
}

#[test]
fn attack_rules_reject_without_mutation() {
    let game = attack_game();
    assert_rejected(
        &game,
        Side::Player,
        attack("player-hero", "missing"),
        RuleId::PieceExists,
    );
    assert_rejected(
        &game,
        Side::Player,
        attack("adjacent-foe", "player-hero"),
        RuleId::PieceOwnership,
    );
    assert_rejected(
        &game,
        Side::Player,
        attack("player-hero", "player-unit"),
        RuleId::LegalTarget,
    );
    assert_rejected(
        &game,
        Side::Player,
        attack("player-hero", "distant-foe"),
        RuleId::AttackRange,
    );

    let mut spent = attack_game();
    spent.player.hero.has_attacked = true;
    assert_rejected(
        &spent,
        Side::Player,
        attack("player-hero", "adjacent-foe"),
        RuleId::OneAttackPerTurn,
    );
    spent.player.hero.ap_remaining = 0;
    assert_rejected(
        &spent,
        Side::Player,
        attack("player-hero", "adjacent-foe"),
        RuleId::ActionPointCost,
    );
}

#[test]
fn accepted_kernel_commands_execute() {
    let game = movement_game();
    for command in [
        move_to("player-hero", hex(0, 2)),
        GameCommand::StartAttackPhase,
    ] {
        assert_eq!(command.validate(&game, context(Side::Player)), Ok(()));
        game.clone()
            .apply_action_recording_for_side(Side::Player, command.into_match_action_request(), 0)
            .expect("kernel-accepted command executes");
    }

    let game = attack_game();
    for command in [
        attack("player-hero", "adjacent-foe"),
        GameCommand::StartCardPlay,
    ] {
        assert_eq!(command.validate(&game, context(Side::Player)), Ok(()));
        game.clone()
            .apply_action_recording_for_side(Side::Player, command.into_match_action_request(), 0)
            .expect("kernel-accepted command executes");
    }
}

#[test]
fn legal_commands_list_turn_movement_and_attack_actions_from_the_kernel() {
    let game = movement_game();
    let legal = game.queries().legal_commands(Side::Player);
    let hero = game.player.hero.position;
    let expected_moves: Vec<_> = game
        .board
        .tiles
        .iter()
        .map(|tile| tile.coord)
        .filter(|coord| hero.is_adjacent(*coord) && !game.is_occupied(*coord))
        .collect();
    assert!(!expected_moves.is_empty());
    for coord in &expected_moves {
        assert!(legal.contains(&move_to("player-hero", *coord)), "{coord:?}");
    }
    assert!(!legal.contains(&move_to("player-hero", hex(1, 2))));
    assert!(legal.contains(&GameCommand::StartAttackPhase));
    assert!(!legal.contains(&GameCommand::EndTurn));
    assert!(
        !legal
            .iter()
            .any(|command| matches!(command, GameCommand::Attack { .. }))
    );

    let game = attack_game();
    let legal = game.queries().legal_commands(Side::Player);
    let attacks: Vec<_> = legal
        .iter()
        .filter(|command| matches!(command, GameCommand::Attack { .. }))
        .collect();
    assert!(attacks.contains(&&attack("player-hero", "adjacent-foe")));
    assert!(!attacks.contains(&&attack("player-hero", "distant-foe")));
    assert!(legal.contains(&GameCommand::StartCardPlay));
    assert!(
        !legal
            .iter()
            .any(|command| matches!(command, GameCommand::MovePiece { .. }))
    );
}
