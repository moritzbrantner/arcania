import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useState } from "react";
import type { Object3D } from "three";
import type { BoardModelAssetEntry } from "../board3dModelManifest";
import type { HexCoord, Side } from "../types";
import { loadGltfScene, normalizeModel } from "./ModelLoader";

export function LoadableModelPiece({
  modelAsset,
  position,
  side,
  coord,
  readOnly,
  disabled,
  onClick,
  onContextMenu,
  onAssetFailure,
}: {
  modelAsset: BoardModelAssetEntry;
  position: [number, number, number];
  side: Side;
  coord: HexCoord;
  readOnly: boolean;
  disabled: boolean;
  onClick: (coord: HexCoord) => void;
  onContextMenu: (coord: HexCoord, event: { clientX: number; clientY: number }) => void;
  onAssetFailure: () => void;
}) {
  const [model, setModel] = useState<Object3D | null>(null);

  useEffect(() => {
    let cancelled = false;

    loadGltfScene(modelAsset.path)
      .then((scene) => {
        if (cancelled) {
          return;
        }

        const clone = scene.clone(true);
        normalizeModel(clone, modelAsset.scale);
        setModel(clone);
      })
      .catch(() => {
        if (!cancelled) {
          onAssetFailure();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [modelAsset.path, modelAsset.scale, onAssetFailure]);

  if (!model) {
    return null;
  }

  return (
    <primitive
      object={model}
      position={position}
      rotation={[0, (modelAsset.rotationY ?? 0) + (side === "player" ? Math.PI : 0), 0]}
      onClick={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        onClick(coord);
      }}
      onContextMenu={(event: ThreeEvent<MouseEvent>) => {
        if (readOnly || disabled) {
          return;
        }

        event.stopPropagation();
        onContextMenu(coord, {
          clientX: event.nativeEvent.clientX,
          clientY: event.nativeEvent.clientY,
        });
      }}
    />
  );
}
