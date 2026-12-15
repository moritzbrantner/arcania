mod catalog;
mod commands;
mod muster;
mod queries;
mod resolution;
mod rules;
use catalog::*;
use commands::*;
pub use queries::Session;
use rules::*;
use serde::{Deserialize, Serialize};
type Check<T = ()> = Result<T, &'static str>;

#[derive(Clone, Serialize, Deserialize)]
pub struct Loadout {
    hero: usize,
    deck: usize,
    counts: Option<Vec<usize>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rune: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Setup {
    version: u32,
    seed: u32,
    seats: Vec<Loadout>,
    solo: bool,
}
/// Public match facts only. No account data or reward decisions enter a match.
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct MatchStats {
    well_mana: i32,
    spells: usize,
    responses: usize,
    summons: usize,
    hero_attacks: usize,
    unit_kills: usize,
    distant_hits: usize,
    buildings: usize,
}
#[derive(Clone)]
struct Player {
    stats: MatchStats,
    rune: Option<Rune>,
    hand: Vec<usize>,
    pile: Vec<usize>,
    discard: Vec<usize>,
    mana: i32,
    turns: usize,
    hero: usize,
}
impl Player {
    fn draw(&mut self, n: usize, seed: &mut u64) {
        for _ in 0..n {
            if self.pile.is_empty() {
                std::mem::swap(&mut self.pile, &mut self.discard);
                shuffle(&mut self.pile, seed)
            }
            if let Some(c) = self.pile.pop() {
                self.hand.push(c)
            } else {
                break;
            }
        }
    }
}
#[derive(Clone, Copy, Serialize, PartialEq, Debug)]
enum Phase {
    Mulligan,
    Movement,
    Attack,
    #[serde(rename = "Card Play")]
    Cards,
}
#[derive(Clone, Serialize)]
struct Piece {
    owner: usize,
    pos: Hex,
    aura: Stats,
    unit: Option<usize>,
    hp: i32,
    max: i32,
    shield: i32,
    ap: i32,
    budget: i32,
    attack: i32,
    ranged: bool,
    attacked: bool,
    items: Vec<usize>,
    markers: Vec<Stats>,
    rooted: u32,
}
impl Piece {
    fn gain(&mut self, s: Stats) {
        self.attack += s.attack;
        self.budget += s.max_ap;
        if self.unit.is_some() {
            self.hp += s.armor;
            self.max += s.armor
        } else {
            self.shield += s.armor
        }
    }
    fn equip(&mut self, c: usize, cards: &[Card]) {
        if let Kind::Item { passive, .. } = cards[c].kind {
            self.gain(passive);
            self.items.push(c)
        }
    }
}
#[derive(Clone, Serialize)]
struct Building {
    pos: Hex,
    card: usize,
    used: bool,
}
#[derive(Clone, Serialize)]
struct Drop {
    pos: Hex,
    card: usize,
}
#[derive(Clone)]
struct Game {
    cards: &'static [Card],
    version: u32,
    players: Vec<Player>,
    pieces: Vec<Piece>,
    buildings: Vec<Building>,
    sites: Vec<muster::Site>,
    drops: Vec<Drop>,
    blocked: Vec<Hex>,
    seed: u64,
    radius: i32,
    active: usize,
    actor: usize,
    phase: Phase,
    stack: Vec<Pending>,
    passes: usize,
    winner: Option<usize>,
    recap: String,
}
impl Game {
    fn new(setup: &Setup) -> Check<Self> {
        let count = setup.seats.len();
        if !(1..=VERSION).contains(&setup.version) || !matches!(count, 2 | 4) {
            return Err("Unsupported match setup");
        }
        let ArenaLayout {
            radius,
            wells,
            start,
        } = arena_layout(setup.version, count);
        let mut seed = u64::from(setup.seed);
        let heroes = heroes(setup.version);
        let catalog = catalog(setup.version);
        let mut players = vec![];
        let mut pieces = vec![];
        for (owner, seat) in setup.seats.iter().enumerate() {
            let h = heroes.get(seat.hero).ok_or("Unknown Hero")?;
            let mut pile = match &seat.counts {
                Some(counts) => catalog.recipe(counts)?,
                None => catalog
                    .decks
                    .get(seat.deck)
                    .ok_or("Unknown deck recipe")?
                    .1
                    .clone(),
            };
            shuffle(&mut pile, &mut seed);
            let mut p = Player {
                stats: MatchStats::default(),
                rune: match &seat.rune {
                    Some(id) if setup.version >= 6 => {
                        Some(*RUNES.iter().find(|r| r.id == id).ok_or("Unknown Rune")?)
                    }
                    Some(_) => return Err("Runes require version 6"),
                    None => None,
                },
                hand: vec![],
                pile,
                discard: vec![],
                mana: MANA,
                turns: 0,
                hero: seat.hero,
            };
            p.draw(OPENING, &mut seed);
            players.push(p);
            let sign = if owner % 2 == 0 { 1 } else { -1 };
            pieces.push(Piece {
                owner,
                aura: Stats::default(),
                pos: Hex(if owner < 2 { 0 } else { -start * sign }, start * sign),
                unit: None,
                hp: h.hp,
                max: h.hp,
                shield: 0,
                ap: h.ap,
                budget: h.ap,
                attack: h.attack,
                ranged: h.ranged,
                attacked: false,
                items: vec![],
                markers: vec![],
                rooted: 0,
            });
        }
        let well = catalog
            .cards
            .iter()
            .position(|c| c.id == "mana-well")
            .ok_or("Missing Mana Well")?;
        Ok(Self {
            version: setup.version,
            cards: &catalog.cards,
            players,
            pieces,
            buildings: wells
                .iter()
                .map(|&pos| Building {
                    pos,
                    card: well,
                    used: false,
                })
                .collect(),
            sites: vec![],
            drops: vec![],
            blocked: vec![],
            seed,
            radius,
            active: 0,
            actor: 0,
            phase: Phase::Mulligan,
            stack: vec![],
            passes: 0,
            winner: None,
            recap: String::new(),
        })
    }
    fn at(&self, h: Hex) -> Option<usize> {
        self.pieces.iter().position(|p| p.pos == h && p.hp > 0)
    }
    fn building(&self, h: Hex) -> Option<usize> {
        self.buildings.iter().position(|b| b.pos == h)
    }
    fn alive(&self, i: usize) -> bool {
        self.pieces[i].hp > 0
    }
    fn next(&self, i: usize) -> usize {
        let n = self.players.len();
        (1..=n)
            .map(|d| (i + d) % n)
            .find(|&j| self.alive(j))
            .unwrap_or(i)
    }
    fn aura(&self, i: usize) -> Stats {
        let p = &self.pieces[i];
        let mut sum = Stats::default();
        for b in &self.buildings {
            if let Kind::Building {
                effect:
                    Effect::AuraStatBonus {
                        range,
                        targets,
                        stats,
                    },
            } = self.cards[b.card].kind
                && targets.accepts(p.unit.is_none())
                && p.pos.distance(b.pos) <= range
                && self
                    .at(b.pos)
                    .is_some_and(|o| self.pieces[o].owner % 2 == p.owner % 2)
            {
                sum.attack += stats.attack;
                sum.armor += stats.armor;
                sum.max_ap += stats.max_ap;
            }
        }
        sum
    }
    fn well_bonus(&self, owner: usize) -> i32 {
        let mut mana = 0;
        for b in &self.buildings {
            if self
                .at(b.pos)
                .is_some_and(|i| self.pieces[i].owner == owner)
                && let Kind::Building {
                    effect: Effect::TurnStartMana { amount },
                } = self.cards[b.card].kind
            {
                mana += amount;
            }
        }
        mana
    }
    fn start(&mut self) {
        self.actor = self.active;
        self.phase = Phase::Movement;
        let mana = MANA + self.well_bonus(self.active);
        for b in &mut self.buildings {
            b.used = false
        }
        let player = &mut self.players[self.active];
        let (extra_mana, extra_ap) = player.rune.map_or((0, 0), |r| r.refresh(player.turns + 1));
        player.mana = mana + extra_mana;
        player.stats.well_mana += mana - MANA;
        if player.turns > 0 {
            player.draw(1, &mut self.seed)
        }
        player.turns += 1;
        for p in &mut self.pieces {
            if p.owner == self.active && p.hp > 0 {
                p.ap = p.budget + if p.unit.is_none() { extra_ap } else { 0 };
                p.attacked = false;
                if p.unit.is_some() {
                    p.hp = p.max
                }
            }
        }
        self.advance_sites();
    }
}

#[cfg(test)]
mod tests;
