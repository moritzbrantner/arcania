import { WandSparkles } from "lucide-react";
import { useState } from "react";
import { artworkCropStyle } from "../../cardArtworkCatalog";
import type { CSSProperties, DragEvent as ReactDragEvent } from "react";
import type { CardVisualIdentity } from "../../matchVisualIdentity";
import type { Card } from "../../types";
import { kindSummary } from "../../labels";

export function CardButton({
  card,
  visualIdentity,
  selected,
  dragging = false,
  played = false,
  style,
  disabled,
  unavailable = false,
  availabilityReason,
  onClick,
  onFocus,
  onDragStart,
  onDragEnd,
  tutorialTargetId,
  tutorialHighlighted = false,
}: {
  card: Card;
  visualIdentity: CardVisualIdentity;
  selected: boolean;
  dragging?: boolean;
  played?: boolean;
  style?: CSSProperties;
  disabled: boolean;
  unavailable?: boolean;
  availabilityReason?: string | null;
  onClick: () => void;
  onFocus?: () => void;
  onDragStart?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
  tutorialTargetId?: string;
  tutorialHighlighted?: boolean;
}) {
  const [failedArtPath, setFailedArtPath] = useState<string | null>(null);
  const artPath = visualIdentity.artPath;
  const showArtwork = artPath !== null && artPath !== failedArtPath;

  return (
    <button
      className={`card-button ${showArtwork ? "" : "artwork-fallback"} ${selected ? "selected" : ""} ${dragging ? "dragging" : ""} ${played ? "played" : ""} ${unavailable ? "unavailable" : ""} ${tutorialHighlighted ? "tutorial-highlight tutorial-highlight-primary" : ""} ${card.rarity}`}
      type="button"
      disabled={disabled}
      aria-disabled={disabled || unavailable}
      draggable={!disabled && !unavailable}
      style={style}
      title={availabilityReason ?? undefined}
      data-tutorial-target={tutorialTargetId}
      onClick={onClick}
      onFocus={onFocus}
      onDragStart={(event) => {
        if (unavailable) {
          event.preventDefault();
          return;
        }
        onDragStart?.(event);
      }}
      onDragEnd={onDragEnd}
    >
      {showArtwork ? (
        <span className="card-button-art">
          <img
            key={artPath}
            src={artPath}
            alt={visualIdentity.artAlt}
            style={visualIdentity.artCrop ? artworkCropStyle(visualIdentity.artCrop) : undefined}
            onError={() => setFailedArtPath(artPath)}
          />
        </span>
      ) : null}
      <span className="card-cost">{card.cost}</span>
      <strong>{card.name}</strong>
      <span className="card-stats">
        <WandSparkles size={13} />
        {card.rarity} · {kindSummary(card)}
      </span>
      <span className="card-text">{card.text}</span>
    </button>
  );
}
