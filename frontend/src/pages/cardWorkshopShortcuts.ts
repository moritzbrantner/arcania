import { useEffect, useLayoutEffect, useRef } from "react";
import type { ActionRegistry, Binding, KeyStroke, Modifiers, WhenExpr } from "@moritzbrantner/input-bindings";
import { isTextEntryTarget } from "@moritzbrantner/input-bindings-web";
import { attachActionRuntime, type HotkeyRuntimeTargets } from "../hotkeyRuntime";

/**
 * Semantic Card Workshop editing commands. Rune Lanes owns the commands, their default bindings and the handlers;
 * `input-bindings` owns key normalization, resolution, repeat policy and the runtime (ADR 0025).
 */
export type CardWorkshopShortcutId = "saveDraft" | "undoEdit" | "redoEdit" | "stepNumberUp" | "stepNumberDown";

/** A handler returns `true` when it handled the command; only then is the browser default prevented. */
export type CardWorkshopShortcutHandlers = Partial<Record<CardWorkshopShortcutId, () => boolean>>;

/** Larger step for Shift+Arrow on a numeric field; plain arrows keep the browser's exact step of 1. */
export const NUMBER_STEP_LARGE = 10;

/** Marks a numeric Card Workshop field; the value names the field for {@link focusedNumericField}. */
export const NUMERIC_FIELD_ATTRIBUTE = "data-workshop-numeric-field";

const ACTION_PREFIX = "runeLanes.cardWorkshop.";
const WORKSHOP = "runeLanes.cardWorkshop";
/** Focus is in free text (names, flavor text, JSON source), where the browser's own text undo stays in charge. */
const FREE_TEXT = "runeLanes.cardWorkshop.freeText";
/** Focus is in a numeric field of the Draft form. */
const NUMERIC_FIELD = "runeLanes.cardWorkshop.numericField";

const inWorkshop: WhenExpr = { op: "context", id: WORKSHOP };
const outsideFreeText: WhenExpr = { op: "all", exprs: [inWorkshop, { op: "not", expr: { op: "context", id: FREE_TEXT } }] };
const onNumericField: WhenExpr = { op: "all", exprs: [inWorkshop, { op: "context", id: NUMERIC_FIELD }] };

type ShortcutCommand = { id: CardWorkshopShortcutId; title: string; strokes: KeyStroke[]; when: WhenExpr; repeat: boolean };

const stroke = (key: string, modifiers: Modifiers = {}): KeyStroke => ({ key: { kind: "logical", value: key }, modifiers });
/** Ctrl on Windows/Linux, Cmd on macOS. */
const primary = (key: string, modifiers: Modifiers = {}) => [stroke(key, { ...modifiers, ctrl: true }), stroke(key, { ...modifiers, meta: true })];

export const CARD_WORKSHOP_SHORTCUTS: readonly ShortcutCommand[] = [
  // Saving has no text-editing meaning, so it works from every field, including the JSON source.
  { id: "saveDraft", title: "Save Draft", strokes: primary("s"), when: inWorkshop, repeat: false },
  { id: "undoEdit", title: "Undo Draft edit", strokes: primary("z"), when: outsideFreeText, repeat: true },
  { id: "redoEdit", title: "Redo Draft edit", strokes: [...primary("z", { shift: true }), stroke("y", { ctrl: true })], when: outsideFreeText, repeat: true },
  { id: "stepNumberUp", title: `Increase number by ${NUMBER_STEP_LARGE}`, strokes: [stroke("ArrowUp", { shift: true })], when: onNumericField, repeat: true },
  { id: "stepNumberDown", title: `Decrease number by ${NUMBER_STEP_LARGE}`, strokes: [stroke("ArrowDown", { shift: true })], when: onNumericField, repeat: true },
];

/** The Card Workshop commands as an `input-bindings` action registry. */
export function cardWorkshopActionRegistry(): ActionRegistry {
  return {
    actions: CARD_WORKSHOP_SHORTCUTS.map((command) => {
      const action = `${ACTION_PREFIX}${command.id}`;
      return {
        id: action,
        title: command.title,
        categoryPath: ["Rune Lanes", "Card Workshop"],
        repeatPolicy: command.repeat ? "allow" : "never",
        allowedDevices: ["keyboard"],
        defaults: command.strokes.map((sequence, index): Binding => ({ id: `${action}.default.${index}`, action, sequence: [sequence], when: command.when })),
        provenance: { source: "arcania/rune-lanes", version: "1" },
      };
    }),
  };
}

/** Contexts for the element that currently has focus; bindings' `when` expressions resolve against them. */
export function cardWorkshopContexts(focused: Element | null): ReadonlySet<string> {
  const contexts = new Set([WORKSHOP]);
  if (focusedNumericField(focused) !== null) contexts.add(NUMERIC_FIELD);
  else if (isFreeTextEntry(focused)) contexts.add(FREE_TEXT);
  return contexts;
}

/** The name of the focused numeric Card Workshop field, or null. */
export function focusedNumericField(focused: Element | null = document.activeElement): string | null {
  return focused instanceof HTMLInputElement ? focused.getAttribute(NUMERIC_FIELD_ATTRIBUTE) : null;
}

function isFreeTextEntry(focused: Element | null) {
  if (!isTextEntryTarget(focused)) return false;
  // Selects and number inputs have no text undo of their own, so Draft history stays available there.
  return !(focused instanceof HTMLSelectElement) && !(focused instanceof HTMLInputElement && focused.type === "number");
}

export function cardWorkshopShortcutForAction(action: string): CardWorkshopShortcutId | null {
  if (!action.startsWith(ACTION_PREFIX)) return null;
  const id = action.slice(ACTION_PREFIX.length);
  return CARD_WORKSHOP_SHORTCUTS.some((command) => command.id === id) ? id as CardWorkshopShortcutId : null;
}

/** Attaches the Card Workshop shortcuts on the shared runtime and returns a function that detaches them. */
export function attachCardWorkshopShortcuts(handlers: () => CardWorkshopShortcutHandlers, targets: HotkeyRuntimeTargets = {}): () => void {
  return attachActionRuntime({
    registry: cardWorkshopActionRegistry(),
    activeContexts: () => cardWorkshopContexts(document.activeElement),
    onAction: (dispatch) => {
      const id = cardWorkshopShortcutForAction(dispatch.action);
      return Boolean(id && handlers()[id]?.());
    },
    // Text-entry exclusion is per command (`when`), since saving must work from inside fields.
    ignoreTextEntry: false,
    targets,
  });
}

/** Keeps the Card Workshop shortcuts attached while the editor surface is mounted; handlers may change every render. */
export function useCardWorkshopShortcuts(handlers: CardWorkshopShortcutHandlers) {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => attachCardWorkshopShortcuts(() => latest.current), []);
}
