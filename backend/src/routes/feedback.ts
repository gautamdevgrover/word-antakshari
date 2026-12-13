import { Router } from "express";
import { resolveUserFromCookieHeader } from "../lib/auth.js";
import { prisma, redis } from "../lib/services.js";

export const feedbackRouter = Router();

const ALLOWED_CATEGORIES = new Set(["bug", "idea", "missing_word", "general"]);

feedbackRouter.post("/", async (req, res) => {
  try {
    const ip = req.ip || "unknown";
    try {
      if (redis.isOpen) {
        const rlKey = `feedback_rl:${ip}`;
        const count = await redis.incr(rlKey);
        if (count === 1) {
          await redis.expire(rlKey, 300);
        }
        if (count > 12) {
          res.status(429).json({ error: "Too many submissions. Please wait a few minutes." });
          return;
        }
      }
    } catch {
      // Non-fatal if Redis rate limiter is unavailable
    }

    const authUser = await resolveUserFromCookieHeader(req.headers.cookie).catch(() => null);
    const body = req.body ?? {};

    const rawCategory = typeof body.category === "string" ? body.category.trim().toLowerCase() : "general";
    const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "general";

    const rawFlagged =
      typeof body.flaggedWord === "string"
        ? body.flaggedWord.trim().toLowerCase().replace(/[^a-z]/g, "").slice(0, 40)
        : "";
    const flaggedWord = rawFlagged.length >= 2 ? rawFlagged : null;

    let message = typeof body.message === "string" ? body.message.trim().slice(0, 1000) : "";
    if (!message && category === "missing_word" && flaggedWord) {
      message = `Missing dictionary word reported: ${flaggedWord.toUpperCase()}`;
    }

    if (message.length < 3) {
      res.status(400).json({ error: "Please write at least 3 characters of feedback." });
      return;
    }

    let rating: number | null = null;
    if (body.rating !== undefined && body.rating !== null) {
      const parsed = Number(body.rating);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
        rating = parsed;
      }
    }

    const context =
      typeof body.context === "string" && body.context.trim()
        ? body.context.trim().slice(0, 120)
        : null;

    const created = await prisma.feedback.create({
      data: {
        userId: authUser?.id ?? null,
        category,
        message,
        flaggedWord,
        rating,
        context,
      },
      select: { id: true, createdAt: true },
    });

    res.status(201).json({ ok: true, id: created.id });
  } catch (err) {
    console.error("Failed to store feedback:", err);
    res.status(500).json({ error: "Could not save feedback. Please try again." });
  }
});
