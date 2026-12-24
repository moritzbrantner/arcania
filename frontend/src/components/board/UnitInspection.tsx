import { LibraryBig, Sparkles, X, Zap } from "lucide-react";
import { useEffect } from "react";
import type { UnitVisualIdentity } from "../../matchVisualIdentity";
import type { BoardPiece, BoardUnit, UnitContextMenu } from "../../appTypes";
import type { Building, Card } from "../../types";
import { DetailStat } from "../common";
import { buildingEffectIsActivated } from "../../matchBoardHelpers";
import { itemActiveLabel, itemPassiveLabel, statusLabel } from "../../labels";

export function UnitContextMenuView({
  menu,
  unit,
  onClose,
  onOpenCardInfo,
  canActivateItems,
  onActivateItem,
  building,
  canActivateBuilding,
  onActivateBuilding,
}: {
  menu: Exclude<UnitContextMenu, null>;
  unit: BoardPiece;
  onClose: () => void;
  onOpenCardInfo: () => void;
  canActivateItems: boolean;
  onActivateItem: (itemId: string) => void;
  building?: Building | null;
  canActivateBuilding?: boolean;
  onActivateBuilding?: (buildingId: string) => void;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    function handlePointerDown() {
      onClose();
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [onClose]);

  if (unit.pieceType !== "unit") {
    return null;
  }

  return (
    <div
      className="unit-context-menu"
      role="menu"
      aria-label={`${unit.name} actions`}
      style={{ left: menu.x, top: menu.y }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button type="button" role="menuitem" onClick={onOpenCardInfo}>
        <LibraryBig size={15} />
        Card info
      </button>
      {(unit.items ?? [])
        .filter((item) => item.active)
        .map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={!canActivateItems || unit.apRemaining === 0 || item.activeUsedThisTurn}
            onClick={() => onActivateItem(item.id)}
          >
            <Sparkles size={15} />
            {item.name}
          </button>
        ))}
      {building && buildingEffectIsActivated(building.effect) ? (
        <button
          type="button"
          role="menuitem"
          disabled={!canActivateBuilding || unit.apRemaining === 0 || building.activatedThisTurn}
          onClick={() => onActivateBuilding?.(building.id)}
        >
          <Zap size={15} />
          {building.name}
        </button>
      ) : null}
    </div>
  );
}

export function UnitCardModal({
  unit,
  unitVisualIdentity,
  onClose,
}: {
  unit: BoardUnit;
  unitVisualIdentity: UnitVisualIdentity;
  onClose: () => void;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className={`unit-modal ${unitVisualIdentity.rarity === "unknown" ? "basic unknown" : unitVisualIdentity.rarity}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unit-modal-title"
      >
        <button className="icon-button modal-close" type="button" onClick={onClose} title="Close">
          <X size={18} />
        </button>
        {unitVisualIdentity.portraitPath ? (
          <img src={unitVisualIdentity.portraitPath} alt={unitVisualIdentity.portraitAlt} />
        ) : (
          <div className="unit-modal-art-placeholder" aria-hidden="true">
            <span>{unitVisualIdentity.fallbackLabel}</span>
          </div>
        )}
        <div className="unit-modal-body">
          <div>
            <p className="eyebrow">
              {unit.side === "player" ? "Your" : "Opponent"} unit
              {unitVisualIdentity.rarity === "unknown" ? " · Card unknown" : ` · ${unitVisualIdentity.rarity}`}
            </p>
            <h2 id="unit-modal-title">{unitVisualIdentity.name}</h2>
          </div>

          <div className="detail-stat-row">
            {unitVisualIdentity.baseStats ? (
              <>
                <DetailStat label="Cost" value={unitVisualIdentity.baseStats.cost} />
                <DetailStat label="Base Attack" value={unitVisualIdentity.baseStats.attack} />
                <DetailStat label="Base Armor" value={unitVisualIdentity.baseStats.armor} />
                <DetailStat label="Base AP" value={unitVisualIdentity.baseStats.maxAp} />
              </>
            ) : (
              <DetailStat label="Card" value="Unknown" />
            )}
          </div>

          <div className="detail-stat-row live-stat-row">
            <DetailStat label="Attack" value={unit.attack} />
            {unit.attackRange > 1 ? <DetailStat label="Range" value={unit.attackRange} /> : null}
            <DetailStat label="Armor" value={`${unit.armor}/${unit.maxArmor}`} />
            <DetailStat label="AP" value={`${unit.apRemaining}/${unit.maxAp}`} />
            <DetailStat label="Attacked" value={unit.hasAttacked ? "Yes" : "No"} />
            <DetailStat label="Items" value={(unit.items ?? []).length} />
            {(unit.statuses ?? []).map((status) => (
              <DetailStat
                key={status.kind}
                label={statusLabel(status.kind)}
                value={`${status.remainingTurns} ${status.remainingTurns === 1 ? "turn" : "turns"}`}
              />
            ))}
          </div>

          {(unit.items ?? []).length > 0 ? (
            <div className="unit-item-list" aria-label="Carried items">
              {(unit.items ?? []).map((item) => (
                <p key={item.id}>
                  <strong>{item.name}</strong>
                  <span>{itemPassiveLabel(item.passive)}</span>
                  {item.active ? <span>{itemActiveLabel(item.active)}</span> : null}
                </p>
              ))}
            </div>
          ) : null}

          <p className="detail-rules">
            {unitVisualIdentity.baseStats?.text ??
              "This unit came from an older match without saved card metadata."}
          </p>
        </div>
      </section>
    </div>
  );
}
