import { Castle, Diamond, PackageOpen } from "lucide-react";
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
      if (card.kind.effect?.type === "draw") {
        return 14;
      }
      return /damage/i.test(card.kind.effect?.type ?? "") ? 12 : 13;
    }
  }
}
export const same = (a: Hex, b: Hex) => a[0] === b[0] && a[1] === b[1];
type Props = {
  catalog: Catalog;
  v: View;
  selected: Hex | undefined;
  targets: Hex[];
  onHex: (pos: Hex) => void;
};
export function Arena({ catalog, v, selected, targets, onHex }: Props) {
  const n = v.radius * 2 + 1;
  return (
    <section className="arena" aria-label="Hex arena">
      {v.hexes.map((pos) => {
        const [x, y] = pos;
        const entry = v.pieces.find((p) => same(p.piece.pos, pos));
        const p = entry?.piece;
        const b = v.buildings.find((b) => same(b.pos, pos));
        const drop = v.drops.some((d) => same(d.pos, pos));
        const building = b && catalog.cards[b.card];
        const target = targets.some((t) => same(t, pos));
        const classes = [
          "hex",
          target && "legal",
          selected && same(selected, pos) && "selected",
          v.stack.some((s) => same(s.target, pos)) && "pending",
          p && "team" + (p.owner % 2),
        ];
        const label = [
          target && "Target",
          entry?.name,
          p && "Seat " + (p.owner + 1),
          building?.name,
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
            className={classes.filter(Boolean).join(" ")}
            aria-label={label}
            title={label}
            onClick={() => onHex(pos)}
            style={{
              left: 50 + ((x + y / 2) * 100) / n + "%",
              top: 50 + (y * 100) / (n + 1 / 3) + "%",
              width: 98 / n + "%",
            }}
          >
            {building && (
              <span className={p ? "occupied" : "feature"}>
                {building.id === "mana-well" ? <Diamond /> : <Castle />}
              </span>
            )}
            {drop && <PackageOpen className="drop" />}
            {p && (
              <span className="token">
                <Art
                  index={
                    p.unit === null
                      ? v.seats[p.owner].hero
                      : illustration(catalog.cards[p.unit])
                  }
                />
                <b className="life">{p.hp + p.shield}</b>
                <b className="points">{p.ap}</b>
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}
