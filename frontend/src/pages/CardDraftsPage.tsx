import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiRequestError, createCardDraft, loadCardDraft, loadCardDrafts, loadCardRevisionTransfer, loadCatalog, updateCardDraft } from "../api";
import type { AccountProps } from "../appTypes";
import { TopNav } from "../components/common";
import { CardDraftLibrarySearch } from "./CardDraftLibrarySearch";
import { matchesCardSearch, parseCardSearch } from "./cardDraftSearch";
import { rarityLabel } from "../deckHelpers";
import type { AuthUser, CardKind, CatalogCard } from "../types";
import type { CardDefinition, CardDraft } from "../types/cardWorkshop";
import { CardDraftEditor, CardDraftSourceEditor, stepNumericField } from "./CardDraftEditor";
import { focusedNumericField, NUMBER_STEP_LARGE, useCardWorkshopShortcuts } from "./cardWorkshopShortcuts";
import { CardDraftPreview, DraftCheckSummary, KIND_LABELS, useDraftCheck } from "./CardDraftPreview";
import { CardRevisionComparison } from "./CardRevisionComparison";
import { CardArtworkSection } from "./CardArtworkStudio";
import { clearDraftAutosave, recoverDraftAutosaves, writeDraftAutosave } from "./cardDraftAutosave";
import { CardDraftViewTabs } from "./CardDraftViewTabs";
import { EMPTY_HISTORY, recordEdit, redo, undo, type DraftHistory } from "./cardDraftHistory";
import { CARD_WORKSHOP_PATH, cardWorkshopPath, parseCardWorkshopRoute, type CardWorkshopRoute, type CardWorkshopView } from "./cardWorkshopRoute";
import { routeFromPath, type NavigationGuard } from "../routes";
// Core-owned starting definitions (validated by rune-lanes-core tests); React only copies them.
import newCardTemplatesJson from "../../../rune-lanes-core/src/workshop/new-card-templates.json";

const NEW_CARD_TEMPLATES = newCardTemplatesJson as CardDefinition[];

type DraftBrowserState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; drafts: CardDraft[]; officialCards: CatalogCard[] };

type SaveFeedback =
  | { draftId: number; status: "saved" | "error"; message: string }
  | { draftId: number; status: "conflict"; message: string };

/** Unsaved edits of one Draft and the saved Draft they were made against; saving sends the base version. */
type DraftEdit = { definition: CardDefinition; base: { version: number; definition: CardDefinition } };

/** Edits restored from this device's autosave after a reload or crash, with when they were autosaved. */
type RecoveredEdit = { savedAt: number };

const LEAVE_WITH_UNSAVED = "You have unsaved Card Draft changes. They stay autosaved on this device and are recovered when you return. Leave the Card Workshop?";
const DISCARD_SOURCE = "The JSON source does not parse and will be discarded. Continue?";

/** The selected Draft and editor tab live in the URL (`search`); unsaved edits stay in page state. */
export function CardDraftsPage({ currentUser, search = "", onNavigate, onNavigationGuard, onSignOut }: AccountProps & {
  currentUser: AuthUser;
  search?: string;
  /** Registers the check the App router runs before leaving the current route (back/forward included). */
  onNavigationGuard?: (guard: NavigationGuard | null) => void;
}) {
  const route = parseCardWorkshopRoute(search);
  const view = route.view;
  // The Library search reads the saved definitions; an invalid search is reported and leaves the list unfiltered.
  const librarySearch = parseCardSearch(route.query);
  const [state, setState] = useState<DraftBrowserState>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [officialId, setOfficialId] = useState("");
  const [templateKind, setTemplateKind] = useState<CardKind["type"]>(NEW_CARD_TEMPLATES[0].kind.type);
  const [busy, setBusy] = useState<"template" | "duplicate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Unsaved edits per Draft survive selection changes, failed saves, conflict recovery and (autosaved) reloads.
  const [edits, setEdits] = useState<Record<number, DraftEdit>>({});
  const [recovered, setRecovered] = useState<Record<number, RecoveredEdit>>({});
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  // Exact undo/redo per Draft over the edited definition; it never saves, so Save Draft stays the only write.
  const [histories, setHistories] = useState<Record<number, DraftHistory>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null);
  // Form and JSON source edit the same definition; source text that does not parse blocks leaving the tab and saving.
  const [sourceProblem, setSourceProblem] = useState<string | null>(null);
  const reportSourceProblem = useCallback((problem: string | null) => setSourceProblem(problem), []);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    Promise.all([loadCardDrafts(), loadCatalog()])
      .then(([response, catalog]) => {
        if (cancelled) return;
        setState({ status: "ready", drafts: response.drafts, officialCards: catalog.cards });
        setOfficialId(catalog.cards[0]?.templateId ?? "");
        recoverAutosaves(response.drafts);
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : "Could not load Card Drafts." });
      });
    return () => { cancelled = true; };
  }, [reload]);

  /** Restores autosaved edits for Drafts without edits in this page; never saves or publishes them. */
  function recoverAutosaves(loaded: CardDraft[]) {
    const autosaves = recoverDraftAutosaves(currentUser.id, loaded);
    if (autosaves.length === 0) return;
    setEdits((current) => {
      const next = { ...current };
      for (const { draftId, definition, base } of autosaves) next[draftId] ??= { definition, base };
      return next;
    });
    setRecovered((current) => {
      const next = { ...current };
      for (const { draftId, savedAt } of autosaves) next[draftId] ??= { savedAt };
      return next;
    });
  }

  // Autosave: every change to unsaved edits is written to this device at once, so a crash loses nothing.
  const autosaved = useRef<Record<number, DraftEdit>>({});
  useEffect(() => {
    let failed = false;
    for (const [id, edit] of Object.entries(edits)) {
      if (autosaved.current[Number(id)] !== edit && !writeDraftAutosave(currentUser.id, Number(id), { ...edit, savedAt: Date.now() })) failed = true;
    }
    for (const id of Object.keys(autosaved.current)) if (!(id in edits)) clearDraftAutosave(currentUser.id, Number(id));
    autosaved.current = edits;
    if (failed) setAutosaveFailed(true);
  }, [edits, currentUser.id]);

  async function createDraftFrom(action: "template" | "duplicate", loadSource: () => Promise<CardDefinition>, failure: string) {
    if (state.status !== "ready" || busy) return;
    setBusy(action);
    setError(null);
    try {
      const source = await loadSource();
      if (!mounted.current) return;
      const draft = await createCardDraft({ ...structuredClone(source), id: `custom-${crypto.randomUUID()}` });
      if (!mounted.current) return;
      setState((current) => current.status === "ready" ? { ...current, drafts: [...current.drafts, draft] } : current);
      setFocusDetailsFor(draft.id);
      onNavigate(cardWorkshopPath(draft.id, view, route.query));
    } catch (error) {
      if (mounted.current) setError(error instanceof Error ? error.message : failure);
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  function duplicate() {
    if (!officialId) return;
    void createDraftFrom("duplicate", async () => (await loadCardRevisionTransfer({ cardId: officialId, revision: 1 })).revision.definition, "Could not duplicate the Card.");
  }

  function createFromTemplate() {
    const template = NEW_CARD_TEMPLATES.find((candidate) => candidate.kind.type === templateKind);
    if (template) void createDraftFrom("template", async () => template, "Could not create the Card.");
  }

  function replaceDraft(draft: CardDraft) {
    setState((current) => current.status === "ready" ? { ...current, drafts: current.drafts.map((existing) => existing.id === draft.id ? draft : existing) } : current);
  }

  function forgetRecovery(draftId: number) {
    setRecovered(({ [draftId]: _recovered, ...rest }) => rest);
  }

  function discardEdits(draft: CardDraft) {
    // Discarding is itself an undoable step back to the saved definition.
    const present = edits[draft.id];
    if (present) setHistories((current) => ({ ...current, [draft.id]: { ...recordEdit(current[draft.id] ?? EMPTY_HISTORY, present.definition, draft.definition), lastField: null } }));
    setEdits(({ [draft.id]: _discarded, ...rest }) => rest);
    forgetRecovery(draft.id);
    setFeedback(null);
  }

  /**
   * Shows `definition` as the edited state; matching the saved definition exactly means no unsaved changes. Edits keep
   * the saved Draft they were first made against, so a save never overwrites a newer version.
   */
  function showDefinition(draft: CardDraft, definition: CardDefinition) {
    setEdits(({ [draft.id]: previous, ...rest }) => sameJson(definition, draft.definition) && (!previous || previous.base.version === draft.version)
      ? rest
      : { ...rest, [draft.id]: { definition, base: previous?.base ?? savedBase(draft) } });
    setFeedback((current) => current?.status === "saved" ? null : current);
  }

  function stepHistory(draft: CardDraft, step: typeof undo) {
    const result = step(histories[draft.id] ?? EMPTY_HISTORY, edits[draft.id]?.definition ?? draft.definition);
    if (!result) return;
    setHistories((current) => ({ ...current, [draft.id]: result.history }));
    showDefinition(draft, result.definition);
  }

  async function save(draft: CardDraft) {
    const edit = edits[draft.id];
    if (!edit || saving || check.status === "blocked") return;
    setSaving(true);
    setFeedback(null);
    try {
      // The base version, not the shown one: edits recovered against an older version are rejected as a conflict.
      const saved = await updateCardDraft(draft.id, edit.base.version, edit.definition);
      if (!mounted.current) return;
      replaceDraft(saved);
      setEdits(({ [draft.id]: _saved, ...rest }) => rest);
      forgetRecovery(draft.id);
      // Saving is a step boundary: later edits never coalesce into a step from before the save.
      setHistories(({ [draft.id]: history, ...rest }) => history ? { ...rest, [draft.id]: { ...history, lastField: null } } : rest);
      setFeedback({ draftId: draft.id, status: "saved", message: `Draft saved (version ${saved.version}).` });
    } catch (error) {
      if (!mounted.current) return;
      const message = error instanceof Error ? error.message : "Could not save the Draft.";
      setFeedback({ draftId: draft.id, status: error instanceof ApiRequestError && error.status === 409 ? "conflict" : "error", message });
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  async function loadLatest(draft: CardDraft) {
    if (saving) return;
    setSaving(true);
    try {
      const latest = await loadCardDraft(draft.id);
      if (!mounted.current) return;
      replaceDraft(latest);
      // Earlier steps were edits against an older saved version; undoing to them would silently revert the other change.
      setHistories(({ [draft.id]: _stale, ...rest }) => rest);
      // Reapply only the fields edited here so the other change to untouched fields survives the next save.
      setEdits(({ [draft.id]: local, ...rest }) => {
        if (!local) return rest;
        const rebased = rebaseEdits(local.base.definition, local.definition, latest.definition) as CardDefinition;
        return sameJson(rebased, latest.definition) ? rest : { ...rest, [draft.id]: { definition: rebased, base: savedBase(latest) } };
      });
      forgetRecovery(draft.id);
      setFeedback({ draftId: draft.id, status: "saved", message: `Loaded saved version ${latest.version}. Your unsaved edits are reapplied on top of it.` });
    } catch (error) {
      if (mounted.current) setFeedback({ draftId: draft.id, status: "conflict", message: error instanceof Error ? error.message : "Could not load the latest Draft." });
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const drafts = state.status === "ready" ? state.drafts : [];
  const listedDrafts = librarySearch.status === "valid" ? drafts.filter((draft) => matchesCardSearch(draft.definition, librarySearch.terms)) : drafts;
  const routeDraft = route.draft;
  const selected = routeDraft.status === "default" ? drafts[0] : routeDraft.status === "id" ? drafts.find((draft) => draft.id === routeDraft.id) : undefined;
  const selectedId = selected?.id ?? null;
  const hasUnsaved = Object.keys(edits).length > 0;
  const latest = useRef({ hasUnsaved, sourceProblem: false });
  // Layout effect: the guard must see the committed state before any later back/forward step.
  useLayoutEffect(() => {
    latest.current = { hasUnsaved, sourceProblem: sourceProblem !== null };
  });

  // The App router asks before every in-app navigation and back/forward step, so unsaved edits
  // and unparsed JSON source are never discarded silently.
  useEffect(() => {
    if (!onNavigationGuard) return;
    onNavigationGuard((nextPath) => {
      const { hasUnsaved, sourceProblem } = latest.current;
      const leaving = routeFromPath(nextPath).pathname.replace(/\/+$/, "") !== CARD_WORKSHOP_PATH;
      const message = leaving ? (hasUnsaved ? LEAVE_WITH_UNSAVED : null) : sourceProblem ? DISCARD_SOURCE : null;
      return message === null || window.confirm(message);
    });
    return () => onNavigationGuard(null);
  }, [onNavigationGuard]);

  // Autosaved edits survive a reload, so the browser only warns when this device could not store them.
  useEffect(() => {
    if (!hasUnsaved || !autosaveFailed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved, autosaveFailed]);

  function showEditor(draftId: number | null, nextView: CardWorkshopView) {
    if (draftId !== selectedId || nextView !== view) onNavigate(cardWorkshopPath(draftId, nextView, route.query));
  }

  // Opening a Draft from the Library (or creating one) moves focus to its editor, which on the
  // single-column mobile layout is otherwise far below the Library.
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const [focusDetailsFor, setFocusDetailsFor] = useState<number | null>(null);
  function openDraft(draftId: number) {
    setFocusDetailsFor(draftId);
    showEditor(draftId, view);
  }
  useEffect(() => {
    if (focusDetailsFor === null || focusDetailsFor !== selectedId) return;
    detailsHeading.current?.focus();
    setFocusDetailsFor(null);
  }, [focusDetailsFor, selectedId]);

  const selectedEdit = selected ? edits[selected.id] : undefined;
  const editing = selected ? selectedEdit?.definition ?? selected.definition : undefined;
  const dirty = selectedEdit !== undefined;
  const selectedFeedback = selected && feedback?.draftId === selected.id ? feedback : null;
  const selectedRecovery = selected && dirty ? recovered[selected.id] : undefined;
  // Edits made against an older saved version (recovered after a save elsewhere) are rebased only when the author asks.
  const staleBase = selected && selectedEdit && selectedEdit.base.version !== selected.version ? selectedEdit.base.version : null;
  const conflictMessage = selectedFeedback?.status === "conflict"
    ? selectedFeedback.message
    : staleBase !== null && selected ? `Your recovered edits were made against version ${staleBase}, but the Draft is now saved as version ${selected.version}.` : null;
  const check = useDraftCheck(editing, { dirty, validationErrors: selected?.validationErrors ?? [] });
  const history = selected ? histories[selected.id] ?? EMPTY_HISTORY : EMPTY_HISTORY;
  const historyLocked = saving || sourceProblem !== null;
  function editDefinition(definition: CardDefinition) {
    if (!selected || !editing) return;
    setHistories((current) => ({ ...current, [selected.id]: recordEdit(current[selected.id] ?? EMPTY_HISTORY, editing, definition) }));
    setEdits((current) => ({ ...current, [selected.id]: { definition, base: current[selected.id]?.base ?? savedBase(selected) } }));
    setFeedback((current) => current?.status === "saved" ? null : current);
  }
  const canSave = dirty && !saving && check.status !== "blocked" && !(view === "source" && sourceProblem !== null);
  const stepFocusedNumber = (delta: number) => {
    const label = view === "form" && !saving ? focusedNumericField() : null;
    const next = label && editing ? stepNumericField(editing, label, delta) : null;
    if (next) editDefinition(next);
    return next !== null;
  };
  const stepShortcutHistory = (step: typeof undo, available: boolean) => {
    if (!selected || historyLocked || !available) return false;
    stepHistory(selected, step);
    return true;
  };
  useCardWorkshopShortcuts({
    // Consumed whenever a Draft is open so the browser's "save page" never replaces the Workshop save.
    saveDraft: () => {
      if (selected && canSave) void save(selected);
      return selected !== undefined;
    },
    undoEdit: () => stepShortcutHistory(undo, history.past.length > 0),
    redoEdit: () => stepShortcutHistory(redo, history.future.length > 0),
    stepNumberUp: () => stepFocusedNumber(NUMBER_STEP_LARGE),
    stepNumberDown: () => stepFocusedNumber(-NUMBER_STEP_LARGE),
  });
  return (
    <main className="app-shell card-drafts-shell">
      <TopNav currentUser={currentUser} onNavigate={onNavigate} onSignOut={onSignOut} activePath="/workshop/cards" />
      <header className="card-drafts-heading"><p className="eyebrow">Card Workshop</p><h1>Card Drafts</h1><p>Your saved Cards belong to your Account.</p></header>
      {state.status === "loading" ? <p role="status">Loading Card Drafts…</p> : null}
      {state.status === "error" ? <div role="alert"><p>{state.message}</p><button className="secondary-link" onClick={() => setReload((value) => value + 1)}>Retry loading</button></div> : null}
      {state.status === "ready" ? <div className="card-drafts-layout">
        <section aria-label="Account Drafts" className="card-drafts-library">
          <h2>Your Drafts</h2>
          {state.drafts.length === 0 ? <p>No Card Drafts yet. Start a new Card or duplicate an official Card to get started.</p> : <>
            <CardDraftLibrarySearch key={route.query} query={route.query} search={librarySearch} shown={listedDrafts.length} total={state.drafts.length} onSearch={(query) => onNavigate(cardWorkshopPath(selectedId, view, query))} />
            <ul className="card-drafts-list">{listedDrafts.map((draft) => <li key={draft.id}><button className="secondary-link" aria-label={`Select ${draft.definition.name || "Unnamed Draft"}`} aria-describedby={`card-draft-summary-${draft.id}`} aria-pressed={selectedId === draft.id} onClick={() => openDraft(draft.id)}>{draft.definition.name || "Unnamed Draft"}<span id={`card-draft-summary-${draft.id}`}>{draft.definition.cost} Mana · {KIND_LABELS[draft.definition.kind.type]}{draft.id in edits ? " · Unsaved changes" : ""}</span></button></li>)}</ul>
          </>}
          <h2>Start a new Card</h2>
          <label className="workshop-field"><span>Card kind</span><select disabled={busy !== null} value={templateKind} onChange={(event) => setTemplateKind(event.target.value as CardKind["type"])}>{NEW_CARD_TEMPLATES.map((template) => <option key={template.kind.type} value={template.kind.type}>{KIND_LABELS[template.kind.type]}</option>)}</select></label>
          <button className="primary-button" disabled={busy !== null} onClick={createFromTemplate}>{busy === "template" ? "Creating…" : "Create new Card"}</button>
          <h2>Duplicate an official Card</h2>
          <label className="workshop-field"><span>Official Card</span><select disabled={busy !== null} value={officialId} onChange={(event) => setOfficialId(event.target.value)}>{state.officialCards.map((card) => <option key={card.templateId} value={card.templateId}>{card.name}</option>)}</select></label>
          <button className="primary-button" disabled={busy !== null || !officialId} onClick={duplicate}>{busy === "duplicate" ? "Duplicating…" : "Duplicate into Draft"}</button>
          {error ? <p role="alert">{error}</p> : null}
        </section>
        <section aria-label="Draft details" className="card-drafts-details">
          {selected && editing ? <>
            <h2 ref={detailsHeading} tabIndex={-1} className="card-drafts-details-heading">{selected.definition.name || "Unnamed Draft"}</h2>
            <dl className="card-drafts-stats"><div><dt>Cost</dt><dd>{selected.definition.cost} Mana</dd></div><div><dt>Rarity</dt><dd>{rarityLabel(selected.definition.rarity)}</dd></div><div><dt>Kind</dt><dd>{KIND_LABELS[selected.definition.kind.type]}</dd></div></dl>
            <CardDraftPreview definition={editing} check={check} />
            <DraftCheckSummary check={check} />
            <h3>Edit Draft</h3>
            {route.unknownView !== null ? <p role="note">This link names an unknown editor view (“{route.unknownView}”), so the Form is shown.</p> : null}
            <CardDraftViewTabs view={view} locked={(next) => next === "form" && sourceProblem !== null} onSelect={(next) => showEditor(selected.id, next)}>
              {view === "form"
                ? <CardDraftEditor definition={editing} disabled={saving} onChange={editDefinition} />
                : <CardDraftSourceEditor key={selected.id} definition={editing} disabled={saving} onChange={editDefinition} onProblem={reportSourceProblem} />}
            </CardDraftViewTabs>
            <div className="card-draft-actions" role="group" aria-label="Edit history">
              <button type="button" className="secondary-link" aria-keyshortcuts="Control+Z Meta+Z" disabled={historyLocked || history.past.length === 0} onClick={() => stepHistory(selected, undo)}>Undo</button>
              <button type="button" className="secondary-link" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" disabled={historyLocked || history.future.length === 0} onClick={() => stepHistory(selected, redo)}>Redo</button>
            </div>
            <div className="card-draft-actions">
              <button className="primary-button" aria-keyshortcuts="Control+S Meta+S" disabled={!canSave} onClick={() => void save(selected)}>{saving ? "Saving…" : "Save Draft"}</button>
              {dirty ? <button className="secondary-link" disabled={saving} onClick={() => discardEdits(selected)}>Discard unsaved changes</button> : null}
            </div>
            {dirty ? <p className="card-draft-autosave">{saving ? "Saving Draft…" : autosaveFailed ? "Unsaved changes. This device could not autosave them." : "Unsaved changes · autosaved on this device."}</p> : null}
            {selectedRecovery && staleBase === null ? <p role="note">Recovered unsaved edits autosaved {new Date(selectedRecovery.savedAt).toLocaleString()}. They are not saved until you choose Save Draft.</p> : null}
            {selectedFeedback?.status === "saved" ? <p role="status">{selectedFeedback.message}</p> : null}
            {selectedFeedback?.status === "error" ? <p role="alert">Draft was not saved: {selectedFeedback.message} Your unsaved edits are kept.</p> : null}
            {conflictMessage !== null ? <div role="alert"><p>This Draft changed elsewhere: {conflictMessage} Your unsaved edits are kept.</p><button className="secondary-link" disabled={saving} onClick={() => void loadLatest(selected)}>Load latest saved version</button></div> : null}
            <CardRevisionComparison cardId={selected.definition.id} definition={editing} dirty={dirty} draftRulesText={check.status === "checked" && check.validationErrors.length === 0 ? check.mechanicalText : null} sourceRevision={selected.sourceRevision} />
            <CardArtworkSection cardId={selected.definition.id} systemCards={state.officialCards} />
          </> : <MissingDraftMessage route={routeDraft} hasDrafts={drafts.length > 0} />}
        </section>
      </div> : null}
    </main>
  );
}

function MissingDraftMessage({ route, hasDrafts }: { route: CardWorkshopRoute["draft"]; hasDrafts: boolean }) {
  const next = hasDrafts ? "Select one of your Drafts instead." : "Start a new Card or duplicate an official Card instead.";
  if (route.status === "malformed") return <div role="alert"><p>This Card Workshop link names an invalid Draft (“{route.raw}”).</p><p>{next}</p></div>;
  if (route.status === "id") return <div role="alert"><p>Draft {route.id} is not one of your Drafts. It may have been deleted or belong to another Account.</p><p>{next}</p></div>;
  return <p>Select a Draft to see its saved details.</p>;
}

function savedBase(draft: CardDraft): DraftEdit["base"] {
  return { version: draft.version, definition: draft.definition };
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Three-way merge: values changed locally since `base` win; everything else follows `latest`. */
function rebaseEdits(base: unknown, local: unknown, latest: unknown): unknown {
  if (sameJson(local, base)) return latest;
  if (!isRecord(base) || !isRecord(local) || !isRecord(latest) || local.type !== latest.type || base.type !== latest.type) return local;
  const merged: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(latest), ...Object.keys(local)])) {
    const value = rebaseEdits(base[key], local[key], latest[key]);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}
