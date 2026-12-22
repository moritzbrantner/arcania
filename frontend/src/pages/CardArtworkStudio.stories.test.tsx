// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "storybook/test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderStory } from "../storybook/renderStory";
import meta, { AuthoredArtwork, Unpublished } from "./CardArtworkStudio.stories";
import { storyArtworkHistory, storyArtworkLibrary, storyArtworkRevision } from "./CardArtworkStudio.fixtures";

type Call = { path: string; method: string; body: unknown; contentType: string | null };
let calls: Call[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? null;
    calls.push({ path, method, body, contentType: headers.get("Content-Type") });
    if (path === "/api/card-revisions/ember-draft") return Response.json(storyArtworkHistory);
    if (path === "/api/card-revisions/granite-draft") return Response.json({ cardId: "granite-draft", revisions: [] });
    if (path === "/api/card-artwork" && method === "GET") return Response.json(storyArtworkLibrary);
    if (path === "/api/card-artwork" && method === "POST") return Response.json({ id: "art-new", path: "/api/card-artwork/art-new" });
    if (path === "/api/card-artwork-identities" && method === "POST") return Response.json({ id: "visual-new", ...(body as object) });
    if (path.startsWith("/api/card-artwork-identities/") && method === "PATCH") {
      return Response.json({ id: decodeURIComponent(path.split("/").pop() ?? ""), cardRevision: storyArtworkRevision, ...(body as object) });
    }
    return Response.json({ message: "Unexpected request" }, { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function framedArt() {
  return within(screen.getByRole("figure", { name: "Card frame preview" })).queryByRole("img");
}

it("previews the saved crop in the Card frame and saves a re-cropped choice for the same revision", async () => {
  const user = userEvent.setup();
  renderStory(meta, AuthoredArtwork);
  expect(await screen.findByLabelText("Artwork identity")).toHaveValue("visual-ember");
  expect(screen.getByText("Revision 2")).toBeVisible();
  const art = framedArt();
  expect(art).toHaveAttribute("src", "/card-art/ember-squire.svg");
  expect(art?.style.objectPosition).toBe("50% 40%");
  expect(art?.style.transform).toBe("scale(1.5)");

  fireEvent.change(screen.getByLabelText("Zoom (%)"), { target: { value: "250" } });
  fireEvent.change(screen.getByLabelText("Focal point, horizontal (%)"), { target: { value: "20" } });
  expect(framedArt()?.style.transform).toBe("scale(2.5)");
  expect(framedArt()?.style.objectPosition).toBe("20% 40%");
  await user.selectOptions(screen.getByLabelText("Artwork image"), "system:spark-jolt");
  await user.click(screen.getByRole("button", { name: "Save artwork" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Artwork “Ember portrait” saved. Revision 2's rules are unchanged.");
  expect(calls.filter((call) => call.method !== "GET")).toEqual([{
    path: "/api/card-artwork-identities/visual-ember", method: "PATCH", contentType: "application/json",
    body: { name: "Ember portrait", artworkAssetId: "system:spark-jolt", crop: { focusX: 0.2, focusY: 0.4, zoom: 2.5 } },
  }]);
  expect(screen.getByRole("button", { name: "Save artwork" })).toBeDisabled();
});

it("uploads alternate artwork and binds a new identity to the exact published revision", async () => {
  const user = userEvent.setup();
  renderStory(meta, AuthoredArtwork);
  await user.selectOptions(await screen.findByLabelText("Artwork identity"), "new");
  expect(screen.getByLabelText("Artwork name")).toHaveValue("Ember Draft alternate artwork");
  expect(framedArt()).toBeNull();

  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "ember.png", { type: "image/png" });
  await user.upload(screen.getByLabelText("Upload artwork (PNG, JPEG or WebP, up to 2 MiB)"), file);
  expect(await screen.findByLabelText("Artwork image")).toHaveValue("art-new");
  expect(framedArt()).toHaveAttribute("src", "/api/card-artwork/art-new");
  fireEvent.click(screen.getByRole("img", { name: "Ember Draft alternate artwork full artwork" }), { clientX: 0, clientY: 0 });
  await user.click(screen.getByRole("button", { name: "Save new artwork" }));

  expect(await screen.findByRole("status")).toHaveTextContent("saved");
  const writes = calls.filter((call) => call.method !== "GET");
  expect(writes[0]).toMatchObject({ path: "/api/card-artwork", method: "POST", contentType: "image/png" });
  expect(writes[1]).toEqual({
    path: "/api/card-artwork-identities", method: "POST", contentType: "application/json",
    body: { name: "Ember Draft alternate artwork", cardRevision: storyArtworkRevision, artworkAssetId: "art-new", crop: { focusX: 0.5, focusY: 0.5, zoom: 1 } },
  });
  expect(screen.getByLabelText("Artwork identity")).toHaveValue("visual-new");
});

it("keeps a missing or failed artwork recoverable with the text-only Card frame", async () => {
  const user = userEvent.setup();
  renderStory(meta, AuthoredArtwork);
  await user.selectOptions(await screen.findByLabelText("Artwork identity"), "visual-lost");
  expect(screen.getByRole("alert")).toHaveTextContent("This artwork is no longer available.");
  expect(framedArt()).toBeNull();
  expect(screen.getByRole("figure", { name: "Card frame preview" })).toHaveTextContent("Ember Draft");
  expect(screen.getByRole("figure", { name: "Card frame preview" })).toHaveTextContent("the selected image is unavailable");
  expect(screen.getByRole("button", { name: "Save artwork" })).toBeDisabled();

  await user.selectOptions(screen.getByLabelText("Artwork image"), "art-story-upload");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.error(screen.getByRole("img", { name: "Lost upload full artwork" }));
  expect(screen.getByRole("alert")).toHaveTextContent("This artwork image could not be loaded.");
  expect(framedArt()).toBeNull();

  await user.selectOptions(screen.getByLabelText("Artwork image"), "system:ember-squire");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(framedArt()).toHaveAttribute("src", "/card-art/ember-squire.svg");
  expect(screen.getByRole("button", { name: "Save artwork" })).toBeEnabled();
});

it("asks for a published revision before loading artwork", async () => {
  renderStory(meta, Unpublished);
  expect(await screen.findByText("Publish this Card to give a revision its artwork.")).toBeVisible();
  expect(calls.map((call) => call.path)).toEqual(["/api/card-revisions/granite-draft"]);
});
