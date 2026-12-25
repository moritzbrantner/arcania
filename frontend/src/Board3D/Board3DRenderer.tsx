import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Component,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Vector3 } from "three";
import { BOARD_3D_CAMERA, BOARD_3D_GROUP_ROTATION_Y } from "../boardRenderer";
import { BOARD_PIECE_VISUAL_MANIFEST, type BoardPieceVisualManifest } from "../board3dModelManifest";
import { resolveHeroAppearanceId } from "../heroAppearances";
import type { MatchVisualCatalog } from "../matchVisualIdentity";
import type { HeroAppearanceAssignment, HexCoord, HexTile } from "../types";
import type { BoardAnimationCue } from "../boardAnimations";
import type { BoardPiece } from "../appTypes";
import type { BoardSurface, BoardSurfaceTile } from "../boardSurface";
import {
  createBoardProjection,
  type BoardProjectedPosition as ProjectedBoardPosition,
  type BoardProjection,
} from "../boardProjection";
import { TargetingOverlay } from "../targetingOverlay";
import { cameraBoardProjectionAdapter } from "./cameraBoardProjection";
import { clamp, coordKey } from "./geometry";
import { PieceMesh } from "./PieceMesh";
import { HexTileMesh } from "./TileMesh";

const BOARD_CAMERA_MIN_DISTANCE = 5.8;
const BOARD_CAMERA_MAX_DISTANCE = 14.5;
const BOARD_CAMERA_MIN_POLAR_ANGLE = Math.PI * 0.22;
const BOARD_CAMERA_MAX_POLAR_ANGLE = Math.PI * 0.43;
const CAMERA_DRAG_CLICK_THRESHOLD_PX = 6;

export type Board3DPiece = BoardPiece;
export type Board3DTileInteraction = BoardSurfaceTile;

type Board3DProps = {
  surface: BoardSurface;
  visualCatalog: MatchVisualCatalog;
  heroAppearances?: HeroAppearanceAssignment[];
  animation?: BoardAnimationCue | null;
  onTileClick?: (tile: HexTile) => void;
  onTileDrop?: (tile: HexTile, cardId: string) => void;
  onTileContextMenu?: (tile: HexTile, event: { clientX: number; clientY: number }) => void;
  onTileHoverChange?: (coord: HexCoord | null) => void;
  onFatalRenderError: () => void;
  onAssetFailure?: (path: string) => void;
  manifest?: BoardPieceVisualManifest;
};

type Board3DErrorBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
  onError: () => void;
};

type Board3DErrorBoundaryState = {
  failed: boolean;
};

class Board3DErrorBoundary extends Component<
  Board3DErrorBoundaryProps,
  Board3DErrorBoundaryState
> {
  state: Board3DErrorBoundaryState = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function Board3DRenderer({
  surface,
  visualCatalog,
  heroAppearances,
  animation,
  onTileClick,
  onTileDrop,
  onTileContextMenu,
  onTileHoverChange,
  onFatalRenderError,
  onAssetFailure,
  manifest = BOARD_PIECE_VISUAL_MANIFEST,
}: Board3DProps) {
  const {
    readOnly,
    disabled,
    tiles: tileInteractions,
    pieces,
    targetingIndicators,
  } = surface;
  const tiles = useMemo(
    () => tileInteractions.map((interaction) => interaction.tile),
    [tileInteractions],
  );
  const tileInteractionByKey = useMemo(
    () => new Map(tileInteractions.map((interaction) => [coordKey(interaction.coord), interaction])),
    [tileInteractions],
  );
  const tileByKey = useMemo(
    () => new Map(tiles.map((tile) => [coordKey(tile.coord), tile])),
    [tiles],
  );
  const animationByPieceId = useMemo(
    () => new Map((animation?.pieces ?? []).map((pieceAnimation) => [pieceAnimation.pieceId, pieceAnimation])),
    [animation],
  );
  const [projectedHitTargets, setProjectedHitTargets] = useState<BoardProjection>(() =>
    createBoardProjection([]),
  );
  const [cameraControlElement, setCameraControlElement] = useState<HTMLDivElement | null>(null);
  const cameraPointerRef = useRef<{
    id: number;
    x: number;
    y: number;
    dragged: boolean;
  } | null>(null);

  const handleCameraPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    cameraPointerRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dragged: false,
    };
  }, []);

  const handleCameraPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = cameraPointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) {
      return;
    }

    const moved = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
    if (moved > CAMERA_DRAG_CLICK_THRESHOLD_PX) {
      pointer.dragged = true;
    }
  }, []);

  const handleCameraPointerEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = cameraPointerRef.current;
    if (pointer?.id === event.pointerId && !pointer.dragged) {
      cameraPointerRef.current = null;
    }
  }, []);

  const handleCameraClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!cameraPointerRef.current?.dragged) {
      return;
    }

    cameraPointerRef.current = null;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  function handleTileClick(coord: HexCoord) {
    if (readOnly || disabled) {
      return;
    }

    const tile = tileByKey.get(coordKey(coord));
    if (tile) {
      onTileClick?.(tile);
    }
  }

  function handleTileDrop(coord: HexCoord, cardId: string) {
    if (readOnly || disabled) {
      return;
    }

    const tile = tileByKey.get(coordKey(coord));
    if (tile) {
      onTileDrop?.(tile, cardId);
    }
  }

  function handleTileContextMenu(coord: HexCoord, event: { clientX: number; clientY: number }) {
    if (readOnly || disabled) {
      return;
    }

    const tile = tileByKey.get(coordKey(coord));
    if (tile) {
      onTileContextMenu?.(tile, event);
    }
  }

  return (
    <Board3DErrorBoundary
      fallback={<div className="board-3d-fallback" role="status">3D board unavailable.</div>}
      onError={onFatalRenderError}
    >
      <div
        ref={setCameraControlElement}
        className="board-3d-shell"
        data-board-renderer="3d"
        data-board-read-only={readOnly ? "true" : "false"}
        data-board-disabled={disabled ? "true" : "false"}
        onPointerDownCapture={handleCameraPointerDown}
        onPointerMoveCapture={handleCameraPointerMove}
        onPointerUpCapture={handleCameraPointerEnd}
        onPointerCancelCapture={handleCameraPointerEnd}
        onClickCapture={handleCameraClickCapture}
      >
        <Canvas
          camera={BOARD_3D_CAMERA}
          dpr={[1, 1.8]}
          fallback={<div className="board-3d-fallback" role="status">3D board unavailable.</div>}
          gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
          onCreated={({ gl, camera }) => {
            camera.lookAt(0, 0, 0);
            gl.domElement.dataset.boardCanvas = "3d";
          }}
        >
          <color attach="background" args={["#101312"]} />
          <ambientLight intensity={0.85} />
          <directionalLight position={[2.5, 7, 3.5]} intensity={1.9} />
          <group rotation={[0, BOARD_3D_GROUP_ROTATION_Y, 0]}>
            {tiles.map((tile) => {
              const interaction = tileInteractionByKey.get(coordKey(tile.coord));

              return (
                <HexTileMesh
                  key={coordKey(tile.coord)}
                  coord={tile.coord}
                  interaction={interaction}
                  readOnly={readOnly}
                  disabled={disabled}
                  onClick={handleTileClick}
                  onContextMenu={handleTileContextMenu}
                />
              );
            })}
            {pieces.map((piece) => (
              <PieceMesh
                key={piece.id}
                piece={piece}
                animation={animationByPieceId.get(piece.id)}
                visualCatalog={visualCatalog}
                manifest={manifest}
                appearanceId={
                  piece.pieceType === "hero"
                    ? resolveHeroAppearanceId({ side: piece.side, heroType: piece.heroType, assignments: heroAppearances })
                    : null
                }
                onAssetFailure={onAssetFailure}
                interaction={tileInteractionByKey.get(coordKey(piece.position))}
                readOnly={readOnly}
                disabled={disabled}
                onClick={handleTileClick}
                onContextMenu={handleTileContextMenu}
              />
            ))}
          </group>
          <BoardCameraControls controlElement={cameraControlElement} />
          <ProjectedHitTargetSync
            tileInteractions={tileInteractions}
            onPositionsChange={setProjectedHitTargets}
          />
        </Canvas>
        <div className="board-3d-hit-layer" aria-label="3D board controls">
          <TargetingOverlay
            indicators={targetingIndicators}
            projection={projectedHitTargets}
          />
          {tileInteractions.map((interaction) => (
            <Board3DHitTarget
              key={coordKey(interaction.coord)}
              interaction={interaction}
              projectedPosition={projectedHitTargets.positionAt(interaction.coord)}
              readOnly={readOnly}
              disabled={disabled}
              onClick={handleTileClick}
              onDrop={handleTileDrop}
              onContextMenu={handleTileContextMenu}
              onHoverChange={onTileHoverChange}
            />
          ))}
        </div>
      </div>
    </Board3DErrorBoundary>
  );
}

export type BoardProjectedPosition = ProjectedBoardPosition;

function ProjectedHitTargetSync({
  tileInteractions,
  onPositionsChange,
}: {
  tileInteractions: Board3DTileInteraction[];
  onPositionsChange: (positions: BoardProjection) => void;
}) {
  const { camera, size } = useThree();
  const previousPositionsRef = useRef<BoardProjection>(createBoardProjection([]));

  useFrame(() => {
    camera.updateMatrixWorld();
    const nextPositions = cameraBoardProjectionAdapter.project(
      tileInteractions.map((interaction) => interaction.coord),
      { camera, viewport: size },
      previousPositionsRef.current,
    );

    if (nextPositions !== previousPositionsRef.current) {
      previousPositionsRef.current = nextPositions;
      onPositionsChange(nextPositions);
    }
  });

  return null;
}

function BoardCameraControls({ controlElement }: { controlElement: HTMLElement | null }) {
  const { camera, gl } = useThree();
  const orbitRef = useRef(cameraOrbitFromPosition(camera.position));

  useEffect(() => {
    const element = controlElement ?? gl.domElement;
    let dragStart: {
      x: number;
      y: number;
      azimuth: number;
      polar: number;
    } | null = null;

    function applyOrbit() {
      const orbit = orbitRef.current;
      const horizontalDistance = Math.sin(orbit.polar) * orbit.distance;
      camera.position.set(
        Math.sin(orbit.azimuth) * horizontalDistance,
        Math.cos(orbit.polar) * orbit.distance,
        Math.cos(orbit.azimuth) * horizontalDistance,
      );
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      const orbit = orbitRef.current;
      orbit.distance = clamp(
        orbit.distance * Math.exp(event.deltaY * 0.001),
        BOARD_CAMERA_MIN_DISTANCE,
        BOARD_CAMERA_MAX_DISTANCE,
      );
      applyOrbit();
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.button !== 0) {
        return;
      }

      dragStart = {
        x: event.clientX,
        y: event.clientY,
        azimuth: orbitRef.current.azimuth,
        polar: orbitRef.current.polar,
      };
    }

    function handlePointerMove(event: PointerEvent) {
      if (!dragStart) {
        return;
      }

      const orbit = orbitRef.current;
      orbit.azimuth = dragStart.azimuth - (event.clientX - dragStart.x) * 0.006;
      orbit.polar = clamp(
        dragStart.polar + (event.clientY - dragStart.y) * 0.004,
        BOARD_CAMERA_MIN_POLAR_ANGLE,
        BOARD_CAMERA_MAX_POLAR_ANGLE,
      );
      applyOrbit();
    }

    function handlePointerEnd() {
      dragStart = null;
    }

    applyOrbit();
    element.addEventListener("wheel", handleWheel, { passive: false });
    element.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);

    return () => {
      element.removeEventListener("wheel", handleWheel);
      element.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [camera, controlElement, gl.domElement]);

  useFrame(() => {
    camera.updateMatrixWorld();
    gl.domElement.dataset.boardCameraDistance = camera.position.length().toFixed(3);
    gl.domElement.dataset.boardCameraX = camera.position.x.toFixed(3);
    gl.domElement.dataset.boardCameraY = camera.position.y.toFixed(3);
    gl.domElement.dataset.boardCameraZ = camera.position.z.toFixed(3);
  }, -1);

  return null;
}

function cameraOrbitFromPosition(position: Vector3) {
  const distance = clamp(position.length(), BOARD_CAMERA_MIN_DISTANCE, BOARD_CAMERA_MAX_DISTANCE);
  const polar = clamp(
    Math.acos(clamp(position.y / distance, -1, 1)),
    BOARD_CAMERA_MIN_POLAR_ANGLE,
    BOARD_CAMERA_MAX_POLAR_ANGLE,
  );

  return {
    distance,
    polar,
    azimuth: Math.atan2(position.x, position.z),
  };
}

function Board3DHitTarget({
  interaction,
  projectedPosition,
  readOnly,
  disabled,
  onClick,
  onDrop,
  onContextMenu,
  onHoverChange,
}: {
  interaction: Board3DTileInteraction;
  projectedPosition?: ProjectedBoardPosition;
  readOnly: boolean;
  disabled: boolean;
  onClick: (coord: HexCoord) => void;
  onDrop: (coord: HexCoord, cardId: string) => void;
  onContextMenu: (coord: HexCoord, event: { clientX: number; clientY: number }) => void;
  onHoverChange?: (coord: HexCoord | null) => void;
}) {
  const className = [
    "board-3d-hit-target",
    interaction.hasManaSource ? "mana-source" : "",
    interaction.hasBuilding ? "building" : "",
    interaction.hasPiece ? "occupied" : "",
    interaction.pieceSide ? `occupied-${interaction.pieceSide}` : "",
    interaction.isLegal ? "legal" : "",
    interaction.isSelected ? "selected-piece" : "",
    interaction.isFocused ? "keyboard-focused" : "",
    interaction.tutorialHighlightTone ? "tutorial-highlight" : "",
    interaction.tutorialHighlightTone ? `tutorial-highlight-${interaction.tutorialHighlightTone}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={className}
      style={{
        left: projectedPosition ? `${projectedPosition.x}px` : "50%",
        top: projectedPosition ? `${projectedPosition.y}px` : "50%",
        visibility: projectedPosition?.visible ? "visible" : "hidden",
      }}
      disabled={disabled && !readOnly}
      tabIndex={readOnly ? -1 : undefined}
      aria-label={interaction.title}
      title={interaction.title}
      data-board-3d-tile={coordKey(interaction.coord)}
      data-legal={interaction.isLegal ? "true" : "false"}
      onClick={() => onClick(interaction.coord)}
      onPointerEnter={() => onHoverChange?.(interaction.coord)}
      onPointerLeave={() => onHoverChange?.(null)}
      onFocus={() => onHoverChange?.(interaction.coord)}
      onBlur={() => onHoverChange?.(null)}
      onDragOver={(event: DragEvent<HTMLButtonElement>) => {
        if (readOnly || disabled || !interaction.isLegal) {
          return;
        }

        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event: DragEvent<HTMLButtonElement>) => {
        if (readOnly || disabled) {
          return;
        }

        event.preventDefault();
        const cardId = event.dataTransfer.getData("text/plain");
        if (cardId) {
          onDrop(interaction.coord, cardId);
        }
      }}
      onContextMenu={(event) => {
        if (readOnly || disabled) {
          return;
        }

        event.preventDefault();
        onContextMenu(interaction.coord, {
          clientX: event.clientX,
          clientY: event.clientY,
        });
      }}
    >
      {interaction.hasManaSource ? <span aria-hidden="true">M</span> : null}
      {interaction.hasBuilding && !interaction.hasManaSource ? <span aria-hidden="true">B</span> : null}
      {interaction.pieceLabel ? <span>{interaction.pieceLabel}</span> : null}
      {interaction.pieceStatLabel ? <strong>{interaction.pieceStatLabel}</strong> : null}
      {interaction.droppedItemCount ? (
        <em aria-label={`${interaction.droppedItemCount} dropped items`}>
          {interaction.droppedItemCount}
        </em>
      ) : null}
    </button>
  );
}

