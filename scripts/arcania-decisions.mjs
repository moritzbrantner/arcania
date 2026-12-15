// Run with Node after bun run build:browser-engine. Measure the same choices the player sees.
import { readFileSync } from "node:fs";
import init, {
  Arcania,
} from "../frontend/arena-public/engine/rune_lanes_browser.js";

await init({
  module_or_path: readFileSync(
    new URL(
      "../frontend/arena-public/engine/rune_lanes_browser_bg.wasm",
      import.meta.url,
    ),
  ),
});
const { version, cards, decks } = JSON.parse(Arcania.catalog());
const samples = 100;
function duel(seed, deck, watch) {
  const seats = [
    { hero: 0, deck },
    { hero: 1, deck: 1 },
  ];
  return new Arcania(
    JSON.stringify({
      setup: { version, seed, seats, solo: false },
      watch,
      commands: [],
    }),
  );
}
console.log("Rules version", version);
const groups = Map.groupBy(cards, (card) =>
  JSON.stringify([card.cost, card.kind, card.summonOrigin]),
);
console.log(
  "Same cost and effects",
  [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => group.map((card) => card.name)),
);

for (const [deck, recipe] of decks.entries()) {
  let playable = 0,
    targets = 0,
    empty = 0;
  for (let seed = 0; seed < samples; seed++) {
    const session = duel(seed, deck, false);
    for (let seat = 0; seat < 2; seat++) {
      const { choices } = JSON.parse(session.view());
      session.submit(choices.findIndex((c) => c.intent.Keep === 0));
    }
    const { choices } = JSON.parse(session.view());
    const plays = choices.filter((c) => c.intent.Play !== undefined);
    playable += new Set(plays.map((c) => c.intent.Play)).size;
    targets += plays.length;
    if (!plays.length) empty++;
    session.free();
  }
  console.log(recipe.name, {
    meanPlayableSlots: playable / samples,
    meanCardTargets: targets / samples,
    empty,
  });
}

let priority = 0,
  optional = 0,
  finished = 0,
  stacked = 0;
for (let seed = 0; seed < samples; seed++) {
  const session = duel(seed, 0, true);
  // Spectators see the policy index but no private options. Replay in lockstep
  // with the local player projection to count legal alternatives.
  const players = duel(seed, 0, false);
  for (;;) {
    const { winner, stack, auto, commands } = JSON.parse(session.view());
    if (winner !== null) {
      finished++;
      break;
    }
    if (commands >= 600) break;
    if (stack.length) {
      const { choices } = JSON.parse(players.view());
      if (!choices.some((c) => c.intent === "Pass"))
        throw new Error("Missing priority choices");
      priority++;
      if (choices.some((c) => c.intent !== "Pass")) optional++;
      if (stack.length > 1) stacked++;
    }
    players.submit(auto);
    session.submit(auto);
  }
  if (
    JSON.stringify(JSON.parse(players.save()).commands) !==
    JSON.stringify(JSON.parse(session.save()).commands)
  )
    throw new Error("Bot replay diverged");
  players.free();
  session.free();
}
console.log("Default Duel bot priority windows", {
  samples,
  finished,
  priority,
  optional,
  stacked,
});
