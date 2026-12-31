use super::*;

#[test]
fn public_replay_redacts_cards_the_opponent_draws_with_an_item() {
    let mut game = MatchState::new_with_seed(7);
    let hero_id = game.opponent.hero.id.clone();
    game.opponent.hero.items.push(CarriedItem {
        id: "scrying-item".to_string(),
        template_id: "scrying-item".to_string(),
        name: "Scrying Item".to_string(),
        passive: ItemPassiveEffect::StatBonus {
            attack: 0,
            armor: 0,
            max_ap: 0,
        },
        active: Some(ItemActiveEffect::Draw {
            amount: 1,
            priority: 0,
        }),
        active_used_this_turn: false,
    });
    game.active_side = Side::Opponent;
    game.apply_action_recording_for_side(
        Side::Opponent,
        MatchActionRequest::ActivateItem {
            carrier_id: hero_id,
            item_id: "scrying-item".to_string(),
            target: None,
        },
        0,
    )
    .expect("opponent should activate the item");
    let frames = game
        .apply_action_recording(MatchActionRequest::PassPriority, 1)
        .expect("player should pass priority");

    let draw = frames
        .iter()
        .find(|frame| matches!(frame.event, ReplayEvent::CardDrawn { .. }))
        .expect("the item should draw a card");
    assert!(matches!(
        draw.event.for_visibility(ReplayVisibility::Public),
        ReplayEvent::CardDrawn {
            side: Side::Opponent,
            card: None,
            hidden: true,
        }
    ));
    assert!(matches!(
        draw.event.for_visibility(ReplayVisibility::Revealed),
        ReplayEvent::CardDrawn { card: Some(_), .. }
    ));
}

#[test]
fn shared_view_shows_the_aura_attack_that_combat_uses() {
    let mut game = MatchState::new_with_seed_hero_types_and_mode(
        7,
        HeroType::Runekeeper,
        HeroType::Pyromancer,
        MatchMode::Shared,
    );
    game.board
        .units
        .push(board_unit("squire", Side::Player, hex(1, 0), 1, 1, 3));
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

    settle_auras(&mut game);
    let combat_attack = game.piece_view("squire").expect("unit exists").attack;
    assert_eq!(combat_attack, 2);
    for side in [Side::Player, Side::Opponent] {
        assert_eq!(
            game.public_value_for_side(side)["board"]["units"][0]["attack"],
            combat_attack
        );
    }
}

#[test]
fn public_replay_redacts_hidden_opponent_draws() {
    let mut game = MatchState::new_with_seed(7);
    enter_card_play(&mut game);
    game.apply_action_recording(MatchActionRequest::EndTurn, 40)
        .expect("ending turn should start the opponent turn");
    advance_solo_ai_until_player_turn(&mut game);
    let initial_hand = game.opponent.hand.len();
    let initial_deck = game.opponent.deck_count;

    enter_card_play(&mut game);
    let frames = game
        .apply_action_recording(MatchActionRequest::EndTurn, 41)
        .expect("ending turn should start the opponent turn again");

    let draw_frame = frames
        .iter()
        .find(|frame| matches!(frame.event, ReplayEvent::CardDrawn { .. }))
        .expect("opponent turn start should draw a card");
    assert!(matches!(
        &draw_frame.event,
        ReplayEvent::CardDrawn {
            side: Side::Opponent,
            card: Some(_),
            hidden: true,
        }
    ));
    assert!(matches!(
        draw_frame.event.for_visibility(ReplayVisibility::Public),
        ReplayEvent::CardDrawn {
            side: Side::Opponent,
            card: None,
            hidden: true,
        }
    ));

    let replay_state = MatchState::from_snapshot_json(&draw_frame.snapshot_json)
        .expect("replay snapshot should deserialize");
    let public_value = replay_state.replay_value(ReplayVisibility::Public);
    assert!(public_value["opponent"].get("hand").is_none());
    assert_eq!(public_value["opponent"]["handCount"], initial_hand + 1);
    assert_eq!(public_value["opponent"]["deckCount"], initial_deck - 1);

    let revealed_value = replay_state.replay_value(ReplayVisibility::Revealed);
    assert!(revealed_value["opponent"].get("hand").is_some());
}
