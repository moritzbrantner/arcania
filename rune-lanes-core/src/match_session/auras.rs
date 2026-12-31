use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::{
    BuildingEffect, HexBoard, HexCoord, MatchState, PieceView, RecordedReplayFrame, ReplayEvent,
    Side, apply_ap_delta, card_interactions,
};

/// The part of a piece's attack, Unit armor and action points that it has from
/// Building auras. It is included in the piece's stats, so the board shows and
/// the rules use the same numbers.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AuraBonus {
    attack: i32,
    armor: i32,
    max_ap: i8,
}

impl MatchState {
    /// Gives every piece the bonus of the auras it stands in now and takes back
    /// the bonus of those it left, as Arcania's cleanup does. A Unit whose last
    /// armor came from an aura is destroyed. That can end another aura, so this
    /// repeats until nothing changes.
    pub(super) fn settle_auras(
        &mut self,
        frames: &mut Vec<RecordedReplayFrame>,
        action_index: Option<u32>,
    ) {
        if !self.ruleset.turn.aura_bonus_in_stats {
            return;
        }
        loop {
            // Buildings are permanent, so without an aura Building no piece has a bonus.
            if !self
                .board
                .buildings
                .iter()
                .any(|building| matches!(building.effect, BuildingEffect::AuraStatBonus { .. }))
            {
                return;
            }
            self.apply_auras(frames, action_index);
            if self.remove_dead_units(frames, action_index).is_empty() {
                return;
            }
        }
    }

    /// A piece as the rules see it. Matches recorded before auras became part
    /// of a piece's stats keep their results: there the rules add an aura's
    /// attack here and use none of its armor or action points.
    pub(super) fn rules_piece_view(&self, mut piece: PieceView) -> PieceView {
        if !self.ruleset.turn.aura_bonus_in_stats {
            let bonus = self.aura_bonus_at(piece.side, piece.position, piece.is_hero);
            piece.attack = piece.attack.saturating_add(bonus.attack).max(0);
        }
        piece
    }

    /// The board as players see it. Matches recorded before auras became part
    /// of a piece's stats keep their results: there the board adds the auras
    /// to the Units it shows, including armor and action points that the rules
    /// do not use.
    pub(super) fn public_board(&self) -> HexBoard {
        let mut board = self.board.clone();
        if !self.ruleset.turn.aura_bonus_in_stats {
            for unit in &mut board.units {
                let bonus = self.aura_bonus_at(unit.side, unit.position, false);
                unit.attack = unit.attack.saturating_add(bonus.attack).max(0);
                unit.armor = unit.armor.saturating_add(bonus.armor).max(1);
                unit.max_armor = unit.max_armor.saturating_add(bonus.armor).max(1);
                apply_ap_delta(&mut unit.ap_remaining, &mut unit.max_ap, bonus.max_ap);
            }
        }
        board
    }

    fn apply_auras(&mut self, frames: &mut Vec<RecordedReplayFrame>, action_index: Option<u32>) {
        let heroes = self
            .participants()
            .into_iter()
            .filter(|participant| !participant.knocked_out)
            .map(|participant| (&participant.hero.id, participant.side, true));
        let units = self
            .board
            .units
            .iter()
            .map(|unit| (&unit.id, unit.side, false));
        let pieces: Vec<_> = heroes
            .chain(units)
            .map(|(id, side, is_hero)| (id.clone(), side, is_hero))
            .collect();

        // Pieces that left the board drop out of the map here.
        let mut auras = BTreeMap::new();
        for (piece_id, side, is_hero) in pieces {
            let had = self.auras.get(&piece_id).copied().unwrap_or_default();
            let has = self.set_piece_aura(&piece_id, side, is_hero, had);
            if has != had {
                self.record_replay_frame(
                    frames,
                    action_index,
                    ReplayEvent::PieceBuffed {
                        side,
                        piece_id: piece_id.clone(),
                        attack_delta: has.attack - had.attack,
                        armor_delta: has.armor - had.armor,
                    },
                );
            }
            if has != AuraBonus::default() {
                auras.insert(piece_id, has);
            }
        }
        self.auras = auras;
    }

    /// Moves a piece's stats from the aura bonus it `had` to the one its
    /// position gives it now, and returns the bonus its stats then include.
    /// Attack and action points stop at zero, so that can be less than the
    /// auras ask for.
    fn set_piece_aura(
        &mut self,
        piece_id: &str,
        side: Side,
        is_hero: bool,
        had: AuraBonus,
    ) -> AuraBonus {
        if is_hero {
            let hero = &self.player_ref(side).hero;
            let wanted = self.aura_bonus_at(side, hero.position, true);
            let hero = &mut self.player_mut(side).hero;
            return AuraBonus {
                attack: shift_attack(&mut hero.attack, had.attack, wanted.attack),
                // Armor is Unit armor. An aura gives a Hero none.
                armor: 0,
                max_ap: shift_max_ap(
                    &mut hero.ap_remaining,
                    &mut hero.max_ap,
                    had.max_ap,
                    wanted.max_ap,
                ),
            };
        }
        let Some(index) = self.board.units.iter().position(|unit| unit.id == piece_id) else {
            return AuraBonus::default();
        };
        let wanted = self.aura_bonus_at(side, self.board.units[index].position, false);
        let unit = &mut self.board.units[index];
        // Armor is not held at 1: a Unit that loses its last armor with an aura is destroyed.
        let armor_delta = wanted.armor - had.armor;
        unit.armor = unit.armor.saturating_add(armor_delta);
        unit.max_armor = unit.max_armor.saturating_add(armor_delta);
        AuraBonus {
            attack: shift_attack(&mut unit.attack, had.attack, wanted.attack),
            armor: wanted.armor,
            max_ap: shift_max_ap(
                &mut unit.ap_remaining,
                &mut unit.max_ap,
                had.max_ap,
                wanted.max_ap,
            ),
        }
    }

    /// The sum of the auras of all Buildings in range that the piece's Team occupies.
    fn aura_bonus_at(&self, side: Side, position: HexCoord, is_hero: bool) -> AuraBonus {
        let mut bonus = AuraBonus::default();
        for building in &self.board.buildings {
            let BuildingEffect::AuraStatBonus {
                range,
                targets,
                attack,
                armor,
                max_ap,
            } = building.effect
            else {
                continue;
            };
            if building.position.distance(position) > i32::from(range)
                || !card_interactions::target_policy_allows(targets, is_hero)
                || self
                    .building_occupant_side(building.position)
                    .map(Side::team)
                    != Some(side.team())
            {
                continue;
            }
            bonus.attack = bonus.attack.saturating_add(attack);
            bonus.armor = bonus.armor.saturating_add(armor);
            bonus.max_ap = bonus.max_ap.saturating_add(max_ap);
        }
        bonus
    }
}

fn shift_attack(attack: &mut i32, had: i32, wanted: i32) -> i32 {
    let shifted = attack.saturating_add(wanted - had).max(0);
    let has = had + (shifted - *attack);
    *attack = shifted;
    has
}

fn shift_max_ap(ap_remaining: &mut u8, max_ap: &mut u8, had: i8, wanted: i8) -> i8 {
    let before = i16::from(*max_ap);
    apply_ap_delta(ap_remaining, max_ap, wanted.saturating_sub(had));
    // The change is at most the i8 delta that was asked for.
    had + (i16::from(*max_ap) - before) as i8
}
