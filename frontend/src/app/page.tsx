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
    chatMessages,
    createRoom,
    updateMatchDuration,
    joinRoom,
    startGame,
    submitWord,
    sendQuickChat,
    requestRematch,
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
        rejectedReason={rejectedReason}
        rejectedId={rejectedId}
        lastAcceptedWord={lastAcceptedWord}
        chatMessages={chatMessages}
        onSubmitWord={submitWord}
        onSendQuickChat={sendQuickChat}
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
