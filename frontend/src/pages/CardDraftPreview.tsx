import { useEffect, useState } from "react";
import { previewCardDefinition } from "../api";
import { rarityLabel } from "../deckHelpers";
import type { CardKind } from "../types";
import type { CardDefinition, CardDefinitionPreview, CardDefinitionValidationError } from "../types/cardWorkshop";
import { draftInputProblems } from "./CardDraftEditor";

export const KIND_LABELS: Record<CardKind["type"], string> = {
  unit: "Unit", spell: "Spell", item: "Item", building: "Building", manaSource: "Mana source",
};

/** Delay before asking the core to check an edited definition, so typing does not send a request per keystroke. */
const PREVIEW_DEBOUNCE_MS = 250;

/** The rules check that belongs to the definition currently in the editor. */
export type DraftCheck =
  | { status: "blocked"; problems: string[] }
  | { status: "checking" }
  | { status: "failed"; message: string }
  | { status: "checked"; validationErrors: CardDefinitionValidationError[]; mechanicalText: string | null };

type PreviewResult = { key: string } & ({ preview: CardDefinitionPreview } | { message: string });

/**
 * Asks rune-lanes-core (through the backend) for validation and mechanical text of the edited definition. A result
 * only counts for the exact definition it was requested for, so a stale answer never describes newer edits.
 */
function useCorePreview(definition: CardDefinition | undefined, enabled: boolean): PreviewResult | null {
  const key = definition ? JSON.stringify(definition) : null;
  const [result, setResult] = useState<PreviewResult | null>(null);
  useEffect(() => {
    if (key === null || !enabled) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      previewCardDefinition(JSON.parse(key) as CardDefinition)
        .then((preview) => { if (!cancelled) setResult({ key, preview }); })
        .catch((error: unknown) => {
          if (!cancelled) setResult({ key, message: error instanceof Error ? error.message : "Could not check the Draft." });
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [key, enabled]);
  return result !== null && result.key === key ? result : null;
}

/**
 * Check for the edited definition. Unedited Drafts use the diagnostics the core stored on save; edited ones wait for
 * the core preview. Values the Draft API cannot represent are reported without asking the core.
 */
export function useDraftCheck(definition: CardDefinition | undefined, saved: { dirty: boolean; validationErrors: CardDefinitionValidationError[] }): DraftCheck {
  const problems = definition ? draftInputProblems(definition) : [];
  const result = useCorePreview(definition, problems.length === 0);
  if (problems.length > 0) return { status: "blocked", problems };
  if (!saved.dirty) {
    if (saved.validationErrors.length > 0) return { status: "checked", validationErrors: saved.validationErrors, mechanicalText: null };
    if (result && "message" in result) return { status: "failed", message: result.message };
    return { status: "checked", validationErrors: [], mechanicalText: result ? result.preview.mechanicalText : null };
  }
  if (!result) return { status: "checking" };
  if ("message" in result) return { status: "failed", message: result.message };
  return { status: "checked", ...result.preview };
}

/** Live visual Card: authored name, cost, rarity and text with the core's mechanical rules text. */
export function CardDraftPreview({ definition, check }: { definition: CardDefinition; check: DraftCheck }) {
  const playable = check.status === "checked" && check.validationErrors.length === 0;
  const mechanicalText = playable ? check.mechanicalText : null;
  const authoredText = definition.text.trim();
  const showAuthored = authoredText !== "" && authoredText !== mechanicalText;
  const notPlayable = check.status === "blocked" || (check.status === "checked" && check.validationErrors.length > 0);
  return <figure className={`card-draft-preview ${definition.rarity}${notPlayable ? " not-playable" : ""}`} aria-label="Card preview">
    <span className="card-draft-preview-cost" aria-label={`${Number.isNaN(definition.cost) ? "Missing" : definition.cost} Mana`}>{Number.isNaN(definition.cost) ? "?" : definition.cost}</span>
    <strong className="card-draft-preview-name">{definition.name.trim() || "Unnamed Card"}</strong>
    <span className="card-draft-preview-type">{rarityLabel(definition.rarity)} {KIND_LABELS[definition.kind.type]}</span>
    {notPlayable
      ? <p className="card-draft-preview-rules card-draft-preview-blocked">Not playable until the validation problems are fixed.</p>
      : <p className="card-draft-preview-rules">{mechanicalText ?? (check.status === "failed" ? "Rules text unavailable." : "Checking rules text…")}</p>}
    {showAuthored ? <p className="card-draft-preview-flavor">{authoredText}</p> : null}
  </figure>;
}

/** Validation feedback for the edited definition. */
export function DraftCheckSummary({ check }: { check: DraftCheck }) {
  switch (check.status) {
    case "blocked":
      return <div role="alert"><p>This Draft cannot be checked until these values are fixed:</p><ul>{check.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>;
    case "checking":
      return <p aria-live="polite">Checking the edited Draft…</p>;
    case "failed":
      return <p role="alert">Could not check the edited Draft: {check.message}</p>;
    case "checked":
      return check.validationErrors.length === 0
        ? <p>Draft validation passed.</p>
        : <div role="alert"><p>This Draft has validation errors:</p><ul>{check.validationErrors.map((error, index) => <li key={index}>{diagnosticMessage(error)}</li>)}</ul></div>;
  }
}

function diagnosticMessage(error: CardDefinitionValidationError): string {
  if (error.code === "invalidId") return `Card ID contains unsupported characters: ${error.value}.`;
  if (error.code === "blankName") return "Card name is required.";
  const field = error.field.replace(/^(kind|taxonomy)\./, "").replaceAll(".", " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  switch (error.code) {
    case "invalidTaxonomyTag": return `${field}: invalid tag ${error.value}.`;
    case "duplicateTaxonomyTag": return `${field}: duplicate tag ${error.value}.`;
    case "negativeValue": return `${field} cannot be negative (value: ${error.value}).`;
    case "nonPositiveValue": return `${field} must be positive (value: ${error.value}).`;
    case "zeroValue": return `${field} cannot be zero.`;
    case "emptyStatChange": return `${field} has no effective stat change.`;
    case "emptyEffectSequence": return `${field} needs at least one step.`;
    case "tooManyEffectSteps": return `${field} allows at most ${error.max} steps.`;
    case "nestedEffectSequence": return `${field} cannot be another sequence.`;
    case "incompatibleEffectSteps": return `${field} have no single target every step accepts.`;
    case "illegalStepSelector": return `${field} names a piece this step's effect cannot act on.`;
    case "unreachableStepCondition": return `${field} can never hold when this step is reached.`;
    case "duplicateCardHook": return `${field}: this Unit already has a hook for that event.`;
  }
}
