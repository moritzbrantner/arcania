import type { CardDefinition, CardDraft } from "../types/cardWorkshop";

/**
 * Unsaved edits of one Draft, autosaved on this device so they survive a reload or crash. `base` is the saved Draft the
 * edits were made against: saving sends its version, so edits never overwrite a newer saved Draft, and a stale base is
 * rebased onto the latest version only when the author asks. Autosave never writes to the Draft API; Save Draft stays
 * the only write and publication stays a separate explicit step.
 */
export type DraftAutosave = {
  definition: CardDefinition;
  base: { version: number; definition: CardDefinition };
  /** Epoch milliseconds of the last autosave. */
  savedAt: number;
};

const PREFIX = "rune-lanes.cardWorkshop.autosave.v1";

function key(userId: number, draftId: number) {
  return `${PREFIX}:${userId}:${draftId}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Returns false when this device cannot store the autosave (storage blocked or full); the edits stay in page state. */
export function writeDraftAutosave(userId: number, draftId: number, autosave: DraftAutosave): boolean {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(key(userId, draftId), JSON.stringify(autosave));
    return true;
  } catch {
    return false;
  }
}

export function clearDraftAutosave(userId: number, draftId: number) {
  try {
    storage()?.removeItem(key(userId, draftId));
  } catch {
    // Blocked storage holds no autosave to clear.
  }
}

/** Draft IDs this Account has autosaves for on this device. */
function autosavedDraftIds(userId: number): number[] {
  const store = storage();
  if (!store) return [];
  const prefix = `${PREFIX}:${userId}:`;
  const ids: number[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const name = store.key(index);
    if (!name?.startsWith(prefix)) continue;
    const id = Number(name.slice(prefix.length));
    if (Number.isSafeInteger(id)) ids.push(id);
  }
  return ids;
}

function readDraftAutosave(userId: number, draftId: number): DraftAutosave | null {
  const raw = storage()?.getItem(key(userId, draftId));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DraftAutosave>;
    if (!isObject(value.definition) || !isObject(value.base) || !isObject(value.base.definition)) return null;
    if (!Number.isSafeInteger(value.base.version) || typeof value.savedAt !== "number") return null;
    return value as DraftAutosave;
  } catch {
    return null;
  }
}

export type RecoveredDraft = DraftAutosave & { draftId: number };

/**
 * Autosaved edits to recover for the loaded Drafts. Autosaves of Drafts that no longer exist, that are unreadable, or
 * whose edits already match the saved Draft are removed. A base version older than the Draft's marks a stale recovery.
 */
export function recoverDraftAutosaves(userId: number, drafts: CardDraft[]): RecoveredDraft[] {
  const recovered: RecoveredDraft[] = [];
  for (const draftId of autosavedDraftIds(userId)) {
    const draft = drafts.find((candidate) => candidate.id === draftId);
    const autosave = draft ? readDraftAutosave(userId, draftId) : null;
    if (!draft || !autosave || sameJson(autosave.definition, draft.definition)) {
      clearDraftAutosave(userId, draftId);
      continue;
    }
    recovered.push({ ...autosave, draftId });
  }
  return recovered;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}
