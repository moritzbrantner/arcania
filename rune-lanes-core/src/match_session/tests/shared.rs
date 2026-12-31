use super::*;

fn two_v_two(hero_types: [HeroType; 4]) -> MatchState {
    let deck = |side| {
        crate::deck_library::deck_from_snapshot(side, &crate::deck_library::starter_deck_snapshot())
            .expect("starter deck should build")
    };
    MatchState::new_shared_two_v_two_with_progression_loadouts(
        hero_types[0],
        hero_types[1],
        hero_types[2],
        hero_types[3],
        deck(Side::Player),
        deck(Side::Opponent),
        deck(Side::PlayerTwo),
        deck(Side::OpponentTwo),
        MatchProgressionLoadout::default(),
        MatchProgressionLoadout::default(),
        MatchProgressionLoadout::default(),
        MatchProgressionLoadout::default(),
    )
}

fn pass_until_stack_is_empty(game: &mut MatchState) {
    while !game.action_stack.is_empty() {
        let side = game.priority_side.expect("a pending stack has priority");
        assert!(
            !game.player_ref(side).knocked_out,
            "{side:?} is knocked out and cannot pass"
        );
        game.apply_action_recording_for_side(side, MatchActionRequest::PassPriority, 0)
            .expect("the side with priority can pass");
    }
}

#[test]
fn two_v_two_turn_moves_on_when_the_active_hero_is_knocked_out() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    game.player.hero.hp = 1;
    let next_to_player = game.player.hero.position.neighbors()[2];
    game.board.units.push(board_unit(
        "guard",
        Side::Opponent,
        next_to_player,
        3,
        1,
        20,
    ));
    enter_attack_phase(&mut game);
    let attacker_id = game.player.hero.id.clone();

    game.apply_action_recording_for_side(
        Side::Player,
        MatchActionRequest::Attack {
            attacker_id,
            target_id: "guard".to_string(),
        },
        0,
    )
    .expect("hero can attack the adjacent unit");
    pass_until_stack_is_empty(&mut game);

    assert!(game.player.knocked_out);
    assert_eq!(game.winner, None);
    assert_eq!(game.active_side, Side::Opponent);
    assert_eq!(game.phase, Phase::Movement);
    game.apply_action_recording_for_side(Side::Opponent, MatchActionRequest::StartAttackPhase, 1)
        .expect("the next participant can play");
}

#[test]
fn two_v_two_priority_moves_on_when_its_holder_is_knocked_out() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    game.opponent.hero.hp = 0;
    let player_hero_id = game.player.hero.id.clone();
    let from = game.player.hero.position;
    game.push_stack_item(
        Side::Player,
        0,
        StackAction::MovePiece {
            piece_id: player_hero_id,
            from,
            to: from.neighbors()[2],
        },
    );
    game.priority_side = Some(Side::Opponent);

    game.check_winner(&mut Vec::new(), None);

    assert!(game.opponent.knocked_out);
    assert_eq!(game.priority_side, Some(Side::OpponentTwo));
    pass_until_stack_is_empty(&mut game);
    assert_eq!(game.active_side, Side::Player);
}

#[test]
fn two_v_two_second_seat_barbarian_gains_mana_from_a_kill() {
    let mut game = two_v_two([
        HeroType::Runekeeper,
        HeroType::Runekeeper,
        HeroType::Barbarian,
        HeroType::Runekeeper,
    ]);
    game.active_side = Side::PlayerTwo;
    enter_attack_phase(&mut game);
    let barbarian = game.player_ref(Side::PlayerTwo).hero.clone();
    let target = barbarian
        .position
        .neighbors()
        .into_iter()
        .find(|coord| game.board.is_valid(*coord) && !game.is_occupied(*coord))
        .expect("a free neighboring hex");
    game.board
        .units
        .push(board_unit("prey", Side::Opponent, target, 0, 1, 1));
    let mana = game.player_ref(Side::PlayerTwo).mana;

    game.apply_action_recording_for_side(
        Side::PlayerTwo,
        MatchActionRequest::Attack {
            attacker_id: barbarian.id,
            target_id: "prey".to_string(),
        },
        0,
    )
    .expect("barbarian can attack the adjacent unit");
    pass_until_stack_is_empty(&mut game);

    assert_eq!(game.player_ref(Side::PlayerTwo).mana, mana + 2);
}

#[test]
fn two_v_two_building_aura_strengthens_teammate_units() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    game.board.buildings.push(Building {
        id: "foundry".to_string(),
        template_id: "war-foundry".to_string(),
        name: "War Foundry".to_string(),
        position: hex(1, 0),
        effect: BuildingEffect::AuraStatBonus {
            range: 1,
            targets: BuffTargetPolicy::UnitsOnly,
            attack: 1,
            armor: 0,
            max_ap: 0,
        },
        activated_this_turn: false,
    });
    for (id, side, position) in [
        ("occupant", Side::Player, hex(1, 0)),
        ("teammate", Side::PlayerTwo, hex(2, 0)),
        ("enemy", Side::Opponent, hex(1, 1)),
    ] {
        game.board
            .units
            .push(board_unit(id, side, position, 1, 1, 5));
    }

    settle_auras(&mut game);
    let attack = |id| game.piece_view(id).expect("unit is on the board").attack;
    assert_eq!(attack("occupant"), 2);
    assert_eq!(attack("teammate"), 2, "allied units include the teammate's");
    assert_eq!(attack("enemy"), 1);
}

#[test]
fn shared_turn_start_refreshes_only_the_active_side_mana() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.player.mana = 1;
    game.player.max_mana = 4;
    game.opponent.mana = 2;
    game.opponent.max_mana = 4;
    enter_card_play(&mut game);

    game.apply_action_recording_for_side(Side::Player, MatchActionRequest::EndTurn, 0)
        .expect("player can end their active turn");

    assert_eq!(game.round, 1);
    assert_eq!(game.active_side, Side::Opponent);
    assert_eq!(game.player.mana, 1);
    assert_eq!(game.player.max_mana, 4);
    assert_eq!(game.opponent.mana, 3);
    assert_eq!(game.opponent.max_mana, 3);
}

#[test]
fn shared_matches_reject_inactive_side_actions() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );

    let result =
        game.apply_action_recording_for_side(Side::Opponent, MatchActionRequest::EndTurn, 0);

    assert_eq!(result.err(), Some(MatchError::NotActiveSide));
}

#[test]
fn shared_turns_pass_between_humans_without_running_ai() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    enter_card_play(&mut game);

    game.apply_action_recording_for_side(Side::Player, MatchActionRequest::EndTurn, 0)
        .expect("player can end their active turn");

    assert_eq!(game.active_side, Side::Opponent);
    assert_eq!(game.round, 1);
    assert_eq!(game.opponent.hero.hero_type, HeroType::Pyromancer);

    enter_card_play(&mut game);
    game.apply_action_recording_for_side(Side::Opponent, MatchActionRequest::EndTurn, 1)
        .expect("opponent can end their active turn");

    assert_eq!(game.active_side, Side::Player);
    assert_eq!(game.round, 2);
    assert_eq!(game.player.hand.len(), 8);
}

#[test]
fn shared_turn_start_refreshes_only_active_side_unit_armor() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.board.units.push(damaged_board_unit(
        "player-guard",
        Side::Player,
        hex(0, 2),
        1,
        5,
    ));
    game.board.units.push(damaged_board_unit(
        "opponent-guard",
        Side::Opponent,
        hex(0, -2),
        2,
        6,
    ));
    game.board.units.push(damaged_board_unit(
        "opponent-full-guard",
        Side::Opponent,
        hex(1, -2),
        4,
        4,
    ));
    game.board.units.push(damaged_board_unit(
        "opponent-dead-guard",
        Side::Opponent,
        hex(-1, -2),
        0,
        4,
    ));

    enter_card_play(&mut game);
    let opponent_turn_frames = game
        .apply_action_recording_for_side(Side::Player, MatchActionRequest::EndTurn, 0)
        .expect("player can end their active turn");

    assert_eq!(unit_armor(&game, "player-guard"), Some(1));
    assert_eq!(unit_armor(&game, "opponent-guard"), Some(6));
    assert_eq!(unit_armor(&game, "opponent-full-guard"), Some(4));
    assert_eq!(unit_armor(&game, "opponent-dead-guard"), Some(0));
    assert!(matches!(
        opponent_turn_frames.as_slice(),
        [
            RecordedReplayFrame {
                event: ReplayEvent::TurnEnded {
                    side: Side::Player,
                    ..
                },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::TurnStarted {
                    side: Side::Opponent,
                    ..
                },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::UnitArmorRefreshed {
                    side: Side::Opponent,
                    unit_id,
                    amount: 4,
                },
                ..
            },
            ..
        ] if unit_id == "opponent-guard"
    ));
    assert_eq!(
        opponent_turn_frames
            .iter()
            .filter(|frame| matches!(frame.event, ReplayEvent::UnitArmorRefreshed { .. }))
            .count(),
        1
    );

    enter_card_play(&mut game);
    let player_turn_frames = game
        .apply_action_recording_for_side(Side::Opponent, MatchActionRequest::EndTurn, 1)
        .expect("opponent can end their active turn");

    assert_eq!(unit_armor(&game, "player-guard"), Some(5));
    assert_eq!(
        card_play_event_names(&player_turn_frames),
        vec!["unitArmorRefreshed", "cardDrawn"]
    );
    assert!(matches!(
        player_turn_frames.as_slice(),
        [
            RecordedReplayFrame {
                event: ReplayEvent::TurnEnded {
                    side: Side::Opponent,
                    ..
                },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::RoundStarted { .. },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::TurnStarted {
                    side: Side::Player,
                    ..
                },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::UnitArmorRefreshed {
                    side: Side::Player,
                    unit_id,
                    amount: 4,
                },
                ..
            },
            RecordedReplayFrame {
                event: ReplayEvent::CardDrawn {
                    side: Side::Player,
                    ..
                },
                ..
            },
        ] if unit_id == "player-guard"
    ));
}

#[test]
fn shared_spell_responses_require_higher_priority_and_resolve_lifo() {
    assert_shared_spell_responses(Phase::CardPlay);
}

#[test]
fn shared_movement_spell_responses_block_turn_actions_and_resume_movement() {
    assert_shared_spell_responses(Phase::Movement);
}

fn assert_shared_spell_responses(phase: Phase) {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.player.mana = 8;
    game.opponent.mana = 8;
    game.player.hero.ap_remaining = 3;
    game.opponent.hero.ap_remaining = 3;
    game.opponent.hero.position = hex(0, -2);
    game.board.units.push(Unit {
        id: "guard".to_string(),
        side: Side::Opponent,
        name: "Stoneguard".to_string(),
        template_id: Some("stoneguard".to_string()),
        attack: 1,
        attack_range: 1,
        armor: 4,
        max_armor: 4,
        position: hex(0, 0),
        ap_remaining: 2,
        max_ap: 2,
        has_attacked: false,
        items: Vec::new(),
        stat_markers: Vec::new(),
        statuses: Vec::new(),
    });

    let bolt = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "starfire-bolt")
        .expect("damage spell exists");
    let parry = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "arcane-parry")
        .expect("priority response spell exists");
    let bolt_id = put_card_in_side_hand(&mut game, Side::Player, bolt);
    let parry_id = put_card_in_side_hand(&mut game, Side::Opponent, parry);

    game.phase = phase.clone();
    game.apply_action_recording_for_side(
        Side::Player,
        MatchActionRequest::PlayCard {
            card_id: bolt_id,
            target: ActionTarget::Piece {
                piece_id: "guard".to_string(),
            },
        },
        0,
    )
    .expect("active player can put a spell on the stack");

    assert_eq!(game.action_stack.len(), 1);
    assert_eq!(game.priority_side, Some(Side::Opponent));
    for action in [
        MatchActionRequest::MovePiece {
            piece_id: game.player.hero.id.clone(),
            to: hex(0, 2),
        },
        MatchActionRequest::StartAttackPhase,
        MatchActionRequest::StartCardPlay,
        MatchActionRequest::EndTurn,
    ] {
        assert_eq!(
            game.apply_action_recording_for_side(Side::Player, action, 1)
                .unwrap_err(),
            MatchError::StackPending
        );
    }
    assert_eq!(
        game.board
            .units
            .iter()
            .find(|unit| unit.id == "guard")
            .map(|unit| unit.armor),
        Some(4)
    );

    game.apply_action_recording_for_side(
        Side::Opponent,
        MatchActionRequest::PlayCard {
            card_id: parry_id,
            target: ActionTarget::Piece {
                piece_id: "guard".to_string(),
            },
        },
        1,
    )
    .expect("opponent can answer with higher priority");

    assert_eq!(game.action_stack.len(), 2);
    assert_eq!(game.priority_side, Some(Side::Player));

    game.apply_action_recording_for_side(Side::Player, MatchActionRequest::PassPriority, 2)
        .expect("player can pass to resolve the response");
    assert_eq!(
        game.board
            .units
            .iter()
            .find(|unit| unit.id == "guard")
            .map(|unit| (unit.armor, unit.max_armor)),
        Some((6, 6))
    );
    assert_eq!(game.priority_side, Some(Side::Opponent));

    game.apply_action_recording_for_side(Side::Opponent, MatchActionRequest::PassPriority, 3)
        .expect("opponent can pass to resolve the original spell");
    assert_eq!(game.action_stack.len(), 0);
    assert_eq!(game.priority_side, None);
    assert_eq!(game.phase, phase);
    assert_eq!(
        game.board
            .units
            .iter()
            .find(|unit| unit.id == "guard")
            .map(|unit| unit.armor),
        Some(2)
    );
}

#[test]
fn lower_priority_spells_cannot_answer_pending_actions() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.player.mana = 8;
    game.opponent.mana = 8;
    game.opponent.hero.position = hex(0, -2);
    game.board.units.push(Unit {
        id: "guard".to_string(),
        side: Side::Opponent,
        name: "Stoneguard".to_string(),
        template_id: Some("stoneguard".to_string()),
        attack: 1,
        attack_range: 1,
        armor: 4,
        max_armor: 4,
        position: hex(0, 0),
        ap_remaining: 2,
        max_ap: 2,
        has_attacked: false,
        items: Vec::new(),
        stat_markers: Vec::new(),
        statuses: Vec::new(),
    });

    let bolt = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "starfire-bolt")
        .expect("higher priority damage spell exists");
    let chant = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "war-chant")
        .expect("lower priority spell exists");
    let bolt_id = put_card_in_side_hand(&mut game, Side::Player, bolt);
    let chant_id = put_card_in_side_hand(&mut game, Side::Opponent, chant);

    enter_card_play(&mut game);
    game.apply_action_recording_for_side(
        Side::Player,
        MatchActionRequest::PlayCard {
            card_id: bolt_id,
            target: ActionTarget::Piece {
                piece_id: "guard".to_string(),
            },
        },
        0,
    )
    .expect("active player can put a spell on the stack");

    let result = game.apply_action_recording_for_side(
        Side::Opponent,
        MatchActionRequest::PlayCard {
            card_id: chant_id,
            target: ActionTarget::Piece {
                piece_id: "guard".to_string(),
            },
        },
        1,
    );

    assert_eq!(result.err(), Some(MatchError::PriorityTooLow));
}

#[test]
fn two_v_two_unit_card_of_a_knocked_out_participant_does_not_resolve() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    let card = |template_id: &str| {
        starter_card_templates()
            .into_iter()
            .find(|card| card.template_id == template_id)
            .expect("the card is in the catalog")
    };
    let squire = card("ember-squire");
    let squire_cost = squire.cost;
    let squire_id = put_card_in_side_hand(&mut game, Side::Player, squire);
    let jolt_id = put_card_in_side_hand(&mut game, Side::Opponent, card("spark-jolt"));
    game.player.mana = 5;
    game.opponent.mana = 5;
    game.player.hero.hp = 1;
    let player_hero = game.player.hero.clone();
    game.opponent.hero.position = HexCoord {
        q: player_hero.position.q,
        r: player_hero.position.r - 2,
    };
    let coord = player_hero
        .position
        .neighbors()
        .into_iter()
        .find(|coord| game.board.is_valid(*coord) && !game.is_occupied(*coord))
        .expect("a free neighboring hex");

    game.apply_action_recording_for_side(
        Side::Player,
        MatchActionRequest::PlayCard {
            card_id: squire_id.clone(),
            target: ActionTarget::Hex { coord },
        },
        0,
    )
    .expect("the active participant can play a unit");
    game.apply_action_recording_for_side(
        Side::Opponent,
        MatchActionRequest::PlayCard {
            card_id: jolt_id,
            target: ActionTarget::Piece {
                piece_id: player_hero.id,
            },
        },
        1,
    )
    .expect("the opponent can respond with a damage spell");
    pass_until_stack_is_empty(&mut game);

    assert!(game.player.knocked_out);
    assert_eq!(game.winner, None);
    assert!(
        game.board
            .units
            .iter()
            .all(|unit| unit.side != Side::Player),
        "a knocked-out participant controls no pieces"
    );
    assert!(!game.is_occupied(coord));
    assert_eq!(game.player.mana, 5 - squire_cost, "the Mana stays spent");
    assert!(
        game.player.discard.iter().any(|card| card.id == squire_id),
        "the card stays in the discard pile"
    );
}

#[test]
fn two_v_two_spell_of_a_knocked_out_participant_does_not_resolve() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    let jolt = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "spark-jolt")
        .expect("the card is in the catalog");
    game.opponent.hero.position = HexCoord {
        q: game.player.hero.position.q,
        r: game.player.hero.position.r - 2,
    };
    let target_hp = game.opponent.hero.hp;
    game.push_stack_item(
        Side::Player,
        3,
        StackAction::CastSpell {
            card: CardSummary::from(&jolt),
            target_id: game.opponent.hero.id.clone(),
        },
    );
    game.player.hero.hp = 0;

    game.check_winner(&mut Vec::new(), None);
    pass_until_stack_is_empty(&mut game);

    assert!(game.player.knocked_out);
    assert_eq!(game.opponent.hero.hp, target_hp);
}

#[test]
fn matches_of_the_earlier_ruleset_still_resolve_the_spell_of_a_knocked_out_participant() {
    let mut game = two_v_two([HeroType::Runekeeper; 4]);
    game.ruleset = crate::rules::MOVEMENT_CARD_RULESET;
    let jolt = starter_card_templates()
        .into_iter()
        .find(|card| card.template_id == "spark-jolt")
        .expect("the card is in the catalog");
    game.opponent.hero.position = HexCoord {
        q: game.player.hero.position.q,
        r: game.player.hero.position.r - 2,
    };
    let target_hp = game.opponent.hero.hp;
    game.push_stack_item(
        Side::Player,
        3,
        StackAction::CastSpell {
            card: CardSummary::from(&jolt),
            target_id: game.opponent.hero.id.clone(),
        },
    );
    game.player.hero.hp = 0;

    game.check_winner(&mut Vec::new(), None);
    pass_until_stack_is_empty(&mut game);

    assert_eq!(game.opponent.hero.hp, target_hp - 1);
}
