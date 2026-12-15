use super::*;
use Effect::*;
impl Game {
    pub(super) fn name(&self, i: usize) -> &str {
        let p = &self.pieces[i];
        p.unit
            .map_or(heroes(self.version)[self.players[p.owner].hero].name, |c| {
                &self.cards[c].name
            })
    }
    pub(super) fn validate_effect(&self, i: usize, to: Hex, e: Effect, range: i32) -> Check {
        let from = self.pieces[i].pos;
        if from.distance(to) > range {
            return Err("Out of range");
        }
        let t = self.at(to).ok_or("Choose a piece")?;
        let ally = self.pieces[i].owner % 2 == self.pieces[t].owner % 2;
        let hero = self.pieces[t].unit.is_none();
        let valid = match e {
            Shift { pull, .. } => !ally && self.landing(from, to, pull).is_some(),
            Exchange { .. } => !hero && self.pieces[t].owner == self.pieces[i].owner,
            Hunt { .. } | Siphon { .. } => !ally,
            Pulse { .. } => t == i,
            Rooted { targets, phases } => !ally && targets.accepts(hero) && phases > 0,
            Draw { .. } | StatMarker { .. } | HealCarrier { .. } => t == i,
            ActivatedDamageLine { range, .. } => t == i && self.best_line(i, range).is_some(),
            Heal { .. } => ally,
            Buff { .. } => ally && !hero,
            StatBuff { targets, .. } | ActivatedHeal { targets, .. } => {
                ally && targets.accepts(hero)
            }
            Damage { .. } | DamageTarget { .. } | AreaDamage { .. } => !ally,
            LineDamage { .. } => !ally && from.ray(to).is_some(),
            TurnStartMana { .. } | AuraStatBonus { .. } => false,
        };
        if valid { Ok(()) } else { Err("Invalid target") }
    }
    fn enemies(&self, i: usize) -> impl Iterator<Item = (usize, &Piece)> {
        self.pieces
            .iter()
            .enumerate()
            .filter(move |(_, p)| p.hp > 0 && p.owner % 2 != self.pieces[i].owner % 2)
    }
    fn best_line(&self, i: usize, range: i32) -> Option<Hex> {
        let from = self.pieces[i].pos;
        DIRS.into_iter()
            .rev()
            .map(|d| {
                (
                    d,
                    self.enemies(i)
                        .filter(|(_, p)| {
                            from.ray(p.pos) == Some(d) && from.distance(p.pos) <= range
                        })
                        .count(),
                )
            })
            .filter(|(_, n)| *n > 0)
            .max_by_key(|(_, n)| *n)
            .map(|(d, _)| d)
    }
    pub(super) fn damage(&mut self, i: usize, n: i32) {
        let p = &mut self.pieces[i];
        let used = n.min(p.shield);
        p.shield -= used;
        p.hp -= n - used;
    }
    pub(super) fn cast(&mut self, i: usize, t: usize, e: Effect, range: i32) {
        match e {
            Shift { pull, amount } => {
                if let Some(dest) = self.landing(self.pieces[i].pos, self.pieces[t].pos, pull) {
                    self.arrive(t, dest);
                    self.damage(t, amount);
                }
            }
            Exchange { shield } => {
                let (from, to) = (self.pieces[i].pos, self.pieces[t].pos);
                self.arrive(i, to);
                self.arrive(t, from);
                self.pieces[i].shield += shield;
            }
            Siphon { amount } => {
                let before = self.pieces[t].hp;
                self.damage(t, amount);
                let drained = before - self.pieces[t].hp.max(0);
                self.pieces[i].hp = (self.pieces[i].hp + drained).min(self.pieces[i].max);
            }
            Hunt {
                amount,
                bonus,
                condition,
            } => {
                let extra = if self.meets(t, condition) { bonus } else { 0 };
                self.damage(t, amount + extra);
            }
            Pulse {
                amount,
                radius,
                heal,
            } => {
                for j in 0..self.pieces.len() {
                    let p = &self.pieces[j];
                    if p.hp > 0
                        && p.pos.distance(self.pieces[i].pos) <= radius
                        && (p.owner % 2 == self.pieces[i].owner % 2) == heal
                    {
                        if heal {
                            self.pieces[j].hp = (p.hp + amount).min(p.max)
                        } else {
                            self.damage(j, amount)
                        }
                    }
                }
            }
            Rooted { phases, .. } => self.pieces[t].rooted = self.pieces[t].rooted.max(phases),
            Draw { amount } => self.players[self.pieces[i].owner].draw(amount, &mut self.seed),
            Heal { amount } | HealCarrier { amount } | ActivatedHeal { amount, .. } => {
                let p = &mut self.pieces[t];
                p.hp = (p.hp + amount).min(p.max)
            }
            Buff { stats } | StatBuff { stats, .. } | StatMarker { stats } => {
                let p = &mut self.pieces[t];
                p.markers.push(stats);
                p.gain(stats)
            }
            Damage { amount } | DamageTarget { amount, .. } => self.damage(t, amount),
            AreaDamage { amount, radius } => {
                let targets: Vec<_> = self
                    .enemies(i)
                    .filter(|(_, p)| p.pos.distance(self.pieces[t].pos) <= radius)
                    .map(|(j, _)| j)
                    .collect();
                for j in targets {
                    self.damage(j, amount)
                }
            }
            LineDamage { amount } => {
                self.line(i, self.pieces[i].pos.ray(self.pieces[t].pos), range, amount)
            }
            ActivatedDamageLine { range, amount } => {
                self.line(i, self.best_line(i, range), range, amount)
            }
            TurnStartMana { .. } | AuraStatBonus { .. } => {
                unreachable!("passive cannot be cast")
            }
        }
    }
    fn line(&mut self, i: usize, dir: Option<Hex>, range: i32, amount: i32) {
        if let Some(d) = dir {
            let from = self.pieces[i].pos;
            for n in 1..=range {
                if let Some(t) = self.at(from.step(d, n))
                    && self.pieces[t].owner % 2 != self.pieces[i].owner % 2
                {
                    self.damage(t, amount)
                }
            }
        }
    }
    pub(super) fn arrive(&mut self, i: usize, pos: Hex) {
        let p = &mut self.pieces[i];
        p.pos = pos;
        self.drops.retain(|d| {
            if d.pos == pos
                && let Kind::Item { targets, .. } = self.cards[d.card].kind
                && targets.accepts(p.unit.is_none())
            {
                p.equip(d.card, self.cards);
                false
            } else {
                true
            }
        })
    }
    fn duel(&mut self, i: usize, t: usize) {
        if self.pieces[i].unit.is_none() {
            let stats = &mut self.players[self.pieces[i].owner].stats;
            stats.hero_attacks += 1;
            if self.pieces[i].pos.distance(self.pieces[t].pos) == 2 {
                stats.distant_hits += 1;
            }
        }
        let counter = self.reaches(t, self.pieces[i].pos);
        self.damage(t, self.pieces[i].attack);
        if counter {
            self.damage(i, self.pieces[t].attack)
        }
        for (source, victim) in [(i, t), (t, i)] {
            if self.pieces[source].unit.is_none()
                && self.pieces[victim].unit.is_some()
                && !self.alive(victim)
            {
                let p = &mut self.players[self.pieces[source].owner];
                if source == i {
                    p.stats.unit_kills += 1;
                }
                let h = heroes(self.version)[p.hero];
                if source == i || h.counter_reward {
                    p.mana += h.kill_mana;
                }
            }
        }
        let advance = self.alive(i)
            && !self.alive(t)
            && self.pieces[t].unit.is_some()
            && !self.pieces[i].ranged;
        let pos = self.pieces[t].pos;
        self.cleanup();
        if advance && self.alive(i) && self.at(pos).is_none() {
            self.arrive(i, pos)
        }
    }
    pub(super) fn cleanup(&mut self) {
        loop {
            for i in 0..self.pieces.len() {
                if !self.alive(self.pieces[i].owner) {
                    self.pieces[i].hp = 0
                }
                if !self.alive(i) {
                    let p = &mut self.pieces[i];
                    for card in p.items.drain(..) {
                        self.drops.push(Drop { pos: p.pos, card })
                    }
                    if let Some(c) = p.unit
                        && p.max > 0
                    {
                        self.players[p.owner].discard.push(c);
                        p.max = 0
                    }
                }
            }
            let mut lost = false;
            for i in 0..self.pieces.len() {
                if self.alive(i) {
                    let aura = self.aura(i);
                    let p = &mut self.pieces[i];
                    p.gain(Stats {
                        attack: aura.attack - p.aura.attack,
                        armor: aura.armor - p.aura.armor,
                        max_ap: aura.max_ap - p.aura.max_ap,
                    });
                    p.aura = aura;
                    lost |= p.hp <= 0;
                }
            }
            if !lost {
                break;
            }
        }
        self.sites.retain(|site| {
            if self.pieces[site.owner].hp > 0 {
                return true;
            }
            self.players[site.owner].discard.push(site.card);
            false
        });
        self.winner =
            (0..2).find(|team| !(0..self.players.len()).any(|j| j % 2 != *team && self.alive(j)));
    }
    pub(super) fn resolve(&mut self, p: Pending) {
        let i = p.source;
        let pos = p.target;
        let mut discard = p.card;
        let mut success = false;
        if self.alive(i) {
            match p.action {
                Action::Hit => {
                    if let Some(t) = self.at(pos)
                        && self.reaches(i, pos)
                        && self.pieces[t].owner % 2 != p.owner % 2
                    {
                        self.duel(i, t);
                        success = true
                    }
                }
                Action::Place(c) => {
                    if self.at(pos).is_none() && self.has_space(c, pos) {
                        match self.cards[c].kind {
                            Kind::Unit {
                                muster: Some(m), ..
                            } => self.sites.push(muster::Site {
                                owner: p.owner,
                                card: c,
                                pos,
                                turns: m.turns,
                            }),
                            Kind::Unit { .. } => self.summon(p.owner, c, pos),
                            Kind::Building { .. } => self.buildings.push(Building {
                                pos,
                                card: c,
                                used: false,
                            }),
                            _ => unreachable!("only Units and Buildings are placed"),
                        }
                        discard = None;
                        success = true
                    }
                }
                Action::Equip(c) => {
                    if let Some(t) = self.at(pos)
                        && let Kind::Item { range, targets, .. } = self.cards[c].kind
                        && self.pieces[t].owner % 2 == p.owner % 2
                        && self.pieces[i].pos.distance(pos) <= range
                        && targets.accepts(self.pieces[t].unit.is_none())
                    {
                        self.pieces[t].equip(c, self.cards);
                        discard = None;
                        success = true
                    }
                }
                Action::Cast(e, range) => {
                    if let Some(t) = self.at(pos)
                        && self.validate_effect(i, pos, e, range).is_ok()
                    {
                        self.cast(i, t, e, range);
                        success = true
                    }
                }
            }
        }
        if success {
            let stats = &mut self.players[p.owner].stats;
            if !self.stack.is_empty() {
                stats.responses += 1;
            }
            if let Some(c) = p.card {
                match self.cards[c].kind {
                    Kind::Spell { .. } => stats.spells += 1,
                    Kind::Building { .. } => stats.buildings += 1,
                    _ => {}
                }
            }
        }
        if let Some(c) = discard {
            self.players[p.owner].discard.push(c)
        }
        self.cleanup();
        self.recap = format!(
            "{} · {}",
            p.name,
            if success {
                "resolved"
            } else {
                "target or source lost"
            }
        );
    }
}
