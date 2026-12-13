"use client";

import { useCallback, useEffect, useState } from "react";
import { formatLastSeen } from "../lib/timeFormat";
import { getPlayerRank } from "../lib/rank";
import { UserAvatar } from "./UserAvatar";
import type {
  FriendRequestItem,
  FriendSummary,
  PublicUserProfile,
  SearchUserResult,
} from "../types/game";

type FriendsTab = "friends" | "requests" | "search" | "leaderboard";

interface FriendsModalProps {
  user: PublicUserProfile | null;
  initialTab?: FriendsTab;
  activeWaitingRoomCode?: string | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onInviteFriend: (targetUserId: string) => void;
  onJoinRoomCode?: (roomCode: string) => void;
  onSpectateRoomCode?: (roomCode: string) => void;
  onViewProfile?: (username: string) => void;
}

export function FriendsModal({
  user,
  initialTab = "friends",
  activeWaitingRoomCode,
  onClose,
  onOpenAuth,
  onInviteFriend,
  onJoinRoomCode,
  onSpectateRoomCode,
  onViewProfile,
}: FriendsModalProps) {
  const [tab, setTab] = useState<FriendsTab>(user ? initialTab : "leaderboard");
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestItem[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [leaderboard, setLeaderboard] = useState<PublicUserProfile[]>([]);
  const [lbScope, setLbScope] = useState<"global" | "friends">("global");
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadFriendsData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch("/api/friends", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        friends: FriendSummary[];
        incomingRequests: FriendRequestItem[];
        outgoingRequests: FriendRequestItem[];
      };
      setFriends(data.friends || []);
      setIncoming(data.incomingRequests || []);
      setOutgoing(data.outgoingRequests || []);
    } finally {
      setLoading(false);
    }
  }, [user]);

  const loadLeaderboard = useCallback(async (scope: "global" | "friends") => {
    setLoading(true);
    try {
      const res = await fetch(`/api/users/leaderboard?scope=${scope}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setLeaderboard([]);
        return;
      }
      const data = (await res.json()) as { leaderboard: PublicUserProfile[] };
      setLeaderboard(data.leaderboard || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "friends" || tab === "requests") {
      void loadFriendsData();
    } else if (tab === "leaderboard") {
      void loadLeaderboard(lbScope);
    }
  }, [tab, lbScope, loadFriendsData, loadLeaderboard]);

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (!user || q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const res = await fetch(`/api/friends/search?q=${encodeURIComponent(q.trim())}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { users: SearchUserResult[] };
      setSearchResults(data.users || []);
    }
  };

  const sendFriendRequest = async (targetUserId: string) => {
    setStatusMsg(null);
    const res = await fetch("/api/friends/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ targetUserId }),
    });
    const data = (await res.json()) as { status?: string; error?: string };
    if (!res.ok) {
      setStatusMsg(data.error || "Could not send request.");
      return;
    }
    setStatusMsg(
      data.status === "ACCEPTED" ? "Friend request accepted!" : "Friend request sent!"
    );
    await handleSearch(searchQuery);
    await loadFriendsData();
  };

  const respondRequest = async (friendshipId: string, accept: boolean) => {
    const res = await fetch("/api/friends/respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ friendshipId, accept }),
    });
    if (res.ok) {
      await loadFriendsData();
    }
  };

  const removeFriend = async (friendUserId: string) => {
    const res = await fetch(`/api/friends/${encodeURIComponent(friendUserId)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      await loadFriendsData();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-md flex-col rounded-3xl border border-white/10 bg-[#0D1513]/95 p-4 text-white shadow-2xl backdrop-blur-2xl animate-pop-in"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="text-base font-black">
            {tab === "leaderboard" ? "Leaderboard 🏆" : "Friends & Social 👥"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-neutral-300 hover:bg-white/20"
          >
            ✕
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-3 grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setTab("friends")}
            className={`rounded-xl py-1.5 transition ${
              tab === "friends" ? "bg-[#2EE59D]/20 text-[#7BFFC8]" : "text-white/55 hover:text-white"
            }`}
          >
            Friends
          </button>
          <button
            type="button"
            onClick={() => setTab("requests")}
            className={`relative rounded-xl py-1.5 transition ${
              tab === "requests" ? "bg-[#2EE59D]/20 text-[#7BFFC8]" : "text-white/55 hover:text-white"
            }`}
          >
            Requests
            {incoming.length > 0 && (
              <span className="ml-1 rounded-full bg-[#FF4D67] px-1.5 py-0.2 text-[9px] text-white">
                {incoming.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`rounded-xl py-1.5 transition ${
              tab === "search" ? "bg-[#2EE59D]/20 text-[#7BFFC8]" : "text-white/55 hover:text-white"
            }`}
          >
            Add +
          </button>
          <button
            type="button"
            onClick={() => setTab("leaderboard")}
            className={`rounded-xl py-1.5 transition ${
              tab === "leaderboard" ? "bg-[#2EE59D]/20 text-[#7BFFC8]" : "text-white/55 hover:text-white"
            }`}
          >
            Ranks 🏆
          </button>
        </div>

        {statusMsg && (
          <div className="mt-2 rounded-xl bg-emerald-500/20 px-3 py-1.5 text-center text-xs font-bold text-emerald-300">
            {statusMsg}
          </div>
        )}

        {/* Body */}
        <div className="mt-3 flex-1 overflow-y-auto pr-1 space-y-2">
          {!user && tab !== "leaderboard" ? (
            <div className="rounded-2xl border border-white/10 bg-black/40 p-5 text-center">
              <p className="text-sm font-bold text-white">Sign in to add friends</p>
              <p className="mt-1 text-xs text-neutral-400">
                Create an account to send friend requests, see who is online, and invite
                friends in 1 tap!
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-500"
              >
                Sign In / Create Account
              </button>
            </div>
          ) : tab === "friends" ? (
            loading ? (
              <p className="py-6 text-center text-xs text-neutral-400 animate-pulse">
                Loading friends...
              </p>
            ) : friends.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-black/40 p-5 text-center text-xs text-neutral-400">
                No friends yet. Open the <strong>Add +</strong> tab to search players by{" "}
                <span className="text-emerald-400">@username</span>!
              </div>
            ) : (
              friends.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onViewProfile?.(f.username)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl p-0.5 transition hover:bg-white/5"
                  >
                    <UserAvatar
                      name={f.displayName}
                      avatarColor={f.avatarColor}
                      avatarEmoji={f.avatarEmoji}
                      avatarImage={f.avatarImage}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            f.roomCode
                              ? "bg-amber-400"
                              : f.online
                              ? "bg-[#2EE59D]"
                              : "bg-neutral-600"
                          }`}
                        />
                        <p className="truncate text-xs font-bold text-white">{f.displayName}</p>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-neutral-400">
                        <span className="text-[#7BFFC8]">@{f.username}</span> •{" "}
                        {f.roomCode
                          ? f.roomStatus === "active"
                            ? `Playing #${f.roomCode}`
                            : `In Room #${f.roomCode}`
                          : f.online
                          ? "Online now"
                          : formatLastSeen(f.lastSeenAt)}{" "}
                        • {f.wins}W / {f.matchesPlayed}M
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeWaitingRoomCode && f.online && (
                      <button
                        type="button"
                        disabled={invitedIds[f.id]}
                        onClick={() => {
                          onInviteFriend(f.id);
                          setInvitedIds((prev) => ({ ...prev, [f.id]: true }));
                        }}
                        className="rounded-xl bg-sky-600 px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-sky-500 disabled:bg-emerald-700"
                      >
                        {invitedIds[f.id] ? "Invited ✓" : "Invite"}
                      </button>
                    )}
                    {!activeWaitingRoomCode &&
                      f.roomCode &&
                      (f.roomStatus === "active"
                        ? onSpectateRoomCode && (
                            <button
                              type="button"
                              onClick={() => {
                                onSpectateRoomCode(f.roomCode!);
                                onClose();
                              }}
                              className="rounded-xl border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-2.5 py-1.5 text-[11px] font-black text-[#7BFFC8] hover:bg-[#2EE59D]/25"
                            >
                              Watch 👀
                            </button>
                          )
                        : onJoinRoomCode && (
                            <button
                              type="button"
                              onClick={() => {
                                onJoinRoomCode(f.roomCode!);
                                onClose();
                              }}
                              className="rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-emerald-500"
                            >
                              Join
                            </button>
                          ))}
                    <button
                      type="button"
                      onClick={() => void removeFriend(f.id)}
                      aria-label={`Remove ${f.displayName}`}
                      className="rounded-xl bg-white/5 px-2 py-1.5 text-[10px] font-bold text-neutral-400 hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))
            )
          ) : tab === "requests" ? (
            <div className="space-y-3">
              <div>
                <p className="text-[11px] font-bold text-neutral-400 uppercase">
                  Incoming Requests ({incoming.length})
                </p>
                {incoming.length === 0 ? (
                  <p className="mt-1.5 text-xs text-neutral-500">No pending requests.</p>
                ) : (
                  <div className="mt-1.5 space-y-2">
                    {incoming.map((req) => (
                      <div
                        key={req.friendshipId}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 p-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onViewProfile?.(req.user.username)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-xl p-0.5 hover:bg-white/5"
                        >
                          <UserAvatar
                            name={req.user.displayName}
                            avatarColor={req.user.avatarColor}
                            avatarEmoji={req.user.avatarEmoji}
                            avatarImage={req.user.avatarImage}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-white">
                              {req.user.displayName}
                            </p>
                            <p className="text-[10px] text-[#7BFFC8]">@{req.user.username}</p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void respondRequest(req.friendshipId, true)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => void respondRequest(req.friendshipId, false)}
                            className="rounded-lg bg-neutral-800 px-2 py-1 text-[11px] font-bold text-neutral-300"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {outgoing.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold text-neutral-400 uppercase">
                    Sent Requests ({outgoing.length})
                  </p>
                  <div className="mt-1.5 space-y-1.5">
                    {outgoing.map((req) => (
                      <div
                        key={req.friendshipId}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs"
                      >
                        <span>
                          {req.user.displayName}{" "}
                          <span className="text-emerald-400">@{req.user.username}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void removeFriend(req.user.id)}
                          className="text-[10px] font-bold text-neutral-400 hover:text-rose-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : tab === "search" ? (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Search @username or player name..."
                value={searchQuery}
                onChange={(e) => void handleSearch(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
              />
              {searchQuery.trim().length >= 2 && searchResults.length === 0 && (
                <p className="py-4 text-center text-xs text-neutral-400">
                  No players found matching &ldquo;{searchQuery}&rdquo;.
                </p>
              )}
              <div className="space-y-2">
                {searchResults.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => onViewProfile?.(u.username)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl p-0.5 hover:bg-white/5"
                    >
                      <UserAvatar
                        name={u.displayName}
                        avatarColor={u.avatarColor}
                        avatarEmoji={u.avatarEmoji}
                        avatarImage={u.avatarImage}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-white">{u.displayName}</p>
                        <p className="text-[10px] text-[#7BFFC8]">
                          @{u.username} • {u.wins}W / {u.matchesPlayed}M
                        </p>
                      </div>
                    </button>
                    {u.relation === "friends" ? (
                      <span className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
                        Friends ✓
                      </span>
                    ) : u.relation === "outgoing" ? (
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 text-[10px] font-bold text-neutral-400">
                        Requested
                      </span>
                    ) : u.relation === "incoming" && u.friendshipId ? (
                      <button
                        type="button"
                        onClick={() => void respondRequest(u.friendshipId!, true)}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Accept
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void sendFriendRequest(u.id)}
                        className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-500"
                      >
                        Add +
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {user && (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/40 p-1 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setLbScope("global")}
                    className={`rounded-lg py-1.5 ${
                      lbScope === "global" ? "bg-amber-500 text-black" : "text-neutral-400"
                    }`}
                  >
                    Global Top 25
                  </button>
                  <button
                    type="button"
                    onClick={() => setLbScope("friends")}
                    className={`rounded-lg py-1.5 ${
                      lbScope === "friends" ? "bg-amber-500 text-black" : "text-neutral-400"
                    }`}
                  >
                    Friends Only
                  </button>
                </div>
              )}

              {loading ? (
                <p className="py-6 text-center text-xs text-neutral-400 animate-pulse">
                  Loading leaderboard...
                </p>
              ) : leaderboard.length === 0 ? (
                <p className="py-6 text-center text-xs text-neutral-400">
                  No ranked matches recorded yet.
                </p>
              ) : (
                leaderboard.map((entry, idx) => (
                  <button
                    type="button"
                    key={entry.id}
                    onClick={() => onViewProfile?.(entry.username)}
                    className={`flex w-full items-center justify-between gap-2 rounded-2xl border p-2.5 text-left transition hover:bg-white/[0.06] ${
                      entry.id === user?.id
                        ? "border-sky-400/50 bg-sky-500/15"
                        : "border-white/10 bg-black/40"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 text-center text-sm font-black shrink-0">
                        {idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`}
                      </span>
                      <UserAvatar
                        name={entry.displayName}
                        avatarColor={entry.avatarColor}
                        avatarEmoji={entry.avatarEmoji}
                        avatarImage={entry.avatarImage}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-white">
                          {entry.displayName}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-[10px] text-[#7BFFC8]">
                            @{entry.username}
                          </span>
                          {(() => {
                            const rank = getPlayerRank(entry);
                            return (
                              <span
                                className={`shrink-0 rounded-full border px-1.5 py-[1px] text-[9px] font-extrabold ${rank.badgeClass}`}
                              >
                                {rank.icon} {rank.label}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-xs font-black text-amber-300">
                        {entry.wins} {entry.wins === 1 ? "Win" : "Wins"}
                      </p>
                      <p className="text-[10px] text-neutral-400">
                        {entry.totalScore} pts • 🔥{entry.bestStreak}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
