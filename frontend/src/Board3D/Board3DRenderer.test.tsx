// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { PerspectiveCamera } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveBoardSurface } from "../boardSurface";
import { catalogCards, storyMatch } from "../components/board.fixtures";
import { createMatchVisualCatalog } from "../matchVisualIdentity";
import type { Building } from "../types";
import { Board3DRenderer } from "./Board3DRenderer";
import type { BuildingMesh } from "./BuildingMesh";
import type { ProceduralMiniature } from "./ProceduralMiniature";

const drawn = vi.hoisted(() => ({
  buildings: [] as string[],
  heroes: {} as Record<string, string | undefined>,
}));

vi.mock("@react-three/fiber", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 8, 8);
  const state = {
    camera,
    gl: { domElement: document.createElement("canvas") },
    size: { width: 800, height: 600 },
  };
  return {
    Canvas: ({ children }: { children: ReactNode }) => <div data-testid="scene">{children}</div>,
    useFrame: vi.fn(),
    useThree: () => state,
  };
});

vi.mock("./BuildingMesh", () => ({
  BuildingMesh: ({ decor }: Parameters<typeof BuildingMesh>[0]) => {
    drawn.buildings.push(decor.visualKind);
    return null;
  },
}));

vi.mock("./ProceduralMiniature", () => ({
  ProceduralMiniature: ({ pieceType, side, recipe }: Parameters<typeof ProceduralMiniature>[0]) => {
    if (pieceType === "hero") {
      drawn.heroes[side] = recipe.heroAppearance?.id;
    }
    return null;
  },
}));

afterEach(() => {
  cleanup();
  drawn.buildings = [];
  drawn.heroes = {};
});

describe("Board3DRenderer", () => {
  it("draws the tile decoration, the Buildings and each Hero's selected appearance", () => {
    const watchtower: Building = {
      id: "building-1",
      templateId: "watchtower",
      name: "Watchtower",
      position: { q: 0, r: 0 },
      effect: { type: "activatedDamageLine", range: 2, amount: 2 },
      activatedThisTurn: false,
    };
    const match = storyMatch();
    match.board.buildings = [watchtower];
    const surface = deriveBoardSurface({
      match,
      viewerSide: "player",
      selectedCard: null,
      selectedPiece: null,
      focusedCoord: null,
      hoveredCoord: null,
      readOnly: false,
      disabled: false,
      tutorialHighlights: [],
      animation: null,
      activeStackItemId: null,
    });

    const { getByTestId } = render(
      <Board3DRenderer
        surface={surface}
        visualCatalog={createMatchVisualCatalog(catalogCards)}
        heroAppearances={[
          {
            side: "player",
            heroType: match.player.hero.heroType,
            appearanceId: `${match.player.hero.heroType}-jade-archivist`,
            source: "ownerSelection",
          },
        ]}
        onFatalRenderError={vi.fn()}
      />,
    );

    // Every tile has a ring, and the middle tile a second one.
    expect(getByTestId("scene").querySelectorAll("torusgeometry")).toHaveLength(surface.tiles.length + 1);
    expect(drawn.buildings).toContain("watchtower");
    expect(drawn.heroes).toEqual({
      player: "runekeeper-jade-archivist",
      opponent: `${match.opponent.hero.heroType}-base`,
    });
  });
});
