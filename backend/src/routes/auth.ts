import { Router } from "express";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  hashPassword,
  normalizeUsername,
  parseCookies,
  pickAvatarColor,
  resolveUserFromCookieHeader,
  revokeSession,
  sanitizeUser,
  setSessionCookie,
  validateDisplayName,
  validatePassword,
  validateUsername,
  verifyPassword,
} from "../lib/auth.js";
import { prisma } from "../lib/services.js";

export const authRouter = Router();

authRouter.get("/me", async (req, res) => {
  const user = await resolveUserFromCookieHeader(req.headers.cookie);
  res.set("Cache-Control", "no-store").json({ user });
});

authRouter.post("/signup", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    const password = req.body?.password;

    const uErr = validateUsername(username);
    if (uErr) {
      res.status(400).json({ error: uErr });
      return;
    }
    const dErr = validateDisplayName(displayName);
    if (dErr) {
      res.status(400).json({ error: dErr });
      return;
    }
    const pErr = validatePassword(password);
    if (pErr) {
      res.status(400).json({ error: pErr });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      res.status(409).json({ error: `@${username} is already taken. Try another username.` });
      return;
    }

    const passwordHash = await hashPassword(password);
    const created = await prisma.user.create({
      data: {
        username,
        displayName,
        passwordHash,
        avatarColor: pickAvatarColor(username),
      },
    });

    const token = await createSession(created.id);
    setSessionCookie(req, res, token);
    res.status(201).json({ user: sanitizeUser(created) });
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ error: "Could not create account. Please try again." });
  }
});

authRouter.post("/login", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!username || !password) {
      res.status(400).json({ error: "Username and password are required." });
      return;
    }

    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: "Invalid username or password." });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastSeenAt: new Date() },
    });

    const token = await createSession(user.id);
    setSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed. Please try again." });
  }
});

authRouter.post("/logout", async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  await revokeSession(cookies[SESSION_COOKIE_NAME]);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
