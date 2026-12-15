use super::*;
pub const VERSION: u32 = 6;
pub const OPENING: usize = 7;
pub const LIMIT: usize = 10;
pub const SWAPS: usize = 3;
pub const MANA: i32 = 3;
#[derive(Clone, Copy, Serialize)]
pub struct Hero {
    pub name: &'static str,
    pub hp: i32,
    pub attack: i32,
    pub ap: i32,
    pub ranged: bool,
    pub kill_mana: i32,
    pub counter_reward: bool,
}
const fn hero(name: &'static str, hp: i32, attack: i32, ap: i32) -> Hero {
    Hero {
        name,
        hp,
        attack,
        ap,
        ranged: false,
        kill_mana: 0,
        counter_reward: false,
    }
}
pub const fn heroes(version: u32) -> [Hero; 8] {
    let current = version >= 3;
    [
        hero("Runekeeper", 20, 1, 3),
        hero("Pyromancer", 18, 2, 3),
        if current {
            hero("Chronomancer", 17, 2, 4)
        } else {
            hero("Chronomancer", 16, 1, 4)
        },
        hero("Warden", 24, 1, 2),
        hero("Battlemage", 20, 2, 2),
        Hero {
            kill_mana: 1,
            counter_reward: !current,
            ..if current {
                hero("Barbarian", 18, 2, 2)
            } else {
                hero("Barbarian", 22, 3, 2)
            }
        },
        Hero {
            ranged: true,
            ..hero("Archer", 16, 2, 4)
        },
        hero("Builder", 24, 1, 2),
    ]
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct Hex(pub i32, pub i32);
impl Hex {
    pub fn distance(self, b: Self) -> i32 {
        let (q, r) = (self.0 - b.0, self.1 - b.1);
        q.abs().max(r.abs()).max((q + r).abs())
    }
    pub fn step(self, d: Self, n: i32) -> Self {
        Self(self.0 + d.0 * n, self.1 + d.1 * n)
    }
    pub fn ray(self, b: Self) -> Option<Self> {
        DIRS.into_iter()
            .find(|&d| self.step(d, self.distance(b)) == b && self != b)
    }
    pub fn clear(self, b: Self, blocked: &[Hex]) -> bool {
        let n = self.distance(b);
        (1..n).all(|i| {
            let x = self.0 * (n - i) + b.0 * i;
            let y = self.1 * (n - i) + b.1 * i;
            let q = x.div_euclid(n);
            let r = y.div_euclid(n);
            let candidates = [
                Self(q, r),
                Self(q + 1, r),
                Self(q, r + 1),
                Self(q + 1, r + 1),
            ];
            let dist = |h: Hex| {
                let a = h.0 * n - x;
                let b = h.1 * n - y;
                a * a + b * b + a * b
            };
            let min = candidates.map(dist).into_iter().min();
            candidates
                .into_iter()
                .any(|h| Some(dist(h)) == min && !blocked.contains(&h))
        })
    }
}
pub const DIRS: [Hex; 6] = [
    Hex(1, 0),
    Hex(0, 1),
    Hex(-1, 1),
    Hex(-1, 0),
    Hex(0, -1),
    Hex(1, -1),
];
pub fn shuffle<T>(pile: &mut [T], seed: &mut u64) {
    for i in (1..pile.len()).rev() {
        *seed = seed.wrapping_add(0x9e3779b97f4a7c15);
        let mut x = *seed;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        pile.swap(i, ((x ^ (x >> 31)) % (i as u64 + 1)) as usize);
    }
}

pub(super) struct ArenaLayout {
    pub radius: i32,
    pub start: i32,
    pub wells: &'static [Hex],
}

pub(super) fn arena_layout(version: u32, seats: usize) -> ArenaLayout {
    let start = if seats == 2 { 3 } else { 4 };
    let wells: &'static [Hex] = match (version >= 3, seats) {
        (true, 2) => &[Hex(0, 0), Hex(-2, 0), Hex(2, 0)],
        (true, _) => &[Hex(0, 0), Hex(0, 2), Hex(-2, 2), Hex(0, -2), Hex(2, -2)],
        (false, _) => &[Hex(0, 0)],
    };
    ArenaLayout {
        start,
        radius: start + i32::from(version >= 3),
        wells,
    }
}

/// One point is transferred between two of the owner's turns. The offset
/// applies only at refresh and never changes the Hero's base stats.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rune {
    pub id: &'static str,
    pub resource: Resource,
    pub first_turn: usize,
    pub delta: i32,
}
#[derive(Clone, Copy, Serialize)]
pub enum Resource {
    Mana,
    AP,
}

impl Rune {
    fn offset(self, turn: usize) -> i32 {
        if turn == self.first_turn {
            self.delta
        } else if turn == self.first_turn + 1 {
            -self.delta
        } else {
            0
        }
    }
    pub fn refresh(self, turn: usize) -> (i32, i32) {
        let n = self.offset(turn);
        match self.resource {
            Resource::Mana => (n, 0),
            Resource::AP => (0, n),
        }
    }
}

pub const RUNES: &[Rune] = &[
    Rune {
        id: "Reserve",
        resource: Resource::Mana,
        first_turn: 1,
        delta: -1,
    },
    Rune {
        id: "Surge",
        resource: Resource::Mana,
        first_turn: 1,
        delta: 1,
    },
    Rune {
        id: "Stride",
        resource: Resource::AP,
        first_turn: 1,
        delta: 1,
    },
    Rune {
        id: "Ambush",
        resource: Resource::AP,
        first_turn: 1,
        delta: -1,
    },
    Rune {
        id: "Undercurrent",
        resource: Resource::Mana,
        first_turn: 2,
        delta: -1,
    },
    Rune {
        id: "Breakthrough",
        resource: Resource::AP,
        first_turn: 2,
        delta: 1,
    },
];
