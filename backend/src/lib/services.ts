import { PrismaPg } from "@prisma/adapter-pg";
import { createClient } from "redis";
import { PrismaClient } from "../generated/prisma/client.js";
import { config } from "../config.js";
import { addCustomWordsToDictionary } from "./dictionary.js";
export const prisma = new PrismaClient({ adapter: new PrismaPg({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 2000,
  query_timeout: 2000,
}) });
export const redis = createClient({ url: config.redisUrl, disableOfflineQueue: true,
  socket: { connectTimeout: 2000 } });
redis.on("error", (error: Error) => console.error("Redis connection error:", error.message));
export async function ensureDatabaseSchema() {
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FriendshipStatus') THEN
        CREATE TYPE "FriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED');
      END IF;
    END$$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "User" (
      "id" TEXT NOT NULL,
      "username" TEXT NOT NULL,
      "displayName" TEXT NOT NULL,
      "passwordHash" TEXT,
      "googleId" TEXT,
      "email" TEXT,
      "avatarColor" TEXT NOT NULL DEFAULT 'emerald',
      "wins" INTEGER NOT NULL DEFAULT 0,
      "losses" INTEGER NOT NULL DEFAULT 0,
      "draws" INTEGER NOT NULL DEFAULT 0,
      "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
      "totalScore" INTEGER NOT NULL DEFAULT 0,
      "bestMatchScore" INTEGER NOT NULL DEFAULT 0,
      "longestWord" TEXT,
      "currentStreak" INTEGER NOT NULL DEFAULT 0,
      "bestStreak" INTEGER NOT NULL DEFAULT 0,
      "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "User_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarEmoji" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarImage" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "email" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "User_googleId_key" ON "User"("googleId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Session" (
      "tokenHash" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "expiresAt" TIMESTAMP(3) NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Session_pkey" PRIMARY KEY ("tokenHash"),
      CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Friendship" (
      "id" TEXT NOT NULL,
      "requesterId" TEXT NOT NULL,
      "addresseeId" TEXT NOT NULL,
      "status" "FriendshipStatus" NOT NULL DEFAULT 'PENDING',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "Friendship_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "Friendship_addresseeId_fkey" FOREIGN KEY ("addresseeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "Friendship_requesterId_addresseeId_key" ON "Friendship"("requesterId", "addresseeId");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "Friendship_addresseeId_status_idx" ON "Friendship"("addresseeId", "status");
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "durationSeconds" INTEGER NOT NULL DEFAULT 300;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "endReason" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "wordsJson" JSONB;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MatchParticipant" (
      "id" TEXT NOT NULL,
      "matchId" TEXT NOT NULL,
      "userId" TEXT,
      "playerName" TEXT NOT NULL,
      "seatOrder" INTEGER NOT NULL,
      "score" INTEGER NOT NULL,
      "wordsCount" INTEGER NOT NULL DEFAULT 0,
      "isWinner" BOOLEAN NOT NULL DEFAULT false,
      "forfeited" BOOLEAN NOT NULL DEFAULT false,
      "tabStrikes" INTEGER NOT NULL DEFAULT 0,
      CONSTRAINT "MatchParticipant_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "MatchParticipant_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "MatchParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MatchParticipant_userId_matchId_idx" ON "MatchParticipant"("userId", "matchId");
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dailyStreak" INTEGER NOT NULL DEFAULT 0;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastDailyDate" TEXT;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "DailyChallengeEntry" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "dateKey" TEXT NOT NULL,
      "seedWord" TEXT NOT NULL,
      "score" INTEGER NOT NULL,
      "wordsCount" INTEGER NOT NULL DEFAULT 0,
      "longestWord" TEXT,
      "wordsJson" JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "DailyChallengeEntry_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "DailyChallengeEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "DailyChallengeEntry_userId_dateKey_key" ON "DailyChallengeEntry"("userId", "dateKey");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "DailyChallengeEntry_dateKey_score_idx" ON "DailyChallengeEntry"("dateKey", "score");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Feedback" (
      "id" TEXT NOT NULL,
      "userId" TEXT,
      "category" TEXT NOT NULL DEFAULT 'general',
      "message" TEXT NOT NULL,
      "flaggedWord" TEXT,
      "rating" INTEGER,
      "context" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "Feedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "Feedback_createdAt_idx" ON "Feedback"("createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Feedback" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'pending';
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Feedback" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "Feedback_status_category_idx" ON "Feedback"("status", "category");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CustomWord" (
      "word" TEXT NOT NULL,
      "addedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CustomWord_pkey" PRIMARY KEY ("word")
    );
  `);
}

export async function loadCustomWordsIntoDictionary() {
  const rows = await prisma.customWord.findMany({ select: { word: true } });
  const loaded = addCustomWordsToDictionary(rows.map((r) => r.word));
  if (loaded > 0) {
    console.log(`Loaded ${loaded} custom dictionary word(s) from database.`);
  }
}

export async function connectServices() {
  await prisma.$connect();
  await ensureDatabaseSchema();
  await loadCustomWordsIntoDictionary();
  await redis.connect();
}
export async function disconnectServices() {
  await Promise.allSettled([prisma.$disconnect(), redis.isOpen ? redis.close() : Promise.resolve()]);
}
