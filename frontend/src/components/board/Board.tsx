import { useEffect, useMemo, useState } from "react";
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from "react";
import { Board3DRenderer } from "../../Board3D/Board3DRenderer";
import type { BoardAnimationCue } from "../../boardAnimations";
import { deriveBoardSurface } from "../../boardSurface";
import { useBoardRendererDegradation } from "../../boardRendererDegradation";
import { createMatchVisualCatalog, type MatchVisualCatalog } from "../../matchVisualIdentity";
import type { BoardPiece, BoardUnit } from "../../appTypes";
import type {
  BoardVisualMode,
  Card,
  HexCoord,
  HexTile,
  HeroAppearanceAssignment,
  MatchState,
  Side,
} from "../../types";
import type { BoardTutorialHighlight } from "../../tutorial/tutorialHighlights";
import { TargetingOverlay } from "../../targetingOverlay";
import { useDomBoardProjection } from "./domBoardProjection";
import { coordKey } from "../../matchBoardHelpers";
import { viewerSideShortLabel } from "../../labels";
import { TargetingStackOverlay } from "./MatchDisplays";
import { PieceToken } from "./PieceToken";

const EMPTY_MATCH_VISUAL_CATALOG = createMatchVisualCatalog([]);

export function Board({
  match,
  animation,
  boardVisualMode,
  viewerSide,
  visualCatalog = EMPTY_MATCH_VISUAL_CATALOG,
  selectedCard,
  selectedPiece,
  focusedCoord,
  heroAppearances,
  disabled,
  readOnly = false,
  onTileClick,
  onTileDrop,
  onUnitContextMenu,
  onFocusedUnitChange,
  tutorialHighlights = [],
}: {
  match: MatchState;
  animation?: BoardAnimationCue | null;
  boardVisualMode: BoardVisualMode;
  viewerSide: Side;
  visualCatalog?: MatchVisualCatalog;
  selectedCard: Card | null;
  selectedPiece: BoardPiece | null;
  focusedCoord?: HexCoord | null;
  heroAppearances?: HeroAppearanceAssignment[];
  disabled: boolean;
  readOnly?: boolean;
  onTileClick?: (tile: HexTile) => void;
  onTileDrop?: (tile: HexTile, cardId: string) => void;
  onUnitContextMenu?: (unit: BoardUnit, position: { x: number; y: number }) => void;
  onFocusedUnitChange?: (pieceId: string | null) => void;
  tutorialHighlights?: BoardTutorialHighlight[];
}) {
  const rendererDegradation = useBoardRendererDegradation({
    requestedMode: boardVisualMode,
    readOnly,
  });
  const [hoveredCoord, setHoveredCoord] = useState<HexCoord | null>(null);
  const [activeStackItemId, setActiveStackItemId] = useState<string | null>(null);
  const { renderer } = rendererDegradation;
  const boardCoords = useMemo(
    () => match.board.tiles.map((tile) => tile.coord),
    [match.board.tiles],
  );
  const domProjection = useDomBoardProjection(boardCoords, renderer === "2d");
  const [visibleAnimation, setVisibleAnimation] = useState<BoardAnimationCue | null>(animation ?? null);
  const animationByPieceId = useMemo(
    () => new Map((visibleAnimation?.pieces ?? []).map((pieceAnimation) => [pieceAnimation.pieceId, pieceAnimation])),
    [visibleAnimation],
  );
  const surface = useMemo(
    () =>
      deriveBoardSurface({
        match,
        viewerSide,
        selectedCard,
        selectedPiece,
        focusedCoord: focusedCoord ?? null,
        hoveredCoord,
        readOnly,
        disabled,
        tutorialHighlights,
        animation: visibleAnimation,
        activeStackItemId,
      }),
    [
      activeStackItemId,
      disabled,
      focusedCoord,
      hoveredCoord,
      match,
      readOnly,
      selectedCard,
      selectedPiece,
      tutorialHighlights,
      viewerSide,
      visibleAnimation,
    ],
  );

  useEffect(() => {
    setVisibleAnimation(animation ?? null);
    if (!animation) {
      return;
    }

    const timeoutId = window.setTimeout(
      () => setVisibleAnimation((current) => (current?.sequence === animation.sequence ? null : current)),
      animation.durationMs,
    );

    return () => window.clearTimeout(timeoutId);
  }, [animation]);

  useEffect(() => {
    if (!activeStackItemId || match.actionStack.some((item) => item.id === activeStackItemId)) {
      return;
    }

    setActiveStackItemId(null);
  }, [activeStackItemId, match.actionStack]);

  useEffect(() => {
    setHoveredCoord(null);
  }, [selectedCard?.id, selectedPiece?.id]);

  if (renderer === "3d") {
    return (
      <section
        className={`board board-visual-mode-${boardVisualMode} ${readOnly ? "read-only" : ""}`}
        data-board-visual-mode={boardVisualMode}
        data-board-renderer="3d"
        data-board-asset-failures={rendererDegradation.assetFailureCount}
        aria-label="Hex board"
      >
        {rendererDegradation.notice ? (
          <div className="board-renderer-notice" role="status">
            {rendererDegradation.notice}
          </div>
        ) : null}
        <TargetingStackOverlay
          stack={match.actionStack}
          prioritySide={match.prioritySide}
          activeStackItemId={activeStackItemId}
          onActiveStackItemChange={setActiveStackItemId}
        />
        <Board3DRenderer
          surface={surface}
          animation={visibleAnimation}
          visualCatalog={visualCatalog}
          heroAppearances={heroAppearances}
          onTileClick={onTileClick}
          onTileDrop={onTileDrop}
          onTileContextMenu={(tile, event) => {
            const piece = surface.tiles.find(
              (surfaceTile) => coordKey(surfaceTile.coord) === coordKey(tile.coord),
            )?.piece;
            if (piece?.pieceType !== "unit" || !onUnitContextMenu) {
              return;
            }

            onUnitContextMenu(piece, { x: event.clientX, y: event.clientY });
          }}
          onTileHoverChange={setHoveredCoord}
          onFatalRenderError={rendererDegradation.reportFatalRenderFailure}
          onAssetFailure={rendererDegradation.reportAssetFailure}
        />
      </section>
    );
  }

  return (
    <section
      className={`board board-visual-mode-${boardVisualMode} ${readOnly ? "read-only" : ""}`}
      data-board-visual-mode={boardVisualMode}
      data-board-renderer="2d"
      aria-label="Hex board"
    >
      {rendererDegradation.notice ? (
        <div className="board-renderer-notice" role="status">
          {rendererDegradation.notice}
        </div>
      ) : null}
      <TargetingStackOverlay
        stack={match.actionStack}
        prioritySide={match.prioritySide}
        activeStackItemId={activeStackItemId}
        onActiveStackItemChange={setActiveStackItemId}
      />
      <div className="hex-board-field" ref={domProjection.containerRef}>
        <TargetingOverlay
          indicators={surface.targetingIndicators}
          projection={domProjection.projection}
        />
        <div className="hex-board">
          {surface.columns.map((column) => (
            <div className="hex-column" key={column.q}>
              {column.tiles.map((surfaceTile) => {
                const {
                  tile,
                  piece,
                  displayPiece,
                  droppedItemCount,
                  hasManaSource,
                  hasBuilding,
                  building,
                  isLegal,
                  isSelected,
                  isFocused,
                  tutorialHighlightTone,
                  title,
                } = surfaceTile;
                const tileKey = coordKey(surfaceTile.coord);
                const occupantClass = displayPiece ? `occupied occupied-${displayPiece.side}` : "";

                return (
                  <button
                    key={tileKey}
                    ref={(element) => domProjection.registerElement(surfaceTile.coord, element)}
                    className={`hex-tile ${hasManaSource ? "mana-source" : ""} ${hasBuilding ? "building" : ""} ${building ? `building-${building.effect.type}` : ""} ${occupantClass} ${isLegal ? "legal" : ""} ${isSelected ? "selected-piece" : ""} ${isFocused ? "keyboard-focused" : ""} ${tutorialHighlightTone ? `tutorial-highlight tutorial-highlight-${tutorialHighlightTone}` : ""}`}
                    type="button"
                    disabled={surface.disabled && !surface.readOnly}
                    tabIndex={surface.readOnly ? -1 : undefined}
                    onPointerEnter={() => setHoveredCoord(tile.coord)}
                    onPointerLeave={() => setHoveredCoord(null)}
                    onFocus={() => {
                      setHoveredCoord(tile.coord);
                      onFocusedUnitChange?.(piece?.pieceType === "unit" ? piece.id : null);
                    }}
                    onBlur={() => setHoveredCoord(null)}
                    onClick={() => {
                      if (surface.isInteractive) {
                        onTileClick?.(tile);
                      }
                    }}
                    onDragOver={(event: ReactDragEvent<HTMLButtonElement>) => {
                      if (readOnly || disabled || !selectedCard || !isLegal) {
                        return;
                      }

                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                    }}
                    onDrop={(event: ReactDragEvent<HTMLButtonElement>) => {
                      if (readOnly || disabled || !onTileDrop) {
                        return;
                      }

                      event.preventDefault();
                      const cardId = event.dataTransfer.getData("text/plain");
                      if (cardId) {
                        onTileDrop(tile, cardId);
                      }
                    }}
                    onContextMenu={(event: ReactMouseEvent<HTMLButtonElement>) => {
                      if (readOnly || piece?.pieceType !== "unit" || !onUnitContextMenu) {
                        return;
                      }

                      event.preventDefault();
                      onUnitContextMenu(piece, { x: event.clientX, y: event.clientY });
                    }}
                    title={title}
                    aria-label={title}
                  >
                    {hasManaSource ? (
                      <span className="mana-source-marker" aria-hidden="true">
                        M
                      </span>
                    ) : null}
                    {building && !hasManaSource ? (
                      <span className="building-marker" aria-hidden="true">
                        B
                      </span>
                    ) : null}
                    {displayPiece ? (
                      <>
                        <span
                          className={`hex-occupant-marker ${displayPiece.side}`}
                          aria-hidden="true"
                        >
                          {viewerSideShortLabel(displayPiece.side, viewerSide)}
                        </span>
                        <PieceToken
                          key={`${displayPiece.id}-${visibleAnimation?.sequence ?? 0}`}
                          piece={displayPiece}
                          animation={animationByPieceId.get(displayPiece.id)}
                          viewerSide={viewerSide}
                          visualCatalog={visualCatalog}
                        />
                      </>
                    ) : null}
                    {droppedItemCount > 0 ? (
                      <span className="dropped-item-count" aria-hidden="true">
                        {droppedItemCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
