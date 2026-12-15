//! Paired Duels with a fixed Hero to isolate deck effects (or vice versa).
use rune_lanes_core::arcania::Session;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const LIMIT: usize = 600;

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
    if seeds == 0 || !matches!(axis.as_str(), "decks" | "heroes") || args.next().is_some() {
        return Err(
            "Usage: arcania_balance [decks|heroes] [seed count > 0] [fixed index] [version] [first seed]".into(),
        );
    }
    let entries = catalog[&axis].as_array().unwrap();
    let loadout = |id| {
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
