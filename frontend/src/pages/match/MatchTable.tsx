import { Archive, Eye, EyeOff, Layers, Play, Sword, Zap } from "lucide-react";
import type { DragEvent as ReactDragEvent, ReactNode } from "react";
import { useMatchChromeMinimized } from "../../appHooks";
import type { BoardAnimationCue } from "../../boardAnimations";
import {
  Board,
  CardButton,
  OpponentHandDisplay,
  PileDisplay,
  PlayerBadge,
  StackDisplay,
  UnitCardModal,
  UnitContextMenuView,
} from "../../components/board";
import {
  ActionPreviewPanel,
  ActionRecapCallout,
  ActionTray,
  TurnChecklist,
} from "../../components/match";
import { sideLabel } from "../../labels";
import {
  buildingAt,
  cardFanStyle,
  handCountForSide,
  handForSide,
  opponentSideOf,
  participantBySide,
  participantsInMatch,
  sameTeam,
} from "../../matchBoardHelpers";
import {
  actionPreviewForCard,
  actionPreviewForPiece,
  actionTrayEntriesForSelection,
  cardAvailability,
  turnChecklistForMatch,
  type ActionRecap,
} from "../../matchUxModel";
import type { MatchVisualCatalog } from "../../matchVisualIdentity";
import type {
  BoardVisualMode,
  Card,
  HeroAppearanceAssignment,
  MatchActionRequest,
  MatchState,
  Side,
} from "../../types";
import { MatchEndOverlay } from "./MatchEndOverlay";
import type { useMatchBoardController } from "./useMatchBoardController";

/** The live table of a Solo or Shared match. The page owns loading, transport and turn pacing. */
export function MatchTable({
  match,
  viewerSide,
  boardController,
  visualCatalog,
  boardVisualMode,
  boardAnimation,
  heroAppearances,
  actionRecap,
  canAct,
  busy,
  connectionReady = () => true,
  boardDisabled,
  onAction,
  onNotice,
  className = "",
  title,
  matchLabel,
  headerActions,
  dockActions,
  phaseIcon,
  waitingLabel,
  logNotices,
  onOpenSummary,
  summaryLabel,
}: {
  match: MatchState;
  viewerSide: Side;
  boardController: ReturnType<typeof useMatchBoardController>;
  visualCatalog: MatchVisualCatalog;
  boardVisualMode: BoardVisualMode;
  boardAnimation: BoardAnimationCue | null;
  heroAppearances?: HeroAppearanceAssignment[];
  actionRecap: ActionRecap | null;
  canAct: boolean;
  busy: boolean;
  connectionReady?: () => boolean;
  boardDisabled: boolean;
  onAction: (action: MatchActionRequest) => void;
  onNotice: (notice: string | null) => void;
  className?: string;
  title: string;
  matchLabel: string;
  headerActions: ReactNode;
  dockActions?: ReactNode;
  phaseIcon: ReactNode;
  /** The phase pill while another side is active. */
  waitingLabel: string;
  logNotices: ReactNode;
  onOpenSummary: () => void;
  summaryLabel?: string;
}) {
  const [chromeMinimized, setChromeMinimized] = useMatchChromeMinimized();
  const {
    boardCursor,
    contextMenuUnit,
    draggedCardId,
    focusedUnit,
    handleActivateUnitBuilding,
    handleActivateUnitItem,
    handleCardDragEnd,
    handleCardDragStart,
    handleCardDrop,
    handleTileClick,
    modalUnit,
    openUnitContextMenu,
    playedCardId,
    selectCard,
    selectedCard,
    selectedPiece,
    selection,
    setFocusedUnitPieceId,
    setUnitContextMenu,
    setUnitModalPieceId,
    unitContextMenu,
  } = boardController;

  const connected = connectionReady();
  const isActiveViewer = match.activeSide === viewerSide;
  const hasPendingStack = match.actionStack.length > 0;
  const isPriorityViewer = hasPendingStack && match.prioritySide === viewerSide;
  const phaseLabel =
    match.phase === "matchOver"
      ? `${sideLabel(match.winner)} wins`
      : hasPendingStack
        ? `${sideLabel(match.prioritySide)} priority`
        : isActiveViewer
          ? phaseLabelFor(match.phase)
          : waitingLabel;
  const enemySide = opponentSideOf(viewerSide);
  const viewer = participantBySide(match, viewerSide);
  const viewerHand = handForSide(match, viewerSide);
  const teammate = participantsInMatch(match).find(
    (participant) => participant.side !== viewerSide && sameTeam(participant.side, viewerSide),
  );
  const teammateHand = teammate ? handForSide(match, teammate.side) : [];
  const availabilityOptions = { canAct, busy, connectionReady: connected };
  const selectedCardAvailability = selectedCard
    ? cardAvailability(match, viewerSide, selectedCard, availabilityOptions)
    : null;
  const selectedPreview = selectedCard
    ? actionPreviewForCard(match, viewerSide, selectedCard, undefined, availabilityOptions)
    : selectedPiece
      ? actionPreviewForPiece(match, viewerSide, selectedPiece)
      : focusedUnit
        ? actionPreviewForPiece(match, viewerSide, focusedUnit)
        : null;
  const actionTrayEntries = actionTrayEntriesForSelection({
    match,
    viewerSide,
    selection: selectedCard
      ? { type: "card", card: selectedCard }
      : selectedPiece
        ? { type: "piece", piece: selectedPiece }
        : null,
    focusedPiece: focusedUnit,
    canAct: canAct && !busy && connected,
    availabilityOptions: { busy, connectionReady: connected },
  });
  const turnChecklistItems = turnChecklistForMatch(match, viewerSide, canAct && !busy && connected);
  const turnActionDisabled = busy || !isActiveViewer || !connected;

  function startCardDrag(card: Card, event: ReactDragEvent<HTMLButtonElement>) {
    const availability = cardAvailability(match, viewerSide, card, {
      canAct,
      busy,
      connectionReady: connectionReady(),
    });
    if (!availability.playable) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", card.id);
    handleCardDragStart(card);
  }

  return (
    <main className={`app-shell match-app-shell ${className} ${chromeMinimized ? "match-chrome-minimized" : ""}`}>
      <section className="table match-table">
        <header className="top-bar match-chrome">
          <div>
            <p className="eyebrow">{title}</p>
            <h1>Round {match.round}</h1>
            <p className="match-id">{matchLabel}</p>
          </div>
          <div className="actions">
            {headerActions}
            <button
              className="icon-button"
              type="button"
              onClick={() => setChromeMinimized(true)}
              title="Minimize match chrome"
              aria-label="Minimize match chrome"
            >
              <EyeOff size={18} />
            </button>
          </div>
        </header>
        <button
          className="icon-button match-chrome-restore"
          type="button"
          onClick={() => setChromeMinimized(false)}
          title="Restore match chrome"
          aria-label="Restore match chrome"
        >
          <Eye size={18} />
        </button>
        <div className="match-action-dock" aria-label="Match actions">
          {dockActions}
          {!hasPendingStack && match.phase === "movement" ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => onAction({ type: "startAttackPhase" })}
              disabled={turnActionDisabled}
            >
              <Sword size={18} />
              Start Attack
            </button>
          ) : null}
          {!hasPendingStack && match.phase === "attack" ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => onAction({ type: "startCardPlay" })}
              disabled={turnActionDisabled}
            >
              <Play size={18} />
              Finish Attacks
            </button>
          ) : null}
          {!hasPendingStack && match.phase === "cardPlay" ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => onAction({ type: "endTurn" })}
              disabled={turnActionDisabled}
            >
              <Play size={18} />
              End Turn
            </button>
          ) : null}
          {hasPendingStack ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => onAction({ type: "passPriority" })}
              disabled={busy || match.phase === "matchOver" || !isPriorityViewer}
            >
              <Zap size={18} />
              Pass Priority
            </button>
          ) : null}
        </div>
        <TurnChecklist items={turnChecklistItems} />
        <div className="match-ux-dock">
          <ActionRecapCallout recap={actionRecap} />
          <ActionPreviewPanel
            preview={selectedPreview}
            reason={selectedCardAvailability?.primaryReason ?? null}
          />
          <ActionTray
            entries={actionTrayEntries}
            onBlockedEntry={(entry) => onNotice(entry.reason?.message ?? null)}
          />
        </div>

        <section className="battlefield">
          <div className="battlefield-hud battlefield-hud-player">
            <PlayerBadge player={viewer} />
          </div>
          <div className="battlefield-hud battlefield-hud-opponent">
            <PlayerBadge player={participantBySide(match, enemySide)} />
          </div>
          <div className="battlefield-hud battlefield-hud-hand">
            <OpponentHandDisplay count={handCountForSide(match, enemySide)} />
          </div>
          <div className="battlefield-hud battlefield-hud-phase">
            <div className="phase-pill">
              {phaseIcon}
              {phaseLabel}
            </div>
          </div>
          <Board
            match={match}
            animation={boardAnimation}
            boardVisualMode={boardVisualMode}
            viewerSide={viewerSide}
            visualCatalog={visualCatalog}
            selectedCard={selectedCard}
            selectedPiece={selectedPiece}
            focusedCoord={boardCursor.visible ? boardCursor.coord : null}
            heroAppearances={heroAppearances}
            disabled={boardDisabled}
            onTileClick={handleTileClick}
            onTileDrop={handleCardDrop}
            onUnitContextMenu={(unit, position) => openUnitContextMenu(unit, position.x, position.y)}
            onFocusedUnitChange={setFocusedUnitPieceId}
          />
          <div className="hand-overlay">
            <div className="hand" aria-label="Hand">
              {viewerHand.map((card, index) => {
                const availability = cardAvailability(match, viewerSide, card, availabilityOptions);

                return (
                  <CardButton
                    key={card.id}
                    card={card}
                    visualIdentity={visualCatalog.card(card)}
                    selected={selection?.type === "card" && card.id === selection.cardId}
                    dragging={draggedCardId === card.id}
                    played={playedCardId === card.id}
                    style={cardFanStyle(index, viewerHand.length)}
                    disabled={busy}
                    unavailable={!availability.playable}
                    availabilityReason={availability.primaryReason?.message ?? null}
                    onClick={() => selectCard(card)}
                    onDragStart={(event) => startCardDrag(card, event)}
                    onDragEnd={handleCardDragEnd}
                  />
                );
              })}
            </div>
          </div>
        </section>

        <section className="hand-and-log">
          <div className="player-zone">
            <StackDisplay stack={match.actionStack} prioritySide={match.prioritySide} />
            {teammate && teammateHand.length > 0 ? (
              <section className="teammate-hand-panel" aria-label={`${teammate.side} hand`}>
                <span>{teammate.side === "playerTwo" ? "Player 2" : "Teammate"} Hand</span>
                <div className="teammate-hand">
                  {teammateHand.map((card) => (
                    <CardButton
                      key={card.id}
                      card={card}
                      visualIdentity={visualCatalog.card(card)}
                      selected={false}
                      disabled
                      unavailable
                      availabilityReason="Teammate card"
                      onClick={() => undefined}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            <section className="pile-row" aria-label="Player card piles">
              <PileDisplay
                icon={<Layers size={19} />}
                label="Deck"
                count={viewer.deckCount}
                status="Remaining"
              />
              <PileDisplay
                icon={<Archive size={19} />}
                label="Discard"
                count={viewer.discardCount}
                status={viewer.discardCount === 0 ? "Empty" : "In pile"}
              />
            </section>
          </div>
          <aside className="log" aria-label="Match log">
            {logNotices}
            {match.log.map((entry, index) => (
              <p key={`${entry}-${index}`}>{entry}</p>
            ))}
          </aside>
        </section>
      </section>
      {modalUnit ? (
        <UnitCardModal
          unit={modalUnit}
          unitVisualIdentity={visualCatalog.unit(modalUnit)}
          onClose={() => setUnitModalPieceId(null)}
        />
      ) : null}
      {unitContextMenu && contextMenuUnit ? (
        <UnitContextMenuView
          menu={unitContextMenu}
          unit={contextMenuUnit}
          onClose={() => setUnitContextMenu(null)}
          onOpenCardInfo={() => {
            setUnitModalPieceId(contextMenuUnit.id);
            setUnitContextMenu(null);
          }}
          canActivateItems={canAct && contextMenuUnit.side === viewerSide}
          onActivateItem={(itemId) => handleActivateUnitItem(contextMenuUnit, itemId)}
          building={buildingAt(match, contextMenuUnit.position)}
          canActivateBuilding={canAct && !hasPendingStack && contextMenuUnit.side === viewerSide}
          onActivateBuilding={handleActivateUnitBuilding}
        />
      ) : null}
      {match.phase === "matchOver" ? (
        <MatchEndOverlay
          winner={match.winner}
          viewerSide={viewerSide}
          onOpenSummary={onOpenSummary}
          actionLabel={summaryLabel}
        />
      ) : null}
    </main>
  );
}

function phaseLabelFor(phase: MatchState["phase"]) {
  switch (phase) {
    case "movement":
      return "Movement Phase";
    case "attack":
      return "Attack Phase";
    case "cardPlay":
      return "Card Play";
    case "matchOver":
      return "Match over";
  }
}
