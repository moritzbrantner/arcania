export type Hex = [number, number];
type Stats = { armor: number; attack: number; maxAp: number };
export type Piece = {
  pos: Hex;
  owner: number;
  unit: number | null;
  hp: number;
  max: number;
  ap: number;
  budget: number;
  attack: number;
  ranged: boolean;
  attacked: boolean;
  shield: number;
  items: number[];
  markers: Stats[];
  rooted: number;
};
export type Card = {
  id: string;
  name: string;
  cost: number;
  rarity: string;
  summonOrigin: boolean;
  text: string;
  kind: import("./brief").Kind;
};
export type Hero = {
  name: string;
  hp: number;
  attack: number;
  ap: number;
  ranged: boolean;
  kill_mana: number;
  counter_reward: boolean;
};
export type Rune = {
  id: string;
  resource: "Mana" | "AP";
  firstTurn: number;
  delta: number;
};
export type Catalog = {
  runes: Rune[];
  maxPriority: number;
  version: number;
  cards: Card[];
  heroes: Hero[];
  decks: { name: string; counts: number[] }[];
};
export type Intent =
  | "Advance"
  | "Pass"
  | "End"
  | { Keep: number }
  | { Discard: number }
  | { Play: number }
  | { Move: number }
  | { Attack: number }
  | { Use: [number, number] }
  | { Building: number };
type Feature = { pos: Hex; card: number };
export type View = {
  id: string | null;
  stats: import("./progression").MatchStats;
  watch: boolean;
  version: number;
  commands: number;
  seed: number;
  solo: boolean;
  actor: number;
  viewer: number;
  active: number;
  radius: number;
  hexes: Hex[];
  phase: "Mulligan" | "Movement" | "Attack" | "Card Play";
  auto: number | null;
  winner: number | null;
  recap: string;
  seats: {
    rune: Rune | null;
    hero: number;
    piece: Piece;
    mana: number;
    wellBonus: number;
    pile: number;
    discard: number[];
    count: number;
    turns: number;
  }[];
  pieces: { piece: Piece; name: string; id: number }[];
  buildings: (Feature & { used: boolean })[];
  sites: (Feature & { owner: number; turns: number })[];
  drops: Feature[];
  stack: {
    activation: import("./brief").Activation | null;
    card: number | null;
    /** The piece that acts. */
    source: number;
    targetName: string | null;
    name: string;
    speed: number;
    target: Hex;
    owner: number;
  }[];
  hand: { card: number; reason: string }[];
  choices: { intent: Intent; to: Hex; label?: string }[];
};
type Runtime = {
  save(): string;
  view(): string;
  duel_view(seat: number): string;
  submit(i: number): void;
  free(): void;
};
type Module = {
  default: () => Promise<void>;
  Arcania: {
    new (data: string): Runtime;
    catalog(version?: number): string;
    validate(counts: Uint32Array): string | undefined;
  };
};
export type Loadout = {
  rune?: string;
  hero: number;
  deck: number;
  counts?: number[];
};
const key = "arcania.match";
function matchStorage() {
  // A sandbox without allow-same-origin throws even on the property read.
  try {
    const storage = window.localStorage;
    storage.getItem(key);
    return storage;
  } catch (error) {
    if (error instanceof DOMException && error.name === "SecurityError") {
      return undefined;
    }
    throw error;
  }
}
export async function connect() {
  const storage = matchStorage();
  const path =
    import.meta.env.ARCANIA_EMBEDDED_ENGINE ??
    import.meta.env.BASE_URL + "engine/rune_lanes_browser.js";
  const module: Module = await import(/* @vite-ignore */ path);
  await module.default();
  const { Arcania } = module;
  const catalog: Catalog = JSON.parse(Arcania.catalog());
  let matchCatalog = catalog;
  let current: Runtime | undefined;
  function replace(data: string, persist: boolean): View {
    const candidate = new Arcania(data);
    try {
      const view: View = JSON.parse(candidate.view());
      if (persist) {
        storage?.setItem(key, candidate.save());
      }
      if (view.version !== matchCatalog.version) {
        matchCatalog =
          view.version === catalog.version
            ? catalog
            : JSON.parse(Arcania.catalog(view.version));
      }
      current?.free();
      current = candidate;
      return view;
    } catch (error) {
      candidate.free();
      throw error;
    }
  }
  return {
    catalog,
    get matchCatalog() {
      return matchCatalog;
    },
    storage,
    validate: (counts: number[]) => Arcania.validate(Uint32Array.from(counts)),
    // A peer Duel is ephemeral. It must never replace a local match journal.
    duel(seats: Loadout[], seed: number, seat: number) {
      const match = new Arcania(
        JSON.stringify({
          setup: { version: catalog.version, seats, solo: false, seed },
          commands: [],
        }),
      );
      return {
        view: (): View => JSON.parse(match.duel_view(seat)),
        submit: (index: number) => match.submit(index),
        close: () => match.free(),
      };
    },
    resume() {
      const saved = storage?.getItem(key);
      return saved ? replace(saved, false) : null;
    },
    start(seats: Loadout[], solo: boolean, seed: number, watch: boolean) {
      return replace(
        JSON.stringify({
          setup: { version: catalog.version, seats, solo, seed },
          id: solo
            ? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
                n.toString(16).padStart(2, "0"),
              ).join("")
            : undefined,
          watch,
          commands: [],
        }),
        true,
      );
    },
    submit(index: number): View {
      if (!current) {
        throw new Error("No match");
      }
      const before = current.save();
      if (storage && before !== storage.getItem(key)) {
        throw new Error("Match changed in another tab. Reload to continue.");
      }
      current.submit(index);
      try {
        const view: View = JSON.parse(current.view());
        storage?.setItem(key, current.save());
        return view;
      } catch (error) {
        replace(before, false);
        throw error;
      }
    },
  };
}
export type Engine = Awaited<ReturnType<typeof connect>>;
