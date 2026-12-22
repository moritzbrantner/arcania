use std::error::Error;
use std::fmt;

use serde::ser::SerializeStruct;
use serde::{Deserialize, Serialize};

use super::{CardSummary, MatchMode};
use crate::rules::CURRENT_RULESET;

#[derive(Clone, Debug)]
pub struct MatchState {
    pub(crate) ruleset: crate::rules::RuneLanesRuleset,
    pub mode: MatchMode,
    pub round: u32,
    pub phase: Phase,
    pub active_side: Side,
    pub priority_side: Option<Side>,
    pub player: PlayerState,
    pub opponent: PlayerState,
    pub player_two: Option<PlayerState>,
    pub opponent_two: Option<PlayerState>,
    pub board: HexBoard,
    pub action_stack: Vec<StackItem>,
    pub log: Vec<String>,
    pub winner: Option<Side>,
    pub(super) priority_passes: Vec<Side>,
    pub(super) next_stack_item_id: u32,
    pub(super) next_unit_id: u32,
    pub(super) next_item_id: u32,
    pub(super) next_building_id: u32,
    /// Set only on the throwaway clone of a command legality check, whose replay
    /// frames are discarded, so it does not serialize a snapshot per event.
    pub(super) skip_replay_frames: bool,
}

pub const MAX_CARRIED_ITEMS: usize = crate::rules::CURRENT_RULESET.turn.max_carried_items as usize;

impl Serialize for MatchState {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("MatchState", 14)?;
        state.serialize_field("mode", &self.mode)?;
        state.serialize_field("format", &self.format())?;
        state.serialize_field("round", &self.round)?;
        state.serialize_field("phase", &self.phase)?;
        state.serialize_field("activeSide", &self.active_side)?;
        state.serialize_field("prioritySide", &self.priority_side)?;
        state.serialize_field(
            "player",
            &PublicPlayerState {
                player: &self.player,
                expose_hand: true,
            },
        )?;
        state.serialize_field(
            "opponent",
            &PublicPlayerState {
                player: &self.opponent,
                expose_hand: false,
            },
        )?;
        if let Some(player_two) = &self.player_two {
            state.serialize_field(
                "playerTwo",
                &PublicPlayerState {
                    player: player_two,
                    expose_hand: false,
                },
            )?;
        }
        if let Some(opponent_two) = &self.opponent_two {
            state.serialize_field(
                "opponentTwo",
                &PublicPlayerState {
                    player: opponent_two,
                    expose_hand: false,
                },
            )?;
        }
        state.serialize_field(
            "participants",
            &self.public_participants_for_side(Side::Player),
        )?;
        state.serialize_field("board", &self.public_board())?;
        state.serialize_field("actionStack", &self.action_stack)?;
        state.serialize_field("log", &self.log)?;
        state.serialize_field("winner", &self.winner)?;
        state.end()
    }
}

struct PublicPlayerState<'a> {
    player: &'a PlayerState,
    expose_hand: bool,
}

impl Serialize for PublicPlayerState<'_> {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let field_count = if self.expose_hand { 11 } else { 10 };
        let mut state = serializer.serialize_struct("PlayerState", field_count)?;
        state.serialize_field("side", &self.player.side)?;
        state.serialize_field("team", &self.player.side.team())?;
        state.serialize_field("knockedOut", &self.player.knocked_out)?;
        state.serialize_field("mana", &self.player.mana)?;
        state.serialize_field("maxMana", &self.player.max_mana)?;
        state.serialize_field("hero", &self.player.hero)?;
        state.serialize_field("progression", &self.player.progression)?;
        if self.expose_hand {
            state.serialize_field("hand", &self.player.hand)?;
        }
        state.serialize_field("handCount", &self.player.hand.len())?;
        state.serialize_field("deckCount", &self.player.deck_count)?;
        state.serialize_field("discardCount", &self.player.discard_count)?;
        state.end()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[serde(alias = "planning")]
    Movement,
    Attack,
    CardPlay,
    MatchOver,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Player,
    Opponent,
    PlayerTwo,
    OpponentTwo,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Team {
    Player,
    Opponent,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerState {
    pub side: Side,
    #[serde(default)]
    pub knocked_out: bool,
    pub mana: u8,
    pub max_mana: u8,
    pub hero: Hero,
    #[serde(default)]
    pub progression: MatchProgressionLoadout,
    pub hand: Vec<Card>,
    pub deck_count: usize,
    pub discard_count: usize,
    pub(crate) deck: Vec<Card>,
    pub(crate) discard: Vec<Card>,
    pub(super) rng_seed: u64,
    pub(super) has_started_first_turn: bool,
    #[serde(default)]
    pub(super) summoned_unit_count: u32,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchProgressionLoadout {
    #[serde(default)]
    pub rune_ids: Vec<String>,
    #[serde(default)]
    pub skill_ids: Vec<String>,
    #[serde(default)]
    pub effects: MatchProgressionEffects,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchProgressionEffects {
    #[serde(default)]
    pub max_hp_delta: i32,
    #[serde(default)]
    pub attack_delta: i32,
    #[serde(default)]
    pub max_ap_delta: i8,
    #[serde(default)]
    pub mana_delta: i8,
    #[serde(default)]
    pub opening_hand_delta: u8,
    #[serde(default)]
    pub summoned_unit_armor_delta: i32,
    #[serde(default)]
    pub first_summoned_unit_armor_delta: i32,
    #[serde(default)]
    pub spell_damage_delta: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hero {
    pub id: String,
    pub side: Side,
    #[serde(default)]
    pub knocked_out: bool,
    #[serde(default)]
    pub hero_type: HeroType,
    pub hp: i32,
    pub max_hp: i32,
    #[serde(default)]
    pub shield: i32,
    pub attack: i32,
    #[serde(default = "default_attack_range")]
    pub attack_range: u8,
    pub position: HexCoord,
    pub ap_remaining: u8,
    pub max_ap: u8,
    pub has_attacked: bool,
    #[serde(default)]
    pub items: Vec<CarriedItem>,
    #[serde(default)]
    pub stat_markers: Vec<StatMarker>,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HeroType {
    #[default]
    Runekeeper,
    Pyromancer,
    Chronomancer,
    Warden,
    Battlemage,
    Barbarian,
    Archer,
    Builder,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HexBoard {
    pub radius: i32,
    pub tiles: Vec<HexTile>,
    #[serde(default)]
    pub mana_sources: Vec<HexCoord>,
    #[serde(default)]
    pub buildings: Vec<Building>,
    pub units: Vec<Unit>,
    #[serde(default)]
    pub dropped_items: Vec<DroppedItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HexTile {
    pub coord: HexCoord,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct HexCoord {
    pub q: i32,
    pub r: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Unit {
    pub id: String,
    pub side: Side,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template_id: Option<String>,
    pub attack: i32,
    #[serde(default = "default_attack_range")]
    pub attack_range: u8,
    pub armor: i32,
    pub max_armor: i32,
    pub position: HexCoord,
    pub ap_remaining: u8,
    pub max_ap: u8,
    pub has_attacked: bool,
    #[serde(default)]
    pub items: Vec<CarriedItem>,
    #[serde(default)]
    pub stat_markers: Vec<StatMarker>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CarriedItem {
    pub id: String,
    pub template_id: String,
    pub name: String,
    pub passive: ItemPassiveEffect,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active: Option<ItemActiveEffect>,
    #[serde(default)]
    pub active_used_this_turn: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatMarker {
    pub id: String,
    pub source_item_id: String,
    pub attack: i32,
    pub armor: i32,
    pub max_ap: i8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedItem {
    pub id: String,
    pub position: HexCoord,
    pub item: CarriedItem,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Building {
    pub id: String,
    pub template_id: String,
    pub name: String,
    pub position: HexCoord,
    pub effect: BuildingEffect,
    #[serde(default)]
    pub activated_this_turn: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub id: String,
    pub template_id: String,
    pub name: String,
    pub rarity: Rarity,
    pub cost: u8,
    pub text: String,
    pub kind: CardKind,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Rarity {
    Basic,
    Advanced,
    Rare,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CardKind {
    Unit {
        attack: i32,
        armor: i32,
        max_ap: u8,
        /// Effect steps that run when this Unit enters the board and when its
        /// card is played; at most one hook per [`CardHookEvent`].
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        hooks: Vec<CardHook>,
    },
    Spell {
        range: u8,
        #[serde(default)]
        priority: u8,
        effect: SpellEffect,
    },
    Item {
        range: u8,
        #[serde(default = "default_item_targets")]
        targets: BuffTargetPolicy,
        passive: ItemPassiveEffect,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        active: Option<ItemActiveEffect>,
    },
    Building {
        effect: BuildingEffect,
    },
    ManaSource,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BuffTargetPolicy {
    UnitsOnly,
    HeroesOnly,
    UnitsAndHeroes,
}

fn default_item_targets() -> BuffTargetPolicy {
    BuffTargetPolicy::UnitsOnly
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BuildingEffect {
    TurnStartMana {
        amount: u8,
    },
    AuraStatBonus {
        range: u8,
        targets: BuffTargetPolicy,
        attack: i32,
        armor: i32,
        max_ap: i8,
    },
    ActivatedDamageLine {
        range: u8,
        amount: i32,
    },
    ActivatedHeal {
        range: u8,
        amount: i32,
        targets: BuffTargetPolicy,
    },
    ActivatedStatBonus {
        range: u8,
        targets: BuffTargetPolicy,
        attack: i32,
        armor: i32,
        max_ap: i8,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SpellEffect {
    Heal {
        amount: i32,
    },
    Buff {
        attack: i32,
        armor: i32,
    },
    StatBuff {
        attack: i32,
        armor: i32,
        #[serde(alias = "max_ap")]
        max_ap: i8,
        targets: BuffTargetPolicy,
    },
    Damage {
        amount: i32,
    },
    Draw {
        amount: u8,
    },
    AreaDamage {
        amount: i32,
        radius: u8,
    },
    LineDamage {
        amount: i32,
    },
    /// Ordered composition of primitive effects; steps resolve strictly in list
    /// order. Each step picks its target with an [`EffectTargetSelector`] and may
    /// be gated by an [`EffectCondition`]. Draw steps are caster-scoped.
    /// At most [`MAX_SPELL_EFFECT_SEQUENCE_STEPS`] steps and no nested sequences:
    /// validation rejects anything else and the core never executes it.
    Sequence {
        steps: Vec<EffectStep>,
    },
}

/// Upper bound on steps in one [`SpellEffect::Sequence`].
pub const MAX_SPELL_EFFECT_SEQUENCE_STEPS: usize = 8;

/// One step of an effect sequence: a primitive effect plus which piece it acts
/// on and when it runs. Serializes flat, so `{"type": "damage", "amount": 2}`
/// is an unconditional step on the chosen target.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectStep {
    #[serde(flatten)]
    pub effect: SpellEffect,
    #[serde(default, skip_serializing_if = "EffectTargetSelector::is_chosen")]
    pub selector: EffectTargetSelector,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<EffectCondition>,
}

impl EffectStep {
    /// Acts on `selector` instead of the chosen target.
    pub fn with_selector(mut self, selector: EffectTargetSelector) -> Self {
        self.selector = selector;
        self
    }

    /// Runs only when `condition` holds as the step is about to resolve.
    pub fn when(mut self, condition: EffectCondition) -> Self {
        self.condition = Some(condition);
        self
    }

    /// Whether this step acts on the Spell's chosen target. Draw steps always
    /// act for the caster, whatever their selector says.
    pub fn acts_on_chosen_target(&self) -> bool {
        self.selector == EffectTargetSelector::Chosen
            && !matches!(self.effect, SpellEffect::Draw { .. })
    }
}

impl From<SpellEffect> for EffectStep {
    /// An unconditional step on the chosen target.
    fn from(effect: SpellEffect) -> Self {
        Self {
            effect,
            selector: EffectTargetSelector::Chosen,
            condition: None,
        }
    }
}

/// Which piece an effect step acts on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EffectTargetSelector {
    /// The one piece chosen when the Spell is played.
    #[default]
    Chosen,
    /// The casting side's own Hero.
    CasterHero,
}

impl EffectTargetSelector {
    fn is_chosen(&self) -> bool {
        *self == Self::Chosen
    }
}

/// A check on the Spell's chosen target, made as its step is about to resolve,
/// so it sees the results of the steps before it. A step whose condition fails
/// is skipped.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", deny_unknown_fields, rename_all = "camelCase")]
pub enum EffectCondition {
    /// The chosen target is a Hero.
    TargetIsHero,
    /// The chosen target is a Unit.
    TargetIsUnit,
    /// The chosen target is on the board below its max Unit armor or Hero HP.
    TargetDamaged,
    /// The chosen target has left the board (destroyed or knocked out).
    TargetDestroyed,
}

impl EffectCondition {
    /// Whether a chosen target of this class can ever meet the condition. The
    /// damaged/destroyed checks depend on resolution, so any class may meet them.
    pub fn admits_target_class(self, is_hero: bool) -> bool {
        match self {
            Self::TargetIsHero => is_hero,
            Self::TargetIsUnit => !is_hero,
            Self::TargetDamaged | Self::TargetDestroyed => true,
        }
    }
}

impl SpellEffect {
    /// Steps of a well-formed sequence: non-empty, bounded, and flat.
    pub fn bounded_sequence_steps(&self) -> Option<&[EffectStep]> {
        let Self::Sequence { steps } = self else {
            return None;
        };
        bounded_effect_steps(steps)
    }
}

/// `steps` when they are non-empty, at most [`MAX_SPELL_EFFECT_SEQUENCE_STEPS`]
/// long and contain no nested sequence.
pub(crate) fn bounded_effect_steps(steps: &[EffectStep]) -> Option<&[EffectStep]> {
    (!steps.is_empty()
        && steps.len() <= MAX_SPELL_EFFECT_SEQUENCE_STEPS
        && !steps
            .iter()
            .any(|step| matches!(step.effect, SpellEffect::Sequence { .. })))
    .then_some(steps)
}

/// When a Unit card's hook runs. Both run as the Unit card resolves, after the
/// Unit entered the board: first the summon hook, then the play hook. A Unit
/// card that cannot resolve runs neither. Summon hooks are meant to also run
/// for Units that enter without being played from hand; play hooks never do.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CardHookEvent {
    Summon,
    Play,
}

impl CardHookEvent {
    /// The order a resolving Unit card runs its hooks in.
    pub const RESOLUTION_ORDER: [Self; 2] = [Self::Summon, Self::Play];
}

/// Ordered effect steps a Unit card runs on `on`. Steps follow the
/// [`SpellEffect::Sequence`] rules with the summoned Unit, the hook's subject,
/// in place of the Spell's chosen target: the `chosen` selector acts on that
/// Unit and step conditions check it. Steps can only heal, buff or draw, so a
/// hook never summons, plays a card or fires another hook.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CardHook {
    pub on: CardHookEvent,
    pub steps: Vec<EffectStep>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ItemPassiveEffect {
    StatBonus {
        attack: i32,
        armor: i32,
        #[serde(alias = "max_ap")]
        max_ap: i8,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ItemActiveEffect {
    HealCarrier {
        amount: i32,
        #[serde(default)]
        priority: u8,
    },
    DamageTarget {
        amount: i32,
        range: u8,
        #[serde(default)]
        priority: u8,
    },
    Draw {
        amount: u8,
        #[serde(default)]
        priority: u8,
    },
    StatMarker {
        attack: i32,
        armor: i32,
        #[serde(alias = "max_ap")]
        max_ap: i8,
        #[serde(default)]
        priority: u8,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MatchActionRequest {
    PlayCard {
        card_id: String,
        target: ActionTarget,
    },
    MovePiece {
        piece_id: String,
        to: HexCoord,
    },
    Attack {
        attacker_id: String,
        target_id: String,
    },
    ActivateItem {
        #[serde(alias = "unitId")]
        carrier_id: String,
        item_id: String,
        #[serde(default)]
        target: Option<ActionTarget>,
    },
    ActivateBuilding {
        building_id: String,
    },
    StartAttackPhase,
    StartCardPlay,
    EndTurn,
    PassPriority,
    AdvanceAi,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AiAdvanceOutcome {
    ActionApplied,
    PriorityPassed,
    FinishedTurn,
    IllegalIntent { reason: String },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ActionTarget {
    Hex { coord: HexCoord },
    Piece { piece_id: String },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MatchError {
    MatchOver,
    NotActiveSide,
    NotPrioritySide,
    CardNotFound,
    NotEnoughMana,
    NoActionPoints,
    InvalidHex,
    OccupiedHex,
    InvalidTarget,
    PieceNotFound,
    NotYourPiece,
    NotAdjacent,
    AlreadyAttacked,
    ItemNotFound,
    ItemExhausted,
    BuildingNotFound,
    BuildingExhausted,
    StackPending,
    EmptyStack,
    PriorityTooLow,
    WrongPhase,
    AiUnavailable,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StackItem {
    pub id: String,
    pub side: Side,
    pub priority: u8,
    pub action: StackAction,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum StackAction {
    PlayUnit {
        card: CardSummary,
        coord: HexCoord,
    },
    CastSpell {
        card: CardSummary,
        target_id: String,
    },
    MovePiece {
        piece_id: String,
        from: HexCoord,
        to: HexCoord,
    },
    Attack {
        attacker_id: String,
        target_id: String,
    },
    EquipItem {
        card: CardSummary,
        #[serde(alias = "unitId")]
        carrier_id: String,
    },
    BuildManaSource {
        card: CardSummary,
        coord: HexCoord,
    },
    BuildBuilding {
        card: CardSummary,
        coord: HexCoord,
    },
    ActivateItem {
        #[serde(alias = "unitId")]
        carrier_id: String,
        item_id: String,
        #[serde(default)]
        target: Option<ActionTarget>,
    },
    ActivateBuilding {
        building_id: String,
        occupant_id: String,
    },
}

#[derive(Clone, Debug)]
pub(crate) struct PieceView {
    pub(crate) id: String,
    pub(crate) side: Side,
    pub(crate) position: HexCoord,
    pub(crate) attack: i32,
    pub(crate) attack_range: u8,
    pub(crate) ap_remaining: u8,
    pub(crate) has_attacked: bool,
    pub(crate) is_hero: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct DestroyedUnit {
    pub(crate) side: Side,
    pub(crate) unit_id: String,
}

#[derive(Clone, Copy)]
pub(crate) struct StatBonus {
    pub(crate) attack: i32,
    pub(crate) armor: i32,
    pub(crate) max_ap: i8,
    pub(crate) targets: BuffTargetPolicy,
}

impl fmt::Display for MatchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self {
            Self::MatchOver => "the match is over",
            Self::NotActiveSide => "it is not your turn",
            Self::NotPrioritySide => "you do not have priority",
            Self::CardNotFound => "card is no longer in hand",
            Self::NotEnoughMana => "not enough mana",
            Self::NoActionPoints => "not enough action points",
            Self::InvalidHex => "that hex is not on the board",
            Self::OccupiedHex => "that hex is occupied",
            Self::InvalidTarget => "that target is not legal",
            Self::PieceNotFound => "piece not found",
            Self::NotYourPiece => "that piece is not yours",
            Self::NotAdjacent => "target is not adjacent",
            Self::AlreadyAttacked => "that piece has already attacked this turn",
            Self::ItemNotFound => "item not found",
            Self::ItemExhausted => "that item has already been activated this turn",
            Self::BuildingNotFound => "building not found",
            Self::BuildingExhausted => "that building has already been activated this turn",
            Self::StackPending => "resolve the stack before taking that action",
            Self::EmptyStack => "there are no pending actions to resolve",
            Self::PriorityTooLow => "spell priority must be greater than the pending action",
            Self::WrongPhase => "that action is not available in this phase",
            Self::AiUnavailable => "the AI is not ready to act",
        };

        f.write_str(message)
    }
}

impl Error for MatchError {}

fn default_attack_range() -> u8 {
    CURRENT_RULESET.turn.default_attack_range
}

impl Side {
    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Player => "Player 1",
            Self::Opponent => "Opponent",
            Self::PlayerTwo => "Player 2",
            Self::OpponentTwo => "Opponent 2",
        }
    }

    pub fn opponent(self) -> Self {
        match self {
            Self::Player => Self::Opponent,
            Self::Opponent => Self::Player,
            Self::PlayerTwo => Self::OpponentTwo,
            Self::OpponentTwo => Self::PlayerTwo,
        }
    }

    pub fn team(self) -> Team {
        match self {
            Self::Player | Self::PlayerTwo => Team::Player,
            Self::Opponent | Self::OpponentTwo => Team::Opponent,
        }
    }

    pub fn opposing_team(self) -> Team {
        match self.team() {
            Team::Player => Team::Opponent,
            Team::Opponent => Team::Player,
        }
    }
}

impl Side {
    pub fn card_prefix(self) -> &'static str {
        match self {
            Self::Player => "p",
            Self::Opponent => "o",
            Self::PlayerTwo => "p2",
            Self::OpponentTwo => "o2",
        }
    }

    pub fn label_for_response(self) -> &'static str {
        match self {
            Self::Player => "Player 1",
            Self::Opponent => "Opponent 1",
            Self::PlayerTwo => "Player 2",
            Self::OpponentTwo => "Opponent 2",
        }
    }
}
