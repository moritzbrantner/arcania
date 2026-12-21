import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyAccount, withMockApi } from "../storybook/fixtures";
import { storyCardDrafts, storyCardRevisionHistories } from "./CardDraftsPage.fixtures";
import { CardDraftsPage } from "./CardDraftsPage";

/** Stands in for the App router: navigation within the Card Workshop updates the page's route query. */
function RoutedCardDraftsPage({ search: initialSearch = "", onNavigate, ...props }: ComponentProps<typeof CardDraftsPage>) {
  const [search, setSearch] = useState(initialSearch);
  return <CardDraftsPage {...props} search={search} onNavigate={(to) => {
    onNavigate(to);
    const url = new URL(to, "https://rune-lanes.invalid");
    if (url.pathname === "/workshop/cards") setSearch(url.search);
  }} />;
}

const revisionHistoryResponses = Object.fromEntries(Object.entries(storyCardRevisionHistories).map(([cardId, history]) => [`/api/card-revisions/${cardId}`, history]));

const meta = {
  title: "Pages/CardDraftsPage", component: CardDraftsPage,
  args: { currentUser: storyAccount, onNavigate: fn(), onSignOut: fn() },
  render: (args) => <RoutedCardDraftsPage {...args} />,
} satisfies Meta<typeof CardDraftsPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  decorators: [withMockApi({ "/api/card-drafts": { drafts: storyCardDrafts }, ...revisionHistoryResponses })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Select Granite Draft" }));
    const details = within(canvas.getByRole("region", { name: "Draft details" }));
    await expect(details.getByText("7 Mana", { exact: true })).toBeVisible();
    await expect(details.getByRole("alert")).toHaveTextContent("armor cannot be negative (value: -1)");
  },
};

export const Empty: Story = {
  decorators: [withMockApi({ "/api/card-drafts": { drafts: [] } })],
};

export const MissingDraftLink: Story = {
  decorators: [withMockApi({ "/api/card-drafts": { drafts: storyCardDrafts }, ...revisionHistoryResponses })],
  args: { search: "?draft=404" },
  play: async ({ canvasElement }) => {
    const details = within(await within(canvasElement).findByRole("region", { name: "Draft details" }));
    await expect(details.getByRole("alert")).toHaveTextContent("Draft 404 is not one of your Drafts.");
  },
};
