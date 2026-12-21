import { expect, it } from "vitest";
import type { CardDefinition } from "../types/cardWorkshop";
import { EMPTY_HISTORY, HISTORY_LIMIT, recordEdit, redo, undo, type DraftHistory } from "./cardDraftHistory";

const saved: CardDefinition = {
  id: "ember-draft", name: "Ember", rarity: "basic", cost: 1, text: "", taxonomy: { faction: "ember", traits: ["warrior"] },
  kind: { type: "unit", attack: 1, armor: 2, maxAp: 2 },
};

function apply(history: DraftHistory, present: CardDefinition, next: CardDefinition) {
  return { history: recordEdit(history, present, next), present: next };
}

it("undoes and redoes multi-step edits to the exact previous definitions", () => {
  const withName = { ...saved, name: "Ember Squire" };
  const withKind: CardDefinition = { ...withName, kind: { type: "spell", range: 3, priority: 2, effect: { type: "damage", amount: 2 } } };
  let state = apply(EMPTY_HISTORY, saved, withName);
  state = apply(state.history, state.present, withKind);

  const first = undo(state.history, state.present)!;
  expect(first.definition).toEqual(withName);
  const second = undo(first.history, first.definition)!;
  expect(second.definition).toStrictEqual(saved);
  expect(undo(second.history, second.definition)).toBeNull();

  const again = redo(second.history, second.definition)!;
  expect(again.definition).toEqual(withName);
  const last = redo(again.history, again.definition)!;
  expect(last.definition).toStrictEqual(withKind);
  expect(redo(last.history, last.definition)).toBeNull();
});

it("a divergent edit after undo invalidates redo", () => {
  let state = apply(EMPTY_HISTORY, saved, { ...saved, cost: 2 });
  state = apply(state.history, state.present, { ...state.present, name: "Ember Squire" });
  const undone = undo(state.history, state.present)!;
  expect(undone.history.future).toHaveLength(1);

  const divergent = recordEdit(undone.history, undone.definition, { ...undone.definition, text: "Hums with heat." });
  expect(divergent.future).toEqual([]);
  expect(redo(divergent, undone.definition)).toBeNull();
  expect(divergent.past).toEqual([saved, { ...saved, cost: 2 }]);
});

it("coalesces consecutive edits of the same field into one step", () => {
  let state = apply(EMPTY_HISTORY, saved, { ...saved, name: "E" });
  state = apply(state.history, state.present, { ...saved, name: "Em" });
  state = apply(state.history, state.present, { ...saved, name: "Emb" });
  expect(state.history.past).toEqual([saved]);
  state = apply(state.history, state.present, { ...state.present, kind: { type: "unit", attack: 4, armor: 2, maxAp: 2 } });
  state = apply(state.history, state.present, { ...state.present, kind: { type: "unit", attack: 5, armor: 2, maxAp: 2 } });
  expect(state.history.past).toHaveLength(2);
  expect(undo(state.history, state.present)!.definition).toEqual({ ...saved, name: "Emb" });
});

it("does not coalesce across an undo or record unchanged definitions", () => {
  let state = apply(EMPTY_HISTORY, saved, { ...saved, name: "A" });
  expect(recordEdit(state.history, state.present, structuredClone(state.present))).toBe(state.history);
  const undone = undo(state.history, state.present)!;
  const next = recordEdit(undone.history, undone.definition, { ...saved, name: "B" });
  expect(next.past).toEqual([saved]);
  state = apply(next, { ...saved, name: "B" }, { ...saved, name: "BC" });
  expect(state.history.past).toEqual([saved]);
});

it("keeps history entries independent of later mutation and bounded in length", () => {
  const present = structuredClone(saved);
  const history = recordEdit(EMPTY_HISTORY, present, { ...present, cost: 2 });
  present.taxonomy!.traits!.push("mutated");
  expect(undo(history, { ...saved, cost: 2 })!.definition).toStrictEqual(saved);

  let bounded = EMPTY_HISTORY;
  let current = saved;
  for (let step = 0; step < HISTORY_LIMIT + 5; step += 1) {
    const next = step % 2 === 0 ? { ...current, cost: step, name: `step ${step}` } : { ...current, text: `step ${step}`, rarity: "rare" as const };
    bounded = recordEdit(bounded, current, next);
    current = next;
  }
  expect(bounded.past).toHaveLength(HISTORY_LIMIT);
});
