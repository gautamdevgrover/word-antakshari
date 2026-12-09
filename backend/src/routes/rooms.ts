import { Router } from "express";
import { requireAuth } from "../lib/auth.js";
import { getLiveMatchSummaries } from "../lib/gameState.js";

export const roomsRouter = Router();

roomsRouter.use(requireAuth);

roomsRouter.get("/live", async (_req, res) => {
  try {
    const matches = await getLiveMatchSummaries();
    res.set("Cache-Control", "no-store").json({ matches });
  } catch (err) {
    console.error("Failed to list live matches:", err);
    res.status(500).json({ error: "Could not load live matches." });
  }
});
