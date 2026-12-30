use super::*;
use Intent::*;
use serde_json::{Value, json};
impl Game {
    pub(super) fn hexes(&self) -> Vec<Hex> {
        let r = self.radius;
        (-r..=r)
            .flat_map(|y| (-r..=r).map(move |x| Hex(x, y)))
            .filter(|h| h.distance(Hex::default()) <= r)
            .collect()
    }
    pub(super) fn options(&self) -> Vec<GameCommand> {
        let mut out = vec![];
        if self.winner.is_some() {
            return out;
        }
        let a = self.actor;
        // Most candidates are rejected, and a rejected command leaves the trial untouched, so only
        // an accepted one needs a fresh clone.
        let mut trial = self.clone();
        let mut check = |intent, to| {
            let c = GameCommand { intent, to };
            if trial.execute(c).is_ok() {
                out.push(c);
                trial = self.clone()
            }
        };
        if self.phase == Phase::Mulligan {
            for mask in 0..1 << self.players[a].hand.len() {
                check(Keep(mask), Hex::default())
            }
            return out;
        }
        for intent in [Advance, End, Pass] {
            check(intent, Hex::default())
        }
        let hexes = self.hexes();
        for j in 0..self.players[a].hand.len() {
            check(Discard(j), Hex::default());
            if self.card_window(self.players[a].hand[j]).is_err() {
                continue;
            }
            for &h in &hexes {
                check(Play(j), h)
            }
        }
        for (i, p) in self
            .pieces
            .iter()
            .enumerate()
            .filter(|(_, p)| p.owner == a && p.hp > 0)
        {
            for d in DIRS {
                check(Move(i), p.pos.step(d, 1))
            }
            for t in self.pieces.iter().filter(|t| t.hp > 0) {
                check(Attack(i), t.pos);
                check(Building(i), t.pos);
                for j in 0..p.items.len() {
                    check(Use(i, j), t.pos)
                }
            }
        }
        out
    }
    pub(super) fn score(&self, c: GameCommand) -> i32 {
        let a = self.actor;
        let distance = |h: Hex| {
            self.enemies_for_policy(a)
                .map(|p| h.distance(p.pos))
                .min()
                .unwrap_or(0)
        };
        let hero = self.at(c.to).is_some_and(|t| self.pieces[t].unit.is_none());
        match c.intent {
            Keep(0) => 1,
            Keep(_) => 0,
            Play(j) => match self.cards[self.players[a].hand[j]].kind {
                Kind::Unit {
                    muster: Some(_), ..
                } => 72 + distance(c.to),
                Kind::Unit {
                    arrival: Some(Arrival::Bind | Arrival::Scorch),
                    ..
                } if distance(c.to) == 1 => 79,
                Kind::Unit { .. } => 65 - distance(c.to),
                Kind::Spell {
                    effect: Effect::Rooted { .. },
                    ..
                } if self.at(c.to).is_some_and(|t| self.pieces[t].rooted == 0)
                    && self.players[a].hand.iter().any(|&id| {
                        matches!(
                            self.cards[id].kind,
                            Kind::Spell {
                                effect: Effect::Hunt {
                                    condition: Condition::Rooted,
                                    ..
                                },
                                ..
                            }
                        ) && self.cards[id].cost + self.cards[self.players[a].hand[j]].cost
                            <= self.players[a].mana
                    }) =>
                {
                    82 + i32::from(hero)
                }
                Kind::Spell {
                    effect: Effect::Hunt { condition, .. },
                    ..
                } if self.at(c.to).is_some_and(|t| self.meets(t, condition)) => {
                    84 + i32::from(hero)
                }
                Kind::Spell {
                    effect: Effect::Shift { amount, .. },
                    ..
                } if amount > 0 || self.building(c.to).is_some() => 68 + i32::from(hero),
                Kind::Spell {
                    effect:
                        Effect::Pulse {
                            radius,
                            heal: false,
                            ..
                        },
                    ..
                } if distance(c.to) > radius => -1,
                Kind::Spell {
                    effect:
                        Effect::Damage { .. }
                        | Effect::Hunt { .. }
                        | Effect::Siphon { .. }
                        | Effect::AreaDamage { .. }
                        | Effect::LineDamage { .. },
                    ..
                } => 80 + i32::from(hero),
                _ => 24,
            },
            Attack(_) => 90 + i32::from(hero),
            Move(i) => {
                let p = &self.pieces[i];
                if self.version >= 5 {
                    if let Some(site) = self.sites.iter().find(|s| s.pos == c.to) {
                        return if site.owner % 2 == a % 2 { -1 } else { 60 };
                    }
                    if self
                        .sites
                        .iter()
                        .any(|s| s.pos == p.pos && s.owner % 2 != a % 2)
                    {
                        return -1;
                    }
                    let well = |pos| {
                        self.building(pos).is_some_and(|b| {
                            matches!(
                                self.cards[self.buildings[b].card].kind,
                                Kind::Building {
                                    effect: Effect::TurnStartMana { .. }
                                }
                            )
                        })
                    };
                    if self.players[a]
                        .hand
                        .iter()
                        .any(|&id| self.cards[id].cost > MANA)
                    {
                        if well(p.pos) && p.unit.is_some() && self.well_bonus(a) <= 2 {
                            return -1;
                        }
                        if well(c.to) && distance(c.to) <= distance(p.pos) && !well(p.pos) {
                            return 54;
                        }
                    }
                }
                if distance(c.to) < distance(p.pos)
                    && !self.enemies_for_policy(a).any(|e| self.reaches(i, e.pos))
                {
                    45 - distance(c.to)
                } else {
                    -1
                }
            }
            Use(..) | Building(_) => 3,
            Discard(_) => 2,
            End | Advance | Pass => 1,
        }
    }
    fn enemies_for_policy(&self, a: usize) -> impl Iterator<Item = &Piece> {
        self.pieces
            .iter()
            .filter(move |p| p.owner % 2 != a % 2 && p.hp > 0)
    }
    fn reason(&self, j: usize) -> &'static str {
        let c = self.players[self.actor].hand[j];
        if let Err(reason) = self.card_window(c) {
            return reason;
        }
        match self.cards[c].kind {
            Kind::Unit {
                muster: Some(_), ..
            } => "No open muster site beside a summon origin",
            Kind::Spell {
                effect: Effect::Shift { .. },
                ..
            } => "Line up an enemy with a free landing Hex",
            _ => "No eligible target in range",
        }
    }
}
#[derive(Serialize, Deserialize)]
struct Journal {
    setup: Setup,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    watch: bool,
    commands: Vec<GameCommand>,
}
pub struct Session {
    pub(super) game: Game,
    journal: Journal,
    pub(super) choices: Vec<GameCommand>,
}
impl Session {
    pub fn validate(counts: &[usize]) -> Check {
        catalog(VERSION).recipe(counts).map(drop)
    }
    pub fn catalog() -> Value {
        Self::catalog_for(VERSION)
    }
    pub fn catalog_for(version: u32) -> Value {
        let catalog = catalog(version);
        let cards: Vec<_> = catalog
            .cards
            .iter()
            .map(|card| card.for_version(version))
            .collect();
        let decks: Vec<_> = catalog
            .decks
            .iter()
            .map(|(name, pile)| {
                let mut counts = vec![0; cards.len()];
                for &c in pile {
                    counts[c] += 1;
                }
                json!({"name":name,"counts":counts})
            })
            .collect();
        let max_priority = cards
            .iter()
            .filter_map(|card| match card.kind {
                Kind::Spell { priority, .. } => Some(priority),
                Kind::Item {
                    active: Some(active),
                    ..
                } => Some(active.priority),
                _ => None,
            })
            .max()
            .unwrap_or(0);
        let runes = if version >= 6 { RUNES } else { &[] };
        json!({"runes":runes,"version":version,"heroes":heroes(version),"decks":decks,"cards":cards,"maxPriority":max_priority})
    }
    pub fn restore(data: &str) -> Check<Self> {
        let journal: Journal = serde_json::from_str(data).map_err(|_| "Invalid match journal")?;
        if journal.watch && (journal.setup.solo || journal.setup.seats.len() != 2) {
            return Err("Spectators require a bot Duel");
        }
        let mut game = Game::new(&journal.setup)?;
        for &cmd in &journal.commands {
            game.execute(cmd)?
        }
        let choices = game.options();
        Ok(Self {
            game,
            journal,
            choices,
        })
    }
    pub fn save(&self) -> String {
        serde_json::to_string(&self.journal).expect("serializable journal")
    }
    pub fn submit(&mut self, index: usize) -> Check {
        let c = *self.choices.get(index).ok_or("Unavailable choice")?;
        self.game = self.game.decide(c)?;
        self.journal.commands.push(c);
        self.choices = self.game.options();
        Ok(())
    }
    /// Read-only policy shared by Solo, spectators and native experiments.
    pub fn bot_choice(&self) -> Option<usize> {
        self.choices
            .iter()
            .enumerate()
            .max_by_key(|(_, c)| self.game.score(**c))
            .map(|(i, _)| i)
    }
    pub fn winner(&self) -> Option<usize> {
        self.game.winner
    }
    pub fn turns(&self) -> usize {
        self.game.players.iter().map(|p| p.turns).sum()
    }
    pub fn card_play(&self, index: usize) -> Option<(usize, &str)> {
        let Play(j) = self.choices.get(index)?.intent else {
            return None;
        };
        let actor = self.game.actor;
        Some((actor, &self.game.cards[self.game.players[actor].hand[j]].id))
    }
    pub fn view(&self) -> Value {
        self.project(None)
    }
    /// A connected player keeps their own hand while priority changes.
    pub fn duel_view(&self, seat: usize) -> Check<Value> {
        if self.journal.watch || self.journal.setup.solo || self.game.players.len() != 2 || seat > 1
        {
            return Err("Invalid Duel seat");
        }
        Ok(self.project(Some(seat)))
    }
    fn project(&self, seat: Option<usize>) -> Value {
        let g = &self.game;
        let solo = self.journal.setup.solo;
        let watch = self.journal.watch;
        let bot = watch || (solo && g.actor != 0);
        let waiting = seat.is_some_and(|s| s != g.actor);
        let auto = if waiting {
            None
        } else if bot {
            self.bot_choice()
        } else if self.choices.len() == 1 && self.choices[0].intent == Pass {
            Some(0)
        } else {
            None
        };
        let viewer = seat.unwrap_or(if solo || watch { 0 } else { g.actor });
        let seats: Vec<_> = g
            .players
            .iter()
            .enumerate()
            .map(|(i, p)| {
                json!({
                 "hero":p.hero,"rune":p.rune,"mana":p.mana,"wellBonus":g.well_bonus(i),"pile":p.pile.len(),
                 "discard":p.discard,"count":p.hand.len(),"turns":p.turns,"piece":&g.pieces[i]
                })
            })
            .collect();
        let pieces: Vec<_> = g
            .pieces
            .iter()
            .enumerate()
            .filter(|(_, p)| p.hp > 0)
            .map(|(i, p)| json!({"id":i,"piece":p,"name":g.name(i)}))
            .collect();
        let stack: Vec<_> = g
            .stack
            .iter()
            .map(|p| {
                let activation = match p.action {
                    Action::Cast(effect, _) if p.card.is_none() => Some(effect),
                    _ => None,
                };
                json!({
                    "activation":activation,
                    "name":p.name,"speed":p.speed,"source":p.source,"target":p.target,"owner":p.owner,
                    "card":p.card, "targetName":g.at(p.target).map(|i| g.name(i))
                })
            })
            .collect();
        let hand: Vec<_> = g.players[viewer]
            .hand
            .iter()
            .enumerate()
            .map(|(j, c)| json!({"card":c,"reason":if waiting{"Waiting for opponent"}else if bot{"Opponent deciding"}else{g.reason(j)}}))
            .collect();
        json!({
         "id":self.journal.id, "stats":g.players[viewer].stats,
         "version":g.version,"watch":watch,"seed":self.journal.setup.seed,"commands":self.journal.commands.len(),
         "solo":solo,"viewer":viewer,"actor":g.actor,"active":g.active,"phase":g.phase,
         "hexes":g.hexes(),"radius":g.radius,"seats":seats,"pieces":pieces,
         "sites":g.sites,"buildings":g.buildings,"drops":g.drops,"stack":stack,"winner":g.winner,
         "recap":g.recap,"hand":hand,"auto":auto,
         "choices":if bot || waiting{&[][..]}else{&self.choices[..]}
        })
    }
}
