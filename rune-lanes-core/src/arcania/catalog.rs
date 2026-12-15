use super::*;
use std::sync::LazyLock;
#[derive(Clone, Deserialize, Serialize)]
pub struct Card {
    pub id: String,
    pub name: String,
    pub cost: i32,
    #[serde(rename = "v1Cost", skip_serializing)]
    v1_cost: Option<i32>,
    #[serde(rename = "v1Text", skip_serializing)]
    v1_text: Option<String>,
    #[serde(default, rename = "summonOrigin")]
    summon_origin: bool,
    pub rarity: String,
    pub text: String,
    pub kind: Kind,
}
impl Card {
    pub fn supplies_summons(&self, version: u32) -> bool {
        version >= 2 && self.summon_origin
    }
    pub fn for_version(&self, version: u32) -> Self {
        let mut card = self.clone();
        card.cost = self.cost_for(version);
        card.summon_origin = self.supplies_summons(version);
        if version == 1
            && let Some(text) = &self.v1_text
        {
            card.text = text.clone();
        }
        card
    }
    pub fn cost_for(&self, version: u32) -> i32 {
        if version == 1 {
            self.v1_cost.unwrap_or(self.cost)
        } else {
            self.cost
        }
    }
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Kind {
    Unit {
        attack: i32,
        armor: i32,
        max_ap: i32,
        #[serde(default)]
        ranged: bool,
        arrival: Option<Arrival>,
        muster: Option<Muster>,
    },
    Spell {
        priority: i32,
        range: i32,
        effect: Effect,
    },
    Item {
        range: i32,
        targets: Targets,
        passive: Stats,
        active: Option<Active>,
    },
    Building {
        effect: Effect,
    },
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Targets {
    UnitsOnly,
    HeroesOnly,
    UnitsAndHeroes,
}
impl Targets {
    pub fn accepts(self, hero: bool) -> bool {
        match self {
            Self::UnitsOnly => !hero,
            Self::HeroesOnly => hero,
            Self::UnitsAndHeroes => true,
        }
    }
}
#[derive(Clone, Copy, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub attack: i32,
    pub armor: i32,
    #[serde(default)]
    pub max_ap: i32,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Active {
    pub priority: i32,
    #[serde(flatten)]
    pub effect: Effect,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Effect {
    Shift {
        pull: bool,
        amount: i32,
    },
    Exchange {
        shield: i32,
    },
    Siphon {
        amount: i32,
    },
    Hunt {
        amount: i32,
        bonus: i32,
        condition: Condition,
    },
    Pulse {
        amount: i32,
        radius: i32,
        heal: bool,
    },
    Rooted {
        targets: Targets,
        phases: u32,
    },
    Heal {
        amount: i32,
    },
    Damage {
        amount: i32,
    },
    AreaDamage {
        amount: i32,
        radius: i32,
    },
    LineDamage {
        amount: i32,
    },
    Draw {
        amount: usize,
    },
    Buff {
        #[serde(flatten)]
        stats: Stats,
    },
    StatBuff {
        targets: Targets,
        #[serde(flatten)]
        stats: Stats,
    },
    StatMarker {
        #[serde(flatten)]
        stats: Stats,
    },
    HealCarrier {
        amount: i32,
    },
    DamageTarget {
        amount: i32,
        range: i32,
    },
    TurnStartMana {
        amount: i32,
    },
    AuraStatBonus {
        range: i32,
        targets: Targets,
        #[serde(flatten)]
        stats: Stats,
    },
    ActivatedHeal {
        amount: i32,
        range: i32,
        targets: Targets,
    },
    ActivatedDamageLine {
        amount: i32,
        range: i32,
    },
}
#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Muster {
    pub turns: u8,
    pub space: usize,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Arrival {
    Scorch,
    Mend,
    Bind,
    Supply,
    Guard,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Condition {
    Isolated,
    Flanked,
    OnBuilding,
    Wounded,
    Rooted,
}

#[derive(Deserialize)]
struct Recipe {
    name: String,
    cards: Vec<Entry>,
}
#[derive(Deserialize)]
struct Entry {
    #[serde(rename = "templateId")]
    id: String,
    count: usize,
}
// Keep the published order in the source files. Journal counts and seeded
// shuffles from versions 1–3 refer to those exact positions.
const RETIRED: [(&str, &str); 6] = [
    ("warded-buckle", "rune-charm"),
    ("pathfinder", "rune-runner"),
    ("glass-duelist", "ridge-berserker"),
    ("armory-survey", "runic-insight"),
    ("piercing-volley", "prism-ray"),
    ("deadeye-mark", "eclipse-strike"),
];

pub(super) struct Catalog {
    pub cards: Vec<Card>,
    pub decks: Vec<(String, Vec<usize>)>,
}

pub(super) fn catalog(version: u32) -> &'static Catalog {
    static ORIGINAL: LazyLock<Catalog> = LazyLock::new(|| Catalog::load(1));
    static DISTINCT: LazyLock<Catalog> = LazyLock::new(|| Catalog::load(4));
    static MUSTER: LazyLock<Catalog> = LazyLock::new(|| Catalog::load(5));
    match version {
        1..=3 => &ORIGINAL,
        4 => &DISTINCT,
        _ => &MUSTER,
    }
}

impl Catalog {
    fn load(version: u32) -> Self {
        let distinct = version >= 4;
        let cards: Vec<Card> = include_str!("cards.jsonl")
            .lines()
            .chain(
                include_str!("muster-cards.jsonl")
                    .lines()
                    .filter(|_| version >= 5),
            )
            .map(|line| serde_json::from_str::<Card>(line).expect("published Card"))
            .filter(|card| !distinct || !RETIRED.iter().any(|(id, _)| card.id == *id))
            .collect();
        let decks = include_str!("decks.jsonl")
            .lines()
            .chain(
                include_str!("muster-decks.jsonl")
                    .lines()
                    .filter(|_| version >= 5),
            )
            .map(|line| {
                let recipe: Recipe = serde_json::from_str(line).expect("system recipe");
                let mut pile = vec![];
                for entry in recipe.cards {
                    let mut id = entry.id.as_str();
                    if distinct {
                        // These recipes already include the equivalent Card.
                        id = match (recipe.name.as_str(), id) {
                            ("Barbarian Fury Line", "glass-duelist") => "blade-dancer",
                            ("Archer Volley Line", "pathfinder") => "relic-bearer",
                            ("Archer Volley Line", "piercing-volley") => "ember-lance",
                            _ => RETIRED
                                .iter()
                                .find(|(old, _)| *old == id)
                                .map_or(id, |(_, new)| *new),
                        };
                    }
                    let index = cards
                        .iter()
                        .position(|c| c.id == id)
                        .expect("published template");
                    pile.extend(std::iter::repeat_n(index, entry.count));
                }
                (recipe.name, pile)
            })
            .collect();
        Self { cards, decks }
    }
    pub(super) fn recipe(&self, counts: &[usize]) -> Check<Vec<usize>> {
        if counts.len() != self.cards.len() {
            return Err("Unknown Card list");
        }
        let mut advanced = 0;
        let mut rare = 0;
        let mut pile = vec![];
        for (i, &n) in counts.iter().enumerate() {
            let limit = match self.cards[i].rarity.as_str() {
                "basic" => 5,
                "advanced" => 4,
                "rare" => 3,
                _ => return Err("Unknown rarity"),
            };
            if n > limit {
                return Err("Copy limit exceeded (Basic 5, Advanced 4, Rare 3)");
            }
            match self.cards[i].rarity.as_str() {
                "advanced" => advanced += n,
                "rare" => rare += n,
                _ => {}
            }
            pile.extend(std::iter::repeat_n(i, n));
        }
        if advanced > 24 {
            return Err("At most 24 Advanced Cards");
        }
        if rare > 12 {
            return Err("At most 12 Rare Cards");
        }
        if pile.len() < 60 {
            return Err("Choose at least 60 Cards");
        }
        Ok(pile)
    }
}
