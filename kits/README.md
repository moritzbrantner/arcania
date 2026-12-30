# The models

What Arcania shows from Blender is made here, and only Arcania uses it.

| Kit | What it is | Built by |
| --- | --- | --- |
| [`arcania-board`](arcania-board.md) | painted miniatures in parts, beasts and engines with their movements, buildings, wells, marks and the terrace | `arcania-board.ts` |

The recipes are in `recipes/`, the finished models in `../assets/kits/<name>`. Nobody needs Blender to build or play the game.

## Changing a model

[asset-tooling](https://github.com/moritzbrantner/asset-tooling) is the tool: a checkout beside this repository, with `bun install` done, Blender (`mise run setup:blender` there) and KTX-Software's `ktx`.

```sh
ASSET_TOOLING_BLENDER=<blender> bun kits/arcania-board.ts
```

That builds in `target/kits/arcania-board`, checks what the kit may cost, and writes `assets/kits/arcania-board`. Commit the recipe and the models together. Files there are named by their contents, so a changed piece adds only itself. Do not commit pictures of the models.

`ASSET_TOOLING_BLENDER=<blender> bun test --timeout 120000 kits/test/<name>.test.ts` builds a kit and checks it. CI does not run it.

The people's movements are cut from asset-tooling's published humanoid animation kit; the beasts' are made in `arcania-creatures.ts`. The game loads single files, so `assets/kits` holds those and not the whole bundle. `tidefall_figures.py` and `tidefall_shapes.py` are copies from another game's kit, used here for their shapes and paint.
