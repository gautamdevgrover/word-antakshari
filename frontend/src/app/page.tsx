"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useGameSocket } from "../hooks/useGameSocket";
import { Lobby } from "../components/Lobby";
import { Arena } from "../components/Arena";
import { GameOverModal } from "../components/GameOverModal";
import { AuthModal } from "../components/AuthModal";
import { DailyChallengeModal } from "../components/DailyChallengeModal";
import { FeedbackModal } from "../components/FeedbackModal";
import { PrivacyModal } from "../components/PrivacyModal";
import { ProfileModal } from "../components/ProfileModal";
import { FriendsModal } from "../components/FriendsModal";
import { RulesModal } from "../components/RulesModal";

export default function Home() {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [dailyModalOpen, setDailyModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [dailyMeta, setDailyMeta] = useState<{ seedWord: string | null; completedToday: boolean }>({
    seedWord: null,
    completedToday: false,
  });
  const [viewingUsername, setViewingUsername] = useState<string | null>(null);
  const [friendsModalTab, setFriendsModalTab] = useState<
    "friends" | "requests" | "search" | "leaderboard" | null
  >(null);
  const [pendingFriendRequests, setPendingFriendRequests] = useState(0);

  const reconnectRef = useRef<() => void>(() => {});
  const refreshUserRef = useRef<() => Promise<void>>(async () => {});
  const [inviteRoomCode, setInviteRoomCode] = useState<string | null>(null);
  const [pendingSpectateCode, setPendingSpectateCode] = useState<string | null>(null);
  const [authUrlError, setAuthUrlError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("room");
    if (code) setInviteRoomCode(code.trim().toUpperCase());

    const spectate = params.get("spectate");
    if (spectate) setPendingSpectateCode(spectate.trim().toUpperCase());

    const authErr = params.get("auth_error");
    if (authErr) {
      const msg =
        authErr === "cancelled"
          ? "Google sign-in was cancelled."
          : authErr === "invalid_state"
          ? "Sign-in session expired. Please try again."
          : authErr === "google_unavailable"
          ? "Google sign-in is not configured on this server."
          : "Google sign-in failed. Please try again.";
      setAuthUrlError(msg);
      params.delete("auth_error");
      const nextQs = params.toString();
      const nextUrl = nextQs ? `${window.location.pathname}?${nextQs}` : window.location.pathname;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  const { user, socketToken, googleEnabled, authLoading, login, signup, logout, refreshUser, updateProfileState } = useAuth(() => {
    reconnectRef.current();
  });
  refreshUserRef.current = refreshUser;

  const {
    isConnected,
    roomState,
    currentPlayer,
    isSpectating,
    liveMatches,
    quickMatchSearching,
    quickMatchQueuedAt,
    quickMatchWaitingCount,
    onlinePlayers,
    errorMessage,
    rejectedReason,
    rejectedId,
    lastAcceptedWord,
    latestChatMessage,
    latestSpectatorCheer,
    incomingInvite,
    typingDrafts,
    peerMicStates,
    createRoom,
    createBotRoom,
    updateMatchDuration,
    updateMaxPlayers,
    addBotToRoom,
    removeBotFromRoom,
    joinRoom,
    spectateRoom,
    joinQuickMatch,
    cancelQuickMatch,
    leaveSpectate,
    refreshLiveMatches,
    startGame,
    submitWord,
    emitTyping,
    sendQuickChat,
    sendSpectatorCheer,
    requestRematch,
    offerDraw,
    respondDraw,
    quitMatch,
    sendInvite,
    dismissInvite,
    reconnectSocket,
    leaveRoom,
    clearRejectedReason,
    sendVoiceState,
    sendVoiceSignal,
    setVoiceSignalHandler,
    sendVoiceAudio,
    setVoiceAudioHandler,
  } = useGameSocket(
    Boolean(user),
    () => {
      void refreshUserRef.current();
    },
    socketToken
  );

  reconnectRef.current = reconnectSocket;

  const loadPendingRequestsCount = useCallback(async () => {
    if (!user) {
      setPendingFriendRequests(0);
      return;
    }
    try {
      const res = await fetch("/api/friends", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { incomingRequests?: unknown[] };
      setPendingFriendRequests(data.incomingRequests?.length || 0);
    } catch {
      // Ignore transient failures
    }
  }, [user]);

  useEffect(() => {
    void loadPendingRequestsCount();
  }, [loadPendingRequestsCount, friendsModalTab]);

  const loadDailySummaryMeta = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/daily", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { seedWord?: string; myEntry?: unknown };
      setDailyMeta({
        seedWord: data.seedWord ?? null,
        completedToday: Boolean(data.myEntry),
      });
    } catch {
      // Ignore transient failures
    }
  }, [user]);

  useEffect(() => {
    void loadDailySummaryMeta();
  }, [loadDailySummaryMeta, dailyModalOpen]);

  useEffect(() => {
    if (user && isConnected && pendingSpectateCode && !roomState) {
      spectateRoom(pendingSpectateCode);
      setPendingSpectateCode(null);
    }
  }, [user, isConnected, pendingSpectateCode, roomState, spectateRoom]);

  const handleJoinRoomCode = (roomCode: string) => {
    const name =
      user?.displayName ||
      localStorage.getItem("word_antakshari_name")?.trim() ||
      "Player";
    joinRoom(roomCode, name);
    dismissInvite();
  };

  const inActiveArena =
    Boolean(roomState) &&
    roomState?.status !== "waiting" &&
    (Boolean(currentPlayer) || isSpectating);

  if (authLoading) {
    return (
      <main className="mx-auto flex min-h-dvh w-full items-center justify-center bg-[#070B0A] px-4">
        <p className="text-sm font-bold text-[#7BFFC8] animate-pulse">
          Loading Word Antakshari…
        </p>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthModal
        inviteRoomCode={inviteRoomCode}
        googleEnabled={googleEnabled}
        initialError={authUrlError}
        onLogin={login}
        onSignup={signup}
      />
    );
  }

  return (
    <>
      {/* Live Room Invite Toast */}
      {incomingInvite && !inActiveArena && (
        <div className="fixed inset-x-0 top-3 z-50 mx-auto w-[92%] max-w-md rounded-2xl border border-[#2EE59D]/45 bg-[#0D1513]/95 p-3 text-white shadow-2xl backdrop-blur-xl animate-pop-in">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-black text-[#7BFFC8]">
                🎮 Match Invite from @{incomingInvite.fromUser.username}
              </p>
              <p className="text-[11px] text-white/65">
                {incomingInvite.fromUser.displayName} • {incomingInvite.maxPlayers}P •{" "}
                {Math.round(incomingInvite.matchDurationSeconds / 60)}m (#{incomingInvite.roomCode})
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleJoinRoomCode(incomingInvite.roomCode)}
                className="rounded-xl bg-[#2EE59D] px-3 py-1.5 text-xs font-black text-[#04140D] hover:bg-[#5CF5B8]"
              >
                Join
              </button>
              <button
                type="button"
                onClick={dismissInvite}
                className="rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold text-neutral-300 hover:bg-white/20"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {!inActiveArena ? (
        <Lobby
          roomState={roomState}
          currentPlayer={currentPlayer}
          isConnected={isConnected}
          errorMessage={errorMessage}
          authUser={user}
          pendingFriendRequests={pendingFriendRequests}
          liveMatches={liveMatches}
          quickMatchSearching={quickMatchSearching}
          quickMatchQueuedAt={quickMatchQueuedAt}
          quickMatchWaitingCount={quickMatchWaitingCount}
          onlinePlayers={onlinePlayers}
          dailySeedWord={dailyMeta.seedWord}
          dailyCompletedToday={dailyMeta.completedToday}
          onJoinQuickMatch={joinQuickMatch}
          onCancelQuickMatch={cancelQuickMatch}
          onCreateRoom={createRoom}
          onCreateBotRoom={createBotRoom}
          onUpdateDuration={updateMatchDuration}
          onUpdateMaxPlayers={updateMaxPlayers}
          onAddBot={addBotToRoom}
          onRemoveBot={removeBotFromRoom}
          onJoinRoom={joinRoom}
          onSpectateRoom={spectateRoom}
          onRefreshLiveMatches={refreshLiveMatches}
          onStartGame={startGame}
          onLeaveRoom={leaveRoom}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenProfile={() => {
            void refreshUser();
            setProfileModalOpen(true);
          }}
          onOpenFriends={(tab) => setFriendsModalTab(tab || "friends")}
          onOpenDaily={() => setDailyModalOpen(true)}
          onOpenFeedback={() => setFeedbackModalOpen(true)}
          onOpenRules={() => setRulesModalOpen(true)}
          onOpenPrivacy={() => setPrivacyModalOpen(true)}
        />
      ) : (
        <>
          <Arena
            roomState={roomState!}
            currentPlayer={currentPlayer}
            isConnected={isConnected}
            rejectedReason={rejectedReason}
            rejectedId={rejectedId}
            lastAcceptedWord={lastAcceptedWord}
            latestChatMessage={latestChatMessage}
            latestSpectatorCheer={latestSpectatorCheer}
            typingDrafts={typingDrafts}
            peerMicStates={peerMicStates}
            onSubmitWord={submitWord}
            onTypingChange={emitTyping}
            onSendQuickChat={sendQuickChat}
            onSpectatorCheer={sendSpectatorCheer}
            onOfferDraw={offerDraw}
            onRespondDraw={respondDraw}
            onQuitMatch={quitMatch}
            onLeaveSpectate={leaveSpectate}
            onClearRejectedReason={clearRejectedReason}
            onSendVoiceState={sendVoiceState}
            onSendVoiceSignal={sendVoiceSignal}
            onSetVoiceSignalHandler={setVoiceSignalHandler}
            onSendVoiceAudio={sendVoiceAudio}
            onSetVoiceAudioHandler={setVoiceAudioHandler}
          />

          {roomState?.status === "game_over" && (
            <GameOverModal
              roomState={roomState}
              currentPlayer={currentPlayer}
              onRematch={requestRematch}
              onLeaveRoom={leaveRoom}
              onOpenFeedback={() => setFeedbackModalOpen(true)}
            />
          )}
        </>
      )}

      {authModalOpen && (
        <AuthModal
          googleEnabled={googleEnabled}
          onClose={() => setAuthModalOpen(false)}
          onLogin={login}
          onSignup={signup}
        />
      )}

      {friendsModalTab && (
        <FriendsModal
          user={user}
          initialTab={friendsModalTab}
          activeWaitingRoomCode={
            roomState && roomState.status === "waiting" ? roomState.roomCode : null
          }
          onClose={() => setFriendsModalTab(null)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onInviteFriend={sendInvite}
          onJoinRoomCode={handleJoinRoomCode}
          onSpectateRoomCode={spectateRoom}
          onViewProfile={(username) => setViewingUsername(username)}
        />
      )}

      {(profileModalOpen || viewingUsername) && user && (
        <ProfileModal
          viewer={user}
          targetUsername={viewingUsername}
          activeWaitingRoomCode={
            roomState && roomState.status === "waiting" ? roomState.roomCode : null
          }
          onClose={() => {
            setProfileModalOpen(false);
            setViewingUsername(null);
          }}
          onLogout={logout}
          onProfileUpdated={updateProfileState}
          onInviteFriend={sendInvite}
          onJoinRoomCode={handleJoinRoomCode}
          onSpectateRoomCode={spectateRoom}
          onFriendshipChanged={() => void loadPendingRequestsCount()}
        />
      )}

      {dailyModalOpen && (
        <DailyChallengeModal
          currentUserId={user?.id}
          onClose={() => setDailyModalOpen(false)}
          onDailyCompleted={() => {
            void refreshUser();
            void loadDailySummaryMeta();
          }}
        />
      )}

      {feedbackModalOpen && (
        <FeedbackModal
          contextLabel={inActiveArena ? `room:${roomState?.roomCode}` : "lobby"}
          onClose={() => setFeedbackModalOpen(false)}
        />
      )}

      {rulesModalOpen && <RulesModal onClose={() => setRulesModalOpen(false)} />}

      {privacyModalOpen && (
        <PrivacyModal
          onClose={() => setPrivacyModalOpen(false)}
          onOpenFeedback={() => setFeedbackModalOpen(true)}
        />
      )}
    </>
  );
}
