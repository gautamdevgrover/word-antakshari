"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatLastSeen, formatMatchDateTime } from "../lib/timeFormat";
import { getPlayerRank } from "../lib/rank";
import { MatchAnalysisChart } from "./MatchAnalysisChart";
import {
  AVATAR_COLORS,
  AVATAR_COLOR_STYLES,
  AVATAR_EMOJIS,
  UserAvatar,
  compressAvatarFile,
} from "./UserAvatar";
import type { MatchHistoryItem, PublicUserProfile, RoomStatus } from "../types/game";

interface ProfileModalProps {
  viewer: PublicUserProfile;
  targetUsername?: string | null;
  activeWaitingRoomCode?: string | null;
  onClose: () => void;
  onLogout: () => Promise<void>;
  onProfileUpdated: (user: PublicUserProfile) => void;
  onInviteFriend?: (targetUserId: string) => void;
  onJoinRoomCode?: (roomCode: string) => void;
  onSpectateRoomCode?: (roomCode: string) => void;
  onFriendshipChanged?: () => void;
}

type RelationStatus = "self" | "friends" | "outgoing" | "incoming" | "none";

export function ProfileModal({
  viewer,
  targetUsername,
  activeWaitingRoomCode,
  onClose,
  onLogout,
  onProfileUpdated,
  onInviteFriend,
  onJoinRoomCode,
  onSpectateRoomCode,
  onFriendshipChanged,
}: ProfileModalProps) {
  const isOwnProfile = !targetUsername || targetUsername.toLowerCase() === viewer.username.toLowerCase();

  const [profileUser, setProfileUser] = useState<PublicUserProfile | null>(
    isOwnProfile ? viewer : null
  );
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [presence, setPresence] = useState<{
    online: boolean;
    roomCode: string | null;
    roomStatus?: RoomStatus | null;
  }>({
    online: isOwnProfile,
    roomCode: null,
    roomStatus: null,
  });
  const [relation, setRelation] = useState<RelationStatus>(isOwnProfile ? "self" : "none");
  const [friendshipId, setFriendshipId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [graphMatchId, setGraphMatchId] = useState<string | null>(null);
  const [friendActionBusy, setFriendActionBusy] = useState(false);
  const [invitedSent, setInvitedSent] = useState(false);

  // Own profile editor state
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(viewer.displayName);
  const [draftColor, setDraftColor] = useState(viewer.avatarColor || "emerald");
  const [draftEmoji, setDraftEmoji] = useState<string | null>(viewer.avatarEmoji ?? null);
  const [draftImage, setDraftImage] = useState<string | null>(viewer.avatarImage ?? null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const usernameToLoad = isOwnProfile ? viewer.username : targetUsername!;
      const res = await fetch(`/api/users/${encodeURIComponent(usernameToLoad)}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setLoadError(err.error || "Could not load player profile.");
        return;
      }
      const data = (await res.json()) as {
        user: PublicUserProfile;
        history?: MatchHistoryItem[];
        presence?: { online: boolean; roomCode: string | null; roomStatus?: RoomStatus | null };
        relation?: RelationStatus;
        friendshipId?: string | null;
      };
      setProfileUser(data.user);
      setHistory(data.history || []);
      setPresence(data.presence || { online: false, roomCode: null, roomStatus: null });
      setRelation(isOwnProfile ? "self" : data.relation || "none");
      setFriendshipId(data.friendshipId || null);

      if (isOwnProfile) {
        onProfileUpdated(data.user);
        setDraftName(data.user.displayName);
        setDraftColor(data.user.avatarColor || "emerald");
        setDraftEmoji(data.user.avatarEmoji ?? null);
        setDraftImage(data.user.avatarImage ?? null);
      }
    } catch {
      setLoadError("Network error while loading profile.");
    } finally {
      setLoading(false);
    }
  }, [isOwnProfile, targetUsername, viewer.username, onProfileUpdated]);

  useEffect(() => {
    void loadProfileData();
  }, [loadProfileData]);

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSaveMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      setDraftImage(compressed);
    } catch (err) {
      setSaveMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Could not process photo.",
      });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg(null);
    setSaving(true);
    try {
      const res = await fetch("/api/users/me/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          displayName: draftName.trim(),
          avatarColor: draftColor,
          avatarEmoji: draftEmoji,
          avatarImage: draftImage,
        }),
      });
      const data = (await res.json()) as { user?: PublicUserProfile; error?: string };
      if (!res.ok || !data.user) {
        setSaveMsg({ type: "err", text: data.error || "Could not update profile." });
        return;
      }
      setProfileUser(data.user);
      onProfileUpdated(data.user);
      setEditing(false);
      setSaveMsg({ type: "ok", text: "Profile updated!" });
      setTimeout(() => setSaveMsg(null), 2200);
    } catch {
      setSaveMsg({ type: "err", text: "Network error while saving." });
    } finally {
      setSaving(false);
    }
  };

  const handleSendFriendRequest = async () => {
    if (!profileUser) return;
    setFriendActionBusy(true);
    try {
      const res = await fetch("/api/friends/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ targetUserId: profileUser.id }),
      });
      const data = (await res.json()) as { status?: string; friendshipId?: string };
      if (res.ok) {
        setRelation(data.status === "ACCEPTED" ? "friends" : "outgoing");
        if (data.friendshipId) setFriendshipId(data.friendshipId);
        onFriendshipChanged?.();
      }
    } finally {
      setFriendActionBusy(false);
    }
  };

  const handleAcceptRequest = async () => {
    if (!friendshipId) return;
    setFriendActionBusy(true);
    try {
      const res = await fetch("/api/friends/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ friendshipId, accept: true }),
      });
      if (res.ok) {
        setRelation("friends");
        onFriendshipChanged?.();
      }
    } finally {
      setFriendActionBusy(false);
    }
  };

  const displayedUser = profileUser || (isOwnProfile ? viewer : null);
  const winRate =
    displayedUser && displayedUser.matchesPlayed > 0
      ? Math.round((displayedUser.wins / displayedUser.matchesPlayed) * 100)
      : 0;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-md flex-col rounded-3xl border border-white/10 bg-[#0D1513]/95 p-4 text-white shadow-2xl backdrop-blur-2xl animate-pop-in"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
          {displayedUser ? (
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar
                name={editing ? draftName || displayedUser.displayName : displayedUser.displayName}
                avatarColor={editing ? draftColor : displayedUser.avatarColor}
                avatarEmoji={editing ? draftEmoji : displayedUser.avatarEmoji}
                avatarImage={editing ? draftImage : displayedUser.avatarImage}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-black text-white">
                  {displayedUser.displayName}
                </h2>
                <p className="truncate font-mono text-xs font-semibold text-[#7BFFC8]">
                  @{displayedUser.username}
                </p>
                {!isOwnProfile ? (
                  <p className="mt-0.5 truncate text-[10px] text-white/60">
                    <span
                      className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                        presence.roomCode
                          ? "bg-amber-400"
                          : presence.online
                          ? "bg-[#2EE59D]"
                          : "bg-neutral-600"
                      }`}
                    />
                    {presence.roomCode
                      ? presence.roomStatus === "active"
                        ? `Playing #${presence.roomCode}`
                        : `In Room #${presence.roomCode}`
                      : presence.online
                      ? "Online now"
                      : formatLastSeen(displayedUser.lastSeenAt)}
                    {displayedUser.createdAt && (
                      <>
                        {" • "}
                        {new Date(displayedUser.createdAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </>
                    )}
                  </p>
                ) : (
                  displayedUser.createdAt && (
                    <p className="mt-0.5 whitespace-nowrap text-[10px] text-white/45">
                      Joined{" "}
                      {new Date(displayedUser.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                  )
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <div className="h-14 w-14 rounded-full bg-white/10 animate-pulse" />
              <div>
                <div className="h-4 w-28 rounded bg-white/10 animate-pulse" />
                <div className="mt-1.5 h-3 w-20 rounded bg-white/10 animate-pulse" />
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {isOwnProfile && (
              <button
                type="button"
                onClick={async () => {
                  await onLogout();
                  onClose();
                }}
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20"
              >
                Log Out
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-xs font-bold text-neutral-300 hover:bg-white/15"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="mt-3 flex-1 space-y-3.5 overflow-y-auto pr-1">
          {loadError && (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-center text-xs font-semibold text-rose-300">
              {loadError}
            </div>
          )}

          {saveMsg && (
            <div
              className={`rounded-xl border px-3 py-2 text-center text-xs font-bold ${
                saveMsg.type === "ok"
                  ? "border-[#2EE59D]/40 bg-[#2EE59D]/15 text-[#7BFFC8]"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              {saveMsg.text}
            </div>
          )}

          {/* Action Bar: Own Profile Edit OR Other Player Social Actions */}
          {displayedUser && isOwnProfile && (
            <div>
              {!editing ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(displayedUser.displayName);
                    setDraftColor(displayedUser.avatarColor || "emerald");
                    setDraftEmoji(displayedUser.avatarEmoji ?? null);
                    setDraftImage(displayedUser.avatarImage ?? null);
                    setSaveMsg(null);
                    setEditing(true);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] py-2 text-xs font-bold text-white transition hover:bg-white/[0.09]"
                >
                  <span>✏️</span>
                  <span>Customize Photo, Avatar & Name</span>
                </button>
              ) : (
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-3 rounded-2xl border border-[#2EE59D]/30 bg-black/40 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#7BFFC8]">
                      Customize Profile
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="text-[11px] font-bold text-white/50 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  {/* Photo Upload / Remove */}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
                    >
                      📷 {draftImage ? "Change Photo" : "Upload Profile Photo"}
                    </button>
                    {draftImage && (
                      <button
                        type="button"
                        onClick={() => setDraftImage(null)}
                        className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
                      >
                        Remove Photo
                      </button>
                    )}
                  </div>

                  {/* Simple Emoji Avatars */}
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-white/60">
                      Or pick a simple avatar {draftImage ? "(clears photo when selected)" : ""}
                    </p>
                    <div className="grid grid-cols-9 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftImage(null);
                          setDraftEmoji(null);
                        }}
                        title="Initial Letter"
                        className={`flex h-8 w-full items-center justify-center rounded-lg border text-xs font-black transition ${
                          !draftImage && !draftEmoji
                            ? "border-[#2EE59D] bg-[#2EE59D]/20 text-[#7BFFC8]"
                            : "border-white/10 bg-black/40 text-white/75 hover:bg-white/10"
                        }`}
                      >
                        {(draftName.trim()[0] || displayedUser.displayName[0] || "?").toUpperCase()}
                      </button>
                      {AVATAR_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            setDraftImage(null);
                            setDraftEmoji(em);
                          }}
                          className={`flex h-8 w-full items-center justify-center rounded-lg border text-base transition ${
                            !draftImage && draftEmoji === em
                              ? "border-[#2EE59D] bg-[#2EE59D]/20"
                              : "border-white/10 bg-black/40 hover:bg-white/10"
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Avatar Background Color */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white/60">Avatar Color</span>
                    <div className="flex items-center gap-2">
                      {AVATAR_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setDraftColor(col)}
                          aria-label={`Color ${col}`}
                          className={`h-6 w-6 rounded-full border-2 transition ${
                            AVATAR_COLOR_STYLES[col]
                          } ${draftColor === col ? "border-white scale-110" : "border-transparent opacity-70"}`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Display Name */}
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-white/60">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={18}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-bold text-white focus:border-[#2EE59D] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full rounded-xl bg-gradient-to-b from-[#5CF5B8] to-[#22CF8B] py-2.5 text-xs font-black text-[#03150E] shadow-md transition active:scale-98 disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Profile"}
                  </button>
                </form>
              )}
            </div>
          )}

          {displayedUser && !isOwnProfile && (
            <div className="flex flex-wrap items-center gap-2">
              {relation === "friends" ? (
                <span className="rounded-xl border border-[#2EE59D]/30 bg-[#2EE59D]/15 px-3 py-1.5 text-xs font-bold text-[#7BFFC8]">
                  Friends ✓
                </span>
              ) : relation === "outgoing" ? (
                <span className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white/60">
                  Friend Request Sent
                </span>
              ) : relation === "incoming" ? (
                <button
                  type="button"
                  disabled={friendActionBusy}
                  onClick={() => void handleAcceptRequest()}
                  className="rounded-xl bg-[#2EE59D] px-3 py-1.5 text-xs font-black text-[#04140D] hover:bg-[#5CF5B8] disabled:opacity-50"
                >
                  Accept Friend Request
                </button>
              ) : (
                <button
                  type="button"
                  disabled={friendActionBusy}
                  onClick={() => void handleSendFriendRequest()}
                  className="rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-black text-white hover:bg-sky-400 disabled:opacity-50"
                >
                  Add Friend +
                </button>
              )}

              {activeWaitingRoomCode && presence.online && onInviteFriend && (
                <button
                  type="button"
                  disabled={invitedSent}
                  onClick={() => {
                    onInviteFriend(displayedUser.id);
                    setInvitedSent(true);
                  }}
                  className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-black text-black hover:bg-amber-300 disabled:bg-emerald-700 disabled:text-white"
                >
                  {invitedSent ? "Invited ✓" : `Invite to #${activeWaitingRoomCode}`}
                </button>
              )}

              {!activeWaitingRoomCode &&
                presence.roomCode &&
                (presence.roomStatus === "active"
                  ? onSpectateRoomCode && (
                      <button
                        type="button"
                        onClick={() => {
                          onSpectateRoomCode(presence.roomCode!);
                          onClose();
                        }}
                        className="rounded-xl border border-[#2EE59D]/40 bg-[#2EE59D]/15 px-3 py-1.5 text-xs font-black text-[#7BFFC8] hover:bg-[#2EE59D]/25"
                      >
                        Watch #{presence.roomCode} 👀
                      </button>
                    )
                  : onJoinRoomCode && (
                      <button
                        type="button"
                        onClick={() => {
                          onJoinRoomCode(presence.roomCode!);
                          onClose();
                        }}
                        className="rounded-xl bg-[#2EE59D] px-3 py-1.5 text-xs font-black text-[#04140D] hover:bg-[#5CF5B8]"
                      >
                        Join #{presence.roomCode}
                      </button>
                    ))}
            </div>
          )}

          {/* Career Stats Grid */}
          {displayedUser && (
            <>
              {(() => {
                const rank = getPlayerRank(displayedUser);
                return (
                  <div className="rounded-2xl border border-white/10 bg-black/40 p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {rank.icon} {rank.label} Tier
                        {(displayedUser.dailyStreak || 0) > 0 && (
                          <span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-black text-amber-300">
                            🎯 {displayedUser.dailyStreak}d Daily Streak
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-[#7BFFC8]">
                        {rank.nextLabel
                          ? `${rank.points}/${rank.nextPoints} → ${rank.nextLabel}`
                          : "Max Rank!"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#2EE59D] to-sky-400 transition-all"
                        style={{ width: `${rank.progressPct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
                  <p className="font-mono text-lg font-black text-[#7BFFC8]">
                    {displayedUser.wins}
                  </p>
                  <p className="text-[10px] font-bold text-neutral-400 uppercase">Wins</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
                  <p className="font-mono text-lg font-black text-rose-400">
                    {displayedUser.losses}
                  </p>
                  <p className="text-[10px] font-bold text-neutral-400 uppercase">Losses</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
                  <p className="font-mono text-lg font-black text-amber-300">
                    {displayedUser.draws}
                  </p>
                  <p className="text-[10px] font-bold text-neutral-400 uppercase">Draws</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-2">
                  <p className="font-mono text-lg font-black text-sky-400">{winRate}%</p>
                  <p className="text-[10px] font-bold text-neutral-400 uppercase">Win Rate</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-black/40 p-2.5 text-center text-xs">
                  <div>
                    <p className="font-mono text-sm font-black text-white">
                      {displayedUser.bestMatchScore}
                    </p>
                    <p className="text-[10px] text-neutral-400">Best Match</p>
                  </div>
                  <div>
                    <p className="font-mono text-sm font-black text-white">
                      {displayedUser.totalScore}
                    </p>
                    <p className="text-[10px] text-neutral-400">Total Pts</p>
                  </div>
                  <div>
                    <p className="font-mono text-sm font-black text-amber-300">
                      {displayedUser.currentStreak}/{displayedUser.bestStreak}
                    </p>
                    <p className="text-[10px] text-neutral-400">Win Streak</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 px-3 py-2 text-xs">
                  <span className="text-[11px] font-semibold text-neutral-400">
                    📏 Longest Word
                  </span>
                  <span className="font-mono text-xs font-black uppercase text-sky-300">
                    {displayedUser.longestWord
                      ? `${displayedUser.longestWord} (${displayedUser.longestWord.length})`
                      : "—"}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Match History */}
          <div>
            <h3 className="text-xs font-bold tracking-wider text-neutral-400 uppercase">
              Recent Matches ({displayedUser?.matchesPlayed ?? 0} PvP Total)
            </h3>

            {loading ? (
              <p className="py-6 text-center text-xs text-neutral-400 animate-pulse">
                Loading match history...
              </p>
            ) : history.length === 0 ? (
              <div className="mt-2 rounded-2xl border border-white/10 bg-black/30 p-4 text-center text-xs text-neutral-400">
                No matches played yet.
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                {history.map((m) => {
                  const targetRow = displayedUser
                    ? m.participants.find((p) => p.userId === displayedUser.id)
                    : undefined;
                  const isDraw = m.winnerName === "Tie" || m.endReason === "draw_agreed";
                  const won = Boolean(targetRow?.isWinner);
                  const badge = isDraw
                    ? { label: "DRAW", cls: "bg-amber-500/20 text-amber-300" }
                    : won
                    ? { label: "WON", cls: "bg-[#2EE59D]/20 text-[#7BFFC8]" }
                    : { label: "LOST", cls: "bg-rose-500/20 text-rose-300" };
                  const isExpanded = expandedMatchId === m.id;

                  return (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-white/10 bg-black/40 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="font-bold text-neutral-200">
                            {m.participants.length}P • {Math.round(m.durationSeconds / 60)}m
                          </span>
                          <span className="font-mono text-[10px] text-neutral-500">
                            #{m.roomCode}
                          </span>
                        </div>
                        <span className="text-[10px] text-neutral-500">
                          {formatMatchDateTime(m.createdAt)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.participants.map((p, idx) => (
                          <span
                            key={`${m.id}-${idx}`}
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                              displayedUser && p.userId === displayedUser.id
                                ? "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                                : "bg-white/5 text-neutral-300"
                            }`}
                          >
                            {p.playerName}: <strong>{p.score}</strong>
                          </span>
                        ))}
                      </div>

                      {m.words.length > 0 && (
                        <div className="mt-2">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedMatchId(isExpanded ? null : m.id)
                              }
                              className="text-[11px] font-bold text-[#7BFFC8] hover:underline"
                            >
                              {isExpanded
                                ? "Hide words ▲"
                                : `View word chain (${m.totalWords} words) ▼`}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setGraphMatchId(graphMatchId === m.id ? null : m.id)
                              }
                              className="text-[11px] font-bold text-sky-300 hover:underline"
                            >
                              {graphMatchId === m.id ? "Hide graph ▲" : "📈 Match Graph"}
                            </button>
                          </div>

                          {graphMatchId === m.id && (
                            <div className="mt-2">
                              <MatchAnalysisChart
                                players={m.participants.map((p, pIdx) => ({
                                  id: `${p.playerName}-${pIdx}`,
                                  name: p.playerName,
                                  score: p.score,
                                  colorHex:
                                    displayedUser && p.userId === displayedUser.id
                                      ? "#38BDF8"
                                      : ["#2EE59D", "#A78BFA", "#FBBF24", "#FB7185"][
                                          pIdx % 4
                                        ]!,
                                }))}
                                words={m.words}
                                durationSeconds={m.durationSeconds}
                                endReason={m.endReason}
                                mode="both"
                              />
                            </div>
                          )}

                          {isExpanded && (
                            <div className="mt-2 flex flex-wrap gap-1 rounded-xl bg-black/50 p-2">
                              {m.words.map((w, wi) => (
                                <span
                                  key={`${m.id}-w-${wi}`}
                                  className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200"
                                >
                                  {w.word} (+{w.score}
                                  {w.speedBonus ? "⚡" : ""})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
