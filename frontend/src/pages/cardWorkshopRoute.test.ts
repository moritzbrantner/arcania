import { expect, it } from "vitest";
import { cardWorkshopPath, parseCardWorkshopRoute } from "./cardWorkshopRoute";

it("parses Draft selection and editor view from the route query", () => {
  expect(parseCardWorkshopRoute("")).toEqual({ draft: { status: "default" }, view: "form", unknownView: null });
  expect(parseCardWorkshopRoute("?draft=12&view=source")).toEqual({ draft: { status: "id", id: 12 }, view: "source", unknownView: null });
  expect(parseCardWorkshopRoute("draft=0").draft).toEqual({ status: "malformed", raw: "0" });
  expect(parseCardWorkshopRoute("draft=1e3").draft).toEqual({ status: "malformed", raw: "1e3" });
  expect(parseCardWorkshopRoute("draft=99999999999999999").draft).toEqual({ status: "malformed", raw: "99999999999999999" });
  expect(parseCardWorkshopRoute("view=diff")).toMatchObject({ view: "form", unknownView: "diff" });
});

it("round-trips paths and keeps the default Form view out of the URL", () => {
  expect(cardWorkshopPath(null, "form")).toBe("/workshop/cards");
  expect(cardWorkshopPath(3, "form")).toBe("/workshop/cards?draft=3");
  expect(cardWorkshopPath(3, "source")).toBe("/workshop/cards?draft=3&view=source");
  expect(parseCardWorkshopRoute(cardWorkshopPath(3, "source").split("?")[1])).toMatchObject({ draft: { status: "id", id: 3 }, view: "source" });
});
