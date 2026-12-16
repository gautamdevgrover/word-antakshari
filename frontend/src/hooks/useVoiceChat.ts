"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VoiceSignalPayload } from "./useGameSocket";
import type { Player } from "../types/game";

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

interface PeerSession {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  sender: RTCRtpSender | null;
  audioEl: HTMLAudioElement | null;
  analyserCleanups: (() => void) | null;
}

interface UseVoiceChatOptions {
  enabled: boolean;
  myPlayerId: string | null;
  players: Player[];
  peerMicStates: Record<string, boolean>;
  sendVoiceState: (isMicOn: boolean) => void;
  sendVoiceSignal: (targetPlayerId: string, signal: VoiceSignalPayload) => void;
  setVoiceSignalHandler: (
    handler: ((fromPlayerId: string, signal: VoiceSignalPayload) => void) | null
  ) => void;
}

export function useVoiceChat({
  enabled,
  myPlayerId,
  players,
  peerMicStates,
  sendVoiceState,
  sendVoiceSignal,
  setVoiceSignalHandler,
}: UseVoiceChatOptions) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [speakingByPlayer, setSpeakingByPlayer] = useState<Record<string, boolean>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const isMicOnRef = useRef(false);
  const isSpeakerMutedRef = useRef(false);
  const peersRef = useRef<Map<string, PeerSession>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserCleanupRef = useRef<(() => void) | null>(null);

  isMicOnRef.current = isMicOn;
  isSpeakerMutedRef.current = isSpeakerMuted;

  const humanPeers = useMemo(
    () =>
      players.filter(
        (p) => !p.isBot && !p.forfeited && p.connected && myPlayerId && p.id !== myPlayerId
      ),
    [players, myPlayerId]
  );

  const humanPeerIdsKey = useMemo(
    () => humanPeers.map((p) => p.id).sort().join(","),
    [humanPeers]
  );

  const attachLevelMonitor = useCallback(
    (playerId: string, stream: MediaStream, checkActive?: () => boolean): (() => void) => {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return () => {};
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new Ctx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastSpeaking = false;

        const timer = setInterval(() => {
          if (checkActive && !checkActive()) {
            if (lastSpeaking) {
              lastSpeaking = false;
              setSpeakingByPlayer((prev) => ({ ...prev, [playerId]: false }));
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            sum += data[i]!;
          }
          const avg = sum / data.length;
          const speaking = avg > 14;
          if (speaking !== lastSpeaking) {
            lastSpeaking = speaking;
            setSpeakingByPlayer((prev) => ({ ...prev, [playerId]: speaking }));
          }
        }, 120);

        return () => {
          clearInterval(timer);
          try {
            source.disconnect();
            analyser.disconnect();
          } catch {
            // Ignore cleanup errors
          }
          setSpeakingByPlayer((prev) => {
            if (!prev[playerId]) return prev;
            const next = { ...prev };
            delete next[playerId];
            return next;
          });
        };
      } catch {
        return () => {};
      }
    },
    []
  );

  const destroyPeer = useCallback((peerId: string) => {
    const entry = peersRef.current.get(peerId);
    if (!entry) return;
    entry.analyserCleanups?.();
    if (entry.audioEl) {
      entry.audioEl.pause();
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
    }
    entry.pc.onicecandidate = null;
    entry.pc.onnegotiationneeded = null;
    entry.pc.ontrack = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.close();
    peersRef.current.delete(peerId);
  }, []);

  const ensurePeerSession = useCallback(
    (peerId: string): PeerSession => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const session: PeerSession = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        pendingCandidates: [],
        sender: null,
        audioEl: null,
        analyserCleanups: null,
      };

      const stream = localStreamRef.current;
      const track = stream?.getAudioTracks()[0];
      if (stream && track) {
        session.sender = pc.addTrack(track, stream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendVoiceSignal(peerId, {
            type: "candidate",
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          session.makingOffer = true;
          const offer = await pc.createOffer({ offerToReceiveAudio: true });
          if (pc.signalingState !== "stable") return;
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendVoiceSignal(peerId, {
              type: "offer",
              sdp: pc.localDescription.sdp,
            });
          }
        } catch (err) {
          console.warn("WebRTC negotiation failed:", err);
        } finally {
          session.makingOffer = false;
        }
      };

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
        let audioEl = session.audioEl;
        if (!audioEl) {
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          (audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          session.audioEl = audioEl;
        }
        audioEl.srcObject = remoteStream;
        audioEl.muted = isSpeakerMutedRef.current;
        void audioEl
          .play()
          .then(() => setAutoplayBlocked(false))
          .catch(() => setAutoplayBlocked(true));

        session.analyserCleanups?.();
        session.analyserCleanups = attachLevelMonitor(
          peerId,
          remoteStream,
          () => !isSpeakerMutedRef.current
        );
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "failed") {
          pc.restartIce();
        }
      };

      peersRef.current.set(peerId, session);
      return session;
    },
    [attachLevelMonitor, sendVoiceSignal]
  );

  // Register live incoming signaling handler
  useEffect(() => {
    if (!enabled || !myPlayerId) {
      setVoiceSignalHandler(null);
      return;
    }

    const handleSignal = async (fromPlayerId: string, signal: VoiceSignalPayload) => {
      if (!fromPlayerId || fromPlayerId === myPlayerId) return;
      const session = ensurePeerSession(fromPlayerId);
      const pc = session.pc;
      const polite = myPlayerId < fromPlayerId;

      try {
        if (signal.type === "offer" && signal.sdp) {
          const offerCollision = session.makingOffer || pc.signalingState !== "stable";
          session.ignoreOffer = !polite && offerCollision;
          if (session.ignoreOffer) return;

          await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });

          // Flush queued ICE candidates
          while (session.pendingCandidates.length > 0) {
            const cand = session.pendingCandidates.shift()!;
            await pc.addIceCandidate(cand).catch(() => {});
          }

          // Attach local track if already initialized
          const stream = localStreamRef.current;
          const track = stream?.getAudioTracks()[0];
          if (stream && track && !session.sender) {
            session.sender = pc.addTrack(track, stream);
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            sendVoiceSignal(fromPlayerId, {
              type: "answer",
              sdp: pc.localDescription.sdp,
            });
          }
        } else if (signal.type === "answer" && signal.sdp) {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
            while (session.pendingCandidates.length > 0) {
              const cand = session.pendingCandidates.shift()!;
              await pc.addIceCandidate(cand).catch(() => {});
            }
          }
        } else if (signal.type === "candidate" && signal.candidate) {
          if (pc.remoteDescription) {
            await pc.addIceCandidate(signal.candidate).catch(() => {});
          } else {
            session.pendingCandidates.push(signal.candidate);
          }
        }
      } catch (err) {
        if (!session.ignoreOffer) {
          console.warn("WebRTC signal handling error:", err);
        }
      }
    };

    setVoiceSignalHandler((fromId, sig) => {
      void handleSignal(fromId, sig);
    });

    return () => {
      setVoiceSignalHandler(null);
    };
  }, [enabled, myPlayerId, ensurePeerSession, sendVoiceSignal, setVoiceSignalHandler]);

  // Clean up disconnected peers and initiate offers for newly joined peers if our mic is ON
  useEffect(() => {
    const activeIds = new Set(humanPeers.map((p) => p.id));
    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!activeIds.has(peerId)) {
        destroyPeer(peerId);
      }
    }

    if (enabled && isMicOnRef.current && localStreamRef.current) {
      for (const peer of humanPeers) {
        ensurePeerSession(peer.id);
      }
    }
  }, [enabled, humanPeerIdsKey, humanPeers, destroyPeer, ensurePeerSession]);

  // Full cleanup when leaving arena / unmounting
  useEffect(() => {
    if (enabled) return;

    for (const peerId of Array.from(peersRef.current.keys())) {
      destroyPeer(peerId);
    }
    localAnalyserCleanupRef.current?.();
    localAnalyserCleanupRef.current = null;

    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) {
        t.stop();
      }
      localStreamRef.current = null;
    }

    setIsMicOn(false);
    setAutoplayBlocked(false);
    setSpeakingByPlayer({});
    setVoiceError(null);
  }, [enabled, destroyPeer]);

  useEffect(() => {
    return () => {
      for (const peerId of Array.from(peersRef.current.keys())) {
        destroyPeer(peerId);
      }
      localAnalyserCleanupRef.current?.();
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) {
          t.stop();
        }
        localStreamRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [destroyPeer]);

  const toggleMic = useCallback(async () => {
    if (!enabled || micBusy) return;
    setVoiceError(null);

    // Turning OFF (mute without killing stream so re-unmute is instant)
    if (isMicOnRef.current) {
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getAudioTracks()) {
          t.enabled = false;
        }
      }
      setIsMicOn(false);
      sendVoiceState(false);
      return;
    }

    // Turning ON
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Voice chat requires HTTPS in your browser.");
      setTimeout(() => setVoiceError(null), 3500);
      return;
    }

    setMicBusy(true);
    try {
      let stream = localStreamRef.current;
      if (!stream || stream.getAudioTracks().every((t) => t.readyState === "ended")) {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        localStreamRef.current = stream;

        if (myPlayerId) {
          localAnalyserCleanupRef.current?.();
          localAnalyserCleanupRef.current = attachLevelMonitor(
            myPlayerId,
            stream,
            () => isMicOnRef.current
          );
        }
      }

      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("No microphone track found");
      track.enabled = true;

      for (const peer of humanPeers) {
        const session = ensurePeerSession(peer.id);
        if (!session.sender) {
          session.sender = session.pc.addTrack(track, stream);
        } else {
          await session.sender.replaceTrack(track).catch(() => {});
        }
      }

      setIsMicOn(true);
      sendVoiceState(true);
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone permission denied. Allow mic in browser settings."
          : "Could not access microphone.";
      setVoiceError(msg);
      setTimeout(() => setVoiceError(null), 3800);
    } finally {
      setMicBusy(false);
    }
  }, [enabled, micBusy, myPlayerId, humanPeers, attachLevelMonitor, ensurePeerSession, sendVoiceState]);

  const toggleSpeaker = useCallback(() => {
    const nextMuted = !isSpeakerMutedRef.current;
    isSpeakerMutedRef.current = nextMuted;
    setIsSpeakerMuted(nextMuted);
    for (const session of peersRef.current.values()) {
      if (session.audioEl) {
        session.audioEl.muted = nextMuted;
        if (!nextMuted) {
          void session.audioEl
            .play()
            .then(() => setAutoplayBlocked(false))
            .catch(() => setAutoplayBlocked(true));
        }
      }
    }
  }, []);

  const retryAudioPlayback = useCallback(() => {
    for (const session of peersRef.current.values()) {
      if (session.audioEl) {
        session.audioEl.muted = isSpeakerMutedRef.current;
        void session.audioEl
          .play()
          .then(() => setAutoplayBlocked(false))
          .catch(() => {});
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => {});
    }
  }, []);

  const combinedMicStates: Record<string, boolean> = {
    ...peerMicStates,
    ...(myPlayerId ? { [myPlayerId]: isMicOn } : {}),
  };

  return {
    isMicOn,
    isSpeakerMuted,
    micBusy,
    voiceError,
    autoplayBlocked,
    peerMicStates: combinedMicStates,
    speakingByPlayer,
    toggleMic,
    toggleSpeaker,
    retryAudioPlayback,
  };
}
