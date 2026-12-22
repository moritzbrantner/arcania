use super::*;
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub(super) enum Intent {
    Keep(u16),
    Play(usize),
    Move(usize),
    Attack(usize),
    Use(usize, usize),
    Building(usize),
    Advance,
    End,
    Discard(usize),
    Pass,
}
use Intent::*;
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub(super) struct GameCommand {
    pub intent: Intent,
    pub to: Hex,
}
#[derive(Clone, Copy)]
pub(super) enum Action {
    Hit,
    Place(usize),
    Cast(Effect, i32),
    Equip(usize),
}
#[derive(Clone)]
pub(super) struct Pending {
    pub owner: usize,
    pub source: usize,
    pub target: Hex,
    pub action: Action,
    pub speed: i32,
    pub name: String,
    pub card: Option<usize>,
}
impl Game {
    pub(super) fn decide(&self, cmd: GameCommand) -> Check<Self> {
        let mut next = self.clone();
        next.execute(cmd)?;
        Ok(next)
    }
    pub(super) fn card_window(&self, c: usize) -> Check {
        if self.phase == Phase::Mulligan {
            return Err("Select up to three Cards");
        }
        let a = self.actor;
        let responding = !self.stack.is_empty();
        let card = &self.cards[c];
        if !responding && self.phase == Phase::Attack {
            return Err("Wait for Card Play");
        }
        if responding && !matches!(card.kind, Kind::Spell { .. }) {
            return Err("Only Spells can respond from hand");
        }
        if card.cost_for(self.version) > self.players[a].mana {
            return Err("Not enough Mana");
        }
        if let Kind::Spell { priority, .. } = card.kind {
            self.priority(priority)?
        }
        Ok(())
    }
    /// Applies `cmd`, or returns `Err` before changing anything.
    pub(super) fn execute(&mut self, cmd: GameCommand) -> Check {
        let a = self.actor;
        let to = cmd.to;
        if self.winner.is_some() {
            return Err("Match complete");
        }
        if !(-self.radius..=self.radius).contains(&to.0)
            || !(-self.radius..=self.radius).contains(&to.1)
            || to.distance(Hex::default()) > self.radius
        {
            return Err("Outside the arena");
        }
        if self.phase == Phase::Mulligan {
            let Keep(mask) = cmd.intent else {
                return Err("Choose your opening hand");
            };
            let p = &mut self.players[a];
            if mask.count_ones() as usize > SWAPS || mask >> p.hand.len() != 0 {
                return Err("Replace up to three Cards");
            }
            let mut held = vec![];
            for i in (0..p.hand.len()).rev() {
                if mask & (1 << i) != 0 {
                    held.push(p.hand.remove(i))
                }
            }
            if !held.is_empty() {
                p.draw(held.len(), &mut self.seed);
                p.pile.extend(held.into_iter().rev());
                shuffle(&mut p.pile, &mut self.seed)
            }
            self.actor = self.next(a);
            if self.actor == 0 {
                self.start()
            }
            return Ok(());
        }
        let responding = !self.stack.is_empty();
        if responding && !matches!(cmd.intent, Pass | Play(_) | Use(..)) {
            return Err("Resolve the action stack first");
        }
        match cmd.intent {
            Keep(_) => return Err("Mulligan already complete"),
            Pass => {
                if !responding {
                    return Err("No pending action");
                }
                self.passes += 1;
                self.actor = self.next(a);
                if self.passes == (0..self.players.len()).filter(|&i| self.alive(i)).count() {
                    self.passes = 0;
                    let top = self.stack.pop().ok_or("Empty stack")?;
                    self.resolve(top);
                    self.actor = if let Some(top) = self.stack.last() {
                        self.next(top.owner)
                    } else {
                        self.active
                    };
                    if self.stack.is_empty() && self.winner.is_none() && !self.alive(self.active) {
                        self.active = self.next(self.active);
                        self.start()
                    }
                }
            }
            Advance => match self.phase {
                Phase::Movement => {
                    for p in &mut self.pieces {
                        if p.owner == a {
                            p.rooted = p.rooted.saturating_sub(1)
                        }
                    }
                    self.phase = Phase::Attack
                }
                Phase::Attack => self.phase = Phase::Cards,
                _ => return Err("Cannot advance now"),
            },
            End => {
                if self.phase != Phase::Cards {
                    return Err("Finish attacks first");
                }
                if self.players[a].hand.len() > LIMIT {
                    return Err("Discard down to ten Cards");
                }
                self.active = self.next(a);
                self.start();
            }
            Discard(i) => {
                let p = &mut self.players[a];
                if self.phase != Phase::Cards || p.hand.len() <= LIMIT || i >= p.hand.len() {
                    return Err("Discard only excess Cards during Card Play");
                }
                p.discard.push(p.hand.remove(i));
            }
            Move(i) => {
                let p = self.ready(i)?;
                if self.phase != Phase::Movement || p.rooted > 0 {
                    return Err("Movement unavailable");
                }
                if p.pos.distance(to) != 1 || self.at(to).is_some() {
                    return Err("Choose an adjacent empty Hex");
                }
                self.pieces[i].ap -= 1;
                self.arrive(i, to);
                self.cleanup();
                self.recap = format!("{} moved", self.name(i))
            }
            Attack(i) => {
                if self.phase != Phase::Attack || !self.can_hit(i, to) {
                    return Err("No attack available here");
                }
                self.pieces[i].attacked = true;
                self.pieces[i].ap -= 1;
                self.push(
                    i,
                    to,
                    Action::Hit,
                    0,
                    format!("{} attacks", self.name(i)),
                    None,
                )?;
            }
            Play(i) => {
                let c = *self.players[a].hand.get(i).ok_or("Missing Card")?;
                self.card_window(c)?;
                let card = &self.cards[c];
                let (action, speed) = match card.kind {
                    Kind::Unit { .. } | Kind::Building { .. } => {
                        let adjacent = self.pieces[a].pos.distance(to) == 1;
                        let supplied = matches!(card.kind, Kind::Unit { .. })
                            && self.buildings.iter().any(|b| {
                                self.cards[b.card].supplies_summons(self.version)
                                    && b.pos.distance(to) == 1
                                    && self.at(b.pos).is_some_and(|i| self.pieces[i].owner == a)
                            });
                        if !(adjacent || supplied)
                            || self.at(to).is_some()
                            || matches!(card.kind, Kind::Building { .. })
                                && self.building(to).is_some()
                        {
                            return Err("Choose an empty adjacent Hex");
                        }
                        if !self.has_space(c, to) {
                            return Err("Muster requires open ground");
                        }
                        (Action::Place(c), 0)
                    }
                    Kind::Item { range, targets, .. } => {
                        let t = self.at(to).ok_or("Choose a Carrier")?;
                        let p = &self.pieces[t];
                        if !targets.accepts(p.unit.is_none())
                            || p.owner % 2 != a % 2
                            || self.pieces[a].pos.distance(to) > range
                        {
                            return Err("Choose an eligible allied Carrier in range");
                        }
                        (Action::Equip(c), 0)
                    }
                    Kind::Spell {
                        priority,
                        range,
                        effect,
                    } => (Action::Cast(effect, range), priority),
                };
                self.push(a, to, action, speed, card.name.clone(), Some(c))?;
                self.players[a].hand.remove(i);
                self.players[a].mana -= card.cost_for(self.version);
            }
            Use(i, j) => {
                let p = self.ready(i)?;
                let c = &self.cards[*p.items.get(j).ok_or("No Item")?];
                let Kind::Item {
                    active: Some(active),
                    ..
                } = c.kind
                else {
                    return Err("Passive Item");
                };
                let range = match active.effect {
                    Effect::DamageTarget { range, .. } => range,
                    _ => 0,
                };
                self.push(
                    i,
                    to,
                    Action::Cast(active.effect, range),
                    active.priority,
                    c.name.clone(),
                    None,
                )?;
                self.pieces[i].ap -= 1;
            }
            Building(i) => {
                let p = self.ready(i)?;
                let b = self.building(p.pos).ok_or("No Building")?;
                if self.buildings[b].used {
                    return Err("Already activated");
                }
                let c = &self.cards[self.buildings[b].card];
                let Kind::Building { effect } = c.kind else {
                    return Err("Missing Building");
                };
                let range = match effect {
                    Effect::ActivatedHeal { range, .. } => range,
                    Effect::ActivatedDamageLine { .. } => 0,
                    _ => return Err("Passive Building"),
                };
                self.push(i, to, Action::Cast(effect, range), 0, c.name.clone(), None)?;
                self.pieces[i].ap -= 1;
                self.buildings[b].used = true;
            }
        }
        if self.phase == Phase::Attack
            && self.stack.is_empty()
            && !self
                .pieces
                .iter()
                .enumerate()
                .any(|(i, _)| self.pieces.iter().any(|p| self.can_hit(i, p.pos)))
        {
            self.phase = Phase::Cards
        }
        Ok(())
    }
    fn ready(&self, i: usize) -> Check<&Piece> {
        let p = self.pieces.get(i).ok_or("Unknown piece")?;
        if p.owner != self.actor || p.hp <= 0 || p.ap <= 0 {
            return Err("Requires your piece with AP");
        }
        Ok(p)
    }
    pub(super) fn reaches(&self, i: usize, to: Hex) -> bool {
        let p = &self.pieces[i];
        p.pos.distance(to) <= if p.ranged { 2 } else { 1 }
            && (!p.ranged || p.pos.clear(to, &self.blocked))
    }
    fn can_hit(&self, i: usize, to: Hex) -> bool {
        self.ready(i).is_ok_and(|p| {
            !p.attacked
                && self.reaches(i, to)
                && self
                    .at(to)
                    .is_some_and(|t| self.pieces[t].owner % 2 != p.owner % 2)
        })
    }
    fn priority(&self, speed: i32) -> Check {
        if self.stack.last().is_some_and(|top| top.speed >= speed) {
            return Err("Requires higher priority");
        }
        Ok(())
    }
    fn push(
        &mut self,
        source: usize,
        target: Hex,
        action: Action,
        speed: i32,
        name: String,
        card: Option<usize>,
    ) -> Check {
        self.priority(speed)?;
        if self.stack.is_empty() && self.phase == Phase::Attack && !matches!(action, Action::Hit) {
            return Err("Wait for Card Play");
        }
        if let Action::Cast(e, range) = action {
            self.validate_effect(source, target, e, range)?
        }
        self.stack.push(Pending {
            owner: self.actor,
            source,
            target,
            action,
            speed,
            name,
            card,
        });
        self.passes = 0;
        self.actor = self.next(self.actor);
        Ok(())
    }
}
