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
pub static CARDS: LazyLock<Vec<Card>> = LazyLock::new(|| {
    include_str!("cards.jsonl")
        .lines()
        .map(|line| serde_json::from_str(line).expect("published Card"))
        .collect()
});
pub static DECKS: LazyLock<Vec<(String, Vec<usize>)>> = LazyLock::new(|| {
    include_str!("decks.jsonl")
        .lines()
        .map(|line| {
            let recipe: Recipe = serde_json::from_str(line).expect("system recipe");
            let pile = recipe
                .cards
                .into_iter()
                .flat_map(|e| {
                    std::iter::repeat_n(
                        CARDS
                            .iter()
                            .position(|c| c.id == e.id)
                            .expect("published template"),
                        e.count,
                    )
                })
                .collect();
            (recipe.name, pile)
        })
        .collect()
});

pub(super) fn recipe(counts: &[usize]) -> Check<Vec<usize>> {
    if counts.len() != CARDS.len() {
        return Err("Unknown Card list");
    }
    let mut advanced = 0;
    let mut rare = 0;
    let mut pile = vec![];
    for (i, &n) in counts.iter().enumerate() {
        let limit = match CARDS[i].rarity.as_str() {
            "basic" => 5,
            "advanced" => 4,
            "rare" => 3,
            _ => return Err("Unknown rarity"),
        };
        if n > limit {
            return Err("Copy limit exceeded (Basic 5, Advanced 4, Rare 3)");
        }
        match CARDS[i].rarity.as_str() {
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
