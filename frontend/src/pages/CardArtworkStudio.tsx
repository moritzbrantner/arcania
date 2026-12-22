import { useEffect, useMemo, useState, type MouseEvent } from "react";
import {
  createCardArtworkIdentity, loadCardArtworkLibrary, loadCardRevisionHistory, updateCardArtworkIdentity, uploadCardArtwork,
} from "../api";
import {
  artworkCropStyle, CENTERED_ARTWORK_CROP, createCardArtworkCatalog, MAX_ARTWORK_ZOOM,
  type ArtworkCrop, type CardArtworkAsset, type CardArtworkCatalog, type CardArtworkIdentity, type CardArtworkResolution,
} from "../cardArtworkCatalog";
import { CardButton } from "../components/board/Board";
import { createMatchVisualCatalog } from "../matchVisualIdentity";
import { browserRoutePath } from "../routes";
import type { Card, CatalogCard } from "../types";
import type { CardArtworkLibrary, PublishedCardRevisionRecord } from "../types/cardWorkshop";

/** Built-in Card art is referenced as `system:<templateId>`; the backend checks the template exists. */
export const SYSTEM_ART_PREFIX = "system:";
export const ARTWORK_UPLOAD_TYPES = "image/png,image/jpeg,image/webp";
const NEW_IDENTITY = "new";
const PREVIEW_IDENTITY = "preview";

type StudioData = { revisions: PublishedCardRevisionRecord[]; library: CardArtworkLibrary };
type LoadState = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & StudioData);
type Form = { name: string; artworkAssetId: string | null; crop: ArtworkCrop };
type Feedback = { status: "saved" | "error"; message: string } | null;

/**
 * Card artwork identities for the published revisions of one Account Card: upload or pick artwork, set its crop and
 * check it in the Card frame. Artwork is presentation only; it never edits the Draft or a published revision.
 */
export function CardArtworkSection({ cardId, systemCards }: { cardId: string; systemCards: CatalogCard[] }) {
  const [open, setOpen] = useState(false);
  return <section aria-labelledby="card-artwork-heading" className="card-artwork-section">
    <h3 id="card-artwork-heading">Card artwork</h3>
    <p>Artwork belongs to one published revision. Changing it never changes the revision's rules.</p>
    <button type="button" className="secondary-link" aria-expanded={open} aria-controls="card-artwork-studio" onClick={() => setOpen((value) => !value)}>
      {open ? "Close artwork editor" : "Open artwork editor"}
    </button>
    {open ? <div id="card-artwork-studio"><CardArtworkStudio key={cardId} cardId={cardId} systemCards={systemCards} /></div> : null}
  </section>;
}

export function CardArtworkStudio({ cardId, systemCards }: { cardId: string; systemCards: CatalogCard[] }) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [revisionNumber, setRevisionNumber] = useState<number | null>(null);
  const [identityId, setIdentityId] = useState<string>(NEW_IDENTITY);
  const [form, setForm] = useState<Form>({ name: "", artworkAssetId: null, crop: CENTERED_ARTWORK_CROP });
  const [busy, setBusy] = useState<"uploading" | "saving" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [failedImage, setFailedImage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    loadCardRevisionHistory(cardId)
      .then(async (history) => {
        const library = history.revisions.length > 0 ? await loadCardArtworkLibrary() : { assets: [], identities: [] };
        if (cancelled) return;
        setLoad({ status: "ready", revisions: history.revisions, library });
        const newest = history.revisions[0];
        if (newest) choose(newest, library.identities);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoad({ status: "error", message: error instanceof Error ? error.message : "Could not load Card artwork." });
      });
    return () => { cancelled = true; };
  }, [cardId, reload]);

  const systemAssets = useMemo<CardArtworkAsset[]>(
    () => systemCards.map((card) => ({ id: `${SYSTEM_ART_PREFIX}${card.templateId}`, path: card.artPath })),
    [systemCards],
  );

  /** Shows a revision's first artwork identity, or a new one when it has none. */
  function choose(record: PublishedCardRevisionRecord, identities: CardArtworkIdentity[]) {
    const { id, definition } = record.revision;
    const identity = identities.find((candidate) => sameRevision(candidate.cardRevision, id));
    setRevisionNumber(id.revision);
    setIdentityId(identity?.id ?? NEW_IDENTITY);
    setForm(identity ? formOf(identity) : { name: `${definition.name} artwork`, artworkAssetId: null, crop: CENTERED_ARTWORK_CROP });
    setFeedback(null);
    setFailedImage(null);
  }

  const heading = <h4>Artwork for published revisions</h4>;
  if (load.status === "loading") return <div className="card-artwork-studio">{heading}<p>Loading Card artwork…</p></div>;
  if (load.status === "error") {
    return <div className="card-artwork-studio">{heading}<div role="alert"><p>Could not load Card artwork: {load.message}</p>
      <button type="button" className="secondary-link" onClick={() => setReload((value) => value + 1)}>Retry loading artwork</button></div></div>;
  }
  const record = load.revisions.find((candidate) => candidate.revision.id.revision === revisionNumber) ?? load.revisions[0];
  if (!record) return <div className="card-artwork-studio">{heading}<p>Publish this Card to give a revision its artwork.</p></div>;

  const revisionId = record.revision.id;
  const definition = record.revision.definition;
  const identities = load.library.identities.filter((identity) => sameRevision(identity.cardRevision, revisionId));
  const saved = identities.find((identity) => identity.id === identityId) ?? null;
  const assets = [...load.library.assets, ...systemAssets];
  const asset = form.artworkAssetId === null ? null : assets.find((candidate) => candidate.id === form.artworkAssetId) ?? null;
  const resolution = resolvePreview(load.library, systemAssets, revisionId, form);
  const visual = createMatchVisualCatalog([], resolution.catalog ?? undefined).card(
    previewCard(revisionId.cardId, definition),
    { cardRevision: revisionId, visualIdentityId: PREVIEW_IDENTITY },
  );
  const artPath = asset ? browserRoutePath(asset.path) : null;
  const imageFailed = artPath !== null && failedImage === artPath;
  const dirty = saved === null || JSON.stringify(formOf(saved)) !== JSON.stringify(form);
  const nameProblem = form.name.trim() === "" ? "Give this artwork a name." : form.name.trim().length > 60 ? "Use at most 60 characters for the name." : null;

  const edit = (change: Partial<Form>) => { setForm((current) => ({ ...current, ...change })); setFeedback(null); };
  const editCrop = (change: Partial<ArtworkCrop>) => edit({ crop: { ...form.crop, ...change } });

  async function upload(file: File) {
    setBusy("uploading");
    setFeedback(null);
    try {
      const uploaded = await uploadCardArtwork(file);
      setLoad((current) => current.status === "ready" ? { ...current, library: { ...current.library, assets: [...current.library.assets, uploaded] } } : current);
      edit({ artworkAssetId: uploaded.id, crop: CENTERED_ARTWORK_CROP });
      setFailedImage(null);
    } catch (error) {
      setFeedback({ status: "error", message: `Artwork was not uploaded: ${error instanceof Error ? error.message : "Unknown error."}` });
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("saving");
    setFeedback(null);
    const presentation = { name: form.name.trim(), artworkAssetId: form.artworkAssetId, crop: form.crop };
    try {
      const stored = saved === null
        ? await createCardArtworkIdentity({ ...presentation, cardRevision: revisionId })
        : await updateCardArtworkIdentity(saved.id, presentation);
      setLoad((current) => current.status === "ready" ? { ...current, library: { ...current.library, identities: [
        ...current.library.identities.filter((identity) => identity.id !== stored.id), stored,
      ] } } : current);
      setIdentityId(stored.id);
      setForm(formOf(stored));
      setFeedback({ status: "saved", message: `Artwork “${stored.name}” saved. Revision ${revisionId.revision}'s rules are unchanged.` });
    } catch (error) {
      setFeedback({ status: "error", message: `Artwork was not saved: ${error instanceof Error ? error.message : "Unknown error."} Your changes are kept.` });
    } finally {
      setBusy(null);
    }
  }

  function pickFocus(event: MouseEvent<HTMLImageElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    editCrop({
      focusX: clamp((event.clientX - bounds.left) / bounds.width),
      focusY: clamp((event.clientY - bounds.top) / bounds.height),
    });
  }

  const missingAsset = form.artworkAssetId !== null && asset === null;
  return <div className="card-artwork-studio">
    {heading}
    {load.revisions.length > 1 ? <label className="workshop-field"><span>Artwork revision</span>
      <select value={revisionId.revision} disabled={busy !== null} onChange={(event) => {
        const next = load.revisions.find((candidate) => candidate.revision.id.revision === Number(event.target.value));
        if (next) choose(next, load.library.identities);
      }}>
        {load.revisions.map((candidate) => <option key={candidate.revision.id.revision} value={candidate.revision.id.revision}>Revision {candidate.revision.id.revision}</option>)}
      </select></label> : <p>Revision {revisionId.revision}</p>}
    <label className="workshop-field"><span>Artwork identity</span>
      <select value={saved?.id ?? NEW_IDENTITY} disabled={busy !== null} onChange={(event) => {
        const next = identities.find((identity) => identity.id === event.target.value);
        setIdentityId(next?.id ?? NEW_IDENTITY);
        setForm(next ? formOf(next) : { name: `${definition.name} alternate artwork`, artworkAssetId: null, crop: CENTERED_ARTWORK_CROP });
        setFeedback(null);
        setFailedImage(null);
      }}>
        {identities.map((identity) => <option key={identity.id} value={identity.id}>{identity.name}</option>)}
        <option value={NEW_IDENTITY}>{identities.length === 0 ? "New artwork" : "New alternate artwork"}</option>
      </select></label>
    <label className="workshop-field"><span>Artwork name</span>
      <input value={form.name} maxLength={60} disabled={busy !== null} onChange={(event) => edit({ name: event.target.value })} /></label>
    <label className="workshop-field"><span>Artwork image</span>
      <select value={form.artworkAssetId ?? ""} disabled={busy !== null} onChange={(event) => { edit({ artworkAssetId: event.target.value || null }); setFailedImage(null); }}>
        <option value="">No artwork (text-only Card)</option>
        {missingAsset ? <option value={form.artworkAssetId ?? ""}>Unavailable artwork</option> : null}
        {load.library.assets.length > 0 ? <optgroup label="Your uploads">
          {load.library.assets.map((uploaded, index) => <option key={uploaded.id} value={uploaded.id}>Upload {index + 1}</option>)}
        </optgroup> : null}
        <optgroup label="Built-in Card art">
          {systemCards.map((card) => <option key={card.templateId} value={`${SYSTEM_ART_PREFIX}${card.templateId}`}>{card.name}</option>)}
        </optgroup>
      </select></label>
    <label className="workshop-field"><span>Upload artwork (PNG, JPEG or WebP, up to 2 MiB)</span>
      <input type="file" accept={ARTWORK_UPLOAD_TYPES} disabled={busy !== null} onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void upload(file);
      }} /></label>
    {busy === "uploading" ? <p role="status">Uploading artwork…</p> : null}
    {missingAsset || imageFailed ? <p role="alert">
      {missingAsset ? "This artwork is no longer available." : "This artwork image could not be loaded."} The Card shows its text-only frame; choose or upload other artwork.
    </p> : null}
    <fieldset className="card-artwork-crop" disabled={busy !== null || artPath === null || imageFailed}>
      <legend>Crop</legend>
      {artPath !== null && !imageFailed ? <figure className="card-artwork-focus">
        <span className="card-artwork-focus-image">
          <img src={artPath} alt={`${form.name || definition.name} full artwork`} onClick={pickFocus} onError={() => setFailedImage(artPath)} />
          <span className="card-artwork-focus-marker" aria-hidden="true" style={{ left: `${form.crop.focusX * 100}%`, top: `${form.crop.focusY * 100}%` }} />
        </span>
        <figcaption>Click the artwork to set its focal point.</figcaption>
      </figure> : null}
      <label className="workshop-field"><span>Focal point, horizontal (%)</span>
        <input type="range" min={0} max={100} step={1} value={Math.round(form.crop.focusX * 100)} onChange={(event) => editCrop({ focusX: Number(event.target.value) / 100 })} /></label>
      <label className="workshop-field"><span>Focal point, vertical (%)</span>
        <input type="range" min={0} max={100} step={1} value={Math.round(form.crop.focusY * 100)} onChange={(event) => editCrop({ focusY: Number(event.target.value) / 100 })} /></label>
      <label className="workshop-field"><span>Zoom (%)</span>
        <input type="range" min={100} max={MAX_ARTWORK_ZOOM * 100} step={5} value={Math.round(form.crop.zoom * 100)} onChange={(event) => editCrop({ zoom: Number(event.target.value) / 100 })} /></label>
      <button type="button" className="secondary-link" onClick={() => editCrop(CENTERED_ARTWORK_CROP)}>Reset crop</button>
    </fieldset>
    <figure className="card-artwork-frame" aria-label="Card frame preview">
      {/* Inert: the frame is a preview, not a playable Card, and keeps the full in-hand look. */}
      <div inert className="card-artwork-frame-card">
        <CardButton card={previewCard(revisionId.cardId, definition)} visualIdentity={imageFailed ? { ...visual, artPath: null } : visual} selected={false} disabled={false} onClick={() => undefined} />
      </div>
      <figcaption>{previewCaption(resolution.result, revisionId.revision)}</figcaption>
    </figure>
    {nameProblem ? <p className="card-artwork-hint">{nameProblem}</p> : null}
    <div className="card-draft-actions">
      <button type="button" className="primary-button" disabled={busy !== null || !dirty || nameProblem !== null || missingAsset} onClick={() => void save()}>
        {busy === "saving" ? "Saving artwork…" : saved === null ? "Save new artwork" : "Save artwork"}
      </button>
      {saved !== null && dirty ? <button type="button" className="secondary-link" disabled={busy !== null} onClick={() => { setForm(formOf(saved)); setFeedback(null); setFailedImage(null); }}>Discard artwork changes</button> : null}
    </div>
    {feedback?.status === "saved" ? <p role="status">{feedback.message}</p> : null}
    {feedback?.status === "error" ? <p role="alert">{feedback.message}</p> : null}
  </div>;
}

function formOf(identity: CardArtworkIdentity): Form {
  return { name: identity.name, artworkAssetId: identity.artworkAssetId, crop: { ...identity.crop } };
}

/** Resolves the edited artwork through the same exact-revision catalog the match Card frame uses. */
function resolvePreview(
  library: CardArtworkLibrary,
  systemAssets: CardArtworkAsset[],
  cardRevision: CardArtworkIdentity["cardRevision"],
  form: Form,
): { catalog: CardArtworkCatalog | null; result: CardArtworkResolution | null } {
  const prepared = createCardArtworkCatalog({
    identities: [{ id: PREVIEW_IDENTITY, name: form.name.trim() || "Preview", cardRevision, artworkAssetId: form.artworkAssetId, crop: form.crop }],
    assets: [...library.assets, ...systemAssets],
  }, [cardRevision]);
  if (!prepared.ok) return { catalog: null, result: null };
  return { catalog: prepared.catalog, result: prepared.catalog.resolve(cardRevision, PREVIEW_IDENTITY) };
}

function previewCaption(result: CardArtworkResolution | null, revision: number) {
  if (result?.status === "resolved") return `Revision ${revision} with this artwork.`;
  if (result?.reason === "missingAsset") return `Revision ${revision} without artwork: the selected image is unavailable.`;
  return `Revision ${revision} without artwork.`;
}

function previewCard(cardId: string, definition: PublishedCardRevisionRecord["revision"]["definition"]): Card {
  return { id: `${cardId}-artwork-preview`, templateId: cardId, name: definition.name, rarity: definition.rarity, cost: definition.cost, text: definition.text, kind: definition.kind };
}

function sameRevision(left: CardArtworkIdentity["cardRevision"], right: CardArtworkIdentity["cardRevision"]) {
  return left.cardId === right.cardId && left.revision === right.revision;
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}
