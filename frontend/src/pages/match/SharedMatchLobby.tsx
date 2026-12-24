import { Copy, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { joinSharedMatch, loadDecks, loadProgression, loadSystemDecks } from "../../api";
import type { DeckLoadState, ProgressionLoadState, SystemDeckLoadState } from "../../appTypes";
import { HeroPicker, LobbySeatStatus, RuneSelector } from "../../components/loadoutControls";
import { defaultRuneIdsForHero, isHeroType, parseDeckChoice, parseRuneIds } from "../../labels";
import type {
  AuthUser,
  BoardVisualMode,
  HeroType,
  SharedMatchResponse,
  SharedSeatUrl,
} from "../../types";
import {
  legalSharedDecks,
  selectedSharedDeckValue,
  sharedDeckChoiceFromSelectedValue,
  sharedDeckChoiceStorageKey,
  sharedHeroStorageKey,
  sharedInviteStorageKey,
  sharedLobbyActionLabelForHero,
  sharedRuneStorageKey,
  sharedSeatHeroName,
  sharedSystemDeckOptions,
} from "./sharedLobbyModel";

/** Setup of a Shared match: the invite links and this seat's Hero, deck and Runes. */
export function SharedMatchLobby({
  matchId,
  seatToken,
  shared,
  boardVisualMode,
  currentUser,
  accountActions,
  busy,
  onBusyChange,
  notice,
  onNotice,
  onJoined,
}: {
  matchId: string;
  seatToken: string;
  shared: SharedMatchResponse;
  boardVisualMode: BoardVisualMode;
  currentUser: AuthUser | null;
  accountActions: ReactNode;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  notice: string | null;
  onNotice: (notice: string | null) => void;
  onJoined: (shared: SharedMatchResponse) => void;
}) {
  const [selectedHeroType, setSelectedHeroType] = useState<HeroType>(() => {
    const stored = sessionStorage.getItem(sharedHeroStorageKey(matchId));
    return isHeroType(stored) ? stored : (currentUser?.preferredHeroType ?? "runekeeper");
  });
  const [deckLoadState, setDeckLoadState] = useState<DeckLoadState | null>(
    currentUser ? { status: "loading" } : null,
  );
  const [systemDeckLoadState, setSystemDeckLoadState] = useState<SystemDeckLoadState>({
    status: "loading",
  });
  const [progressionLoadState, setProgressionLoadState] = useState<ProgressionLoadState | null>(
    currentUser ? { status: "loading" } : null,
  );
  const [selectedDeckId, setSelectedDeckId] = useState<string>(() => {
    const stored = sessionStorage.getItem(sharedDeckChoiceStorageKey(matchId));
    return selectedSharedDeckValue(parseDeckChoice(stored));
  });
  const [selectedRuneIds, setSelectedRuneIds] = useState<string[]>(() => {
    const stored = sessionStorage.getItem(sharedRuneStorageKey(matchId));
    return stored ? parseRuneIds(stored) : [];
  });

  useEffect(() => {
    loadSystemDecks()
      .then((response) => setSystemDeckLoadState({ status: "ready", response }))
      .catch((error: unknown) =>
        setSystemDeckLoadState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load system decks",
        }),
      );
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setDeckLoadState(null);
      setProgressionLoadState(null);
      setSelectedDeckId("starter");
      setSelectedRuneIds([]);
      return;
    }
    setDeckLoadState({ status: "loading" });
    loadDecks()
      .then((response) => {
        setDeckLoadState({ status: "ready", response });
        const defaultDeck = response.decks.find((deck) => deck.isDefault && deck.legality.legal);
        if (defaultDeck) {
          setSelectedDeckId(String(defaultDeck.id));
        }
      })
      .catch((error: unknown) =>
        setDeckLoadState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load decks",
        }),
      );
    setProgressionLoadState({ status: "loading" });
    loadProgression()
      .then((progression) => {
        setProgressionLoadState({ status: "ready", progression });
        setSelectedRuneIds((current) =>
          current.length > 0 ? current : defaultRuneIdsForHero(progression, selectedHeroType),
        );
      })
      .catch((error: unknown) =>
        setProgressionLoadState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load progression",
        }),
      );
  }, [currentUser]);

  useEffect(() => {
    if (progressionLoadState?.status === "ready") {
      const stored = sessionStorage.getItem(sharedRuneStorageKey(matchId));
      setSelectedRuneIds(
        stored ? parseRuneIds(stored) : defaultRuneIdsForHero(progressionLoadState.progression, selectedHeroType),
      );
    }
  }, [selectedHeroType, progressionLoadState?.status, matchId]);

  useEffect(() => {
    if (shared.status === "setup" && shared.viewerHeroType) {
      setSelectedHeroType(shared.viewerHeroType);
    }
  }, [shared.status, shared.viewerHeroType]);

  async function handleJoinSharedMatch() {
    onBusyChange(true);
    onNotice(null);
    try {
      const joined = await joinSharedMatch(
        matchId,
        seatToken,
        selectedHeroType,
        sharedDeckChoiceFromSelectedValue(selectedDeckId).deckRecipeId,
        selectedRuneIds,
        sharedDeckChoiceFromSelectedValue(selectedDeckId).deckChoice,
      );
      sessionStorage.setItem(sharedHeroStorageKey(matchId), selectedHeroType);
      sessionStorage.setItem(sharedRuneStorageKey(matchId), JSON.stringify(selectedRuneIds));
      sessionStorage.setItem(
        sharedDeckChoiceStorageKey(matchId),
        JSON.stringify(sharedDeckChoiceFromSelectedValue(selectedDeckId).deckChoice),
      );
      onJoined(joined);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Could not join match");
    } finally {
      onBusyChange(false);
    }
  }

  function handleSelectLobbyHero(heroType: HeroType) {
    setSelectedHeroType(heroType);
    sessionStorage.setItem(sharedHeroStorageKey(matchId), heroType);
    sessionStorage.removeItem(sharedRuneStorageKey(matchId));
  }

  const storedInvite = sessionStorage.getItem(sharedInviteStorageKey(matchId));
  const inviteLinks = parseStoredInviteLinks(storedInvite);
  const inviteUrl = inviteLinks.length === 0 ? "Invite link unavailable after reload." : inviteLinks[0].url;
  const savedHeroName = sharedSeatHeroName(shared.viewerHeroType);
  const opponentHeroName = sharedSeatHeroName(shared.opponentHeroType);
  const legalDecks =
    deckLoadState?.status === "ready"
      ? legalSharedDecks(deckLoadState.response.decks)
      : [];
  const systemDecks =
    systemDeckLoadState.status === "ready" ? sharedSystemDeckOptions(systemDeckLoadState.response.decks) : [];
  const lobbyActionLabel = sharedLobbyActionLabelForHero(shared, selectedHeroType);
  return (
    <main className="app-shell picker-shell">
      <section className="match-picker" aria-label="Shared match setup">
        <header className="picker-header">
          <div>
            <p className="eyebrow">Rune Lanes Multiplayer</p>
            <h1>Lobby</h1>
            <p className="match-id">Match {matchId}</p>
          </div>
          {accountActions}
        </header>
        {shared.viewerSide === "player" ? (
          <div className="share-panel">
            <span>{inviteLinks.length > 1 ? "Invite Links" : "Invite Link"}</span>
            {inviteLinks.length > 1 ? (
              <div className="invite-link-list">
                {inviteLinks
                  .filter((link) => link.side !== "player")
                  .map((link) => (
                    <p key={link.side}>
                      <span>{link.label}</span>
                      <strong>{link.url}</strong>
                      <button
                        className="icon-button"
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(link.url)}
                        title={`Copy ${link.label} link`}
                        aria-label={`Copy ${link.label} link`}
                      >
                        <Copy size={16} />
                      </button>
                    </p>
                  ))}
              </div>
            ) : (
              <strong>{inviteUrl}</strong>
            )}
            <button
              className="primary-button"
              type="button"
              onClick={() => void navigator.clipboard?.writeText(inviteUrl)}
            >
              <Copy size={18} />
              Copy
            </button>
          </div>
        ) : null}
        <HeroPicker
          visualMode={boardVisualMode}
          selectedHeroType={selectedHeroType}
          busy={busy}
          onSelect={handleSelectLobbyHero}
        />
        <section className="setup-deck-selectors" aria-label="Shared deck selection">
          <label>
            Your Deck
            <select
              value={selectedDeckId}
              onChange={(event) => setSelectedDeckId(event.target.value)}
              disabled={busy || systemDeckLoadState.status === "loading"}
            >
              <option value="starter">Starter</option>
              {systemDecks.map((deck) => (
                <option key={deck.id} value={deck.value}>
                  {deck.label}
                </option>
              ))}
              {legalDecks.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </label>
          {deckLoadState?.status === "error" ? <p className="notice">{deckLoadState.message}</p> : null}
          {systemDeckLoadState.status === "error" ? (
            <p className="notice">{systemDeckLoadState.message}</p>
          ) : null}
        </section>
        {progressionLoadState?.status === "ready" ? (
          <RuneSelector
            progression={progressionLoadState.progression}
            heroType={selectedHeroType}
            selectedRuneIds={selectedRuneIds}
            onChange={setSelectedRuneIds}
          />
        ) : null}
        {progressionLoadState?.status === "error" ? (
          <p className="notice">{progressionLoadState.message}</p>
        ) : null}
        <div className="lobby-status-grid" aria-label="Lobby status">
          {(shared.seats?.length ? shared.seats : null)?.map((seat) => (
            <LobbySeatStatus
              key={seat.side}
              label={seat.side === shared.viewerSide ? "You" : seat.label}
              ready={seat.ready}
              heroName={sharedSeatHeroName(seat.heroType)}
            />
          )) ?? (
            <>
              <LobbySeatStatus
                label="You"
                ready={shared.viewerReady}
                heroName={savedHeroName}
              />
              <LobbySeatStatus
                label="Opponent"
                ready={shared.opponentReady}
                heroName={opponentHeroName}
              />
            </>
          )}
        </div>
        <button
          className="primary-button"
          type="button"
          onClick={() => void handleJoinSharedMatch()}
          disabled={busy}
        >
          <Users size={18} />
          {lobbyActionLabel}
        </button>
        <p className="notice">
          {shared.viewerReady
            ? "Waiting for both players to be ready."
            : "Choose a hero to enter the lobby."}
        </p>
        {notice ? <p className="notice">{notice}</p> : null}
      </section>
    </main>
  );
}

function parseStoredInviteLinks(stored: string | null): SharedSeatUrl[] {
  if (!stored) {
    return [];
  }
  try {
    const parsed = JSON.parse(stored) as SharedSeatUrl[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [
      {
        side: "opponent",
        team: "opponent",
        label: "Opponent",
        url: stored,
      },
    ];
  }
}
