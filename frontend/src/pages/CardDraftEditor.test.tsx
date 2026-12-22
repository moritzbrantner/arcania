// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CardDefinition } from "../types/cardWorkshop";
import { CardDraftEditor } from "./CardDraftEditor";

afterEach(cleanup);

const reap: CardDefinition = {
  id: "reap",
  name: "Reap",
  rarity: "basic",
  cost: 1,
  text: "",
  kind: {
    type: "spell",
    range: 1,
    priority: 0,
    effect: {
      type: "sequence",
      steps: [
        { type: "damage", amount: 2 },
        { type: "draw", amount: 1, condition: { type: "targetDestroyed" } },
      ],
    },
  },
};

function stepsOf(definition: CardDefinition) {
  if (definition.kind.type !== "spell" || definition.kind.effect.type !== "sequence") throw new Error("not a sequence");
  return definition.kind.effect.steps;
}

it("edits sequence step selectors and conditions as the core's data contract", () => {
  const onChange = vi.fn<(definition: CardDefinition) => void>();
  render(<CardDraftEditor definition={reap} disabled={false} onChange={onChange} />);

  // Draw always acts for the caster, so only the Damage step offers a selector.
  expect(screen.getByLabelText("Step 1 acts on")).toHaveValue("chosen");
  expect(screen.queryByLabelText("Step 2 acts on")).toBeNull();
  expect(screen.getByLabelText("Step 2 runs")).toHaveValue("targetDestroyed");

  fireEvent.change(screen.getByLabelText("Step 1 acts on"), { target: { value: "casterHero" } });
  expect(stepsOf(onChange.mock.lastCall![0])[0]).toEqual({ type: "damage", amount: 2, selector: "casterHero" });

  fireEvent.change(screen.getByLabelText("Step 2 runs"), { target: { value: "always" } });
  expect(stepsOf(onChange.mock.lastCall![0])[1]).toEqual({ type: "draw", amount: 1 });

  fireEvent.change(screen.getByLabelText("Step 1 runs"), { target: { value: "targetIsUnit" } });
  expect(stepsOf(onChange.mock.lastCall![0])[0]).toEqual({ type: "damage", amount: 2, condition: { type: "targetIsUnit" } });
});

it("keeps a step's selector and condition when its numbers change", () => {
  const onChange = vi.fn<(definition: CardDefinition) => void>();
  render(<CardDraftEditor definition={reap} disabled={false} onChange={onChange} />);

  fireEvent.change(screen.getByLabelText("Step 2 effect amount"), { target: { value: "3" } });
  expect(stepsOf(onChange.mock.lastCall![0])[1]).toEqual({ type: "draw", amount: 3, condition: { type: "targetDestroyed" } });
});
