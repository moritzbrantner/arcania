import { Heart, Shield, Sparkles, WandSparkles, Zap } from "lucide-react";
import type { ReactNode } from "react";
import type { MatchParticipantState, Side, StackItem } from "../../types";
import { sideLabel, stackItemTitle, heroTypeLabel } from "../../labels";

export function PileDisplay({
  icon,
  label,
  count,
  status,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  status: string;
}) {
  return (
    <div className="pile-display">
      <span className="pile-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="pile-label">{label}</span>
      <strong>{count}</strong>
      <span className="pile-status">{status}</span>
    </div>
  );
}

export function StackDisplay({
  stack,
  prioritySide,
}: {
  stack: StackItem[];
  prioritySide: Side | null;
}) {
  if (stack.length === 0) {
    return null;
  }

  return (
    <section className="stack-panel" aria-label="Pending stack">
      <div className="stack-panel-header">
        <span>Stack</span>
        <strong>{sideLabel(prioritySide)} priority</strong>
      </div>
      <ol>
        {[...stack].reverse().map((item) => (
          <li key={item.id}>
            <span>{stackItemTitle(item)}</span>
            <strong>Priority {item.priority}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function TargetingStackOverlay({
  stack,
  prioritySide,
  activeStackItemId,
  onActiveStackItemChange,
}: {
  stack: StackItem[];
  prioritySide: Side | null;
  activeStackItemId: string | null;
  onActiveStackItemChange: (stackItemId: string | null) => void;
}) {
  if (stack.length === 0) {
    return null;
  }

  return (
    <section className="targeting-stack-overlay" aria-label="Board stack targeting">
      <div className="targeting-stack-overlay-header">
        <span>Stack</span>
        <strong>{sideLabel(prioritySide)} priority</strong>
      </div>
      <ol>
        {[...stack].reverse().map((item) => {
          const active = activeStackItemId === item.id;

          return (
            <li key={item.id}>
              <button
                type="button"
                className={active ? "active" : ""}
                aria-label={`Show only ${stackItemTitle(item)} targeting`}
                data-targeting-stack-row={item.id}
                data-active={active ? "true" : "false"}
                onPointerEnter={() => onActiveStackItemChange(item.id)}
                onPointerLeave={() => onActiveStackItemChange(null)}
                onFocus={() => onActiveStackItemChange(item.id)}
                onBlur={() => onActiveStackItemChange(null)}
              >
                <span>{stackItemTitle(item)}</span>
                <strong>Priority {item.priority}</strong>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function PlayerBadge({ player }: { player: MatchParticipantState }) {
  return (
    <div className={`player-badge ${player.side}`}>
      <strong>{sideLabel(player.side)}</strong>
      <span className="hero-type-pill">
        <WandSparkles size={16} />
        {heroTypeLabel(player.hero.heroType)}
      </span>
      <span>
        <Heart size={16} />
        {player.hero.hp}/{player.hero.maxHp}
      </span>
      {(player.hero.shield ?? 0) > 0 ? (
        <span>
          <Shield size={16} />
          {player.hero.shield ?? 0}
        </span>
      ) : null}
      <span>
        <Zap size={16} />
        {player.hero.apRemaining}/{player.hero.maxAp}
      </span>
      <span>
        <Sparkles size={16} />
        {player.mana}/{player.maxMana}
      </span>
    </div>
  );
}

export function OpponentHandDisplay({ count }: { count: number }) {
  const visibleBacks = Math.min(count, 7);

  return (
    <div className="opponent-hand-display" aria-label={`Enemy hand, ${count} cards`}>
      <span className="opponent-hand-label">Enemy hand</span>
      <div className="opponent-card-backs" aria-hidden="true">
        {Array.from({ length: visibleBacks }, (_, index) => (
          <span className="opponent-card-back" key={index} />
        ))}
      </div>
      <strong>{count}</strong>
    </div>
  );
}
