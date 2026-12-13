"use client";

import { useState } from "react";
import { FOCUS_RING, TactileButton, cx } from "./WordBrand";

export type FeedbackCategory = "idea" | "bug" | "missing_word" | "general";

interface FeedbackModalProps {
  initialCategory?: FeedbackCategory;
  initialFlaggedWord?: string;
  contextLabel?: string;
  onClose: () => void;
}

const CATEGORIES: { id: FeedbackCategory; label: string }[] = [
  { id: "idea", label: "💡 Idea" },
  { id: "bug", label: "🐛 Bug" },
  { id: "missing_word", label: "📖 Missing Word" },
  { id: "general", label: "⭐ Feedback" },
];

export function FeedbackModal({
  initialCategory = "idea",
  initialFlaggedWord = "",
  contextLabel,
  onClose,
}: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>(initialCategory);
  const [flaggedWord, setFlaggedWord] = useState(initialFlaggedWord);
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = message.trim();
    const cleanFlag = flaggedWord.trim().replace(/[^a-zA-Z]/g, "");

    if (category === "missing_word" && cleanFlag.length < 2 && trimmed.length < 3) {
      setError("Enter the missing word or a short note.");
      return;
    }
    if (category !== "missing_word" && trimmed.length < 3) {
      setError("Please share at least a few words of feedback.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          category,
          message: trimmed || (cleanFlag ? `Missing word: ${cleanFlag.toUpperCase()}` : ""),
          flaggedWord: category === "missing_word" ? cleanFlag : undefined,
          rating,
          context: contextLabel,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not send feedback.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Network error while sending feedback.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-title"
        className="w-full max-w-md rounded-t-3xl border border-white/15 bg-[#0D1513] p-5 text-white shadow-2xl sm:rounded-3xl animate-pop-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="feedback-title" className="text-lg font-extrabold text-white">
              💬 Share Feedback
            </h2>
            <p className="mt-0.5 text-xs text-white/55">
              Found a bug, missing English word, or cool idea? Tell Gautam directly!
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60 hover:bg-white/[0.1] hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        </div>

        {submitted ? (
          <div className="mt-5 rounded-2xl border border-[#2EE59D]/35 bg-[#2EE59D]/10 p-5 text-center">
            <div className="text-4xl">🙌</div>
            <h3 className="mt-2 text-base font-extrabold text-[#7BFFC8]">
              Thank you for the feedback!
            </h3>
            <p className="mt-1 text-xs text-white/70">
              Every bug report, word suggestion, and idea helps make Word Antakshari sharper.
            </p>
            <TactileButton onClick={onClose} className="mt-4">
              Back to Game
            </TactileButton>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-3 py-2 text-xs font-semibold text-[#FFB3BE]"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              {CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={cx(
                      "rounded-xl border px-3 py-2 text-xs font-bold transition",
                      active
                        ? "border-[#2EE59D]/70 bg-[#2EE59D]/15 text-[#7BFFC8]"
                        : "border-white/10 bg-black/35 text-white/60 hover:text-white",
                      FOCUS_RING
                    )}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            {category === "missing_word" && (
              <div>
                <label
                  htmlFor="feedback-word"
                  className="mb-1 block text-xs font-semibold text-white/65"
                >
                  Word that was rejected
                </label>
                <input
                  id="feedback-word"
                  type="text"
                  maxLength={40}
                  value={flaggedWord}
                  onChange={(e) => setFlaggedWord(e.target.value)}
                  placeholder="e.g. chai, jenga, selfie"
                  className="h-11 w-full rounded-xl border border-white/10 bg-black/50 px-3 text-sm font-semibold text-white placeholder:text-white/25 focus:border-[#2EE59D] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-white/65">
                Rate your experience (optional)
              </label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => {
                  const selected = rating !== null && star <= rating;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(rating === star ? null : star)}
                      className={cx(
                        "flex-1 rounded-xl border py-1.5 text-sm font-bold transition",
                        selected
                          ? "border-amber-400/60 bg-amber-400/15 text-amber-300"
                          : "border-white/10 bg-black/30 text-white/40 hover:text-white/80",
                        FOCUS_RING
                      )}
                    >
                      {selected ? "★" : "☆"}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="feedback-message"
                className="mb-1 block text-xs font-semibold text-white/65"
              >
                {category === "missing_word" ? "Extra note (optional)" : "Your message"}
              </label>
              <textarea
                id="feedback-message"
                rows={3}
                maxLength={1000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  category === "bug"
                    ? "What happened & which device/browser?"
                    : category === "missing_word"
                    ? "Any context about this word?"
                    : "What would make this game even more addictive?"
                }
                className="w-full rounded-xl border border-white/10 bg-black/50 p-3 text-sm text-white placeholder:text-white/25 focus:border-[#2EE59D] focus:outline-none"
              />
            </div>

            <TactileButton type="submit" disabled={submitting}>
              {submitting ? "Sending…" : "Send Feedback"}
            </TactileButton>
          </form>
        )}
      </div>
    </div>
  );
}
