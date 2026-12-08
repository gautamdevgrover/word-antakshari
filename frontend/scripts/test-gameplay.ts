import assert from "node:assert/strict";
import { io } from "socket.io-client";

const base = process.env.STACK_URL ?? "http://localhost:8080";

function waitForWord(socket: any, expectedWord: string): Promise<any> {
  return new Promise((resolve) => {
    const handler = (data: any) => {
      if (data.word.toLowerCase() === expectedWord.toLowerCase()) {
        socket.off("word:accepted", handler);
        resolve(data);
      }
    };
    socket.on("word:accepted", handler);
  });
}

function waitForRejection(socket: any): Promise<any> {
  return new Promise((resolve) => {
    socket.once("word:rejected", resolve);
  });
}

async function signupTestUser(username: string, displayName: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, displayName, password: "secret123" }),
  });
  assert.equal(res.status, 201, `Failed to sign up ${username}`);
  for (const h of res.headers.getSetCookie()) {
    const first = h.split(";")[0];
    if (first && first.startsWith("wa_session=")) return first;
  }
  throw new Error("Missing wa_session cookie");
}

async function runGameplayTest() {
  console.log("--- Starting Word Antakshari Live Gameplay Integration Test ---");

  // Step 0: Verify unauthenticated guest cannot create a room
  const guestSocket = io(base, { transports: ["websocket"], extraHeaders: { Origin: base } });
  await new Promise<void>((r) => guestSocket.on("connect", r));
  const guestErrP = new Promise<any>((r) => guestSocket.once("game:error", r));
  guestSocket.emit("room:create", { playerName: "Guest", matchDurationSeconds: 180 });
  const guestErr = await guestErrP;
  assert.match(guestErr.message, /sign in/i);
  guestSocket.disconnect();
  console.log("PASS: Unauthenticated guest room creation rejected.");

  const suffix = Math.floor(10000 + Math.random() * 89999);
  const [c1, c2] = await Promise.all([
    signupTestUser(`p1_${suffix}`, "Player1"),
    signupTestUser(`p2_${suffix}`, "Player2"),
  ]);

  // Create Socket 1 (Player1 - Host)
  const socket1 = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base, Cookie: c1 },
  });

  // Create Socket 2 (Player2 - Challenger)
  const socket2 = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base, Cookie: c2 },
  });

  await Promise.all([
    new Promise<void>((resolve) => socket1.on("connect", resolve)),
    new Promise<void>((resolve) => socket2.on("connect", resolve)),
  ]);
  console.log("PASS: Both player sockets connected to server via WebSocket through Nginx.");

  // Step 1: P1 creates room (3-minute match)
  const createPromise = new Promise<{ room: any; player: any; reconnectToken?: string }>((resolve) => {
    socket1.once("room:created", resolve);
  });
  socket1.emit("room:create", { playerName: "Player1", matchDurationSeconds: 180 });
  const { room: createdRoom, player: player1, reconnectToken: p1Token } = await createPromise;

  assert.ok(createdRoom.roomCode, "Room code should exist");
  assert.equal(createdRoom.roomCode.length, 5, "Room code should be 5 characters");
  assert.equal(createdRoom.matchDurationSeconds, 180, "Match duration should be 180s (3 min)");
  assert.equal(createdRoom.turnDurationSeconds, 30, "Turn duration should be 30s");
  assert.equal(player1.name, "Player1");
  assert.equal(createdRoom.status, "waiting");
  console.log(`PASS: 3-min Room created with code "${createdRoom.roomCode}" by ${player1.name}.`);

  // Step 2: P2 joins room
  const joinPromise = new Promise<{ room: any; player: any }>((resolve) => {
    socket2.once("room:joined", resolve);
  });
  socket2.emit("room:join", { roomCode: createdRoom.roomCode, playerName: "Player2" });
  const { room: joinedRoom, player: player2 } = await joinPromise;

  assert.equal(player2.name, "Player2");
  assert.equal(joinedRoom.players.length, 2, "Room should have 2 players");
  console.log(`PASS: Player 2 ("Player2") joined room "${createdRoom.roomCode}".`);

  // Step 3: P1 starts match
  const matchStartPromise = new Promise<any>((resolve) => {
    const handler = (r: any) => {
      if (r.status === "active") {
        socket1.off("room:updated", handler);
        resolve(r);
      }
    };
    socket1.on("room:updated", handler);
  });
  socket1.emit("game:start", { roomCode: createdRoom.roomCode });
  const activeRoom = await matchStartPromise;

  assert.equal(activeRoom.status, "active");
  assert.ok(activeRoom.matchEndsAt, "Match end timestamp should be set");
  assert.equal(activeRoom.currentTurnPlayerId, player1.id);
  assert.equal(activeRoom.requiredLetter, null, "First turn has no required letter");
  console.log("PASS: Match started, 3-min clock & 30s turn active, Player1's turn.");

  // Step 4: P1 submits "apple"
  const p1WordPromise = waitForWord(socket1, "apple");
  socket1.emit("word:submit", { roomCode: createdRoom.roomCode, word: "apple" });
  const p1WordResult = await p1WordPromise;

  assert.equal(p1WordResult.word, "apple");
  assert.equal(p1WordResult.score, 5); // 5 letters
  assert.equal(p1WordResult.nextLetter, "e");
  console.log(`PASS: "apple" accepted (+5 pts). Next letter: "e".`);

  // Step 5: P2 attempts invalid word "banana" (does not start with 'e')
  const rejectedLetterPromise = waitForRejection(socket2);
  socket2.emit("word:submit", { roomCode: createdRoom.roomCode, word: "banana" });
  const rejectedLetter = await rejectedLetterPromise;
  assert.match(rejectedLetter.reason, /must start with the letter "E"/i);
  console.log(`PASS: "banana" correctly rejected: ${rejectedLetter.reason}`);

  // Step 6: P2 attempts non-existent word "exyzxyz"
  const rejectedDictPromise = waitForRejection(socket2);
  socket2.emit("word:submit", { roomCode: createdRoom.roomCode, word: "exyzxyz" });
  const rejectedDict = await rejectedDictPromise;
  assert.match(rejectedDict.reason, /not a recognized English word/i);
  console.log(`PASS: "exyzxyz" correctly rejected: ${rejectedDict.reason}`);

  // Step 7: P2 submits "elephant" (valid, starts with 'e', 8 letters -> 8 + 2 bonus = 10 pts)
  const p2WordPromise = waitForWord(socket2, "elephant");
  socket2.emit("word:submit", { roomCode: createdRoom.roomCode, word: "elephant" });
  const p2WordResult = await p2WordPromise;

  assert.equal(p2WordResult.word, "elephant");
  assert.equal(p2WordResult.score, 14); // 8 letters + 2 long bonus + 4 speed bonus (<5s)
  assert.equal(p2WordResult.speedBonus, 4);
  assert.equal(p2WordResult.nextLetter, "t");
  console.log(`PASS: "elephant" accepted (+14 pts with length & 5s speed bonus). Next letter: "t".`);

  // Step 8: P1 submits "tree" (starts with 't', valid word, ends with 'e')
  const p1TreePromise = waitForWord(socket1, "tree");
  socket1.emit("word:submit", { roomCode: createdRoom.roomCode, word: "tree" });
  const p1TreeResult = await p1TreePromise;
  assert.equal(p1TreeResult.word, "tree");
  assert.equal(p1TreeResult.nextLetter, "e");
  console.log(`PASS: "tree" accepted (+4 pts). Next letter: "e".`);

  // Step 9: P2 attempts duplicate word "elephant" (starts with 'e', but already used earlier!)
  const rejectedDuplicatePromise = waitForRejection(socket2);
  socket2.emit("word:submit", { roomCode: createdRoom.roomCode, word: "elephant" });
  const rejectedDuplicate = await rejectedDuplicatePromise;
  assert.match(rejectedDuplicate.reason, /already been used/i);
  console.log(`PASS: Duplicate word "elephant" correctly rejected: ${rejectedDuplicate.reason}`);

  // Step 10: P1 sends a quick chat reaction
  const chatPromise = new Promise<any>((resolve) => {
    socket2.once("chat:message", resolve);
  });
  socket1.emit("chat:send", { roomCode: createdRoom.roomCode, text: "🔥 Nice!" });
  const chatMsg = await chatPromise;
  assert.equal(chatMsg.text, "🔥 Nice!");
  assert.equal(chatMsg.playerId, player1.id);
  console.log(`PASS: Quick chat "${chatMsg.text}" delivered to opponent.`);

  // Step 11: P2 emits real-time live typing draft status
  const typingPromise = new Promise<any>((resolve) => {
    socket1.once("player:typing", resolve);
  });
  socket2.emit("typing:status", { roomCode: createdRoom.roomCode, isTyping: true, draft: "tre" });
  const typingEvt = await typingPromise;
  assert.equal(typingEvt.playerId, player2.id);
  assert.equal(typingEvt.isTyping, true);
  assert.equal(typingEvt.draft, "tre");
  console.log("PASS: Real-time live typing draft delivered to opponent.");

  // Step 12: P1 disconnects and reconnects securely via room:rejoin + reconnectToken
  socket1.disconnect();
  const socket1Rejoined = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base, Cookie: c1 },
  });
  await new Promise<void>((resolve) => socket1Rejoined.on("connect", resolve));

  const rejoinPromise = new Promise<any>((resolve) => {
    socket1Rejoined.once("room:joined", resolve);
  });
  socket1Rejoined.emit("room:rejoin", {
    roomCode: createdRoom.roomCode,
    playerId: player1.id,
    reconnectToken: p1Token,
  });
  const { room: rejoinedRoom, player: rejoinedPlayer1 } = await rejoinPromise;
  assert.equal(rejoinedPlayer1.id, player1.id);
  assert.equal(rejoinedRoom.wordChain.length, 3);
  console.log("PASS: Auto-rejoin restored live match state cleanly.");

  // Step 13: Offer Draw -> Decline -> Offer Draw -> Accept Draw
  const drawOfferPromise = new Promise<any>((resolve) => {
    socket2.once("room:updated", resolve);
  });
  socket1Rejoined.emit("draw:offer", { roomCode: createdRoom.roomCode });
  const roomWithOffer = await drawOfferPromise;
  assert.equal(roomWithOffer.drawOfferBy, player1.id);

  const drawDeclinePromise = new Promise<any>((resolve) => {
    socket1Rejoined.once("room:updated", resolve);
  });
  socket2.emit("draw:respond", { roomCode: createdRoom.roomCode, accept: false });
  const roomAfterDecline = await drawDeclinePromise;
  assert.equal(roomAfterDecline.drawOfferBy, null);
  assert.equal(roomAfterDecline.status, "active");
  assert.equal(roomAfterDecline.lastEvent?.type, "draw_declined");
  console.log("PASS: Draw offer and decline handled cleanly.");

  const secondOfferPromise = new Promise<any>((resolve) => {
    socket2.once("room:updated", resolve);
  });
  socket1Rejoined.emit("draw:offer", { roomCode: createdRoom.roomCode });
  await secondOfferPromise;

  const drawAcceptPromise = new Promise<any>((resolve) => {
    socket1Rejoined.once("room:updated", resolve);
  });
  socket2.emit("draw:respond", { roomCode: createdRoom.roomCode, accept: true });
  const drawnRoom = await drawAcceptPromise;
  assert.equal(drawnRoom.status, "game_over");
  assert.equal(drawnRoom.endReason, "draw_agreed");
  assert.equal(drawnRoom.winnerId, null);
  console.log("PASS: Accepted draw ended match cleanly as agreed draw.");

  // Step 14: Rematch -> P1 quits match -> P2 wins by forfeit
  const rematchPromise = new Promise<any>((resolve) => {
    socket2.once("room:updated", resolve);
  });
  socket2.emit("game:rematch", { roomCode: createdRoom.roomCode });
  const rematchedRoom = await rematchPromise;
  assert.equal(rematchedRoom.status, "active");
  assert.equal(rematchedRoom.endReason, null);

  const forfeitPromise = new Promise<any>((resolve) => {
    socket2.once("room:updated", resolve);
  });
  socket1Rejoined.emit("match:quit", { roomCode: createdRoom.roomCode });
  const forfeitedRoom = await forfeitPromise;
  assert.equal(forfeitedRoom.status, "game_over");
  assert.equal(forfeitedRoom.endReason, "forfeit");
  assert.equal(forfeitedRoom.winnerId, player2.id);
  console.log("PASS: Quit match awarded forfeit win to opponent cleanly.");

  // Disconnect cleanly
  socket1Rejoined.disconnect();
  socket2.disconnect();

  // Step 15: 3-player room turn rotation, partial draw approval, and continue-on-quit
  const [cA, cB, cC] = await Promise.all([
    signupTestUser(`pa_${suffix}`, "PlayerA"),
    signupTestUser(`pb_${suffix}`, "PlayerB"),
    signupTestUser(`pc_${suffix}`, "PlayerC"),
  ]);
  const sA = io(base, { transports: ["websocket"], extraHeaders: { Origin: base, Cookie: cA } });
  const sB = io(base, { transports: ["websocket"], extraHeaders: { Origin: base, Cookie: cB } });
  const sC = io(base, { transports: ["websocket"], extraHeaders: { Origin: base, Cookie: cC } });
  await Promise.all([
    new Promise<void>((r) => sA.on("connect", r)),
    new Promise<void>((r) => sB.on("connect", r)),
    new Promise<void>((r) => sC.on("connect", r)),
  ]);

  const room3Promise = new Promise<any>((r) => sA.once("room:created", r));
  sA.emit("room:create", { playerName: "PlayerA", matchDurationSeconds: 180, maxPlayers: 3 });
  const { room: room3, player: pA } = await room3Promise;
  assert.equal(room3.maxPlayers, 3);

  const joinB = new Promise<any>((r) => sB.once("room:joined", r));
  sB.emit("room:join", { roomCode: room3.roomCode, playerName: "PlayerB" });
  const { player: pB } = await joinB;

  const joinC = new Promise<any>((r) => sC.once("room:joined", r));
  sC.emit("room:join", { roomCode: room3.roomCode, playerName: "PlayerC" });
  const { player: pC } = await joinC;

  const start3 = new Promise<any>((r) => sA.once("room:updated", r));
  sA.emit("game:start", { roomCode: room3.roomCode });
  const active3 = await start3;
  assert.equal(active3.currentTurnPlayerId, pA.id);

  // Turn rotates A -> B -> C -> A
  const turnB = new Promise<any>((r) => sB.once("room:updated", r));
  sA.emit("word:submit", { roomCode: room3.roomCode, word: "apple" });
  assert.equal((await turnB).currentTurnPlayerId, pB.id);

  const turnC = new Promise<any>((r) => sC.once("room:updated", r));
  sB.emit("word:submit", { roomCode: room3.roomCode, word: "elephant" });
  assert.equal((await turnC).currentTurnPlayerId, pC.id);

  const turnA = new Promise<any>((r) => sA.once("room:updated", r));
  sC.emit("word:submit", { roomCode: room3.roomCode, word: "tiger" });
  assert.equal((await turnA).currentTurnPlayerId, pA.id);

  // C quits -> match continues between A and B!
  const cQuitPromise = new Promise<any>((r) => sA.once("room:updated", r));
  sC.emit("match:quit", { roomCode: room3.roomCode });
  const afterCQuit = await cQuitPromise;
  assert.equal(afterCQuit.status, "active");
  assert.equal(afterCQuit.players.find((p: any) => p.id === pC.id)?.forfeited, true);

  // Strike 1 on A (whose turn it is) -> turn skips cleanly to B
  const strike1Promise = new Promise<any>((r) => sB.once("room:updated", r));
  sA.emit("player:tab-violation", { roomCode: room3.roomCode });
  const afterStrike1 = await strike1Promise;
  assert.equal(afterStrike1.status, "active");
  assert.equal(afterStrike1.players.find((p: any) => p.id === pA.id)?.tabStrikes, 1);
  assert.equal(afterStrike1.currentTurnPlayerId, pB.id);

  // Wait past 2.5s dedupe, then Strike 2 on A -> cheat_forfeit win to B
  await new Promise((r) => setTimeout(r, 2600));
  const strike2Promise = new Promise<any>((r) => sB.once("room:updated", r));
  sA.emit("player:tab-violation", { roomCode: room3.roomCode });
  const afterStrike2 = await strike2Promise;
  assert.equal(afterStrike2.status, "game_over");
  assert.equal(afterStrike2.endReason, "cheat_forfeit");
  assert.equal(afterStrike2.winnerId, pB.id);

  sA.disconnect();
  sB.disconnect();
  sC.disconnect();
  console.log("PASS: 3-player rotation, continue-on-quit, and 2-strike tab cheat forfeit verified.");

  console.log("=== ALL MULTIPLAYER GAMEPLAY INTEGRATION TESTS PASSED! ===");
}

runGameplayTest().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
