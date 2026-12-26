// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { renderStory } from "../storybook/renderStory";
import { TUTORIAL_COMPLETION_STORAGE_KEY } from "../tutorial/tutorialReducer";
import meta, { Intro } from "./TutorialPage.stories";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

// One linear journey of ~25 full-page interactions (React dev renders plus jsdom
// accessibility queries): ~0.8s of synchronous CPU alone, ~2.4s inside the full
// parallel suite. The tutorial is a single state machine, so splitting it would
// replay the same steps; it gets a budget sized for a loaded machine instead of
// the 5s default.
const TUTORIAL_JOURNEY_TIMEOUT_MS = 20_000;

it("plays the Tutorial story through Movement Cards, entry AP and final Card Play", { timeout: TUTORIAL_JOURNEY_TIMEOUT_MS }, () => {
  renderStory(meta, Intro);
  expectPlayerBudgets(3);
  continueIntro();
  fireEvent.click(tile("q 0, r 1, occupied by your hero"));
  continueIntro();
  fireEvent.click(handCard(/Ember Squire/));
  continueIntro();
  fireEvent.click(handCard(/Ember Squire/));
  expect(tile("q 0, r 0, empty hex")).toHaveClass(/\blegal\b/);
  expect(tile("q 0, r 0, empty hex")).toHaveClass("tutorial-highlight");
  fireEvent.click(tile("q 0, r 0, empty hex"));
  expectPlayerBudgets(2);
  expect(document.querySelector('[data-tutorial-target="tutorial-phase"]')).toHaveTextContent("Opponent priority");
  expect(action("End Turn")).toBeDisabled();
  expect(board().queryByRole("button", { name: "q 0, r 0, occupied by your unit" })).not.toBeInTheDocument();

  continueIntro();
  fireEvent.click(action("Let Opponent Pass"));
  expect(tile("q 0, r 0, occupied by your unit").querySelector(".piece-token-stat-row > span:nth-of-type(3)")).toHaveTextContent("1");
  expect(screen.getByText("Movement Phase")).toBeVisible();
  continueIntro();
  fireEvent.click(tile("q 0, r 0, occupied by your unit"));
  expect(tile("q 1, r 0, empty hex")).toHaveClass(/\blegal\b/);
  fireEvent.click(tile("q 1, r 0, empty hex"));
  expect(tile("q 0, r 0, occupied by your unit").querySelector(".piece-token-stat-row > span:nth-of-type(3)")).toHaveTextContent("0");
  continueIntro();
  fireEvent.click(action("Let Opponent Pass"));
  expect(tile("q 1, r 0, occupied by your unit").querySelector(".piece-token-stat-row > span:nth-of-type(3)")).toHaveTextContent("0");
  expectPlayerBudgets(2);
  continueIntro();
  fireEvent.click(action("Start Attack"));
  expect(screen.getByText("Attack Phase")).toBeVisible();
  continueIntro();
  fireEvent.click(action("Finish Attacks"));
  expect(screen.getByText("Card Play")).toBeVisible();
  expect(actions().queryByRole("button", { name: "Start Attack" })).not.toBeInTheDocument();
  expectPlayerBudgets(2);
  continueIntro();
  fireEvent.click(action("End Turn"));
  continueIntro();
  fireEvent.click(handCard(/Spark Jolt/));
  fireEvent.click(tile("q 1, r -1, occupied by the opponent's unit"));
  expectPlayerBudgets(1);
  expect(window.localStorage.getItem(TUTORIAL_COMPLETION_STORAGE_KEY)).toBeNull();
  continueIntro();
  fireEvent.click(action("Let Opponent Pass"));
  expect(board().queryByRole("button", { name: "q 1, r -1, occupied by the opponent's unit" })).not.toBeInTheDocument();
  continueIntro();
  fireEvent.click(action("Pass Priority"));
  expect(region(".tutorial-objective-panel").getByRole("button", { name: "Start Playing" })).toBeVisible();
  expect(window.localStorage.getItem(TUTORIAL_COMPLETION_STORAGE_KEY)).toBe("true");
});

// Role queries are scoped to the UI region that owns the control. An unscoped
// getByRole computes the implicit role and accessible name of every element on
// the page (hand cards, stack, log, board), which costs tens of ms per query in
// jsdom; across this journey that was ~65% of the test's CPU time and pushed it
// past the 5s timeout when the machine was loaded.
function region(selector: string) {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`Missing tutorial region ${selector}`);
  }
  return within(element);
}

function board() {
  return region(".board");
}

function actions() {
  return region(".match-action-dock");
}

function action(name: string) {
  return actions().getByRole("button", { name });
}

function handCard(name: RegExp) {
  return region('[data-tutorial-target="tutorial-hand"]').getByRole("button", { name });
}

function continueIntro() {
  fireEvent.click(region(".tutorial-overlay").getByRole("button", { name: "Continue" }));
}

function tile(name: string) {
  return board().getByRole("button", { name });
}

function expectPlayerBudgets(mana: number) {
  expect(document.querySelector(".player-badge.player > span:nth-of-type(3)")).toHaveTextContent("3/3");
  expect(document.querySelector(".player-badge.player > span:nth-of-type(4)")).toHaveTextContent(`${mana}/3`);
}
