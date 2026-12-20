import crypto from "node:crypto";
import { type Request, Router } from "express";
import { config } from "../config.js";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  createSocketToken,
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
import { prisma, redis } from "../lib/services.js";

export const authRouter = Router();

const GOOGLE_STATE_COOKIE = "wa_google_state";
const GOOGLE_OAUTH_TTL_SECONDS = 600;

function isGoogleOAuthConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

function resolvePublicOrigin(req: Request): string {
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host")?.trim() || "";
  if (host) {
    if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) {
      const proto =
        req.secure || req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https"
          ? "https"
          : "http";
      return `${proto}://${host}`;
    }
    return `https://${host}`;
  }
  return config.origin;
}

function sanitizeRoomParam(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function buildAppRedirectUrl(
  publicOrigin: string,
  opts: { room?: string; spectate?: string; authError?: string }
): string {
  const url = new URL(`${publicOrigin}/`);
  if (opts.room) url.searchParams.set("room", opts.room);
  if (opts.spectate) url.searchParams.set("spectate", opts.spectate);
  if (opts.authError) url.searchParams.set("auth_error", opts.authError);
  return url.toString();
}

function deriveDisplayName(name?: string, email?: string, fallbackUsername?: string): string {
  const raw = (name || "").replace(/\s+/g, " ").trim();
  if (raw.length >= 2) {
    return raw.slice(0, 18).trim();
  }
  const emailPrefix = (email || "").split("@")[0]?.replace(/[^a-zA-Z0-9 ]/g, " ").trim() || "";
  if (emailPrefix.length >= 2) {
    return emailPrefix.slice(0, 18).trim();
  }
  return (fallbackUsername || "Player").slice(0, 18);
}

async function generateUniqueUsername(name?: string, email?: string): Promise<string> {
  const emailLocal = (email || "").split("@")[0] || "";
  const source = (name || emailLocal || "player")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  let base = source.slice(0, 12);
  if (base.length < 3) {
    base = `${base || "word"}_player`.slice(0, 12);
  }

  const exactTaken = await prisma.user.findUnique({
    where: { username: base },
    select: { id: true },
  });
  if (!exactTaken) return base;

  for (let attempt = 0; attempt < 15; attempt++) {
    const suffix = String(crypto.randomInt(10, 9999));
    const candidate = `${base.slice(0, 16 - suffix.length - 1)}_${suffix}`;
    const taken = await prisma.user.findUnique({
      where: { username: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }

  return `player_${crypto.randomBytes(4).toString("hex").slice(0, 7)}`;
}

authRouter.get("/me", async (req, res) => {
  const user = await resolveUserFromCookieHeader(req.headers.cookie);
  const socketToken = user ? await createSocketToken(user.id) : null;
  res.set("Cache-Control", "no-store").json({
    user,
    socketToken,
    googleEnabled: isGoogleOAuthConfigured(),
  });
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
    const socketToken = await createSocketToken(created.id);
    res.status(201).json({ user: sanitizeUser(created), socketToken });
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
    if (!user) {
      res.status(401).json({ error: "Invalid username or password." });
      return;
    }
    if (!user.passwordHash) {
      res.status(401).json({
        error: "This account uses Google Sign-In. Please tap Continue with Google.",
      });
      return;
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: "Invalid username or password." });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastSeenAt: new Date() },
    });

    const token = await createSession(user.id);
    setSessionCookie(req, res, token);
    const socketToken = await createSocketToken(user.id);
    res.json({ user: sanitizeUser(user), socketToken });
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

authRouter.get("/google", async (req, res) => {
  const publicOrigin = resolvePublicOrigin(req);
  const room = sanitizeRoomParam(req.query.room);
  const spectate = sanitizeRoomParam(req.query.spectate);

  if (!isGoogleOAuthConfigured()) {
    res.redirect(buildAppRedirectUrl(publicOrigin, { room, spectate, authError: "google_unavailable" }));
    return;
  }

  try {
    const state = crypto.randomBytes(24).toString("base64url");
    const redirectUri = `${publicOrigin}/api/auth/google/callback`;

    await redis.set(
      `oauth:google:${state}`,
      JSON.stringify({ publicOrigin, redirectUri, room, spectate }),
      { EX: GOOGLE_OAUTH_TTL_SECONDS }
    );

    const isHttps = publicOrigin.startsWith("https://");
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: GOOGLE_OAUTH_TTL_SECONDS * 1000,
    });

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", config.googleClientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("prompt", "select_account");

    res.redirect(authUrl.toString());
  } catch (err) {
    console.error("Failed to start Google OAuth:", err);
    res.redirect(buildAppRedirectUrl(publicOrigin, { room, spectate, authError: "google_failed" }));
  }
});

authRouter.get("/google/callback", async (req, res) => {
  const fallbackOrigin = resolvePublicOrigin(req);
  const cookies = parseCookies(req.headers.cookie);
  const cookieState = cookies[GOOGLE_STATE_COOKIE];

  res.clearCookie(GOOGLE_STATE_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure: fallbackOrigin.startsWith("https://"),
    path: "/",
  });

  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const oauthError = typeof req.query.error === "string" ? req.query.error : "";

  let saved: {
    publicOrigin: string;
    redirectUri: string;
    room?: string;
    spectate?: string;
  } | null = null;

  if (state) {
    const rawSaved = await redis.get(`oauth:google:${state}`).catch(() => null);
    if (rawSaved) {
      await redis.del(`oauth:google:${state}`).catch(() => {});
      try {
        saved = JSON.parse(rawSaved);
      } catch {
        saved = null;
      }
    }
  }

  const targetOrigin = saved?.publicOrigin || fallbackOrigin;

  if (oauthError) {
    res.redirect(
      buildAppRedirectUrl(targetOrigin, {
        room: saved?.room,
        spectate: saved?.spectate,
        authError: oauthError === "access_denied" ? "cancelled" : "google_failed",
      })
    );
    return;
  }

  if (!code || !state || !cookieState || cookieState !== state || !saved) {
    res.redirect(
      buildAppRedirectUrl(targetOrigin, {
        room: saved?.room,
        spectate: saved?.spectate,
        authError: "invalid_state",
      })
    );
    return;
  }

  if (!isGoogleOAuthConfigured()) {
    res.redirect(
      buildAppRedirectUrl(targetOrigin, {
        room: saved.room,
        spectate: saved.spectate,
        authError: "google_unavailable",
      })
    );
    return;
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: saved.redirectUri,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!tokenRes.ok) {
      console.error("Google token exchange failed:", tokenRes.status, await tokenRes.text());
      res.redirect(
        buildAppRedirectUrl(targetOrigin, {
          room: saved.room,
          spectate: saved.spectate,
          authError: "google_failed",
        })
      );
      return;
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      res.redirect(
        buildAppRedirectUrl(targetOrigin, {
          room: saved.room,
          spectate: saved.spectate,
          authError: "google_failed",
        })
      );
      return;
    }

    const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(8000),
    });

    if (!userInfoRes.ok) {
      console.error("Google userinfo failed:", userInfoRes.status);
      res.redirect(
        buildAppRedirectUrl(targetOrigin, {
          room: saved.room,
          spectate: saved.spectate,
          authError: "google_failed",
        })
      );
      return;
    }

    const profile = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    const googleId = typeof profile.sub === "string" ? profile.sub.trim() : "";
    if (!googleId) {
      res.redirect(
        buildAppRedirectUrl(targetOrigin, {
          room: saved.room,
          spectate: saved.spectate,
          authError: "google_failed",
        })
      );
      return;
    }

    const verifiedEmail =
      typeof profile.email === "string" && profile.email_verified !== false
        ? profile.email.trim().toLowerCase()
        : null;

    let user = await prisma.user.findUnique({ where: { googleId } });

    if (!user && verifiedEmail) {
      const existingByEmail = await prisma.user.findUnique({ where: { email: verifiedEmail } });
      if (existingByEmail) {
        user = await prisma.user.update({
          where: { id: existingByEmail.id },
          data: { googleId, lastSeenAt: new Date() },
        });
      }
    }

    if (!user) {
      const username = await generateUniqueUsername(profile.name, verifiedEmail || undefined);
      const displayName = deriveDisplayName(profile.name, verifiedEmail || undefined, username);
      user = await prisma.user.create({
        data: {
          username,
          displayName,
          googleId,
          email: verifiedEmail,
          avatarColor: pickAvatarColor(username),
          lastSeenAt: new Date(),
        },
      });
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          lastSeenAt: new Date(),
          ...(verifiedEmail && !user.email ? { email: verifiedEmail } : {}),
        },
      });
    }

    const sessionToken = await createSession(user.id);
    setSessionCookie(req, res, sessionToken, targetOrigin.startsWith("https://"));

    res.redirect(
      buildAppRedirectUrl(targetOrigin, {
        room: saved.room,
        spectate: saved.spectate,
      })
    );
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    res.redirect(
      buildAppRedirectUrl(targetOrigin, {
        room: saved.room,
        spectate: saved.spectate,
        authError: "google_failed",
      })
    );
  }
});
