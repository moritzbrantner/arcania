# Arcania's board is drawn from one kit of parts

The board of Arcania shows painted miniatures, buildings and a terrace over the gorge. This replaces the board presentation of [ADR 0030](0030-arcania.md#board-presentation), whose figures were cylinders. The rules, the Hex buttons, their labels and the camera's framing stay as they were. The hosted client's `Board3D` is not affected.

## One kit, no colours in it

The models are the kit `arcania-board`: the recipes in [`kits/`](../../kits/README.md), the seven files the game loads in `assets/kits/arcania-board/`. The build bundles them from there, and the offline file carries them inside. They are about 3 MB.

Until 2026-12-30 they were a release of asset-tooling that a script downloaded. The owner then decided that models only one game uses live in that game ("I think we shouldn't commit models to asset-tooling anymore, because it will bloat the repo"; asked whether the existing kits should move as well: "Yes"). asset-tooling stays the tool that runs the recipes.

A piece names colour slots, not colours. `kit.ts` merges the pieces of a figure into one mesh and paints the slots, so a figure is one draw call and a new Card needs no new download.

## Who stands on the board

`cast.ts` is the only place that knows Cards by name. Every Unit has an entry: its family of body, what it holds and wears, its colours, its size, how it stands and what it strikes with.

| Family | Body | Told apart by |
| --- | --- | --- |
| Heroes | robe, plate, coat or bare chest | a head of their own after the painted portrait, weapon, cloak |
| Soldiers | plate and tabard | helm, crest, weapon, shield |
| Fighters | jerkin, or a bare chest | blades, axe, hammer, fists |
| Mages and healers | robe and stole | hat, veil or hair, staff, lantern, wings |
| Hunters and travellers | long coat | hood, hat or turban, bow, pack |
| Golems and constructs | boulders, or riveted plate | what grows on their backs, size |
| Spirits and fiends | small, winged, hovering | wings, horns |
| Beasts | 15 animals and monsters | flames, frost, a ram |
| Engines | ballista, trebuchet, cannon | |

A Unit without an entry gets the look of a family from its numbers (`stranger`), and a Building without one the model of what it does. Buildings and the elements of Spells work the same way.

The side is always on the figure: the ring round its base, its tabard, stole, collar or saddle cloth. Seats 1 and 3 are teal and blue, seats 2 and 4 orange and rose, and the second seat of a team has a broken ring. The ring is also the figure's life, and it glows while the piece can still act.

## What happened

The rules send states. `story.ts` compares two views that follow one another and says what happened between them: who struck whom, what a Spell was made of, who was pushed. It decides nothing. For this the projection of a pending effect names the piece that acts (`source`), which both players may know. Anything else, such as a reload or a match that jumps, is shown as it stands.

`stage.ts` puts these beats in an order one can watch. The buttons never wait for it.

## When it stands still

With reduced motion the board starts in 2D as before. Somebody who then chooses 3D, and a browser that draws without a graphics card, get the same models without motion: a picture is drawn only when something changes. Without the models or without WebGL the game goes on in 2D.

## The ground means nothing

The rules know one kind of Hex, so paving, moss and meadow are only looks. Wells and Buildings are models that leave the middle of their Hex to whoever occupies it. A Well shows its bonus, and its crystals circle whoever holds it.
