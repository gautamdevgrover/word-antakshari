"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VoiceSignalPayload } from "./useGameSocket";
import type { Player } from "../types/game";

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

const RELAY_SAMPLE_RATE = 12_000;
const RELAY_CHUNK_SAMPLES = 2048; // ~170ms per chunk (4,096 bytes)
const P2P_GRACE_MS = 1800;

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
  sendVoiceAudio: (pcm: ArrayBuffer) => void;
  setVoiceAudioHandler: (
    handler: ((fromPlayerId: string, pcm: ArrayBuffer | Uint8Array) => void) | null
  ) => void;
}

function downsampleToInt16(
  input: Float32Array,
  srcSampleRate: number,
  dstSampleRate: number
): Int16Array {
  if (srcSampleRate <= dstSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]!));
      out[i] = s < 0 ? s * 32768 : s * 32767;
    }
    return out;
  }

  const ratio = srcSampleRate / dstSampleRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return out;
}

export function useVoiceChat({
  enabled,
  myPlayerId,
  players,
  peerMicStates,
  sendVoiceState,
  sendVoiceSignal,
  setVoiceSignalHandler,
  sendVoiceAudio,
  setVoiceAudioHandler,
}: UseVoiceChatOptions) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [speakingByPlayer, setSpeakingByPlayer] = useState<Record<string, boolean>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const isMicOnRef = useRef(false);
  const micEnabledAtRef = useRef(0);
  const isSpeakerMutedRef = useRef(false);
  const peersRef = useRef<Map<string, PeerSession>>(new Map());
  const p2pConnectedPeersRef = useRef<Set<string>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserCleanupRef = useRef<(() => void) | null>(null);
  const relayCaptureCleanupRef = useRef<(() => void) | null>(null);
  const nextRelayPlayTimeRef = useRef<Map<string, number>>(new Map());
  const relaySpeakTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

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

  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = new Ctx();
    }
    return audioCtxRef.current;
  }, []);

  const attachLevelMonitor = useCallback(
    (playerId: string, stream: MediaStream, checkActive?: () => boolean): (() => void) => {
      try {
        const ctx = getAudioContext();
        if (!ctx) return () => {};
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
          const speaking = avg > 12;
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
    [getAudioContext]
  );

  // Captures 12kHz Int16 PCM from local mic ONLY when mic is ON and at least one peer lacks P2P ICE
  const attachRelayCapture = useCallback(
    (stream: MediaStream): (() => void) => {
      try {
        const ctx = getAudioContext();
        if (!ctx) return () => {};
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }

        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(2048, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        let accumulator = new Int16Array(RELAY_CHUNK_SAMPLES);
        let accOffset = 0;
        let lastVoiceAt = 0;

        processor.onaudioprocess = (ev) => {
          if (!isMicOnRef.current) {
            accOffset = 0;
            return;
          }

          // Skip Socket.IO relay if WebRTC P2P is already connected to every peer,
          // or during the first 1.8s after unmuting while STUN/ICE negotiates
          const allPeersHaveP2P =
            humanPeers.length > 0 &&
            humanPeers.every((p) => p2pConnectedPeersRef.current.has(p.id));
          if (allPeersHaveP2P || Date.now() - micEnabledAtRef.current < P2P_GRACE_MS) {
            accOffset = 0;
            return;
          }

          const input = ev.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            const v = input[i]!;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / input.length);
          const now = Date.now();
          if (rms > 0.008) {
            lastVoiceAt = now;
          }
          if (now - lastVoiceAt > 550) {
            accOffset = 0;
            return;
          }

          const downsampled = downsampleToInt16(input, ctx.sampleRate, RELAY_SAMPLE_RATE);
          let srcIdx = 0;
          while (srcIdx < downsampled.length) {
            const space = RELAY_CHUNK_SAMPLES - accOffset;
            const take = Math.min(space, downsampled.length - srcIdx);
            accumulator.set(downsampled.subarray(srcIdx, srcIdx + take), accOffset);
            accOffset += take;
            srcIdx += take;

            if (accOffset === RELAY_CHUNK_SAMPLES) {
              const outBuf = accumulator.buffer.slice(0);
              sendVoiceAudio(outBuf);
              accumulator = new Int16Array(RELAY_CHUNK_SAMPLES);
              accOffset = 0;
            }
          }
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);

        return () => {
          processor.onaudioprocess = null;
          try {
            source.disconnect();
            processor.disconnect();
            silentGain.disconnect();
          } catch {
            // Ignore cleanup
          }
        };
      } catch {
        return () => {};
      }
    },
    [getAudioContext, humanPeers, sendVoiceAudio]
  );

  const destroyPeer = useCallback((peerId: string) => {
    p2pConnectedPeersRef.current.delete(peerId);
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
          audioEl.volume = 1;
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
        const st = pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          p2pConnectedPeersRef.current.add(peerId);
        } else if (st === "failed" || st === "disconnected" || st === "closed") {
          p2pConnectedPeersRef.current.delete(peerId);
          if (st === "failed") {
            pc.restartIce();
          }
        }
      };

      peersRef.current.set(peerId, session);
      return session;
    },
    [attachLevelMonitor, sendVoiceSignal]
  );

  // Register incoming WebRTC signaling handler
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

          while (session.pendingCandidates.length > 0) {
            const cand = session.pendingCandidates.shift()!;
            await pc.addIceCandidate(cand).catch(() => {});
          }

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

  // Register incoming Socket.IO fallback audio playback handler
  useEffect(() => {
    if (!enabled || !myPlayerId) {
      setVoiceAudioHandler(null);
      return;
    }

    const handleAudio = (fromPlayerId: string, pcmRaw: ArrayBuffer | Uint8Array) => {
      if (!fromPlayerId || fromPlayerId === myPlayerId || isSpeakerMutedRef.current) return;
      // Avoid duplicate playback if direct P2P WebRTC is already streaming cleanly
      if (p2pConnectedPeersRef.current.has(fromPlayerId)) return;

      const ctx = getAudioContext();
      if (!ctx) return;

      if (ctx.state === "suspended") {
        setAutoplayBlocked(true);
        void ctx
          .resume()
          .then(() => setAutoplayBlocked(false))
          .catch(() => {});
        return;
      }

      let samples: Int16Array;
      if (pcmRaw instanceof ArrayBuffer) {
        samples = new Int16Array(pcmRaw);
      } else if (ArrayBuffer.isView(pcmRaw)) {
        const copy = pcmRaw.buffer.slice(pcmRaw.byteOffset, pcmRaw.byteOffset + pcmRaw.byteLength);
        samples = new Int16Array(copy);
      } else {
        return;
      }
      if (samples.length === 0) return;

      const audioBuf = ctx.createBuffer(1, samples.length, RELAY_SAMPLE_RATE);
      const ch = audioBuf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        ch[i] = samples[i]! / 32768;
      }

      const src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(ctx.destination);

      const now = ctx.currentTime;
      const prevNext = nextRelayPlayTimeRef.current.get(fromPlayerId) ?? 0;
      const startAt =
        prevNext < now || prevNext > now + 0.45 ? now + 0.04 : prevNext;
      src.start(startAt);
      nextRelayPlayTimeRef.current.set(fromPlayerId, startAt + audioBuf.duration);

      setSpeakingByPlayer((prev) => (prev[fromPlayerId] ? prev : { ...prev, [fromPlayerId]: true }));
      const prevTimer = relaySpeakTimersRef.current.get(fromPlayerId);
      if (prevTimer) clearTimeout(prevTimer);
      relaySpeakTimersRef.current.set(
        fromPlayerId,
        setTimeout(() => {
          setSpeakingByPlayer((prev) => ({ ...prev, [fromPlayerId]: false }));
        }, 420)
      );
    };

    setVoiceAudioHandler(handleAudio);
    return () => {
      setVoiceAudioHandler(null);
    };
  }, [enabled, myPlayerId, getAudioContext, setVoiceAudioHandler]);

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
    relayCaptureCleanupRef.current?.();
    relayCaptureCleanupRef.current = null;
    relaySpeakTimersRef.current.forEach((t) => clearTimeout(t));
    relaySpeakTimersRef.current.clear();
    nextRelayPlayTimeRef.current.clear();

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
      relayCaptureCleanupRef.current?.();
      relaySpeakTimersRef.current.forEach((t) => clearTimeout(t));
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

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Voice chat requires HTTPS in your browser.");
      setTimeout(() => setVoiceError(null), 3500);
      return;
    }

    setMicBusy(true);
    try {
      const ctx = getAudioContext();
      if (ctx && ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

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

        relayCaptureCleanupRef.current?.();
        relayCaptureCleanupRef.current = attachRelayCapture(stream);
      }

      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("No microphone track found");
      track.enabled = true;
      micEnabledAtRef.current = Date.now();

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
  }, [
    enabled,
    micBusy,
    myPlayerId,
    humanPeers,
    getAudioContext,
    attachLevelMonitor,
    attachRelayCapture,
    ensurePeerSession,
    sendVoiceState,
  ]);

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
    const ctx = getAudioContext();
    if (!nextMuted && ctx && ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => setAutoplayBlocked(false))
        .catch(() => {});
    }
  }, [getAudioContext]);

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
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => setAutoplayBlocked(false))
        .catch(() => {});
    }
  }, [getAudioContext]);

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
