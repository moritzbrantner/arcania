import { Footprints, Heart, Shield, Sparkles, Sword } from "lucide-react";
import type { PieceAnimation } from "../../boardAnimations";
import {
  type MatchVisualCatalog,
  type UnitVisualIdentity,
  type HeroVisualIdentity,
} from "../../matchVisualIdentity";
import type { BoardPiece } from "../../appTypes";
import type { Side } from "../../types";
import { pieceAnimationFeedback, pieceAnimationStyle } from "../../matchBoardHelpers";
import { viewerSideShortLabel } from "../../labels";

export function PieceToken({
  piece,
  animation,
  viewerSide,
  visualCatalog,
}: {
  piece: BoardPiece;
  animation?: PieceAnimation;
  viewerSide: Side;
  visualCatalog: MatchVisualCatalog;
}) {
  let visualIdentity: UnitVisualIdentity | HeroVisualIdentity;
  let accentClass: string;
  if (piece.pieceType === "hero") {
    const heroVisualIdentity = visualCatalog.hero(piece);
    visualIdentity = heroVisualIdentity;
    accentClass = heroVisualIdentity.accentClass;
  } else {
    const unitVisualIdentity = visualCatalog.unit(piece);
    visualIdentity = unitVisualIdentity;
    accentClass = unitVisualIdentity.rarity;
  }
  const unknownClass = visualIdentity.status === "unknown" ? "unknown" : "";
  const animationClass = animation ? `piece-anim-${animation.kind}` : "";
  const feedbackLabel = pieceAnimationFeedback(animation);

  return (
    <span
      className={`piece-token portrait ${piece.side} ${piece.pieceType} ${accentClass} ${unknownClass} ${animationClass}`}
      style={pieceAnimationStyle(animation)}
      title={visualIdentity.name}
    >
      <span className={`piece-side-badge ${piece.side}`}>
        {viewerSideShortLabel(piece.side, viewerSide)}
      </span>
      <span className="piece-token-portrait" aria-hidden="true">
        {visualIdentity.portraitPath ? (
          <img src={visualIdentity.portraitPath} alt="" />
        ) : (
          <span>{visualIdentity.fallbackLabel}</span>
        )}
      </span>
      <strong>{visualIdentity.fallbackLabel}</strong>
      <span className="piece-token-stat-row">
        <span>
          <Sword size={11} />
          {piece.attack}
        </span>
        {piece.pieceType === "hero" ? (
          <span>
            <Heart size={11} />
            {piece.hp}
          </span>
        ) : (
          <span>
            <Shield size={11} />
            {piece.armor}
          </span>
        )}
        <span>
          <Footprints size={11} />
          {piece.apRemaining}
        </span>
        {piece.pieceType === "unit" && (piece.items ?? []).length > 0 ? (
          <span>
            <Sparkles size={11} />
            {(piece.items ?? []).length}
          </span>
        ) : null}
      </span>
      {feedbackLabel ? <span className="piece-feedback">{feedbackLabel}</span> : null}
    </span>
  );
}
