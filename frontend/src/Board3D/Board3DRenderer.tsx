import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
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
import { Group, Vector3 } from "three";
import {
  BOARD_3D_CAMERA,
  BOARD_3D_GROUP_ROTATION_Y,
  BOARD_3D_TILE_ROTATION_Y,
  axialToBoardPosition,
} from "../boardRenderer";
import {
  BOARD_PIECE_VISUAL_MANIFEST,
  resolveBoardPieceVisual,
  type BoardPieceVisualManifest,
} from "../board3dModelManifest";
import type { MatchVisualCatalog } from "../matchVisualIdentity";
import type { HexCoord, HexTile } from "../types";
import { BOARD_ANIMATION_DURATION_MS, type BoardAnimationCue, type PieceAnimation } from "../boardAnimations";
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
import { LoadableModelPiece } from "./LoadableModelPiece";
import { ProceduralMiniature } from "./ProceduralMiniature";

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

function HexTileMesh({
  coord,
  interaction,
  readOnly,
  disabled,
  onClick,
  onContextMenu,
}: {
  coord: HexTile["coord"];
  interaction?: Board3DTileInteraction;
  readOnly: boolean;
  disabled: boolean;
  onClick: (coord: HexCoord) => void;
  onContextMenu: (coord: HexCoord, event: { clientX: number; clientY: number }) => void;
}) {
  const [x, y, z] = axialToBoardPosition(coord, 1);
  const color = interaction?.isSelected
    ? "#f5ecd2"
    : interaction?.tutorialHighlightTone === "danger"
      ? "#6b2f2f"
      : interaction?.tutorialHighlightTone
        ? "#66582a"
    : interaction?.isLegal
      ? "#6f6331"
      : interaction?.hasPiece
        ? "#34423d"
        : interaction?.hasManaSource
          ? "#403b25"
          : "#293733";
  const emissive = interaction?.tutorialHighlightTone
    ? interaction.tutorialHighlightTone === "danger"
      ? "#4f1515"
      : "#4a3d12"
    : interaction?.isLegal
      ? "#3d3311"
      : "#000000";
  const emissiveIntensity = interaction?.tutorialHighlightTone ? 0.62 : interaction?.isLegal ? 0.42 : 0;

  function handlePointer(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation();
    onClick(coord);
  }

  function handleContextMenu(event: ThreeEvent<MouseEvent>) {
    if (readOnly || disabled) {
      return;
    }

    event.stopPropagation();
    onContextMenu(coord, {
      clientX: event.nativeEvent.clientX,
      clientY: event.nativeEvent.clientY,
    });
  }

  return (
    <mesh
      position={[x, y, z]}
      rotation={[0, BOARD_3D_TILE_ROTATION_Y, 0]}
      receiveShadow
      onClick={handlePointer}
      onContextMenu={handleContextMenu}
    >
      <cylinderGeometry args={[0.98, 0.98, 0.14, 6]} />
      <meshStandardMaterial
        color={color}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
        roughness={0.78}
        metalness={0.08}
      />
    </mesh>
  );
}

function PieceMesh({
  piece,
  animation,
  visualCatalog,
  manifest,
  onAssetFailure,
  interaction,
  readOnly,
  disabled,
  onClick,
  onContextMenu,
}: {
  piece: Board3DPiece;
  animation?: PieceAnimation;
  visualCatalog: MatchVisualCatalog;
  manifest: BoardPieceVisualManifest;
  onAssetFailure?: (path: string) => void;
  interaction?: Board3DTileInteraction;
  readOnly: boolean;
  disabled: boolean;
  onClick: (coord: HexCoord) => void;
  onContextMenu: (coord: HexCoord, event: { clientX: number; clientY: number }) => void;
}) {
  const [assetFailed, setAssetFailed] = useState(false);
  const [x, y, z] = axialToBoardPosition(piece.position, 1);
  const visualIdentity =
    piece.pieceType === "hero" ? visualCatalog.hero(piece) : visualCatalog.unit(piece);
  const resolved = resolveBoardPieceVisual(piece, visualIdentity, manifest);
  const resolvedAssetPath = resolved.source === "model" ? resolved.modelAsset.path : null;
  const handleAssetFailure = useCallback(() => {
    setAssetFailed(true);
    if (resolvedAssetPath) {
      onAssetFailure?.(resolvedAssetPath);
    }
  }, [onAssetFailure, resolvedAssetPath]);

  useEffect(() => {
    setAssetFailed(false);
  }, [resolvedAssetPath]);

  const innerPiece =
    resolved.source === "model" && !assetFailed ? (
      <LoadableModelPiece
        modelAsset={resolved.modelAsset}
        position={[0, resolved.modelAsset.yOffset ?? 0, 0]}
        side={piece.side}
        coord={piece.position}
        readOnly={readOnly}
        disabled={disabled}
        onClick={onClick}
        onContextMenu={onContextMenu}
        onAssetFailure={handleAssetFailure}
      />
    ) : (
      <ProceduralMiniature
        position={[0, 0.04, 0]}
        side={piece.side}
        pieceType={piece.pieceType}
        visualIdentity={visualIdentity}
        recipe={resolved.procedural}
        selected={interaction?.isSelected ?? false}
        legalTarget={interaction?.isLegal ?? false}
        coord={piece.position}
        readOnly={readOnly}
        disabled={disabled}
        onClick={onClick}
        onContextMenu={onContextMenu}
      />
  );

  return (
    <AnimatedPieceGroup
      position={[x, y + 0.16, z]}
      piece={piece}
      animation={animation}
    >
      {innerPiece}
    </AnimatedPieceGroup>
  );
}

function AnimatedPieceGroup({
  position,
  piece,
  animation,
  children,
}: {
  position: [number, number, number];
  piece: Board3DPiece;
  animation?: PieceAnimation;
  children: ReactNode;
}) {
  const groupRef = useRef<Group>(null);
  const startedAtRef = useRef(0);
  const target = useMemo(() => new Vector3(...position), [position]);
  const from = useMemo(() => {
    if (animation?.kind !== "move" || !animation.from) {
      return target.clone();
    }

    const [fromX, fromY, fromZ] = axialToBoardPosition(animation.from, 1);
    return new Vector3(fromX, fromY + 0.16, fromZ);
  }, [animation, target]);

  useEffect(() => {
    startedAtRef.current = performance.now();
    groupRef.current?.position.copy(animation?.kind === "move" ? from : target);
    groupRef.current?.scale.setScalar(animation?.kind === "summon" ? 0.35 : 1);
  }, [animation, from, target]);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) {
      return;
    }

    const elapsed = performance.now() - startedAtRef.current;
    const progress = Math.min(elapsed / BOARD_ANIMATION_DURATION_MS, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    group.position.copy(from.clone().lerp(target, eased));

    if (animation?.kind === "summon") {
      group.scale.setScalar(0.35 + eased * 0.65);
    } else if (animation?.kind === "destroy") {
      group.scale.setScalar(Math.max(0.12, 1 - eased * 0.85));
      group.position.y = target.y + eased * 0.34;
    } else if (animation?.kind === "attack") {
      const lunge = Math.sin(progress * Math.PI) * (piece.side === "player" ? -0.22 : 0.22);
      group.position.z = target.z + lunge;
      group.scale.setScalar(1 + Math.sin(progress * Math.PI) * 0.08);
    } else if (animation?.kind === "damage") {
      group.position.x = target.x + Math.sin(progress * Math.PI * 6) * 0.035;
      group.scale.setScalar(1 - Math.sin(progress * Math.PI) * 0.06);
    } else if (animation?.kind === "heal" || animation?.kind === "buff") {
      group.position.y = target.y + Math.sin(progress * Math.PI) * 0.16;
      group.scale.setScalar(1 + Math.sin(progress * Math.PI) * 0.07);
    } else {
      group.scale.setScalar(1);
    }
  });

  return (
    <group ref={groupRef} userData={{ animation: animation?.kind ?? "idle" }}>
      {children}
    </group>
  );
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

