import { BROWSER_MATCH_ID, browserCatalog } from "../browser/engine";
import { Activity, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  activateBuilding,
  activateItem,
  advanceAi,
  attack,
  createMatch,
  endTurn,
  loadCatalog,
  loadMatch,
  movePiece,
  passPriority,
  playCard,
  startAttackPhase,
  startCardPlay,
} from "../api";
import type { AccountPreferenceProps, LoadState } from "../appTypes";
import { createBoardAnimationCue, type BoardAnimationCue } from "../boardAnimations";
import { useHotkeyHandlers } from "../appHooks";
import { AccountActions, ShellMessage } from "../components/common";
import { liveAiPlaybackFrames, suppressLiveAiFallbackAnimation } from "../livePlayback";
import { delay, hasPlayablePriorityResponse, latestReplayEvent } from "../matchBoardHelpers";
import { createMatchVisualCatalog } from "../matchVisualIdentity";
import { actionRecapFromReplayEvent, type ActionRecap } from "../matchUxModel";
import type { HotkeyHandlers } from "../hotkeyRuntime";
import type {
  CatalogCard,
  MatchActionRequest,
  MatchResponse,
  MatchState,
  ReplayEvent,
  Side,
} from "../types";
import { MatchTable } from "./match/MatchTable";
import { useMatchBoardController } from "./match/useMatchBoardController";

export function MatchPage({
  matchId,
  onNavigate,
  currentUser,
  onSignOut,
  allowSignOut,
  loginNextPath,
  visualPreferences,
}: {
  matchId: string;
  onNavigate: (to: string) => void;
} & AccountPreferenceProps) {
  const viewerSide: Side = "player";
  const boardVisualMode = visualPreferences.preferences.boardVisualMode;
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [catalogCards, setCatalogCards] = useState<CatalogCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [boardAnimation, setBoardAnimation] = useState<BoardAnimationCue | null>(null);
  const [actionRecap, setActionRecap] = useState<ActionRecap | null>(null);
  const animationSequenceRef = useRef(0);
  const reducedMotion = visualPreferences.effectiveMotion === "reduced";

  useEffect(() => {
    setLoadState({ status: "loading" });
    setNotice(null);
    setBoardAnimation(null);
    setActionRecap(null);
    loadMatch(matchId)
      .then((response) =>
        setLoadState({
          status: "ready",
          match: response.matchState,
          heroAppearances: response.heroAppearances,
        }),
      )
      .catch((error: unknown) =>
        setLoadState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load match",
        }),
      );
  }, [matchId]);

  useEffect(() => {
    (matchId === BROWSER_MATCH_ID ? browserCatalog(true) : loadCatalog())
      .then((response) => setCatalogCards(response.cards))
      .catch(() => setCatalogCards([]));
  }, []);

  const visualCatalog = useMemo(
    () => createMatchVisualCatalog(catalogCards),
    [catalogCards],
  );
  const readyMatch = loadState.status === "ready" ? loadState.match : null;
  const heroAppearances = loadState.status === "ready" ? loadState.heroAppearances ?? [] : [];
  const playerHasPriorityResponse = useMemo(
    () => (readyMatch ? hasPlayablePriorityResponse(readyMatch, viewerSide) : false),
    [readyMatch, viewerSide],
  );

  const boardController = useMatchBoardController({
    match: readyMatch,
    viewerSide,
    submitAction: submitSoloAction,
    readOnly: busy,
    onNotice: setNotice,
  });

  const { cursorHotkeyHandlers, setPlayedCardId } = boardController;

  async function runAction(action: () => Promise<MatchResponse>) {
    setBusy(true);
    setNotice(null);

    try {
      boardController.clearTransientState();
      const response = await action();
      await playLiveActionResponse(response);
    } catch (error) {
      setPlayedCardId(null);
      setNotice(error instanceof Error ? error.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  function submitSoloAction(action: MatchActionRequest) {
    void runAction(() => soloActionRequest(matchId, action));
  }

  async function playLiveActionResponse(response: MatchResponse) {
    const playbackFrames = liveAiPlaybackFrames(response.replayFrames ?? []);
    let previousMatch = loadState.status === "ready" ? loadState.match : null;

    function acceptMatch(
      nextMatch: MatchState,
      event?: ReplayEvent | null,
      options: { suppressAnimation?: boolean } = {},
    ) {
      setLoadState({
        status: "ready",
        match: nextMatch,
        heroAppearances: response.heroAppearances,
      });
      setBoardAnimation(options.suppressAnimation
        ? null
        : createBoardAnimationCue({
            previous: previousMatch,
            next: nextMatch,
            event,
            sequence: ++animationSequenceRef.current,
            reducedMotion,
          }));
      previousMatch = nextMatch;
    }

    if (playbackFrames.length === 0) {
      const event = latestReplayEvent(response.replayFrames);
      const suppressAnimation = suppressLiveAiFallbackAnimation(event);
      acceptMatch(response.matchState, event, { suppressAnimation });
      if (!suppressAnimation) {
        updateActionRecap(event);
      }
      return;
    }

    for (const frame of playbackFrames) {
      await delay(visualPreferences.liveAiDelayMs);
      acceptMatch(frame.matchState, frame.event);
      updateActionRecap(frame.event);
    }

    setLoadState({
      status: "ready",
      match: response.matchState,
      heroAppearances: response.heroAppearances,
    });
  }

  function updateActionRecap(event: ReplayEvent | null | undefined) {
    if (!event || ("side" in event && event.side === viewerSide)) {
      return;
    }

    const recap = actionRecapFromReplayEvent(event, viewerSide);
    if (recap) {
      setActionRecap(recap);
    }
  }

  useEffect(() => {
    if (!readyMatch || busy || readyMatch.phase === "matchOver") {
      return;
    }

    let action: (() => Promise<MatchResponse>) | null = null;
    if (readyMatch.actionStack.length > 0) {
      if (readyMatch.prioritySide === "player" && !playerHasPriorityResponse) {
        action = () => passPriority(matchId);
      } else if (readyMatch.prioritySide === "opponent") {
        action = () => advanceAi(matchId);
      }
    } else if (readyMatch.activeSide === "opponent") {
      action = () => advanceAi(matchId);
    }

    if (!action) {
      return;
    }

    const scheduledAction = action;
    const timeoutId = window.setTimeout(() => {
      void runAction(scheduledAction);
    }, visualPreferences.liveAiDelayMs);

    return () => window.clearTimeout(timeoutId);
  }, [readyMatch, busy, matchId, playerHasPriorityResponse, visualPreferences.liveAiDelayMs]);

  const matchHotkeyHandlers = useMemo<HotkeyHandlers>(
    () => ({
      ...cursorHotkeyHandlers,
      endTurn: () => {
        if (
          !readyMatch ||
          busy ||
          readyMatch.phase === "matchOver" ||
          readyMatch.phase !== "cardPlay" ||
          readyMatch.activeSide !== viewerSide ||
          readyMatch.actionStack.length > 0
        ) {
          return false;
        }

        void runAction(() => endTurn(matchId));
        return true;
      },
      passPriority: () => {
        if (
          !readyMatch ||
          busy ||
          readyMatch.phase === "matchOver" ||
          readyMatch.actionStack.length === 0 ||
          readyMatch.prioritySide !== viewerSide
        ) {
          return false;
        }

        void runAction(() => passPriority(matchId));
        return true;
      },
    }),
    [busy, cursorHotkeyHandlers, matchId, readyMatch],
  );
  useHotkeyHandlers(visualPreferences.preferences.hotkeys, matchHotkeyHandlers);

  async function handleCreateSeparateMatch() {
    if (matchId === BROWSER_MATCH_ID) { onNavigate("/workshop"); return; }
    setBusy(true);
    setNotice(null);
    try {
      const created = await createMatch();
      onNavigate(`/match/${created.matchId}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create match");
    } finally {
      setBusy(false);
    }
  }

  if (loadState.status === "loading") {
    return <ShellMessage title={`Match ${matchId}`} message="Loading board" />;
  }

  if (loadState.status === "error") {
    return (
      <ShellMessage
        title={`Match ${matchId}`}
        message={loadState.message}
        actions={
          <>
            <button className="primary-button" type="button" onClick={() => onNavigate("/")}>
              Open another
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={() => void handleCreateSeparateMatch()}
              title="New match"
            >
              <Plus size={18} />
            </button>
          </>
        }
      />
    );
  }

  const { match } = loadState;
  const hasPendingStack = match.actionStack.length > 0;
  const isPlayerPriority = hasPendingStack && match.prioritySide === viewerSide;
  const canAct =
    match.phase !== "matchOver" && (hasPendingStack ? isPlayerPriority : match.activeSide === viewerSide);
  const canPassSoloPriority = isPlayerPriority && playerHasPriorityResponse;
  const isBrowserMatch = matchId === BROWSER_MATCH_ID;

  return (
    <MatchTable
      match={match}
      viewerSide={viewerSide}
      boardController={boardController}
      visualCatalog={visualCatalog}
      boardVisualMode={boardVisualMode}
      boardAnimation={boardAnimation}
      heroAppearances={heroAppearances}
      actionRecap={actionRecap}
      canAct={canAct}
      busy={busy}
      boardDisabled={busy || match.phase === "matchOver"}
      onAction={submitSoloAction}
      onNotice={setNotice}
      className={isBrowserMatch ? "browser-match" : ""}
      title="Rune Lanes"
      matchLabel={isBrowserMatch ? "Solo match · saved in this browser" : `Match ${matchId}`}
      headerActions={
        <>
          <button className="secondary-link" type="button" onClick={() => onNavigate("/workshop")}>Workshop</button>
          <button className="secondary-link" type="button" onClick={() => onNavigate("/settings")}>Settings</button>
          <AccountActions
            currentUser={currentUser}
            onNavigate={onNavigate}
            onSignOut={onSignOut}
            allowSignOut={allowSignOut}
            loginNextPath={loginNextPath}
          />
          <button
            className="icon-button"
            type="button"
            onClick={() => void handleCreateSeparateMatch()}
            disabled={busy}
            title="New match"
          >
            <RotateCcw size={18} />
          </button>
        </>
      }
      phaseIcon={<Activity size={16} />}
      waitingLabel="AI thinking"
      logNotices={
        <>
          {notice ? <p className="notice">{notice}</p> : null}
          {canPassSoloPriority ? <p>Play a response or pass priority.</p> : null}
        </>
      }
      onOpenSummary={() => onNavigate(isBrowserMatch ? "/workshop" : `/matches/${matchId}/summary`)}
      summaryLabel={isBrowserMatch ? "Back to workshop" : "Match Summary"}
    />
  );
}

function soloActionRequest(matchId: string, action: MatchActionRequest) {
  switch (action.type) {
    case "playCard":
      return playCard(matchId, action.cardId, action.target);
    case "movePiece":
      return movePiece(matchId, action.pieceId, action.to);
    case "attack":
      return attack(matchId, action.attackerId, action.targetId);
    case "activateItem":
      return activateItem(matchId, action.carrierId ?? action.unitId, action.itemId, action.target ?? null);
    case "activateBuilding":
      return activateBuilding(matchId, action.buildingId);
    case "startAttackPhase":
      return startAttackPhase(matchId);
    case "startCardPlay":
      return startCardPlay(matchId);
    case "endTurn":
      return endTurn(matchId);
    case "passPriority":
      return passPriority(matchId);
    case "advanceAi":
      return advanceAi(matchId);
  }
}
