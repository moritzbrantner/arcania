use super::*;
use Intent::*;
const O: Hex = Hex(0, 0);
fn card(id: &str) -> usize {
    catalog(VERSION)
        .cards
        .iter()
        .position(|c| c.id == id)
        .unwrap()
}
fn setup(n: usize) -> Setup {
    Setup {
        version: VERSION,
        seed: 42,
        solo: false,
        seats: (0..n)
            .map(|i| Loadout {
                hero: i,
                deck: i,
                counts: None,
                rune: None,
            })
            .collect(),
    }
}
fn cmd(intent: Intent, to: Hex) -> GameCommand {
    GameCommand { intent, to }
}
fn go(g: &mut Game, intent: Intent, to: Hex) {
    *g = g.decide(cmd(intent, to)).unwrap()
}
fn game() -> Game {
    let mut g = Game::new(&setup(2)).unwrap();
    go(&mut g, Keep(0), O);
    go(&mut g, Keep(0), O);
    g
}
fn resolve(g: &mut Game) {
    while !g.stack.is_empty() {
        go(g, Pass, O)
    }
}
fn play(g: &mut Game, id: &str, to: Hex) {
    let a = g.actor;
    g.players[a].hand.push(card(id));
    let i = g.players[a].hand.len() - 1;
    go(g, Play(i), to);
    resolve(g)
}
#[test]
fn system_recipes_and_openings() {
    assert_eq!(catalog(VERSION).cards.len(), 200);
    assert_eq!(catalog(VERSION).decks.len(), 12);
    for (_, deck) in &catalog(VERSION).decks {
        assert!(deck.len() >= 60);
        for (rarity, max, total) in [
            ("basic", 5, usize::MAX),
            ("advanced", 4, 24),
            ("rare", 3, 12),
        ] {
            let mut n = 0;
            for (i, c) in catalog(VERSION)
                .cards
                .iter()
                .enumerate()
                .filter(|(_, c)| c.rarity == rarity)
            {
                let count = deck.iter().filter(|&&id| id == i).count();
                assert!(count <= max, "{}", c.name);
                n += count
            }
            assert!(n <= total);
        }
    }
    let mut g = Game::new(&setup(2)).unwrap();
    assert_eq!(g.hexes().len(), 61);
    assert!(g.decide(cmd(Keep(15), O)).is_err());
    let initial = g.players[0].hand.clone();
    let pile = g.players[0].pile.clone();
    go(&mut g, Keep(7), O);
    assert_eq!(&g.players[0].hand[..4], &initial[3..]);
    assert_eq!(g.players[0].hand[4], pile[52]);
    assert_eq!(g.players[0].pile.len(), 53);
    go(&mut g, Keep(0), O);
    assert!(g.decide(cmd(Keep(0), O)).is_err());
}
#[test]
fn movement_cards_share_no_ap_and_lock_until_passes() {
    let mut g = game();
    g.players[0].hand = vec![card("ember-squire")];
    g.pieces[0].ap = 0;
    go(&mut g, Play(0), Hex(0, 2));
    assert_eq!(g.players[0].mana, 2);
    assert!(g.decide(cmd(Advance, O)).is_err());
    resolve(&mut g);
    assert_eq!(g.pieces[2].ap, 1);
    go(&mut g, Move(2), Hex(0, 1));
    assert_eq!(g.pieces[2].ap, 0);
    go(&mut g, Advance, O);
    assert_eq!(g.phase, Phase::Cards);
    assert!(g.decide(cmd(Move(2), O)).is_err())
}
#[test]
fn faster_response_removes_attacker_before_counter() {
    let mut g = game();
    g.pieces[1].pos = Hex(0, 1);
    play(&mut g, "swift-familiar", Hex(0, 2));
    go(&mut g, Advance, O);
    assert_eq!(g.phase, Phase::Attack);
    g.players[1].hand = vec![card("spark-jolt")];
    g.players[0].hand = vec![card("spark-jolt")];
    assert!(g.decide(cmd(Play(0), Hex(0, 1))).is_err());
    go(&mut g, Attack(2), Hex(0, 1));
    go(&mut g, Play(0), Hex(0, 2));
    assert!(g.decide(cmd(Play(0), Hex(0, 1))).is_err());
    resolve(&mut g);
    assert_eq!(g.phase, Phase::Cards);
    assert_eq!(g.pieces[1].hp, 18);
    assert_eq!(g.players[0].discard, vec![card("swift-familiar")])
}
#[test]
fn occupied_mana_armor_draw_discard_and_cycle() {
    let mut g = game();
    g.pieces[0].pos = O;
    g.pieces[0].hp = 11;
    play(&mut g, "stoneguard", Hex(1, 0));
    g.pieces[2].hp = 1;
    go(&mut g, Advance, O);
    go(&mut g, End, O);
    assert_eq!(g.players[1].hand.len(), 7);
    go(&mut g, Advance, O);
    go(&mut g, End, O);
    assert_eq!(
        (g.players[0].mana, g.pieces[2].hp, g.pieces[0].hp),
        (4, 4, 11)
    );
    g.players[0].hand.resize(11, 0);
    go(&mut g, Advance, O);
    assert!(g.decide(cmd(End, O)).is_err());
    go(&mut g, Discard(0), O);
    go(&mut g, End, O);
    let p = &mut g.players[0];
    p.pile.clear();
    p.draw(2, &mut g.seed);
    assert_eq!(p.hand.len(), 11);
    assert!(p.discard.is_empty())
}
#[test]
fn ranged_identity_and_mutual_knockout() {
    for ranged in [true, false] {
        let mut g = game();
        g.pieces[1].pos = O;
        g.active = 1;
        g.start();
        play(&mut g, "swift-familiar", Hex(0, 1));
        g.active = 0;
        g.start();
        g.pieces[0].ranged = ranged;
        g.pieces[0].pos = Hex(0, 2);
        go(&mut g, Advance, O);
        go(&mut g, Attack(0), Hex(0, 1));
        resolve(&mut g);
        assert_eq!(g.pieces[0].pos, Hex(0, if ranged { 2 } else { 1 }));
        assert_eq!(g.pieces[0].hp, 19);
    }
    let mut g = game();
    g.pieces[1].pos = Hex(0, 2);
    g.pieces[0].hp = 1;
    g.pieces[1].hp = 1;
    go(&mut g, Advance, O);
    go(&mut g, Attack(0), Hex(0, 2));
    resolve(&mut g);
    assert_eq!(g.winner, Some(0));
    assert!(g.options().is_empty())
}
#[test]
fn item_marker_uses_carrier_ap_and_shield_before_hp() {
    let mut g = game();
    let h = g.pieces[0].pos;
    play(&mut g, "stone-totem", h);
    go(&mut g, Use(0, 0), h);
    resolve(&mut g);
    assert_eq!(
        (
            g.pieces[0].markers.len(),
            g.pieces[0].shield,
            g.pieces[0].ap
        ),
        (1, 1, 2)
    );
    g.pieces[1].pos = Hex(0, 1);
    g.active = 1;
    g.start();
    play(&mut g, "spark-jolt", h);
    assert_eq!((g.pieces[0].hp, g.pieces[0].shield), (20, 0));
}
#[test]
fn sight_ties_are_symmetric() {
    assert!(O.clear(Hex(1, 1), &[Hex(1, 0)]));
    assert!(!Hex(1, 1).clear(O, &[Hex(1, 0), Hex(0, 1)]));
    assert!(!O.clear(Hex(2, 0), &[Hex(1, 0)]))
}
#[test]
fn four_independent_turns_and_friendly_targets() {
    let mut g = Game::new(&setup(4)).unwrap();
    assert_eq!(g.hexes().len(), 91);
    for _ in 0..4 {
        go(&mut g, Keep(0), O)
    }
    g.pieces[2].pos = Hex(-1, 4);
    g.pieces[2].hp = 8;
    assert!(g.decide(cmd(Move(2), Hex(-1, 3))).is_err());
    play(&mut g, "quick-salve", Hex(-1, 4));
    assert_eq!(g.pieces[2].hp, 10);
    for i in 0..4 {
        assert_eq!(g.active, i);
        go(&mut g, Advance, O);
        go(&mut g, End, O)
    }
}
#[test]
fn match_replays_to_identical_choices_and_victory() {
    let mut s = Session::restore(&json_setup()).unwrap();
    for _ in 0..600 {
        if s.game.winner.is_some() {
            break;
        }
        let index = s.bot_choice().unwrap();
        s.submit(index).unwrap()
    }
    assert!(s.game.winner.is_some());
    assert_eq!(Session::restore(&s.save()).unwrap().view(), s.view());
}
#[test]
fn rejected_commands_change_nothing() {
    let facts = |g: &Game| {
        let players: Vec<_> = g
            .players
            .iter()
            .map(|p| serde_json::json!([p.hand, p.pile, p.discard, p.mana, p.turns, p.stats]))
            .collect();
        let stack: Vec<_> = g.stack.iter().map(|p| (&p.name, p.target)).collect();
        serde_json::json!([
            players,
            g.pieces,
            g.buildings,
            g.sites,
            g.drops,
            stack,
            g.seed,
            g.active,
            g.actor,
            g.phase,
            g.passes,
            g.winner,
            g.recap
        ])
    };
    let mut s = Session::restore(&json_setup()).unwrap();
    let mut rejected = 0;
    while s.game.winner.is_none() {
        let g = &s.game;
        let before = facts(g);
        let mut intents = vec![Keep(0), Keep(u16::MAX), Advance, End, Pass];
        intents.extend((0..=g.players[g.actor].hand.len()).flat_map(|i| [Play(i), Discard(i)]));
        for i in 0..=g.pieces.len() {
            intents.extend([Move(i), Attack(i), Building(i), Use(i, 0), Use(i, 1)]);
        }
        let mut trial = g.clone();
        for intent in intents {
            for to in g.hexes().into_iter().chain([Hex(99, 0)]) {
                if trial.execute(cmd(intent, to)).is_ok() {
                    trial = g.clone();
                } else {
                    rejected += 1;
                }
            }
            assert_eq!(facts(&trial), before, "{intent:?}");
        }
        let index = s.bot_choice().unwrap();
        s.submit(index).unwrap()
    }
    assert!(rejected > 0);
}
fn json_setup() -> String {
    serde_json::json!({"setup":setup(2),"commands":[]}).to_string()
}
#[test]
fn custom_deck_limits_are_checked_before_dealing() {
    for (_, deck) in &catalog(VERSION).decks {
        let mut counts = vec![0; catalog(VERSION).cards.len()];
        for &id in deck {
            counts[id] += 1
        }
        assert_eq!(catalog(VERSION).recipe(&counts).unwrap().len(), deck.len());
        counts[0] = 6;
        assert!(catalog(VERSION).recipe(&counts).is_err())
    }
    assert!(
        catalog(VERSION)
            .recipe(&vec![0; catalog(VERSION).cards.len()])
            .is_err()
    );
}
#[test]
fn building_aura_is_tied_to_occupation_and_line_activation_costs_ap() {
    let mut g = game();
    g.players[0].mana = 10;
    play(&mut g, "stone-bastion", Hex(0, 2));
    play(&mut g, "ember-squire", Hex(-1, 3));
    assert_eq!(g.pieces[2].hp, 2);
    go(&mut g, Move(0), Hex(0, 2));
    assert_eq!(g.pieces[2].hp, 3);
    go(&mut g, Move(0), Hex(0, 1));
    assert_eq!(g.pieces[2].hp, 2);
    let mut g = game();
    g.pieces[1].pos = Hex(0, 1);
    play(&mut g, "watchtower", Hex(0, 2));
    go(&mut g, Move(0), Hex(0, 2));
    go(&mut g, Building(0), Hex(0, 2));
    resolve(&mut g);
    assert_eq!((g.pieces[1].hp, g.pieces[0].ap), (16, 1));
    assert!(g.decide(cmd(Building(0), Hex(0, 2))).is_err())
}
#[test]
fn all_published_cards_have_a_playable_target_and_resolve() {
    for (i, c) in catalog(VERSION).cards.iter().enumerate() {
        let mut g = game();
        g.pieces[1].pos = Hex(0, 1);
        g.players[0].mana = 20;
        play(&mut g, "stoneguard", Hex(-1, 3));
        if matches!(
            c.kind,
            Kind::Unit {
                muster: Some(_),
                ..
            }
        ) {
            g.pieces[0].pos = O;
        } else {
            g.summon(1, card("ember-squire"), Hex(1, 2));
        }
        g.players[0].hand = vec![i];
        let cmd = g
            .options()
            .into_iter()
            .find(|c| c.intent == Play(0))
            .unwrap_or_else(|| panic!("no target for {}", c.name));
        g = g.decide(cmd).unwrap();
        resolve(&mut g);
        assert!(g.recap.ends_with("resolved"), "{}", c.name);
    }
}
#[test]
fn rooted_blocks_voluntary_movement_only_and_expires_on_affected_phases() {
    let mut g = game();
    g.pieces[1].pos = Hex(0, 2);
    for phases in [2, 1] {
        let e = Effect::Rooted {
            targets: Targets::HeroesOnly,
            phases,
        };
        g.validate_effect(1, g.pieces[0].pos, e, 2).unwrap();
        g.cast(1, 0, e, 2);
    }
    assert_eq!(g.pieces[0].rooted, 2);
    assert!(g.decide(cmd(Move(0), Hex(-1, 3))).is_err());
    go(&mut g, Advance, O);
    assert_eq!(g.pieces[0].rooted, 1);
    go(&mut g, Attack(0), Hex(0, 2));
    resolve(&mut g);
    go(&mut g, End, O);
    go(&mut g, Advance, O);
    go(&mut g, Advance, O);
    go(&mut g, End, O);
    assert_eq!(g.pieces[0].rooted, 1);
    go(&mut g, Advance, O);
    assert_eq!(g.pieces[0].rooted, 0)
}
#[test]
fn malformed_journal_cannot_move_outside_the_arena() {
    let mut s: serde_json::Value = serde_json::from_str(&json_setup()).unwrap();
    s["commands"] = serde_json::json!([
        cmd(Keep(0), O),
        cmd(Keep(0), O),
        cmd(Move(0), Hex(i32::MIN, i32::MAX))
    ]);
    assert!(Session::restore(&s.to_string()).is_err())
}
#[test]
fn teammate_knockout_skips_turns_without_ending_the_match() {
    let mut g = Game::new(&setup(4)).unwrap();
    for _ in 0..4 {
        go(&mut g, Keep(0), O)
    }
    g.pieces[1].pos = Hex(0, 3);
    g.pieces[1].hp = 1;
    go(&mut g, Advance, O);
    go(&mut g, Attack(0), Hex(0, 3));
    resolve(&mut g);
    assert_eq!(g.winner, None);
    go(&mut g, End, O);
    assert_eq!(g.active, 2);
    g.pieces[3].hp = 1;
    g.pieces[3].pos = Hex(-4, 3);
    play(&mut g, "spark-jolt", Hex(-4, 3));
    assert_eq!(g.winner, Some(0));
}
#[test]
fn ranged_counter_checks_the_defenders_range_and_explicit_blockers() {
    let mut g = game();
    g.pieces[0].ranged = true;
    g.pieces[1].pos = Hex(0, 1);
    g.blocked.push(Hex(0, 2));
    let mut blocked = g.clone();
    go(&mut blocked, Advance, O);
    assert_eq!(blocked.phase, Phase::Cards);
    g.blocked.clear();
    go(&mut g, Advance, O);
    go(&mut g, Attack(0), Hex(0, 1));
    resolve(&mut g);
    assert_eq!((g.pieces[0].hp, g.pieces[1].hp), (20, 17));
    assert_eq!(g.phase, Phase::Cards)
}
#[test]
fn item_response_spends_saved_ap_and_reopens_priority() {
    let mut g = game();
    let pos = g.pieces[0].pos;
    g.pieces[0].hp = 17;
    play(&mut g, "salve-kit", pos);
    g.pieces[1].pos = Hex(0, 2);
    g.active = 1;
    g.start();
    go(&mut g, Advance, O);
    go(&mut g, Attack(1), pos);
    go(&mut g, Use(0, 0), pos);
    assert_eq!(g.pieces[0].ap, 2);
    go(&mut g, Pass, O);
    go(&mut g, Pass, O);
    assert_eq!(g.pieces[0].hp, 19);
    assert_eq!(g.actor, 0);
    resolve(&mut g);
    assert_eq!(g.pieces[0].hp, 17)
}

#[test]
fn foundry_supplies_adjacent_summons_only_while_occupied_by_the_actor() {
    let mut g = game();
    g.players[0].mana = 20;
    play(&mut g, "war-foundry", Hex(0, 2));
    g.players[0].hand = vec![card("ember-squire"), card("mana-well")];
    let remote = cmd(Play(0), Hex(0, 1));
    assert!(g.decide(remote).is_err());
    g.pieces[1].pos = Hex(0, 2);
    assert!(g.decide(remote).is_err());
    g.pieces[1].pos = Hex(0, -3);
    play(&mut g, "rune-bruiser", Hex(0, 2));
    assert!(g.decide(cmd(Play(1), remote.to)).is_err());
    assert!(g.decide(cmd(Play(0), O)).is_err());
    let mut old = g.clone();
    old.version = 1;
    assert!(old.decide(remote).is_err());
    assert!(g.options().contains(&remote));
    let mut deployed = g.decide(remote).unwrap();
    resolve(&mut deployed);
    assert_eq!(deployed.pieces[3].attack, 2);
    go(&mut g, Move(2), Hex(-1, 2));
    assert!(g.decide(remote).is_err());
}

#[test]
fn four_mana_rare_cards_keep_their_original_costs_in_v1() {
    for (id, original) in [("iron-colossus", 6), ("rift-gauntlet", 5)] {
        let mut g = game();
        play(&mut g, "ember-squire", Hex(0, 2));
        g.players[0].mana = 4;
        g.players[0].hand = vec![card(id)];
        let target = if id == "iron-colossus" {
            Hex(-1, 3)
        } else {
            Hex(0, 2)
        };
        let c = cmd(Play(0), target);
        assert_eq!(g.decide(c).unwrap().players[0].mana, 0);
        g.version = 1;
        assert_eq!(g.decide(c).err(), Some("Not enough Mana"));
        g.players[0].mana = original;
        assert_eq!(g.decide(c).unwrap().players[0].mana, 0);
        assert_eq!(
            Session::catalog_for(1)["cards"]
                [catalog(1).cards.iter().position(|c| c.id == id).unwrap()]["cost"],
            original
        );
        assert_eq!(Session::catalog()["cards"][card(id)]["cost"], 4);
    }
}

#[test]
fn spectators_and_native_policy_replay_the_same_duel() {
    let data = serde_json::json!({"setup":setup(2),"watch":true,"commands":[]});
    let mut observed = Session::restore(&data.to_string()).unwrap();
    let mut native = Session::restore(&json_setup()).unwrap();
    for _ in 0..600 {
        let projection = observed.view();
        assert_eq!(projection["choices"], serde_json::json!([]));
        assert_eq!(projection["auto"], serde_json::json!(native.bot_choice()));
        // The board draws an effect from the piece that acts.
        for (shown, pending) in projection["stack"]
            .as_array()
            .unwrap()
            .iter()
            .zip(&observed.game.stack)
        {
            assert_eq!(shown["source"], serde_json::json!(pending.source));
            assert_eq!(
                observed.game.pieces[pending.source].owner,
                shown["owner"].as_u64().unwrap() as usize
            );
        }
        if native.winner().is_some() {
            break;
        }
        let choice = native.bot_choice().unwrap();
        native.submit(choice).unwrap();
        observed.submit(choice).unwrap();
    }
    assert!(native.winner().is_some());
    assert_eq!(native.winner(), observed.winner());
    assert_eq!(
        Session::restore(&observed.save()).unwrap().view(),
        observed.view()
    );
}

#[test]
fn expanded_boards_have_mirrored_wells_and_an_open_back_rank() {
    for (seats, radius, count) in [(2, 4, 3), (4, 5, 5)] {
        let g = Game::new(&setup(seats)).unwrap();
        assert_eq!(g.radius, radius);
        assert_eq!(g.buildings.len(), count);
        for b in &g.buildings {
            assert_eq!(catalog(VERSION).cards[b.card].id, "mana-well");
            assert!(g.hexes().contains(&b.pos));
            assert!(g.at(b.pos).is_none());
            assert!(g.building(Hex(-b.pos.0, -b.pos.1)).is_some());
        }
        let mut distances = vec![];
        for p in &g.pieces {
            assert_eq!(p.pos.distance(O), radius - 1);
            let mut d: Vec<_> = g.buildings.iter().map(|b| p.pos.distance(b.pos)).collect();
            d.sort();
            distances.push(d);
        }
        assert!(distances.windows(2).all(|pair| pair[0] == pair[1]));
        for version in [1, 2] {
            let old = Game::new(&Setup {
                version,
                ..setup(seats)
            })
            .unwrap();
            assert_eq!(old.radius, radius - 1);
            assert_eq!(old.buildings.len(), 1);
            assert_eq!(old.buildings[0].pos, O);
        }
    }
}

#[test]
fn flank_and_center_income_stack_only_while_occupied() {
    let mut g = game();
    go(&mut g, Move(0), Hex(1, 2));
    go(&mut g, Move(0), Hex(2, 1));
    go(&mut g, Move(0), Hex(2, 0));
    assert_eq!(g.players[0].mana, MANA);
    assert_eq!(g.well_bonus(0), 1);
    play(&mut g, "ember-squire", Hex(1, 0));
    go(&mut g, Move(2), O);
    assert_eq!(g.well_bonus(0), 2);
    assert_eq!(g.well_bonus(1), 0);
    for _ in 0..2 {
        go(&mut g, Advance, O);
        go(&mut g, End, O);
    }
    assert_eq!(g.players[0].mana, MANA + 2);
    go(&mut g, Move(0), Hex(2, 1));
    assert_eq!(g.well_bonus(0), 1);
    assert_eq!(g.players[0].mana, MANA + 2);
}

#[test]
fn barbarian_only_earns_mana_on_initiated_unit_kills_in_v3() {
    for version in [2, 3] {
        let mut data = setup(2);
        data.version = version;
        data.seats[0].hero = 5;
        let mut g = Game::new(&data).unwrap();
        go(&mut g, Keep(0), O);
        go(&mut g, Keep(0), O);
        g.pieces[1].pos = Hex(0, 1);
        g.active = 1;
        g.start();
        play(&mut g, "swift-familiar", Hex(0, 2));
        let mut attacker = g.clone();
        go(&mut g, Advance, O);
        go(&mut g, Attack(2), Hex(0, 3));
        resolve(&mut g);
        assert!(!g.alive(2));
        assert_eq!(g.players[0].mana, MANA + i32::from(version == 2));
        attacker.active = 0;
        attacker.start();
        go(&mut attacker, Advance, O);
        go(&mut attacker, Attack(0), Hex(0, 2));
        resolve(&mut attacker);
        assert_eq!(attacker.players[0].mana, MANA + 1);
        assert_eq!(attacker.pieces[0].pos, Hex(0, 2));
    }
}

#[test]
fn hero_stats_match_the_saved_rules_version() {
    for (version, chrono, barbarian) in [
        (1, (16, 1, 4), (22, 3, 2)),
        (2, (16, 1, 4), (22, 3, 2)),
        (3, (17, 2, 4), (18, 2, 2)),
    ] {
        let mut data = setup(2);
        data.version = version;
        data.seats[0].hero = 2;
        data.seats[1].hero = 5;
        let g = Game::new(&data).unwrap();
        for (p, stats) in g.pieces.iter().zip([chrono, barbarian]) {
            assert_eq!((p.hp, p.attack, p.budget), stats);
        }
    }
}

#[test]
fn current_catalog_has_unique_mechanics_and_retains_legal_deck_sizes() {
    let current = Session::catalog();
    let mut effects = std::collections::HashSet::new();
    let mut ids = std::collections::HashSet::new();
    let mut names = std::collections::HashSet::new();
    for c in current["cards"].as_array().unwrap() {
        assert!(ids.insert(&c["id"]));
        assert!(names.insert(&c["name"]));
        let key = (&c["cost"], &c["kind"], &c["summonOrigin"]);
        assert!(effects.insert(key), "duplicate mechanics for {}", c["id"]);
    }
    for deck in current["decks"].as_array().unwrap() {
        let counts: Vec<usize> = serde_json::from_value(deck["counts"].clone()).unwrap();
        assert_eq!(counts.iter().sum::<usize>(), 60);
        Session::validate(&counts).unwrap();
    }
}

#[test]
fn historical_custom_and_published_decks_keep_their_card_indices() {
    for version in 1..=3 {
        let old = Session::catalog_for(version);
        assert_eq!(old["cards"].as_array().unwrap().len(), 79);
        assert_eq!(old["cards"][20]["id"], "pathfinder");
        let mut data = setup(2);
        data.version = version;
        data.seats[0].deck = 6;
        let counts: Vec<usize> = serde_json::from_value(old["decks"][6]["counts"].clone()).unwrap();
        assert!(Session::validate(&counts).is_err());
        data.seats[1].counts = Some(counts);
        let saved = serde_json::json!({"setup":data,"commands":[cmd(Keep(0),O),cmd(Keep(0),O)]});
        let restored = Session::restore(&saved.to_string()).unwrap();
        for player in &restored.game.players {
            assert_eq!(
                player
                    .hand
                    .iter()
                    .chain(&player.pile)
                    .filter(|&&c| c == 20)
                    .count(),
                4
            );
        }
        assert_eq!(
            Session::restore(&restored.save()).unwrap().view(),
            restored.view()
        );
    }
}

#[test]
fn muster_requires_space_and_mana_then_counts_only_the_owners_turns() {
    let mut g = game();
    let site = Hex(0, 2);
    let id = card("skybreaker");
    g.players[0].hand = vec![id, id];
    let order = cmd(Play(0), site);
    g.players[0].mana = 5;
    assert_eq!(g.decide(order).err(), Some("Not enough Mana"));
    g.players[0].mana = 12;
    g.pieces[1].pos = Hex(1, 2);
    assert!(g.decide(order).is_err());
    g.pieces[1].pos = Hex(0, -3);
    g = g.decide(order).unwrap();
    assert_eq!(g.players[0].mana, 6);
    assert!(g.sites.is_empty());
    resolve(&mut g);
    assert!(g.decide(order).is_err());
    assert_eq!(g.sites[0].turns, 2);
    assert!(g.at(site).is_none());
    for remaining in [2, 1, 1, 0] {
        go(&mut g, Advance, O);
        go(&mut g, End, O);
        assert_eq!(g.sites.first().map_or(0, |s| s.turns), remaining);
    }
    let piece = &g.pieces[g.at(site).unwrap()];
    assert_eq!((piece.unit, piece.ap, piece.ranged), (Some(id), 1, true));
    assert!(!g.players[0].discard.contains(&id));
}

#[test]
fn holding_a_site_blocks_arrival_and_knockout_cancels_the_order() {
    let mut g = game();
    let site = Hex(0, 2);
    g.players[0].mana = 4;
    play(&mut g, "siege-beetle", site);
    let mut lost = g.clone();
    lost.pieces[0].hp = 0;
    lost.cleanup();
    assert!(lost.sites.is_empty());
    assert_eq!(lost.players[0].discard, vec![card("siege-beetle")]);
    for owner in [0, 1] {
        let mut blocked = g.clone();
        blocked.arrive(owner, site);
        blocked.start();
        assert_eq!(blocked.at(site), Some(owner));
        assert!(blocked.sites.is_empty());
        assert_eq!(blocked.players[0].discard, vec![card("siege-beetle")]);
        assert!(blocked.recap.contains("blocked"));
    }
}

#[test]
fn arrivals_apply_once_and_only_to_the_correct_neighbors() {
    for id in [
        "coal-imp",
        "dew-sprite",
        "burrling",
        "scroll-mouse",
        "shell-beetle",
    ] {
        let mut g = game();
        g.pieces[0].hp -= 3;
        g.pieces[1].pos = Hex(0, 1);
        let before = g.players[0].hand.len();
        play(&mut g, id, Hex(0, 2));
        assert_eq!(g.pieces[0].hp, 17 + 2 * i32::from(id == "dew-sprite"));
        assert_eq!(g.pieces[0].shield, i32::from(id == "shell-beetle"));
        assert_eq!(g.pieces[1].hp, 18 - i32::from(id == "coal-imp"));
        assert_eq!(g.pieces[1].rooted, u32::from(id == "burrling"));
        assert_eq!(
            g.players[0].hand.len(),
            before + usize::from(id == "scroll-mouse")
        );
        g.arrive(2, Hex(1, 2));
        assert_eq!(g.pieces[0].shield, i32::from(id == "shell-beetle"));
    }
}

#[test]
fn forced_movement_ignores_root_but_rejects_occupied_and_off_board_landings() {
    let mut g = game();
    g.players[0].mana = 12;
    g.pieces[1].pos = Hex(0, 2);
    g.pieces[1].rooted = 1;
    play(&mut g, "gust", Hex(0, 2));
    assert_eq!(g.pieces[1].pos, Hex(0, 1));
    play(&mut g, "barbed-hook", Hex(0, 1));
    assert_eq!((g.pieces[1].pos, g.pieces[1].hp), (Hex(0, 2), 17));
    g.players[0].hand = vec![card("undertow"), card("gust")];
    assert!(g.decide(cmd(Play(0), Hex(0, 2))).is_err());
    g.pieces[1].pos = Hex(0, 4);
    assert!(g.decide(cmd(Play(1), Hex(0, 4))).is_err());
    g.pieces[1].pos = Hex(1, 1);
    assert!(g.decide(cmd(Play(1), Hex(1, 1))).is_err());
    g.summon(0, card("stoneguard"), Hex(0, 2));
    play(&mut g, "royal-escape", Hex(0, 2));
    assert_eq!(
        (g.pieces[0].pos, g.pieces[2].pos, g.pieces[0].shield),
        (Hex(0, 2), Hex(0, 3), 1)
    );
}

#[test]
fn pushing_an_attacker_away_prevents_a_remote_melee_hit() {
    let mut g = game();
    g.pieces[1].pos = Hex(0, 2);
    go(&mut g, Advance, O);
    go(&mut g, Attack(0), Hex(0, 2));
    play(&mut g, "gust", Hex(0, 3));
    assert_eq!(g.pieces[0].pos, Hex(0, 4));
    assert_eq!((g.pieces[0].hp, g.pieces[1].hp), (20, 18));
    assert!(g.pieces[0].attacked);
}

#[test]
fn conditional_damage_checks_positions_at_resolution_and_drain_excludes_shield() {
    let mut g = game();
    g.players[0].mana = 30;
    g.pieces[0].hp = 12;
    g.pieces[1].pos = Hex(0, 2);
    g.pieces[1].shield = 1;
    play(&mut g, "night-bite", Hex(0, 2));
    assert_eq!((g.pieces[0].hp, g.pieces[1].hp), (13, 17));
    play(&mut g, "salt-cut", Hex(0, 2));
    play(&mut g, "lonely-road", Hex(0, 2));
    assert_eq!(g.pieces[1].hp, 13);
    g.summon(0, card("rune-runner"), Hex(1, 2));
    play(&mut g, "pincer", Hex(0, 2));
    play(&mut g, "anchor-seal", Hex(0, 2));
    play(&mut g, "deep-freeze", Hex(0, 2));
    assert_eq!(g.pieces[1].hp, 8);
    play(&mut g, "hot-coals", Hex(0, 3));
    assert_eq!((g.pieces[1].hp, g.pieces[2].hp), (7, 1));
    play(&mut g, "cool-mist", Hex(0, 3));
    assert_eq!(g.pieces[0].hp, 14);
}

#[test]
fn version_four_keeps_its_catalog_and_cannot_select_expansion_recipes() {
    assert_eq!(catalog(4).cards.len(), 73);
    assert_eq!(catalog(4).decks.len(), 8);
    let mut data = setup(2);
    data.version = 4;
    data.seats[0].deck = 8;
    assert!(Game::new(&data).is_err());
}

#[test]
fn every_muster_profile_arrives_on_schedule_with_its_printed_stats() {
    let mut total = 0;
    for (id, c) in catalog(VERSION).cards.iter().enumerate() {
        let Kind::Unit {
            muster: Some(m),
            attack,
            armor,
            max_ap,
            ranged,
            ..
        } = c.kind
        else {
            continue;
        };
        total += 1;
        assert!(matches!(
            (c.cost, m.turns, m.space),
            (4, 1, 2..=3) | (5, 1, 3..=4) | (6, 2, 4..=5)
        ));
        let mut g = game();
        g.players[0].mana = c.cost;
        play(&mut g, &c.id, Hex(0, 2));
        assert_eq!(g.players[0].mana, 0);
        for _ in 0..m.turns {
            assert!(g.at(Hex(0, 2)).is_none());
            g.start();
        }
        let p = &g.pieces[g.at(Hex(0, 2)).unwrap()];
        assert_eq!(
            (p.unit, p.attack, p.hp, p.ap, p.ranged),
            (Some(id), attack, armor, max_ap / 2, ranged)
        );
    }
    assert_eq!(total, 12);
}

#[test]
fn a_response_can_break_the_muster_clearance_before_the_order_resolves() {
    let mut g = game();
    g.players[0].mana = 6;
    g.players[0].hand = vec![card("skybreaker")];
    g.pieces[1].pos = Hex(0, -1);
    g.summon(0, card("stoneguard"), O);
    // The enemy pushes Stoneguard from the center into the fifth open neighbor.
    go(&mut g, Play(0), Hex(0, 2));
    play(&mut g, "gust", O);
    assert!(g.sites.is_empty());
    assert_eq!(g.at(Hex(0, 1)), Some(2));
    assert_eq!(g.players[0].discard, vec![card("skybreaker")]);
    assert_eq!(g.players[0].mana, 0);
}

#[test]
fn each_rune_exchanges_one_point_and_preserves_every_hero_budget() {
    for h in 0..8 {
        for rune in RUNES {
            let mut s = setup(2);
            s.seats[0].hero = h;
            s.seats[0].rune = Some(rune.id.into());
            let mut g = Game::new(&s).unwrap();
            let base = g.pieces[0].budget;
            let mut changes = vec![];
            for _ in 1..=4 {
                g.start();
                changes.push((g.players[0].mana - MANA, g.pieces[0].ap - base));
                assert!(g.pieces[0].ap >= 1);
                assert_eq!(g.players[0].stats.well_mana, 0);
            }
            assert_eq!(changes.iter().map(|(m, _)| m).sum::<i32>(), 0);
            assert_eq!(changes.iter().map(|(_, a)| a).sum::<i32>(), 0);
            assert_eq!(changes.iter().filter(|&&c| c != (0, 0)).count(), 2);
            assert_eq!(changes[3], (0, 0));
            s.version = 5;
            assert!(Game::new(&s).is_err());
        }
    }
}

#[test]
fn rune_and_match_facts_survive_replay_without_changing_unit_ap() {
    let mut s = setup(2);
    s.seats[0].rune = Some("Stride".into());
    let data =
        serde_json::json!({"id":"test","setup":s,"commands":[cmd(Keep(0),O),cmd(Keep(0),O)]});
    let session = Session::restore(&data.to_string()).unwrap();
    let mut g = session.game.clone();
    assert_eq!(g.pieces[0].ap, 4);
    play(&mut g, "ember-squire", Hex(0, 2));
    g.start();
    assert_eq!((g.pieces[0].ap, g.pieces[2].ap), (2, 2));
    assert_eq!(g.players[0].stats.summons, 1);
    let restored = Session::restore(&session.save()).unwrap().view();
    assert_eq!(restored["seats"][0]["rune"]["id"], "Stride");
    assert_eq!(restored["id"], "test");
    assert_eq!(session.view(), restored);
    s.seats[0].rune = Some("unpublished".into());
    assert!(Game::new(&s).is_err());
}

#[test]
fn restored_duel_reconstructs_mastery_facts_from_accepted_commands() {
    let mut s = setup(2);
    s.solo = true;
    s.seed = 42;
    let data = serde_json::json!({"setup":s,"commands":[]});
    let mut session = Session::restore(&data.to_string()).unwrap();
    for _ in 0..600 {
        if session.winner().is_some() {
            break;
        }
        session.submit(session.bot_choice().unwrap()).unwrap();
    }
    let view = session.view();
    assert!(session.winner().is_some());
    assert!(session.game.players[0].stats.summons > 0);
    assert_eq!(
        view["stats"],
        Session::restore(&session.save()).unwrap().view()["stats"]
    );
}

#[test]
fn duel_views_keep_hands_private_and_expose_only_the_current_seats_choices() {
    let data = serde_json::json!({"setup":setup(2),"commands":[]});
    let mut session = Session::restore(&data.to_string()).unwrap();
    let first = session.duel_view(0).unwrap();
    let second = session.duel_view(1).unwrap();
    assert!(session.duel_view(2).is_err());
    assert_eq!(second["choices"], serde_json::json!([]));
    assert_ne!(first["hand"], second["hand"]);
    let keep = session
        .choices
        .iter()
        .position(|c| c.intent == Keep(0))
        .unwrap();
    session.submit(keep).unwrap();
    let waiting = session.duel_view(0).unwrap();
    assert_eq!(waiting["hand"][0]["card"], first["hand"][0]["card"]);
    assert_eq!(waiting["auto"], serde_json::Value::Null);
    assert_eq!(waiting["choices"], serde_json::json!([]));
    assert_eq!(session.duel_view(1).unwrap(), session.view());
}
