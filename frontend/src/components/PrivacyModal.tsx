"use client";

import { FOCUS_RING, TactileButton, cx } from "./WordBrand";

interface PrivacyModalProps {
  onClose: () => void;
  onOpenFeedback?: () => void;
}

export function PrivacyModal({ onClose, onOpenFeedback }: PrivacyModalProps) {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-title"
        className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/15 bg-[#0D1513] p-5 text-white shadow-2xl sm:rounded-3xl animate-pop-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="privacy-title" className="text-lg font-extrabold text-white">
              🛡️ About &amp; Privacy
            </h2>
            <p className="mt-0.5 text-xs text-white/55">
              Built with ❤️ by Gautam Dev Grover
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy info"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/60 hover:bg-white/[0.1] hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs leading-relaxed text-white/70">
          <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
            <p className="font-bold text-white">What we store</p>
            <p className="mt-1">
              When you create an account or sign in with Google, we store your username, display name,
              email/Google ID (if Google login is used), avatar choice, match scores, Daily Sprint
              entries, and friends list so your profile and leaderboards stay synced.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
            <p className="font-bold text-white">Cookies &amp; Sessions</p>
            <p className="mt-1">
              We use a single essential HTTP-only session cookie (<code className="text-[#7BFFC8]">wa_session</code>)
              to keep you signed in — no third-party ad trackers or selling of data.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
            <p className="font-bold text-white">Contact &amp; Feedback</p>
            <p className="mt-1">
              Have questions, privacy requests, or suggestions? Reach out directly via the in-app
              feedback form or connect with Gautam Dev Grover on LinkedIn.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {onOpenFeedback && (
            <TactileButton
              variant="ghost"
              onClick={() => {
                onClose();
                onOpenFeedback();
              }}
            >
              <span>💬</span>
              <span>Send Feedback or Request</span>
            </TactileButton>
          )}
          <TactileButton onClick={onClose}>Close</TactileButton>
        </div>
      </div>
    </div>
  );
}
