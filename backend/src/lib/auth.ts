import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";
import { prisma, redis } from "./services.js";
import type { PublicUserProfile } from "./types.js";

export function isAdminUsername(username: string): boolean {
  return config.adminUsernames.has(username.trim().toLowerCase());
}

export const SESSION_COOKIE_NAME = "wa_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const AVATAR_COLORS = ["emerald", "sky", "violet", "amber", "rose"] as const;
export const ALLOWED_AVATAR_EMOJIS = [
  "🦊", "🐼", "🦁", "🐯", "🐸", "🐙", "🦉", "🦄",
  "🐉", "🤖", "⚡", "🔥", "👑", "🎯", "🧠", "💎",
] as const;

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}

export function normalizeUsername(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase().replace(/^@+/, "") : "";
}

export function validateUsername(username: string): string | null {
  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return "Username must be 3–16 characters using only letters, numbers, or underscores.";
  }
  return null;
}

export function validateDisplayName(name: string): string | null {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 18) {
    return "Display name must be 2–18 characters.";
  }
  return null;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 6 || password.length > 72) {
    return "Password must be at least 6 characters.";
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, hexKey] = storedHash.split(":");
  if (!salt || !hexKey) return false;
  const expected = Buffer.from(hexKey, "hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function buildAvatarUrl(username: string, avatarImage?: string | null): string | null {
  if (!avatarImage) return null;
  const ver = crypto.createHash("sha1").update(avatarImage).digest("hex").slice(0, 8);
  return `/api/users/${encodeURIComponent(username)}/avatar?v=${ver}`;
}

export function sanitizeUser(user: {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  wins: number;
  losses: number;
  draws: number;
  matchesPlayed: number;
  totalScore: number;
  bestMatchScore: number;
  longestWord: string | null;
  currentStreak: number;
  bestStreak: number;
  dailyStreak?: number;
  lastDailyDate?: string | null;
  lastSeenAt?: Date;
  createdAt?: Date;
}): PublicUserProfile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    avatarEmoji: user.avatarEmoji ?? null,
    avatarImage: user.avatarImage ?? null,
    wins: user.wins,
    losses: user.losses,
    draws: user.draws,
    matchesPlayed: user.matchesPlayed,
    totalScore: user.totalScore,
    bestMatchScore: user.bestMatchScore,
    longestWord: user.longestWord,
    currentStreak: user.currentStreak,
    bestStreak: user.bestStreak,
    dailyStreak: user.dailyStreak ?? 0,
    lastDailyDate: user.lastDailyDate ?? null,
    ...(isAdminUsername(user.username) ? { isAdmin: true } : {}),
    ...(user.lastSeenAt ? { lastSeenAt: user.lastSeenAt.toISOString() } : {}),
    ...(user.createdAt ? { createdAt: user.createdAt.toISOString() } : {}),
  };
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export async function createSession(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await prisma.session.create({
    data: { tokenHash, userId, expiresAt },
  });
  await redis.set(`session:${tokenHash}`, userId, { EX: SESSION_TTL_SECONDS }).catch(() => {});

  return rawToken;
}

export async function createSocketToken(userId: string): Promise<string | null> {
  try {
    const rawToken = crypto.randomBytes(24).toString("base64url");
    const tokenHash = hashToken(rawToken);
    await redis.set(`sock_tok:${tokenHash}`, userId, { EX: 60 * 60 * 24 }).catch(() => {});
    return rawToken;
  } catch {
    return null;
  }
}

export async function resolveUserFromSocketToken(
  rawToken: string | undefined
): Promise<PublicUserProfile | null> {
  if (!rawToken || typeof rawToken !== "string") return null;
  try {
    const userId = await redis.get(`sock_tok:${hashToken(rawToken)}`).catch(() => null);
    if (!userId) return null;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    return user ? sanitizeUser(user) : null;
  } catch {
    return null;
  }
}

export async function revokeSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await Promise.allSettled([
    prisma.session.delete({ where: { tokenHash } }).catch(() => {}),
    redis.del(`session:${tokenHash}`).catch(() => {}),
  ]);
}

export async function resolveUserFromCookieHeader(
  cookieHeader: string | undefined
): Promise<PublicUserProfile | null> {
  const cookies = parseCookies(cookieHeader);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);

  try {
    let userId = await redis.get(`session:${tokenHash}`).catch(() => null);
    if (!userId) {
      const session = await prisma.session.findUnique({
        where: { tokenHash },
      });
      if (!session || session.expiresAt.getTime() <= Date.now()) {
        if (session) {
          await prisma.session.delete({ where: { tokenHash } }).catch(() => {});
        }
        return null;
      }
      userId = session.userId;
      const ttl = Math.max(60, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
      await redis.set(`session:${tokenHash}`, userId, { EX: ttl }).catch(() => {});
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    return user ? sanitizeUser(user) : null;
  } catch (err) {
    console.warn("Session lookup failed:", err);
    return null;
  }
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  forceSecure?: boolean
): void {
  const isHttps =
    Boolean(forceSecure) ||
    req.secure ||
    req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";

  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
  });
}

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUserProfile;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveUserFromCookieHeader(req.headers.cookie);
  if (!user) {
    res.status(401).json({ error: "Please log in to continue." });
    return;
  }
  req.authUser = user;
  next();
}

export async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveUserFromCookieHeader(req.headers.cookie);
  if (!user) {
    res.status(401).json({ error: "Please log in to continue." });
    return;
  }
  if (!isAdminUsername(user.username)) {
    res.status(403).json({ error: "Admin access required." });
    return;
  }
  req.authUser = user;
  next();
}
