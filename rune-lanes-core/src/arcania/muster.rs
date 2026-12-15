use super::*;

#[derive(Clone, Serialize)]
pub(super) struct Site {
    pub owner: usize,
    pub pos: Hex,
    pub card: usize,
    pub turns: u8,
}

impl Game {
    fn open(&self, pos: Hex) -> bool {
        pos.distance(Hex::default()) <= self.radius
            && !self.blocked.contains(&pos)
            && self.at(pos).is_none()
    }

    pub(super) fn landing(&self, from: Hex, target: Hex, pull: bool) -> Option<Hex> {
        let next = target.step(from.ray(target)?, if pull { -1 } else { 1 });
        self.open(next).then_some(next)
    }

    pub(super) fn meets(&self, t: usize, condition: Condition) -> bool {
        let target = &self.pieces[t];
        let nearby = self
            .pieces
            .iter()
            .filter(|p| p.hp > 0 && p.pos.distance(target.pos) == 1);
        match condition {
            Condition::Isolated => !nearby.clone().any(|p| p.owner % 2 == target.owner % 2),
            Condition::Flanked => nearby.filter(|p| p.owner % 2 != target.owner % 2).count() >= 2,
            Condition::OnBuilding => self.building(target.pos).is_some(),
            Condition::Wounded => target.hp < target.max,
            Condition::Rooted => target.rooted > 0,
        }
    }

    pub(super) fn has_space(&self, card: usize, pos: Hex) -> bool {
        let Kind::Unit {
            muster: Some(m), ..
        } = self.cards[card].kind
        else {
            return true;
        };
        let free = |h| self.open(h) && !self.sites.iter().any(|s| s.pos == h);
        free(pos) && DIRS.iter().filter(|&&d| free(pos.step(d, 1))).count() >= m.space
    }

    pub(super) fn advance_sites(&mut self) {
        if self.sites.is_empty() {
            return;
        }
        let mut reports = Vec::new();
        for mut site in std::mem::take(&mut self.sites) {
            if site.owner == self.active {
                site.turns -= 1;
            }
            if site.turns > 0 {
                self.sites.push(site);
                continue;
            }
            let name = &self.cards[site.card].name;
            if self.at(site.pos).is_some() {
                self.players[site.owner].discard.push(site.card);
                reports.push(format!("{name} blocked"));
            } else {
                self.summon(site.owner, site.card, site.pos);
                reports.push(format!("{name} arrived"));
            }
        }
        if !reports.is_empty() {
            self.cleanup();
            self.recap = reports.join(" · ");
        }
    }

    pub(super) fn summon(&mut self, owner: usize, card: usize, pos: Hex) {
        let Kind::Unit {
            attack,
            armor,
            max_ap,
            ranged,
            arrival,
            ..
        } = self.cards[card].kind
        else {
            unreachable!("only Units are summoned")
        };
        self.players[owner].stats.summons += 1;
        let i = self.pieces.len();
        self.pieces.push(Piece {
            owner,
            pos,
            unit: Some(card),
            attack,
            hp: armor,
            max: armor,
            shield: 0,
            ap: max_ap / 2,
            budget: max_ap,
            ranged,
            attacked: false,
            items: vec![],
            markers: vec![],
            rooted: 0,
            aura: Stats::default(),
        });
        self.arrive(i, pos);
        let Some(arrival) = arrival else { return };
        if matches!(arrival, Arrival::Supply) {
            self.players[owner].draw(1, &mut self.seed);
            return;
        }
        for j in 0..i {
            let p = &mut self.pieces[j];
            if p.hp <= 0 || p.pos.distance(pos) != 1 {
                continue;
            }
            let ally = p.owner % 2 == owner % 2;
            match arrival {
                Arrival::Scorch if !ally => self.damage(j, 1),
                Arrival::Bind if !ally => p.rooted = p.rooted.max(1),
                Arrival::Mend if ally => p.hp = (p.hp + 2).min(p.max),
                Arrival::Guard if ally => p.shield += 1,
                _ => {}
            }
        }
    }
}
