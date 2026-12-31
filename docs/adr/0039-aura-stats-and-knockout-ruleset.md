# ADR 0039: Building auras are part of a piece's stats, and a Knockout cancels pending actions

## Status

Accepted.

## Context

Two rules of hosted Rune Lanes gave results that contradicted what players were shown or told (issues #455 and #456):

- The board added a Building aura's armor and action points to the Units it showed, but the rules used only the aura's attack. A Unit with 2 armor next to an occupied Stone Bastion showed 3, took 2 damage and was destroyed.
- In a 2v2 match, an action that a Participant had on the action stack still resolved after that Participant was knocked out. A Unit card left a Unit on the board that nobody could ever move.

## Decision

New matches use two typed turn rules, both on in the current ruleset:

- `aura_bonus_in_stats`: a Building aura is part of a piece's attack, Unit armor and action points while it applies. The bonus is added while the piece is in range of a Building its Team occupies, and taken back when it leaves the range or the Building is no longer occupied. A Unit that loses its last armor this way is destroyed. This is the rule Arcania already has. The board shows the stored stats and adds nothing of its own. An aura gives a Hero attack and action points but no armor.
- `knockout_cancels_pending_actions`: nothing a knocked-out Participant still has on the action stack resolves. A card it played stays in its discard pile and the Mana stays spent, as for any card that cannot resolve. This is also what Arcania does.

The stats of every piece are settled after each action that resolves and after each Knockout. A match records which bonus each piece's stats include, so a saved match does not add it twice.

## Compatibility

Changed behaviour gets a new ruleset version. The ruleset that added Card play in the Movement Phase is frozen as `MOVEMENT_CARD_RULESET` and keeps its fingerprint. Matches pinned to it or to the legacy ruleset keep their results: the board there still adds auras to the Units it shows, the rules still use only the aura's attack, and pending actions of a knocked-out Participant still resolve. Their event streams and replays are not rewritten.

## Consequences

- The earlier display-only aura calculation stays in the core for the two earlier rulesets.
- Replays of new matches show a stat change when a piece enters or leaves an aura.
- A Hero still gets no armor from an aura that offers it.
