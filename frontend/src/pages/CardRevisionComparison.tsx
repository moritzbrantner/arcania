import { useEffect, useState } from "react";
import { loadCardRevisionHistory, previewCardDefinition } from "../api";
import type { CardDefinition, PublishedCardRevisionRecord } from "../types/cardWorkshop";
import { compareDefinitions, type ComparisonStatus } from "./cardRevisionComparison";

const STATUS_LABELS: Record<ComparisonStatus, string> = { changed: "Changed", unchanged: "Unchanged", notCompared: "Not compared yet" };

type HistoryState =
  | { cardId: string; status: "loading" }
  | { cardId: string; status: "error"; message: string }
  | { cardId: string; status: "ready"; revisions: PublishedCardRevisionRecord[] };

type PublishedRulesText = { key: string; text: string | null };

/**
 * Compares the Draft in the editor (unsaved edits included) with one immutable published revision of the same Card.
 * Revisions come from the Account revision history; their rules text comes from the core preview.
 */
export function CardRevisionComparison({ cardId, definition, dirty, draftRulesText, sourceRevision }: {
  /** Local Card ID of the saved Draft, which keys the Account revision history. */
  cardId: string;
  definition: CardDefinition;
  dirty: boolean;
  draftRulesText: string | null;
  sourceRevision: number | null;
}) {
  const [history, setHistory] = useState<HistoryState>({ cardId, status: "loading" });
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<{ cardId: string; revision: number } | null>(null);
  const [publishedRules, setPublishedRules] = useState<PublishedRulesText | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHistory({ cardId, status: "loading" });
    loadCardRevisionHistory(cardId)
      .then((response) => { if (!cancelled) setHistory({ cardId, status: "ready", revisions: response.revisions }); })
      .catch((error: unknown) => {
        if (!cancelled) setHistory({ cardId, status: "error", message: error instanceof Error ? error.message : "Could not load published revisions." });
      });
    return () => { cancelled = true; };
  }, [cardId, reload]);

  const revisions = history.cardId === cardId && history.status === "ready" ? history.revisions : [];
  const pickedRevision = picked?.cardId === cardId ? picked.revision : null;
  // Default: the revision this Draft was forked from, otherwise the newest one.
  const selected = revisions.find((record) => record.revision.id.revision === pickedRevision)
    ?? revisions.find((record) => record.revision.id.revision === sourceRevision)
    ?? revisions[0];
  const selectedKey = selected ? JSON.stringify(selected.revision.definition) : null;

  useEffect(() => {
    if (selectedKey === null) return;
    let cancelled = false;
    previewCardDefinition(JSON.parse(selectedKey) as CardDefinition)
      .then((preview) => { if (!cancelled) setPublishedRules({ key: selectedKey, text: preview.mechanicalText }); })
      .catch(() => { if (!cancelled) setPublishedRules({ key: selectedKey, text: null }); });
    return () => { cancelled = true; };
  }, [selectedKey]);

  const heading = <h3 id="card-revision-comparison-heading">Compare with a published revision</h3>;
  if (history.cardId !== cardId || history.status === "loading") return <section aria-labelledby="card-revision-comparison-heading">{heading}<p>Loading published revisions…</p></section>;
  if (history.status === "error") return <section aria-labelledby="card-revision-comparison-heading">{heading}<div role="alert"><p>Could not load published revisions: {history.message}</p><button className="secondary-link" onClick={() => setReload((value) => value + 1)}>Retry loading revisions</button></div></section>;
  if (!selected) return <section aria-labelledby="card-revision-comparison-heading">{heading}<p>This Card has no published revisions yet.</p></section>;

  const number = selected.revision.id.revision;
  const rulesText = publishedRules?.key === selectedKey ? publishedRules.text : null;
  const comparison = compareDefinitions(definition, selected.revision.definition, { draft: draftRulesText, published: rulesText });
  const draftLabel = dirty ? "Draft (unsaved edits)" : "Draft";
  return <section aria-labelledby="card-revision-comparison-heading" className="card-revision-comparison">
    {heading}
    <label className="workshop-field"><span>Published revision</span><select value={number} onChange={(event) => setPicked({ cardId, revision: Number(event.target.value) })}>
      {revisions.map((record) => <option key={record.revision.id.revision} value={record.revision.id.revision}>
        Revision {record.revision.id.revision} · {new Date(record.createdAt * 1000).toLocaleDateString()}{record.revision.id.revision === sourceRevision ? " · Draft source" : ""}
      </option>)}
    </select></label>
    <p aria-live="polite">{comparison.changedCount === 0
      ? `The ${dirty ? "edited " : ""}Draft matches revision ${number}.`
      : `${comparison.changedCount} ${comparison.changedCount === 1 ? "field differs" : "fields differ"} from revision ${number}.`}</p>
    {comparison.sections.map((section) => <table key={section.title} className="card-revision-comparison-table">
      <caption>{section.title}</caption>
      <thead><tr><th scope="col">Field</th><th scope="col">{draftLabel}</th><th scope="col">Revision {number}</th><th scope="col">Status</th></tr></thead>
      <tbody>{section.rows.map((row) => <tr key={row.label} className={row.status === "changed" ? "changed" : undefined}>
        <th scope="row">{row.label}</th><td>{row.draft}</td><td>{row.published}</td><td>{STATUS_LABELS[row.status]}</td>
      </tr>)}</tbody>
    </table>)}
  </section>;
}
