import assert from "node:assert/strict";
import { io } from "socket.io-client";

const base = process.env.BASE_URL ?? "http://localhost:8080";

function extractCookie(setCookieHeaders: string[]): string {
  for (const header of setCookieHeaders) {
    const first = header.split(";")[0];
    if (first && first.startsWith("wa_session=")) {
      return first;
    }
  }
  return "";
}

async function runAccountsIntegrationTest() {
  const suffix = Math.floor(10000 + Math.random() * 89999);
  const u1Name = `alice_${suffix}`;
  const u2Name = `bob_${suffix}`;

  // 1. Signup Alice
  const s1Res = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: u1Name, displayName: "Alice", password: "secret123" }),
  });
  assert.equal(s1Res.status, 201);
  const aliceCookie = extractCookie(s1Res.headers.getSetCookie());
  assert.ok(aliceCookie.startsWith("wa_session="));

  // 2. Duplicate username rejected
  const dupRes = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: u1Name, displayName: "Alice 2", password: "secret123" }),
  });
  assert.equal(dupRes.status, 409);

  // 3. Signup Bob
  const s2Res = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: u2Name, displayName: "Bob", password: "secret123" }),
  });
  assert.equal(s2Res.status, 201);
  const bobCookie = extractCookie(s2Res.headers.getSetCookie());
  const bobJson = (await s2Res.json()) as { user: { id: string } };

  // 4. Search & Friend Request -> Accept
  const searchRes = await fetch(`${base}/api/friends/search?q=${encodeURIComponent(u2Name)}`, {
    headers: { Cookie: aliceCookie },
  });
  assert.equal(searchRes.status, 200);
  const searchData = (await searchRes.json()) as { users: Array<{ id: string }> };
  assert.equal(searchData.users[0]?.id, bobJson.user.id);

  const reqRes = await fetch(`${base}/api/friends/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: aliceCookie },
    body: JSON.stringify({ targetUserId: bobJson.user.id }),
  });
  assert.equal(reqRes.status, 201);
  const { friendshipId } = (await reqRes.json()) as { friendshipId: string };

  const respRes = await fetch(`${base}/api/friends/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: bobCookie },
    body: JSON.stringify({ friendshipId, accept: true }),
  });
  assert.equal(respRes.status, 200);

  // 5. Connect authenticated sockets & send live room invite
  const sockAlice = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base, Cookie: aliceCookie },
  });
  const sockBob = io(base, {
    transports: ["websocket"],
    extraHeaders: { Origin: base, Cookie: bobCookie },
  });
  await Promise.all([
    new Promise<void>((r) => sockAlice.on("connect", r)),
    new Promise<void>((r) => sockBob.on("connect", r)),
  ]);

  const createdP = new Promise<any>((r) => sockAlice.once("room:created", r));
  sockAlice.emit("room:create", { playerName: "Alice", matchDurationSeconds: 180, maxPlayers: 2 });
  const { room } = await createdP;

  const inviteP = new Promise<any>((r) => sockBob.once("invite:received", r));
  sockAlice.emit("invite:send", { targetUserId: bobJson.user.id, roomCode: room.roomCode });
  const invite = await inviteP;
  assert.equal(invite.roomCode, room.roomCode);

  const joinedP = new Promise<any>((r) => sockBob.once("room:joined", r));
  sockBob.emit("room:join", { roomCode: room.roomCode, playerName: "Bob" });
  await joinedP;

  const startP = new Promise<any>((r) => sockAlice.once("room:updated", r));
  sockAlice.emit("game:start", { roomCode: room.roomCode });
  await startP;

  const wordP = new Promise<any>((r) => sockBob.once("room:updated", r));
  sockAlice.emit("word:submit", { roomCode: room.roomCode, word: "apple" });
  await wordP;

  const endP = new Promise<any>((r) => sockAlice.once("room:updated", r));
  sockBob.emit("match:quit", { roomCode: room.roomCode });
  const finalRoom = await endP;
  assert.equal(finalRoom.status, "game_over");

  // 6. Verify Alice's win & history recorded in Postgres
  const meRes = await fetch(`${base}/api/auth/me`, { headers: { Cookie: aliceCookie } });
  const meData = (await meRes.json()) as { user: { wins: number; matchesPlayed: number } };
  assert.equal(meData.user.wins, 1);
  assert.equal(meData.user.matchesPlayed, 1);

  const histRes = await fetch(`${base}/api/users/history`, { headers: { Cookie: aliceCookie } });
  const histData = (await histRes.json()) as { history: Array<{ roomCode: string }> };
  assert.ok(histData.history.some((m) => m.roomCode === room.roomCode));

  sockAlice.disconnect();
  sockBob.disconnect();
  console.log("=== ALL ACCOUNTS, FRIENDS, INVITES & HISTORY INTEGRATION TESTS PASSED! ===");
}

runAccountsIntegrationTest().catch((err) => {
  console.error("ACCOUNTS TEST FAILED:", err);
  process.exit(1);
});
