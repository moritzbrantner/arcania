// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateRegistry } from "@moritzbrantner/input-bindings";
import { stepNumericField } from "./CardDraftEditor";
import { attachCardWorkshopShortcuts, cardWorkshopActionRegistry, NUMERIC_FIELD_ATTRIBUTE, type CardWorkshopShortcutHandlers } from "./cardWorkshopShortcuts";
import type { CardDefinition } from "../types/cardWorkshop";

const detachers: Array<() => void> = [];

afterEach(() => {
  while (detachers.length > 0) detachers.pop()?.();
  document.body.replaceChildren();
});

function attach(handlers: CardWorkshopShortcutHandlers) {
  detachers.push(attachCardWorkshopShortcuts(() => handlers));
}

function focus(element: HTMLElement) {
  document.body.append(element);
  element.focus();
  return element;
}

function press(key: string, modifiers: KeyboardEventInit = {}, target: EventTarget = document.activeElement ?? document.body) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers });
  target.dispatchEvent(event);
  target.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, ...modifiers }));
  return event;
}

const handled = () => vi.fn(() => true);

describe("Card Workshop shortcut registry", () => {
  it("is a valid conflict-free input-bindings registry", () => {
    const report = validateRegistry(cardWorkshopActionRegistry());
    expect(report.diagnostics).toEqual([]);
    expect(report.conflicts).toEqual([]);
  });
});

describe("Card Workshop shortcuts", () => {
  it("saves with Ctrl+S and Cmd+S from free text and consumes only handled keys", () => {
    const saveDraft = handled();
    attach({ saveDraft });
    const name = focus(document.createElement("input"));

    expect(press("s", { ctrlKey: true }, name).defaultPrevented).toBe(true);
    expect(press("s", { metaKey: true }, name).defaultPrevented).toBe(true);
    expect(press("s", {}, name).defaultPrevented).toBe(false);
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it("leaves undo and redo to the browser inside free text but runs Draft history elsewhere", () => {
    const undoEdit = handled();
    const redoEdit = handled();
    attach({ undoEdit, redoEdit });
    const flavor = focus(document.createElement("textarea"));

    expect(press("z", { ctrlKey: true }, flavor).defaultPrevented).toBe(false);
    expect(undoEdit).not.toHaveBeenCalled();

    flavor.blur();
    press("z", { ctrlKey: true }, document.body);
    press("Z", { metaKey: true, shiftKey: true }, document.body);
    press("y", { ctrlKey: true }, document.body);
    expect(undoEdit).toHaveBeenCalledOnce();
    expect(redoEdit).toHaveBeenCalledTimes(2);

    const rarity = focus(document.createElement("select"));
    press("z", { ctrlKey: true }, rarity);
    expect(undoEdit).toHaveBeenCalledTimes(2);
  });

  it("steps only focused numeric Workshop fields with Shift+Arrow and allows key repeat", () => {
    const stepNumberUp = handled();
    const stepNumberDown = handled();
    attach({ stepNumberUp, stepNumberDown });
    const plain = focus(Object.assign(document.createElement("input"), { type: "number" }));
    press("ArrowUp", { shiftKey: true }, plain);
    expect(stepNumberUp).not.toHaveBeenCalled();

    const cost = Object.assign(document.createElement("input"), { type: "number" });
    cost.setAttribute(NUMERIC_FIELD_ATTRIBUTE, "Mana cost");
    focus(cost);
    expect(press("ArrowUp", {}, cost).defaultPrevented).toBe(false);
    expect(press("ArrowUp", { shiftKey: true }, cost).defaultPrevented).toBe(true);
    cost.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true, cancelable: true }));
    cost.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, repeat: true, bubbles: true, cancelable: true }));
    expect(stepNumberUp).toHaveBeenCalledOnce();
    expect(stepNumberDown).toHaveBeenCalledTimes(2);
  });

  it("lets unhandled commands keep the browser default", () => {
    attach({ undoEdit: () => false });
    expect(press("z", { ctrlKey: true }, document.body).defaultPrevented).toBe(false);
  });
});

describe("numeric field steps", () => {
  const unit: CardDefinition = {
    id: "custom-a", name: "A", rarity: "basic", cost: 250, text: "",
    kind: { type: "unit", attack: 1, armor: 2, maxAp: 3 },
  } as CardDefinition;

  it("steps the labelled field and clamps to the representable range", () => {
    expect(stepNumericField(unit, "Unit attack", 10)?.kind).toEqual({ type: "unit", attack: 11, armor: 2, maxAp: 3 });
    expect(stepNumericField(unit, "Mana cost", 10)?.cost).toBe(255);
    expect(stepNumericField(unit, "Unit AP", -10)?.kind).toEqual({ type: "unit", attack: 1, armor: 2, maxAp: 0 });
    expect(stepNumericField(unit, "Spell range", 10)).toBeNull();
    expect(stepNumericField({ ...unit, cost: Number.NaN }, "Mana cost", 10)).toBeNull();
  });
});
