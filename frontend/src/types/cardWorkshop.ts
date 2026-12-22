import type { CardRevisionId, CatalogCard } from "./index";
import type { CardArtworkAsset, CardArtworkIdentity } from "../cardArtworkCatalog";

export type CardDefinition = Pick<CatalogCard, "id" | "name" | "rarity" | "cost" | "text" | "kind"> & {
  taxonomy?: { faction?: string; element?: string; traits?: string[]; families?: string[] };
};

export type CardDefinitionValidationError =
  | { code: "invalidId"; value: string }
  | { code: "blankName" }
  | { code: "invalidTaxonomyTag" | "duplicateTaxonomyTag"; field: string; value: string }
  | { code: "negativeValue" | "nonPositiveValue"; field: string; value: number }
  | { code: "zeroValue" | "emptyStatChange" | "emptyEffectSequence" | "nestedEffectSequence" | "incompatibleEffectSteps"
      | "illegalStepSelector" | "unreachableStepCondition"; field: string }
  | { code: "tooManyEffectSteps" | "statusDurationTooLong"; field: string; max: number };

/** Core check of an unsaved definition; mechanical text is present only for a valid (executable) definition. */
export type CardDefinitionPreview = {
  validationErrors: CardDefinitionValidationError[];
  mechanicalText: string | null;
};

export type CardDraft = {
  id: number;
  version: number;
  catalogId: string;
  definition: CardDefinition;
  validationErrors: CardDefinitionValidationError[];
  sourceRevision: number | null;
  createdAt: number;
  updatedAt: number;
};

/** An immutable published revision of an Account Card; histories list them newest first. */
export type PublishedCardRevisionRecord = {
  revision: { id: CardRevisionId; definition: CardDefinition };
  createdAt: number;
};

export type CardRevisionHistory = { cardId: string; revisions: PublishedCardRevisionRecord[] };

export type CardRevisionTransfer = {
  schemaVersion: 1;
  revision: { id: CardRevisionId; definition: CardDefinition };
};

/** `GET /api/card-artwork`: the Account's uploaded assets and Card artwork identities (a `CardArtworkCatalogData`). */
export type CardArtworkLibrary = {
  assets: CardArtworkAsset[];
  identities: CardArtworkIdentity[];
};
