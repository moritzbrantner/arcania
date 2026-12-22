import type { Meta, StoryObj } from "@storybook/react-vite";
import { catalogCards } from "../components/board.fixtures";
import { withMockApi } from "../storybook/fixtures";
import { storyArtworkHistory, storyArtworkLibrary } from "./CardArtworkStudio.fixtures";
import { CardArtworkStudio } from "./CardArtworkStudio";

const meta = {
  title: "Pages/CardArtworkStudio", component: CardArtworkStudio,
  args: { cardId: "ember-draft", systemCards: catalogCards },
} satisfies Meta<typeof CardArtworkStudio>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AuthoredArtwork: Story = {
  decorators: [withMockApi({ "/api/card-revisions/ember-draft": storyArtworkHistory, "/api/card-artwork": storyArtworkLibrary })],
};

export const Unpublished: Story = {
  args: { cardId: "granite-draft" },
  decorators: [withMockApi({ "/api/card-revisions/granite-draft": { cardId: "granite-draft", revisions: [] } })],
};
