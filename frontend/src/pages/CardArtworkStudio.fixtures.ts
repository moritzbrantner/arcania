import type { CardArtworkLibrary } from "../types/cardWorkshop";
import { storyCardRevisionHistories } from "./CardDraftsPage.fixtures";

export const storyArtworkHistory = storyCardRevisionHistories["ember-draft"];
export const storyArtworkRevision = storyArtworkHistory.revisions[0].revision.id;

/** Ember revision 2 has built-in art and an alternate whose upload is gone. */
export const storyArtworkLibrary: CardArtworkLibrary = {
  assets: [{ id: "art-story-upload", path: "/card-art/stoneguard.svg" }],
  identities: [
    { id: "visual-ember", name: "Ember portrait", cardRevision: storyArtworkRevision, artworkAssetId: "system:ember-squire", crop: { focusX: 0.5, focusY: 0.4, zoom: 1.5 } },
    { id: "visual-lost", name: "Lost upload", cardRevision: storyArtworkRevision, artworkAssetId: "art-deleted", crop: { focusX: 0.5, focusY: 0.5, zoom: 1 } },
  ],
};
