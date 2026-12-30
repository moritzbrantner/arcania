import { Tabletop, framing } from "./Tabletop";
import { useCallback, useMemo, useState } from "react";
import { Castle, Diamond, Hourglass, PackageOpen } from "lucide-react";
import type { Card, Catalog, Hex, View } from "./engine";
export function Art({ index }: { index: number }) {
  return (
    <span
      aria-hidden
      className="art"
      style={{
        backgroundPosition:
          ((index % 4) * 100) / 3 +
          "% " +
          (Math.floor(index / 4) * 100) / 3 +
          "%",
      }}
    />
  );
}
export function illustration(card: Card) {
  switch (card.kind.type) {
    case "unit": {
      if (/familiar|runner|hound|pathfinder/.test(card.id)) {
        return 10;
      }
      if (/golem|stone|colossus/.test(card.id)) {
        return 9;
      }
      return /guard|shield|mason|bearer/.test(card.id) ? 11 : 8;
    }
    case "building":
      return 9;
    case "item":
      return 15;
    case "spell": {
      if (card.kind.effect.type === "draw") {
        return 14;
      }
      return /damage/i.test(card.kind.effect?.type ?? "") ? 12 : 13;
    }
  }
}
export const same = (a: Hex, b: Hex) => a[0] === b[0] && a[1] === b[1];
type Props = {
  spatial: boolean;
  onFail: () => void;
  catalog: Catalog;
  v: View;
  selected: Hex | undefined;
  targets: Hex[];
  onHex: (pos: Hex) => void;
};
export function Arena({
  catalog,
  v,
  selected,
  targets,
  onHex,
  spatial,
  onFail,
}: Props) {
  const n = v.radius * 2 + 1;
  const frame = framing(n);
  const pose = useMemo(
    () => ({ v, catalog, selected, targets }),
    [v, catalog, selected, targets],
  );
  // Until the models are here the Hexes show themselves and the portraits.
  const [painted, show] = useState(false);
  const drawn = spatial && painted;
  const ready = useCallback(() => show(true), []);
  const tiles = v.hexes.map((pos, hexIndex) => {
    const [x, y] = pos;
    const entry = v.pieces.find((t) => same(t.piece.pos, pos));
    const piece = entry?.piece;
    const b = v.buildings.find((b) => same(b.pos, pos));
    const building = b && catalog.cards[b.card];
    let design = 0;
    if (piece) {
      design =
        piece.unit === null
          ? v.seats[piece.owner].hero
          : illustration(catalog.cards[piece.unit]);
    }
    return {
      pos,
      hexIndex,
      x,
      y,
      piece,
      design,
      name: entry?.name,
      building: building?.id,
      buildingName: building?.name,
      target: targets.some((t) => same(t, pos)),
      selected: !!selected && same(selected, pos),
      site: v.sites.find((s) => same(s.pos, pos)),
      pending: v.stack.some((t) => same(t.target, pos)),
      drop: v.drops.some((d) => same(d.pos, pos)),
    };
  });
  return (
    <section
      className={[
        "arena",
        spatial && "spatial",
        spatial && !painted && "loading",
      ]
        .filter(Boolean)
        .join(" ")}
      data-board={drawn ? "ready" : undefined}
      style={{
        aspectRatio: spatial ? frame.ratio : 1.1,
        width: "min(100cqw, " + 100 * (spatial ? frame.ratio : 1.1) + "cqh)",
      }}
      aria-label="Hex arena"
    >
      {spatial && (
        <Tabletop
          pose={pose}
          width={frame.width}
          height={frame.height}
          onFail={onFail}
          onReady={ready}
        />
      )}
      {tiles.map(
        ({
          x,
          y,
          pos,
          hexIndex,
          piece: p,
          target,
          building,
          buildingName,
          drop,
          name,
          selected,
          site,
          pending,
          design,
        }) => {
          const classes = [
            "hex",
            building === "mana-well" && "well",
            target && "legal",
            selected && "selected",
            pending && "pending",
            p && "team" + (p.owner % 2),
          ];
          const label = [
            target && "Target",
            name,
            p && "Seat " + (p.owner + 1),
            buildingName,
            site &&
              catalog.cards[site.card].name +
                " muster · Seat " +
                (site.owner + 1) +
                " · " +
                site.turns +
                " left",
            drop && "Dropped Item",
            "Hex " + pos.join(", "),
            p &&
              p.hp +
                " " +
                (p.unit === null ? "HP" : "Unit armor") +
                ", " +
                p.shield +
                " shield, " +
                p.ap +
                " AP, " +
                p.attack +
                " attack",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={pos.join()}
              data-hex={hexIndex}
              className={classes.filter(Boolean).join(" ")}
              aria-label={label}
              title={label}
              onClick={() => onHex(pos)}
              style={
                spatial
                  ? {
                      left: 50 + ((x + y / 2) * 100) / frame.width + "%",
                      top: frame.center + y * frame.step + "%",
                      width: 100 / frame.width + "%",
                      height: (frame.step * 4) / 3 + "%",
                    }
                  : {
                      left: 50 + ((x + y / 2) * 100) / n + "%",
                      top: 50 + (y * 100) / (n + 1 / 3) + "%",
                      width: 98 / n + "%",
                    }
              }
            >
              {building && !drawn && (
                <span className={p ? "occupied" : "feature"}>
                  {building === "mana-well" ? <Diamond /> : <Castle />}
                </span>
              )}
              {site && (
                <span
                  className={
                    "site team" + (site.owner % 2) + (p ? " contested" : "")
                  }
                >
                  <Hourglass aria-hidden />
                  {site.turns}
                </span>
              )}
              {drop && !drawn && <PackageOpen className="drop" />}
              {p && (
                <span className="token">
                  {!drawn && <Art index={design} />}
                  <b className={p.hp * 2 <= p.max ? "life worn" : "life"}>
                    {p.hp + p.shield}
                  </b>
                  <b className="points">{p.ap}</b>
                </span>
              )}
            </button>
          );
        },
      )}
    </section>
  );
}
