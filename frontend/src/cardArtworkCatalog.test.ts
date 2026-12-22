import { describe, expect, it } from "vitest";
import { artworkCropStyle, createCardArtworkCatalog } from "./cardArtworkCatalog";

const revision = { cardId: "ember-squire", revision: 1 };
const look = { name: "Ember art", crop: { focusX: 0.5, focusY: 0.5, zoom: 1 } };
const data = {
  identities: [
    { id: "ember-original", cardRevision: revision, artworkAssetId: "original", ...look },
    { id: "ember-alternate", cardRevision: revision, artworkAssetId: "alternate", ...look },
  ],
  assets: [
    { id: "original", path: "/card-art/ember-squire.svg" },
    { id: "alternate", path: "/card-art/ember-squire-alternate.svg" },
  ],
};

describe("Card artwork catalog", () => {
  it("keeps prepared identities and assets independent of input and exported data mutations", () => {
    const source = structuredClone(data);
    const known = structuredClone([revision]);
    const prepared = createCardArtworkCatalog(source, known);
    if (!prepared.ok) {
      throw new Error("catalog should prepare");
    }
    source.assets[0].path = "/mutated-input.svg";
    source.identities[0].cardRevision.revision = 9;
    source.identities[0].artworkAssetId = "alternate";
    source.identities[0].crop.zoom = 3;
    known[0].revision = 10;
    const exported = prepared.catalog.toJSON();
    const exportedAsset = exported.assets.find((asset) => asset.id === "original");
    const exportedIdentity = exported.identities.find((identity) => identity.id === "ember-original");
    if (!exportedAsset || !exportedIdentity) {
      throw new Error("exported identities should exist");
    }
    // A JavaScript consumer can mutate readonly DTOs at runtime.
    Object.assign(exportedAsset, { path: "/mutated-export.svg" });
    Object.assign(exportedIdentity.cardRevision, { revision: 11 });
    const resolved = prepared.catalog.resolve(revision, "ember-original");
    Object.assign(resolved.cardRevision, { revision: 12 });
    expect(prepared.catalog.resolve(revision, "ember-original")).toEqual({
      status: "resolved", visualIdentityId: "ember-original", cardRevision: revision,
      artPath: "/card-art/ember-squire.svg", crop: look.crop,
    });
    expect(prepared.catalog.toJSON()).toEqual(data);
  });

  it("reports malformed serializable input without throwing or accepting mechanics fields", () => {
    const inputs: unknown[] = [
      null, [], {}, { identities: {}, assets: [] },
      { ...data, definition: { cost: 99 } },
      { ...data, identities: [{ id: "", cardRevision: revision, artworkAssetId: null, ...look }] },
      { ...data, identities: [{ id: "art", cardRevision: { ...revision, revision: 0 }, artworkAssetId: null, ...look }] },
      { ...data, identities: [{ id: "art", cardRevision: { ...revision, revision: 1.5 }, artworkAssetId: null, ...look }] },
      { ...data, identities: [{ id: "art", cardRevision: { ...revision, revision: 4294967296 }, artworkAssetId: null, ...look }] },
      { ...data, identities: [{ id: "art", cardRevision: { ...revision, cardId: "" }, artworkAssetId: null, ...look }] },
      { ...data, identities: [{ id: "art", cardRevision: revision, artworkAssetId: 12 }] },
      { ...data, identities: [{ id: "art", cardRevision: revision, artworkAssetId: null, cost: 99 }] },
      { identities: [], assets: [{ id: "asset", path: " " }] },
      { identities: [], assets: [{ id: "asset", path: "/art.svg", definition: {} }] },
    ];
    for (const input of inputs) {
      const result = createCardArtworkCatalog(input, [revision]);
      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error("malformed catalog should fail");
      }
      expect(result.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "invalidInput", path: expect.any(String), message: expect.any(String) }),
      ]));
    }
  });

  it("rejects duplicate visual and asset identities without silently overwriting either", () => {
    const result = createCardArtworkCatalog({
      identities: [...data.identities, { id: "ember-original", cardRevision: revision, artworkAssetId: "alternate", ...look }],
      assets: [...data.assets, { id: "original", path: "/different.svg" }],
    }, [revision]);
    expect(result).toEqual({ ok: false, errors: [
      { code: "duplicateIdentity", id: "ember-original" },
      { code: "duplicateAsset", id: "original" },
    ] });
  });

  it("rejects visual identities referring to an unpublished exact revision", () => {
    const unknown = { cardId: "ember-squire", revision: 2 };
    const result = createCardArtworkCatalog({
      assets: data.assets,
      identities: [{ id: "ember-original", artworkAssetId: "original", cardRevision: unknown, ...look }],
    }, [revision]);
    expect(result).toEqual({ ok: false, errors: [{
      code: "unknownRevision", visualIdentityId: "ember-original", cardRevision: unknown,
    }] });
  });

  it("falls back explicitly for mismatched revisions and unavailable identities or artwork", () => {
    const prepared = createCardArtworkCatalog({
      ...data,
      identities: [
        ...data.identities,
        { id: "missing-art", cardRevision: revision, artworkAssetId: "unavailable", ...look },
        { id: "no-art", cardRevision: revision, artworkAssetId: null, ...look },
      ],
    }, [revision]);
    if (!prepared.ok) {
      throw new Error("catalog should prepare");
    }
    for (const [cardRevision, visualIdentityId, reason] of [
      [{ cardId: "ember-squire", revision: 2 }, "ember-original", "revisionMismatch"],
      [{ cardId: "other-card", revision: 1 }, "ember-original", "revisionMismatch"],
      [revision, "unknown", "missingIdentity"],
      [revision, null, "missingIdentity"],
      [revision, "missing-art", "missingAsset"],
      [revision, "no-art", "noArtwork"],
    ] as const) {
      expect(prepared.catalog.resolve(cardRevision, visualIdentityId)).toEqual({
        status: "fallback", reason, visualIdentityId, cardRevision, artPath: null,
      });
    }
  });

  it("resolves alternate artwork for one exact gameplay revision and round-trips identities", () => {
    const prepared = createCardArtworkCatalog(data, [revision]);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      throw new Error("catalog should prepare");
    }
    const original = prepared.catalog.resolve(revision, "ember-original");
    const alternate = prepared.catalog.resolve(revision, "ember-alternate");
    expect(original).toEqual({
      status: "resolved", visualIdentityId: "ember-original", cardRevision: revision,
      artPath: "/card-art/ember-squire.svg", crop: look.crop,
    });
    expect(alternate).toEqual({
      status: "resolved", visualIdentityId: "ember-alternate", cardRevision: revision,
      artPath: "/card-art/ember-squire-alternate.svg", crop: look.crop,
    });
    expect(prepared.catalog.toJSON()).toEqual(data);
    const restored = createCardArtworkCatalog(JSON.parse(JSON.stringify(prepared.catalog)), [revision]);
    expect(restored.ok).toBe(true);
    if (!restored.ok) {
      throw new Error("serialized catalog should prepare");
    }
    expect(restored.catalog.resolve(revision, "ember-alternate")).toEqual(alternate);
  });

  it("rejects crops outside the artwork or zoom bounds and missing names", () => {
    for (const identity of [
      { id: "art", cardRevision: revision, artworkAssetId: null, name: "Art", crop: { focusX: -0.1, focusY: 0.5, zoom: 1 } },
      { id: "art", cardRevision: revision, artworkAssetId: null, name: "Art", crop: { focusX: 0.5, focusY: 1.1, zoom: 1 } },
      { id: "art", cardRevision: revision, artworkAssetId: null, name: "Art", crop: { focusX: 0.5, focusY: 0.5, zoom: 0.5 } },
      { id: "art", cardRevision: revision, artworkAssetId: null, name: "Art", crop: { focusX: 0.5, focusY: 0.5, zoom: 4.5 } },
      { id: "art", cardRevision: revision, artworkAssetId: null, name: "Art", crop: { focusX: 0.5, focusY: 0.5 } },
      { id: "art", cardRevision: revision, artworkAssetId: null, name: " ", crop: look.crop },
      { id: "art", cardRevision: revision, artworkAssetId: null, crop: look.crop },
    ]) {
      expect(createCardArtworkCatalog({ identities: [identity], assets: [] }, [revision]).ok).toBe(false);
    }
  });

  it("keeps the focal point in view and zooms around it", () => {
    expect(artworkCropStyle({ focusX: 0.5, focusY: 0.5, zoom: 1 })).toEqual({
      objectPosition: "50% 50%", transformOrigin: "50% 50%",
    });
    expect(artworkCropStyle({ focusX: 0.123, focusY: 1, zoom: 2.5 })).toEqual({
      objectPosition: "12.3% 100%", transformOrigin: "12.3% 100%", transform: "scale(2.5)",
    });
  });
});
