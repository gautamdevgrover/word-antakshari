import assert from "node:assert/strict";
import { io } from "socket.io-client";

const base = process.env.STACK_URL ?? "http://localhost:8080";

async function testTurnTimeoutBonus() {
  console.log("--- Testing 30s Turn Timeout Bonus & Turn Handoff ---");

  const socket1 = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base },
  });
  const socket2 = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base },
  });

  await Promise.all([
    new Promise<void>((res) => socket1.on("connect", res)),
    new Promise<void>((res) => socket2.on("connect", res)),
  ]);

  const createPromise = new Promise<any>((res) => socket1.on("room:created", res));
  socket1.emit("room:create", { playerName: "Player1", matchDurationSeconds: 180 });
  const { room, player: p1 } = await createPromise;

  const joinPromise = new Promise<any>((res) => socket2.on("room:joined", res));
  socket2.emit("room:join", { roomCode: room.roomCode, playerName: "Player2" });
  const { player: p2 } = await joinPromise;

  socket1.emit("game:start", { roomCode: room.roomCode });

  console.log("Waiting ~30s for Player1's turn timer to expire...");

  const timeoutRoom = await new Promise<any>((resolve, reject) => {
    const failTimer = setTimeout(
      () => reject(new Error("Turn timeout did not fire within 35s")),
      35000
    );
    socket1.on("room:updated", (r) => {
      if (r.lastEvent?.type === "turn_timeout") {
        clearTimeout(failTimer);
        resolve(r);
      }
    });
  });

  assert.equal(timeoutRoom.status, "active");
  assert.equal(timeoutRoom.currentTurnPlayerId, p2.id);
  assert.equal(timeoutRoom.players[1].score, 5, "Opponent should earn +5 timeout bonus");
  assert.equal(timeoutRoom.requiredLetter, null, "Fresh chain after timeout");

  socket1.disconnect();
  socket2.disconnect();

  console.log("PASS: 30s turn timeout bonus & handoff verified!");
}

testTurnTimeoutBonus().catch((err) => {
  console.error("Test error:", err);
  process.exit(1);
});
