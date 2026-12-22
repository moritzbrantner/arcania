import type { CardDefinition } from "../types/cardWorkshop";

/**
 * Undo/redo history of one Draft's edited definition. Every entry is a full, exact definition (structured clone), so
 * undo and redo restore precisely what was edited — no patches, no field reconstruction. History only moves the edited
 * definition: it never saves or publishes, so the Save Draft action stays the only write.
 */
export type DraftHistory = {
  past: CardDefinition[];
  future: CardDefinition[];
  /** JSON path of the single field the last recorded edit changed; consecutive edits of that same field coalesce. */
  lastField: string | null;
};

export const EMPTY_HISTORY: DraftHistory = { past: [], future: [], lastField: null };

/** Most steps kept per Draft; the oldest steps are dropped beyond this. */
export const HISTORY_LIMIT = 100;

/**
 * Records an edit from `previous` to `next`. A new edit always invalidates redo. Consecutive edits of the same single
 * field (typing a name, stepping a number) coalesce into one step; anything else becomes its own step.
 */
export function recordEdit(history: DraftHistory, previous: CardDefinition, next: CardDefinition): DraftHistory {
  if (sameJson(previous, next)) return history;
  const field = singleChangedField(previous, next);
  if (field !== null && field === history.lastField && history.future.length === 0 && history.past.length > 0) {
    return { ...history, lastField: field };
  }
  const past = [...history.past, structuredClone(previous)].slice(-HISTORY_LIMIT);
  return { past, future: [], lastField: field };
}

/** Steps back to the previous exact definition, or returns null when there is nothing to undo. */
export function undo(history: DraftHistory, present: CardDefinition): { history: DraftHistory; definition: CardDefinition } | null {
  const definition = history.past.at(-1);
  if (!definition) return null;
  return {
    history: { past: history.past.slice(0, -1), future: [...history.future, structuredClone(present)], lastField: null },
    definition: structuredClone(definition),
  };
}

/** Re-applies the most recently undone definition, or returns null when there is nothing to redo. */
export function redo(history: DraftHistory, present: CardDefinition): { history: DraftHistory; definition: CardDefinition } | null {
  const definition = history.future.at(-1);
  if (!definition) return null;
  return {
    history: { past: [...history.past, structuredClone(present)].slice(-HISTORY_LIMIT), future: history.future.slice(0, -1), lastField: null },
    definition: structuredClone(definition),
  };
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The path of the only leaf that differs, or null when several leaves (or the shape) changed. */
function singleChangedField(previous: unknown, next: unknown, path = ""): string | null {
  if (!isRecord(previous) || !isRecord(next)) return path === "" ? null : path;
  if (previous.type !== next.type) return null;
  let changed: string | null = null;
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (sameJson(previous[key], next[key])) continue;
    if (changed !== null) return null;
    const field = singleChangedField(previous[key], next[key], `${path}/${key}`);
    if (field === null) return null;
    changed = field;
  }
  return changed;
}
