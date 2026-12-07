"use client";

import { useState } from "react";

interface AuthModalProps {
  onClose?: () => void;
  inviteRoomCode?: string | null;
  onLogin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignup: (
    username: string,
    displayName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function AuthModal({ onClose, inviteRoomCode, onLogin, onSignup }: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        tab === "login"
          ? await onLogin(username.trim(), password)
          : await onSignup(username.trim(), displayName.trim(), password);
      if (!result.ok) {
        setError(result.error || "Something went wrong.");
      } else {
        onClose?.();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const card = (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-sm rounded-3xl border border-white/15 bg-neutral-900 p-5 text-white shadow-2xl animate-pop-in"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black">
          {tab === "login" ? "Sign In" : "Create Account"}
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-neutral-300 hover:bg-white/20"
          >
            ✕
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-400">
        {inviteRoomCode
          ? `Sign in or create an account to join Room #${inviteRoomCode}.`
          : "Sign in or create an account to play, track stats & invite friends."}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-black/50 p-1">
        <button
          type="button"
          onClick={() => {
            setTab("login");
            setError(null);
          }}
          className={`rounded-lg py-2 text-xs font-bold transition ${
            tab === "login"
              ? "bg-emerald-600 text-white"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("signup");
            setError(null);
          }}
          className={`rounded-lg py-2 text-xs font-bold transition ${
            tab === "signup"
              ? "bg-emerald-600 text-white"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-bold tracking-wider text-neutral-400 uppercase">
            Username
          </label>
          <div className="mt-1 flex items-center rounded-xl border border-white/15 bg-black/60 px-3">
            <span className="text-sm font-bold text-emerald-400">@</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={16}
              placeholder="gautam_dev"
              value={username}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))
              }
              className="w-full bg-transparent px-1.5 py-2.5 text-sm font-semibold text-white placeholder:text-neutral-600 focus:outline-none"
            />
          </div>
        </div>

        {tab === "signup" && (
          <div>
            <label className="block text-[11px] font-bold tracking-wider text-neutral-400 uppercase">
              Display Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={18}
              placeholder="Gautam"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm font-semibold text-white placeholder:text-neutral-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-[11px] font-bold tracking-wider text-neutral-400 uppercase">
            Password
          </label>
          <div className="mt-1 flex items-center rounded-xl border border-white/15 bg-black/60 px-3">
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              maxLength={72}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-transparent py-2.5 text-sm font-semibold text-white placeholder:text-neutral-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="ml-2 text-xs font-semibold text-neutral-400 hover:text-white"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white shadow-lg transition active:scale-95 hover:bg-emerald-500 disabled:opacity-50"
        >
          {submitting
            ? "Please wait..."
            : tab === "login"
            ? "Sign In 🚀"
            : "Create Account 🎮"}
        </button>
      </form>
    </div>
  );

  if (!onClose) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <header className="mb-5 text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100/80 px-3 py-1 text-xs font-bold tracking-widest text-emerald-900 uppercase">
            <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse"></span>
            2–4 Players • Account Required
          </div>
          <h1 className="mt-3 text-4xl font-black text-emerald-950 leading-tight">
            Word Antakshari
          </h1>
        </header>
        <div className="flex justify-center">{card}</div>
      </main>
    );
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      {card}
    </div>
  );
}
