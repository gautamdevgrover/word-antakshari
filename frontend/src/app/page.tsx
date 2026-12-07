"use client";

import { useGameSocket } from "../hooks/useGameSocket";
import { Lobby } from "../components/Lobby";
import { Arena } from "../components/Arena";
import { GameOverModal } from "../components/GameOverModal";

export default function Home() {
  const {
    isConnected,
    roomState,
    currentPlayer,
    errorMessage,
    rejectedReason,
    rejectedId,
    lastAcceptedWord,
    latestChatMessage,
    typingPlayerIds,
    createRoom,
    updateMatchDuration,
    updateMaxPlayers,
    joinRoom,
    startGame,
    submitWord,
    emitTyping,
    sendQuickChat,
    requestRematch,
    offerDraw,
    respondDraw,
    quitMatch,
    reportTabViolation,
    leaveRoom,
    clearRejectedReason,
  } = useGameSocket();

  if (!roomState || roomState.status === "waiting" || !currentPlayer) {
    return (
      <Lobby
        roomState={roomState}
        currentPlayer={currentPlayer}
        isConnected={isConnected}
        errorMessage={errorMessage}
        onCreateRoom={createRoom}
        onUpdateDuration={updateMatchDuration}
        onUpdateMaxPlayers={updateMaxPlayers}
        onJoinRoom={joinRoom}
        onStartGame={startGame}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  return (
    <>
      <Arena
        roomState={roomState}
        currentPlayer={currentPlayer}
        isConnected={isConnected}
        rejectedReason={rejectedReason}
        rejectedId={rejectedId}
        lastAcceptedWord={lastAcceptedWord}
        latestChatMessage={latestChatMessage}
        typingPlayerIds={typingPlayerIds}
        onSubmitWord={submitWord}
        onTypingChange={emitTyping}
        onSendQuickChat={sendQuickChat}
        onOfferDraw={offerDraw}
        onRespondDraw={respondDraw}
        onQuitMatch={quitMatch}
        onReportTabViolation={reportTabViolation}
        onClearRejectedReason={clearRejectedReason}
      />

      {roomState.status === "game_over" && (
        <GameOverModal
          roomState={roomState}
          currentPlayer={currentPlayer}
          onRematch={requestRematch}
          onLeaveRoom={leaveRoom}
        />
      )}
    </>
  );
}
