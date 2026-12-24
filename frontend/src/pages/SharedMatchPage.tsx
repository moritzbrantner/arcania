import { House, Sword, Wifi } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadCatalog, loadSharedMatch, sharedMatchWebSocketUrl } from "../api";
import type { AccountPreferenceProps, SharedLoadState } from "../appTypes";
import { createBoardAnimationCue, type BoardAnimationCue } from "../boardAnimations";
import { useHotkeyHandlers } from "../appHooks";
import { AccountActions, ShellMessage } from "../components/common";
import { createMatchVisualCatalog } from "../matchVisualIdentity";
import { actionRecapFromSnapshotDiff, type ActionRecap } from "../matchUxModel";
import type { HotkeyHandlers } from "../hotkeyRuntime";
import type {
  CatalogCard,
  MatchActionRequest,
  MatchState,
  SharedClientMessage,
  SharedServerMessage,
} from "../types";
import { MatchTable } from "./match/MatchTable";
import { SharedMatchLobby } from "./match/SharedMatchLobby";
import { useMatchBoardController } from "./match/useMatchBoardController";

export function SharedMatchPage({
  matchId,
  seatToken,
  onNavigate,
  currentUser,
  onSignOut,
  allowSignOut,
  loginNextPath,
  visualPreferences,
}: {
  matchId: string;
  seatToken: string;
  onNavigate: (to: string) => void;
} & AccountPreferenceProps) {
  const boardVisualMode = visualPreferences.preferences.boardVisualMode;
  const [loadState, setLoadState] = useState<SharedLoadState>({ status: "loading" });
  const [catalogCards, setCatalogCards] = useState<CatalogCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [boardAnimation, setBoardAnimation] = useState<BoardAnimationCue | null>(null);
  const [actionRecap, setActionRecap] = useState<ActionRecap | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const latestSharedMatchRef = useRef<MatchState | null>(null);
  const pendingLocalRequestIdsRef = useRef(new Set<string>());
  const animationSequenceRef = useRef(0);
  const reducedMotion = visualPreferences.effectiveMotion === "reduced";

  useEffect(() => {
    setLoadState({ status: "loading" });
    setNotice(null);
    setBoardAnimation(null);
    setActionRecap(null);
    latestSharedMatchRef.current = null;
    pendingLocalRequestIdsRef.current.clear();
    loadSharedMatch(matchId, seatToken)
      .then((shared) => {
        latestSharedMatchRef.current = shared.matchState;
        setLoadState({ status: "ready", shared });
      })
      .catch((error: unknown) =>
        setLoadState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load shared match",
        }),
      );
  }, [matchId, seatToken]);

  useEffect(() => {
    loadCatalog()
      .then((response) => setCatalogCards(response.cards))
      .catch(() => setCatalogCards([]));
  }, []);

  const visualCatalog = useMemo(
    () => createMatchVisualCatalog(catalogCards),
    [catalogCards],
  );

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const socket = new WebSocket(sharedMatchWebSocketUrl(matchId, seatToken));
    socketRef.current = socket;

    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data as string) as SharedServerMessage;
      if (
        message.type === "snapshot" ||
        message.type === "presenceChanged" ||
        message.type === "actionAccepted"
      ) {
        const previousMatch = latestSharedMatchRef.current;
        const isLocalAcceptedAction =
          message.type === "actionAccepted" && pendingLocalRequestIdsRef.current.delete(message.requestId);
        if (message.type === "actionAccepted" && message.payload.matchState) {
          setBoardAnimation(
            createBoardAnimationCue({
              previous: previousMatch,
              next: message.payload.matchState,
              sequence: ++animationSequenceRef.current,
              reducedMotion,
            }),
          );
          if (!isLocalAcceptedAction) {
            setActionRecap(actionRecapFromSnapshotDiff(previousMatch, message.payload.matchState, message.payload.viewerSide));
          }
        }
        latestSharedMatchRef.current = message.payload.matchState;
        setLoadState({ status: "ready", shared: message.payload });
        setBusy(false);
        if (message.type === "actionAccepted") {
          boardController.clearTransientState();
        }
      } else if (message.type === "actionRejected") {
        pendingLocalRequestIdsRef.current.delete(message.requestId);
        boardController.setPlayedCardId(null);
        setNotice(message.message);
        setBusy(false);
      } else if (message.type === "error") {
        boardController.setPlayedCardId(null);
        setNotice(message.message);
        setBusy(false);
      }
    });

    socket.addEventListener("close", () => {
      if (socketRef.current === socket) {
        setNotice("Live connection closed. Reload the page to reconnect.");
      }
    });

    const heartbeat = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        const message: SharedClientMessage = { type: "heartbeat" };
        socket.send(JSON.stringify(message));
      }
    }, 15_000);

    return () => {
      window.clearInterval(heartbeat);
      socketRef.current = null;
      socket.close();
    };
  }, [matchId, seatToken, reducedMotion]);

  const shared = loadState.status === "ready" ? loadState.shared : null;
  const match = shared?.matchState ?? null;
  const viewerSide = shared?.viewerSide ?? "player";
  const isActiveViewer = Boolean(match && shared?.activeSide === viewerSide);
  const hasPendingStack = Boolean(match && match.actionStack.length > 0);
  const isPriorityViewer = Boolean(match && match.prioritySide === viewerSide);
  const canAct = Boolean(match && (hasPendingStack ? isPriorityViewer : isActiveViewer));
  const liveConnectionReady = socketRef.current?.readyState === WebSocket.OPEN;

  const boardController = useMatchBoardController({
    match,
    viewerSide,
    submitAction: sendSharedAction,
    readOnly: busy || !canAct || !liveConnectionReady,
    cursorDisabled: busy || !liveConnectionReady,
    contextMenuDisabled: busy || !liveConnectionReady,
    onNotice: setNotice,
  });

  const { cursorHotkeyHandlers } = boardController;

  function sendSharedAction(action: MatchActionRequest) {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setNotice("Live connection is not ready.");
      return;
    }

    setBusy(true);
    setNotice(null);
    const requestId = crypto.randomUUID();
    pendingLocalRequestIdsRef.current.add(requestId);
    const message: SharedClientMessage = {
      type: "action",
      requestId,
      action,
    };
    socket.send(JSON.stringify(message));
  }

  const sharedHotkeyHandlers = useMemo<HotkeyHandlers>(
    () => ({
      ...cursorHotkeyHandlers,
      endTurn: () => {
        if (!match || busy || match.phase !== "cardPlay" || !isActiveViewer || hasPendingStack) {
          return false;
        }

        sendSharedAction({ type: "endTurn" });
        return true;
      },
      passPriority: () => {
        if (!match || busy || match.phase === "matchOver" || !hasPendingStack || !isPriorityViewer) {
          return false;
        }

        sendSharedAction({ type: "passPriority" });
        return true;
      },
    }),
    [
      busy,
      cursorHotkeyHandlers,
      hasPendingStack,
      isActiveViewer,
      isPriorityViewer,
      match,
    ],
  );
  useHotkeyHandlers(visualPreferences.preferences.hotkeys, sharedHotkeyHandlers);

  function claimForfeit() {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setNotice("Live connection is not ready.");
      return;
    }

    setBusy(true);
    setNotice(null);
    const requestId = crypto.randomUUID();
    pendingLocalRequestIdsRef.current.add(requestId);
    const message: SharedClientMessage = {
      type: "claimForfeit",
      requestId,
    };
    socket.send(JSON.stringify(message));
  }

  if (loadState.status === "loading") {
    return <ShellMessage title={`Match ${matchId}`} message="Loading multiplayer match" />;
  }

  if (loadState.status === "error") {
    return (
      <ShellMessage
        title={`Match ${matchId}`}
        message={loadState.message}
        actions={
          <button className="primary-button" type="button" onClick={() => onNavigate("/play")}>
            Open play
          </button>
        }
      />
    );
  }

  const accountActions = (
    <AccountActions
      currentUser={currentUser}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      allowSignOut={allowSignOut}
      loginNextPath={loginNextPath}
    />
  );

  if (!shared) {
    return <ShellMessage title={`Match ${matchId}`} message="Shared match unavailable" />;
  }

  if (!match) {
    return (
      <SharedMatchLobby
        matchId={matchId}
        seatToken={seatToken}
        shared={shared}
        boardVisualMode={boardVisualMode}
        currentUser={currentUser}
        accountActions={accountActions}
        busy={busy}
        onBusyChange={setBusy}
        notice={notice}
        onNotice={setNotice}
        onJoined={(joined) => setLoadState({ status: "ready", shared: joined })}
      />
    );
  }

  const canClaimForfeit =
    shared.canClaimForfeitAt !== null &&
    now >= shared.canClaimForfeitAt &&
    match.phase !== "matchOver";
  return (
    <MatchTable
      match={match}
      viewerSide={viewerSide}
      boardController={boardController}
      visualCatalog={visualCatalog}
      boardVisualMode={boardVisualMode}
      boardAnimation={boardAnimation}
      heroAppearances={shared.heroAppearances}
      actionRecap={actionRecap}
      canAct={canAct}
      busy={busy}
      connectionReady={() => socketRef.current?.readyState === WebSocket.OPEN}
      boardDisabled={busy || match.phase === "matchOver" || !canAct || !liveConnectionReady}
      onAction={sendSharedAction}
      onNotice={setNotice}
      title="Rune Lanes Multiplayer"
      matchLabel={`Match ${matchId}`}
      headerActions={
        <>
          {accountActions}
          <button className="icon-button" type="button" onClick={() => onNavigate("/")} title="Dashboard">
            <House size={18} />
          </button>
        </>
      }
      dockActions={
        canClaimForfeit ? (
          <button className="primary-button" type="button" onClick={claimForfeit} disabled={busy}>
            <Sword size={18} />
            Claim Forfeit
          </button>
        ) : null
      }
      phaseIcon={<Wifi size={16} />}
      waitingLabel="Waiting"
      logNotices={
        <>
          {notice ? <p className="notice">{notice}</p> : null}
          {!shared.opponentConnected && match.phase !== "matchOver" ? <p>Opponent disconnected.</p> : null}
        </>
      }
      onOpenSummary={() => onNavigate(`/match/${matchId}/${seatToken}/summary`)}
    />
  );
}
