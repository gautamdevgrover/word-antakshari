import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const rawWords: string[] = require("an-array-of-english-words");

export const MIN_WORD_LENGTH = 3;

const BASE_WORDS = rawWords
  .map((w) => w.toLowerCase().trim())
  .filter((w) => w.length >= MIN_WORD_LENGTH && /^[a-z]+$/.test(w));

// Core packaged dictionary set (never deleted at runtime)
const baseEnglishWordSet: Set<string> = new Set(BASE_WORDS);

// Fast in-memory lookup set of all lowercase English + admin-approved custom words
export const englishWordSet: Set<string> = new Set(BASE_WORDS);

let wordsByLetterCache: Map<string, string[]> | null = null;

/**
 * Adds admin-approved custom words to the in-memory dictionary and refreshes letter index cache.
 */
export function addCustomWordsToDictionary(words: string[]): number {
  let added = 0;
  for (const raw of words) {
    const clean = raw.trim().toLowerCase();
    if (clean.length >= MIN_WORD_LENGTH && /^[a-z]+$/.test(clean) && !englishWordSet.has(clean)) {
      englishWordSet.add(clean);
      added++;
    }
  }
  if (added > 0) {
    wordsByLetterCache = null;
  }
  return added;
}

/**
 * Removes an admin-added custom word from the live dictionary (preserving core words).
 */
export function removeCustomWordFromDictionary(word: string): void {
  const clean = word.trim().toLowerCase();
  if (!baseEnglishWordSet.has(clean) && englishWordSet.delete(clean)) {
    wordsByLetterCache = null;
  }
}

/**
 * Lazily indexes dictionary words by starting letter for fast Bot word selection.
 */
export function getWordsStartingWith(letter: string): string[] {
  if (!wordsByLetterCache) {
    wordsByLetterCache = new Map<string, string[]>();
    for (const word of englishWordSet) {
      const ch = word[0];
      if (!ch) continue;
      let bucket = wordsByLetterCache.get(ch);
      if (!bucket) {
        bucket = [];
        wordsByLetterCache.set(ch, bucket);
      }
      bucket.push(word);
    }
  }
  return wordsByLetterCache.get(letter.toLowerCase()) || [];
}

export interface WordValidationResult {
  valid: boolean;
  error?: string;
  word?: string;
  score?: number;
  nextLetter?: string;
}

/**
 * Calculates score for a valid word.
 * Base score is 1 point per letter. Bonus +2 points for words with 6 or more letters.
 */
export function calculateWordScore(word: string): number {
  const len = word.length;
  const bonus = len >= 6 ? 2 : 0;
  return len + bonus;
}

/**
 * Validates a submitted word against:
 * 1. Character format (English alphabet only)
 * 2. Minimum length
 * 3. Starting letter match (if requiredLetter is specified)
 * 4. Duplicate usage in current round
 * 5. English dictionary presence
 */
export function validateWord(
  rawInput: string,
  requiredLetter: string | null,
  usedWords: Set<string> | string[]
): WordValidationResult {
  if (!rawInput || typeof rawInput !== "string") {
    return { valid: false, error: "Please enter a word." };
  }

  const word = rawInput.trim().toLowerCase();

  if (!/^[a-z]+$/.test(word)) {
    return { valid: false, error: "Words can only contain English letters." };
  }

  if (word.length < MIN_WORD_LENGTH) {
    return { valid: false, error: `Words must be at least ${MIN_WORD_LENGTH} letters long.` };
  }

  if (requiredLetter) {
    const expected = requiredLetter.toLowerCase();
    if (word[0] !== expected) {
      return {
        valid: false,
        error: `Word must start with the letter "${expected.toUpperCase()}".`,
      };
    }
  }

  const usedSet = usedWords instanceof Set ? usedWords : new Set(usedWords.map((w) => w.toLowerCase()));
  if (usedSet.has(word)) {
    return { valid: false, error: `"${word.toUpperCase()}" has already been used in this round!` };
  }

  if (!englishWordSet.has(word)) {
    return { valid: false, error: `"${word.toUpperCase()}" is not a recognized English word.` };
  }

  const score = calculateWordScore(word);
  const nextLetter = word[word.length - 1];

  return {
    valid: true,
    word,
    score,
    nextLetter,
  };
}
