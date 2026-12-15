//! Paired Duels with a fixed Hero to isolate deck effects (or vice versa).
use rune_lanes_core::arcania::Session;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const LIMIT: usize = 600;

// Exercise the full catalog, including Cards outside the published recipes.
// Distribute each rarity across twelve overlapping decks in publication order.
fn coverage_decks(cards: &[Value]) -> Result<Vec<Value>, &'static str> {
    let mut decks = vec![vec![0usize; cards.len()]; 12];
    for (rarity, amount) in [("basic", 20), ("advanced", 24), ("rare", 10)] {
        let pool: Vec<_> = cards
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                c["rarity"] == rarity && c["id"] != "mana-well" && c["id"] != "deep-well"
            })
            .map(|(i, _)| i)
            .collect();
        if pool.len() < amount || pool.len() > decks.len() * amount {
            return Err("Update coverage distribution for this catalog");
        }
        for (i, deck) in decks.iter_mut().enumerate() {
            for j in 0..amount {
                deck[pool[(i * amount + j) % pool.len()]] += 1;
            }
        }
    }
    decks
        .into_iter()
        .enumerate()
        .map(|(i, mut counts)| {
            for (name, n) in [("mana-well", 4), ("deep-well", 2)] {
                let id = cards
                    .iter()
                    .position(|c| c["id"] == name)
                    .ok_or("Missing Well")?;
                counts[id] = n;
            }
            Session::validate(&counts)?;
            Ok(json!({"name":format!("Coverage {}",i+1),"counts":counts}))
        })
        .collect()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let axis = args.next().unwrap_or_else(|| "decks".into());
    let seeds: u32 = args.next().as_deref().unwrap_or("4").parse()?;
    let fixed: usize = args.next().as_deref().unwrap_or("0").parse()?;
    let catalog = Session::catalog();
    let version = args
        .next()
        .map(|v| v.parse::<u32>())
        .transpose()?
        .unwrap_or(catalog["version"].as_u64().unwrap() as u32);
    let first_seed: u32 = args.next().as_deref().unwrap_or("0").parse()?;
    let last_seed = first_seed
        .checked_add(seeds.saturating_sub(1))
        .ok_or("Seed range exceeds u32")?;
    if seeds == 0
        || !matches!(axis.as_str(), "decks" | "heroes" | "coverage" | "runes")
        || args.next().is_some()
    {
        return Err(
            "Usage: arcania_balance [decks|heroes|coverage|runes] [seed count > 0] [fixed index] [version] [first seed]".into(),
        );
    }
    let catalog = Session::catalog_for(version);
    let entries = if axis == "runes" {
        if version < 6 {
            return Err("Runes require version 6".into());
        }
        let mut rows = vec![json!({"name":"Steady","id":null})];
        rows.extend(
            catalog["runes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| json!({"name":r["id"],"id":r["id"]})),
        );
        rows
    } else if axis == "coverage" {
        if version < 5 {
            return Err("Coverage decks require version 5 or later".into());
        }
        coverage_decks(catalog["cards"].as_array().unwrap())?
    } else {
        catalog[&axis].as_array().unwrap().clone()
    };
    let loadout = |id: usize| {
        if axis == "runes" {
            return json!({"hero":fixed,"deck":0,"rune":entries[id]["id"]});
        }
        if axis == "coverage" {
            return json!({"hero":fixed,"deck":0,"counts":entries[id]["counts"]});
        }
        let (hero, deck) = if axis == "heroes" {
            (id, fixed)
        } else {
            (fixed, id)
        };
        json!({"hero":hero,"deck":deck})
    };
    let mut scores = vec![[0u64; 3]; entries.len()];
    let mut outcomes = [0u64; 3];
    for a in 0..entries.len() {
        for b in a + 1..entries.len() {
            for seed in first_seed..=last_seed {
                for [first, second] in [[a, b], [b, a]] {
                    let setup = json!({"version":version,"seed":seed,"solo":false,"seats":[loadout(first),loadout(second)]});
                    let mut session =
                        Session::restore(&json!({"setup":setup,"commands":[]}).to_string())?;
                    let mut plays = [BTreeMap::<String, usize>::new(), BTreeMap::new()];
                    let mut commands = 0;
                    while session.winner().is_none() && commands < LIMIT {
                        let choice = session
                            .bot_choice()
                            .ok_or("Nonterminal state without a legal command")?;
                        if let Some((actor, id)) = session.card_play(choice) {
                            *plays[actor].entry(id.into()).or_default() += 1;
                        }
                        session.submit(choice)?;
                        commands += 1;
                    }
                    outcomes[session.winner().unwrap_or(2)] += 1;
                    for (seat, id) in [first, second].into_iter().enumerate() {
                        let outcome = match session.winner() {
                            Some(winner) => usize::from(winner != seat),
                            None => 2,
                        };
                        scores[id][outcome] += 1;
                    }
                    let names: [&Value; 2] = [&entries[first]["name"], &entries[second]["name"]];
                    println!(
                        "{}",
                        json!({"setup":setup,"names":names,"winner":session.winner(),"turns":session.turns(),"commands":commands,"plays":plays})
                    );
                }
            }
        }
    }
    eprintln!(
        "v{version} · {axis} · fixed index {fixed} · seeds {first_seed}–{last_seed} · {LIMIT} commands maximum"
    );
    eprintln!(
        "Seat 1 wins {} · Seat 2 wins {} · unfinished {}",
        outcomes[0], outcomes[1], outcomes[2]
    );
    eprintln!(
        "{:<24} {:>6} {:>6} {:>10}",
        "Name", "Wins", "Losses", "Unfinished"
    );
    for (entry, [wins, losses, capped]) in entries.iter().zip(scores) {
        eprintln!(
            "{:<24} {wins:>6} {losses:>6} {capped:>10}",
            entry["name"].as_str().unwrap()
        );
    }
    Ok(())
}
