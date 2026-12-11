import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteDevotionalSignal,
  sendDevotionalSignal,
  subscribeToIncomingDevotionalSignals,
  updateDevotionalPanelistMedia,
} from '../firebase/ddlService';
import { DevotionalPresence, DevotionalSignal } from '../types/ddl';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 6,
};

function isFeatureBlockedByPolicy(feature: 'camera' | 'microphone'): boolean {
  try {
    const docAny = document as Document & {
      permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
      featurePolicy?: { allowsFeature?: (name: string) => boolean };
    };
    const policy = docAny.permissionsPolicy || docAny.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      return !policy.allowsFeature(feature);
    }
  } catch {
    // Ignore unsupported policy inspection APIs
  }
  return false;
}

function formatMediaDeviceError(kind: 'camera' | 'microphone', err: unknown): string {
  const label = kind === 'camera' ? 'la cámara' : 'el micrófono';
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : '';
  const lowerMsg = msg.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    lowerMsg.includes('permission denied') ||
    lowerMsg.includes('not allowed')
  ) {
    if (isFeatureBlockedByPolicy(kind)) {
      return `El acceso a ${label} está bloqueado por la vista embebida actual. Recarga la página o abre la aplicación directamente en su pestaña del navegador y autoriza el permiso.`;
    }
    return `Permiso denegado para ${label}. Haz clic en el ícono de candado o cámara en la barra de direcciones de tu navegador, selecciona "Permitir" e inténtalo de nuevo.`;
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `No se pudo iniciar ${label} porque está siendo usada por otra aplicación o videollamada (como Google Meet o Zoom). Libera el dispositivo e inténtalo nuevamente.`;
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No se encontró ${kind === 'camera' ? 'ninguna cámara' : 'ningún micrófono'} conectado en este dispositivo.`;
  }

  return msg ? `No se pudo activar ${label}: ${msg}` : `No se pudo acceder a ${label} del dispositivo.`;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  remoteSessionId: string;
  remoteRole: 'host' | 'panelist' | 'viewer';
  makingOffer: boolean;
  ignoreOffer: boolean;
  needsNegotiation: boolean;
  pendingIceRestart: boolean;
  suppressNegotiation: boolean;
  iceRetryCount: number;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  pendingIce: RTCIceCandidateInit[];
}

export function useDevotionalWebRTC(params: {
  devotionalId: string | null;
  isLive: boolean;
  mySessionId: string;
  myUid: string;
  myRole: 'host' | 'panelist' | 'viewer';
  activePresences: DevotionalPresence[];
}) {
  const { devotionalId, isLive, mySessionId, myUid, myRole, activePresences } = params;

  const isBroadcaster = myRole === 'host' || myRole === 'panelist';

  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [connectionIssue, setConnectionIssue] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteMediaTick, setRemoteMediaTick] = useState(0);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [localDisplayStream, setLocalDisplayStream] = useState<MediaStream | null>(null);

  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const signalQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const activePresencesRef = useRef<DevotionalPresence[]>(activePresences);
  activePresencesRef.current = activePresences;

  const myUidRef = useRef(myUid);
  myUidRef.current = myUid;
  const myRoleRef = useRef(myRole);
  myRoleRef.current = myRole;
  const devotionalIdRef = useRef(devotionalId);
  devotionalIdRef.current = devotionalId;
  const isLiveRef = useRef(isLive);
  isLiveRef.current = isLive;

  const activeBroadcasters = useMemo(
    () =>
      activePresences.filter(
        (p) => (p.role === 'host' || p.role === 'panelist') && p.sessionId !== mySessionId
      ),
    [activePresences, mySessionId]
  );

  const activeViewers = useMemo(
    () =>
      activePresences
        .filter((p) => p.role === 'viewer' && p.sessionId !== mySessionId)
        .sort((a, b) => b.lastSeenMs - a.lastSeenMs)
        .slice(0, 40),
    [activePresences, mySessionId]
  );

  const getCurrentCombinedStream = useCallback((): MediaStream | null => {
    const tracks: MediaStreamTrack[] = [];
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0];
    const camVideo = cameraStreamRef.current?.getVideoTracks()[0];
    const camAudio = cameraStreamRef.current?.getAudioTracks()[0];
    const screenAudio = screenStreamRef.current?.getAudioTracks()[0];

    if (screenVideo && screenVideo.readyState === 'live') {
      tracks.push(screenVideo);
    } else if (camVideo && camVideo.readyState === 'live') {
      tracks.push(camVideo);
    }

    if (camAudio && camAudio.readyState === 'live') {
      tracks.push(camAudio);
    } else if (screenAudio && screenAudio.readyState === 'live') {
      tracks.push(screenAudio);
    }

    if (tracks.length === 0) return null;
    return new MediaStream(tracks);
  }, []);

  const rebuildLocalDisplayStream = useCallback(() => {
    const combined = getCurrentCombinedStream();
    setLocalDisplayStream(combined);
    return combined;
  }, [getCurrentCombinedStream]);

  const syncTrackToPeer = useCallback(async (entry: PeerEntry, stream: MediaStream | null) => {
    const pc = entry.pc;
    if (pc.signalingState === 'closed') return;

    const desiredVideo = stream?.getVideoTracks()[0] ?? null;
    const desiredAudio = stream?.getAudioTracks()[0] ?? null;

    const transceivers = pc.getTransceivers();
    const videoTransceiver = transceivers.find(
      (t) =>
        t.sender.track?.kind === 'video' ||
        t.receiver.track?.kind === 'video'
    );
    const audioTransceiver = transceivers.find(
      (t) =>
        t.sender.track?.kind === 'audio' ||
        t.receiver.track?.kind === 'audio'
    );

    const setSenderStreamsSafe = (sender: RTCRtpSender, mediaStream: MediaStream | null) => {
      if (!mediaStream) return;
      const senderWithStreams = sender as RTCRtpSender & {
        setStreams?: (...streams: MediaStream[]) => void;
      };
      if (typeof senderWithStreams.setStreams === 'function') {
        try {
          senderWithStreams.setStreams(mediaStream);
        } catch {
          // Ignore browsers with strict setStreams rules
        }
      }
    };

    if (desiredVideo) {
      if (videoTransceiver) {
        await videoTransceiver.sender.replaceTrack(desiredVideo).catch(() => {});
        setSenderStreamsSafe(videoTransceiver.sender, stream);
      } else if (stream) {
        pc.addTrack(desiredVideo, stream);
      }
    } else if (videoTransceiver && videoTransceiver.sender.track) {
      await videoTransceiver.sender.replaceTrack(null).catch(() => {});
    }

    if (desiredAudio) {
      if (audioTransceiver) {
        await audioTransceiver.sender.replaceTrack(desiredAudio).catch(() => {});
        setSenderStreamsSafe(audioTransceiver.sender, stream);
      } else if (stream) {
        pc.addTrack(desiredAudio, stream);
      }
    } else if (audioTransceiver && audioTransceiver.sender.track) {
      await audioTransceiver.sender.replaceTrack(null).catch(() => {});
    }
  }, []);

  const syncAllPeersWithLocalMedia = useCallback(
    async (stream: MediaStream | null) => {
      const tasks: Promise<void>[] = [];
      peersRef.current.forEach((entry) => {
        tasks.push(syncTrackToPeer(entry, stream));
      });
      await Promise.all(tasks);
    },
    [syncTrackToPeer]
  );

  const handleSignalError = useCallback((err: Error) => {
    if (!isLiveRef.current) return;
    const msg = err.message.toLowerCase();
    if (msg.includes('permission')) {
      setConnectionIssue('La sesión no tiene permiso para intercambiar señal de video/audio en este momento.');
    }
  }, []);

  const renegotiatePeer = useCallback(
    async (entry: PeerEntry, iceRestart: boolean = false) => {
      const activeDevId = devotionalIdRef.current;
      if (!activeDevId || entry.pc.signalingState === 'closed') return;

      if (entry.pc.signalingState !== 'stable' || entry.makingOffer) {
        entry.needsNegotiation = true;
        if (iceRestart) entry.pendingIceRestart = true;
        return;
      }

      try {
        entry.makingOffer = true;
        entry.needsNegotiation = false;
        const shouldRestart = iceRestart || entry.pendingIceRestart;
        entry.pendingIceRestart = false;

        const offer = await entry.pc.createOffer(shouldRestart ? { iceRestart: true } : undefined);
        if (entry.pc.signalingState !== 'stable') {
          entry.needsNegotiation = true;
          return;
        }
        await entry.pc.setLocalDescription(offer);
        await sendDevotionalSignal({
          devotionalId: activeDevId,
          fromSessionId: mySessionId,
          toSessionId: entry.remoteSessionId,
          fromUid: myUidRef.current,
          fromRole: myRoleRef.current,
          kind: 'offer',
          payload: JSON.stringify(entry.pc.localDescription),
          onError: handleSignalError,
        });
      } catch {
        // Ignore transient signaling race; queued negotiation can retry
      } finally {
        entry.makingOffer = false;
        if (entry.needsNegotiation && entry.pc.signalingState === 'stable') {
          const pendingRestart = entry.pendingIceRestart;
          entry.needsNegotiation = false;
          entry.pendingIceRestart = false;
          void renegotiatePeer(entry, pendingRestart);
        }
      }
    },
    [mySessionId, handleSignalError]
  );

  const publishMergedRemoteTrack = useCallback((remoteSessionId: string, track: MediaStreamTrack) => {
    let targetStream = remoteStreamsRef.current.get(remoteSessionId);
    let streamIsNew = false;
    if (!targetStream) {
      targetStream = new MediaStream();
      streamIsNew = true;
    }

    let trackListChanged = false;
    for (const existing of targetStream.getTracks()) {
      if (existing.kind === track.kind && existing.id !== track.id) {
        targetStream.removeTrack(existing);
        trackListChanged = true;
      }
    }
    if (!targetStream.getTracks().some((t) => t.id === track.id)) {
      targetStream.addTrack(track);
      trackListChanged = true;
    }

    const bumpTick = () => {
      setRemoteMediaTick((n) => n + 1);
    };

    track.onunmute = bumpTick;
    track.onmute = bumpTick;
    track.onended = bumpTick;

    if (streamIsNew || trackListChanged) {
      const nextStream = new MediaStream(targetStream.getTracks());
      remoteStreamsRef.current.set(remoteSessionId, nextStream);
      setRemoteStreams((prev) => ({
        ...prev,
        [remoteSessionId]: nextStream,
      }));
    }
    bumpTick();
  }, []);

  const disposePeerEntry = useCallback((sid: string, entry: PeerEntry) => {
    if (entry.disconnectTimer) {
      clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    try {
      entry.pc.close();
    } catch {
      // Ignore
    }
    peersRef.current.delete(sid);
    remoteStreamsRef.current.delete(sid);
    setRemoteStreams((prev) => {
      if (!(sid in prev)) return prev;
      const next = { ...prev };
      delete next[sid];
      return next;
    });
  }, []);

  const createPeerEntry = useCallback(
    (remoteSessionId: string, remoteRole: 'host' | 'panelist' | 'viewer'): PeerEntry => {
      const existing = peersRef.current.get(remoteSessionId);
      if (existing && existing.pc.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const entry: PeerEntry = {
        pc,
        remoteSessionId,
        remoteRole,
        makingOffer: false,
        ignoreOffer: false,
        needsNegotiation: false,
        pendingIceRestart: false,
        suppressNegotiation: false,
        iceRetryCount: 0,
        disconnectTimer: null,
        pendingIce: [],
      };

      pc.onicecandidate = (ev) => {
        const activeDevId = devotionalIdRef.current;
        if (!ev.candidate || !activeDevId) return;
        void sendDevotionalSignal({
          devotionalId: activeDevId,
          fromSessionId: mySessionId,
          toSessionId: remoteSessionId,
          fromUid: myUidRef.current,
          fromRole: myRoleRef.current,
          kind: 'ice',
          payload: JSON.stringify(ev.candidate.toJSON()),
          onError: handleSignalError,
        });
      };

      pc.ontrack = (ev) => {
        if (ev.track) {
          publishMergedRemoteTrack(remoteSessionId, ev.track);
        }
        if (ev.streams[0]) {
          for (const tr of ev.streams[0].getTracks()) {
            publishMergedRemoteTrack(remoteSessionId, tr);
          }
        }
      };

      const handleNetworkState = () => {
        const connState = pc.connectionState;
        const iceState = pc.iceConnectionState;

        if (connState === 'connected' || iceState === 'connected' || iceState === 'completed') {
          entry.iceRetryCount = 0;
          if (entry.disconnectTimer) {
            clearTimeout(entry.disconnectTimer);
            entry.disconnectTimer = null;
          }
          setConnectionIssue(null);
          return;
        }

        if (connState === 'disconnected' || iceState === 'disconnected') {
          if (
            (myRoleRef.current === 'host' || myRoleRef.current === 'panelist') &&
            !entry.disconnectTimer
          ) {
            entry.disconnectTimer = setTimeout(() => {
              entry.disconnectTimer = null;
              if (
                pc.signalingState !== 'closed' &&
                (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') &&
                entry.iceRetryCount < 3
              ) {
                entry.iceRetryCount += 1;
                void renegotiatePeer(entry, true);
              }
            }, 3000);
          }
          return;
        }

        if (connState === 'failed' || iceState === 'failed') {
          if (myRoleRef.current === 'host' || myRoleRef.current === 'panelist') {
            if (entry.iceRetryCount < 3) {
              entry.iceRetryCount += 1;
              void renegotiatePeer(entry, true);
            }
          } else {
            setConnectionIssue(
              'La red actual está bloqueando el enlace directo de video/audio. Pulsa "Reintentar audio y video" o conecta ambos dispositivos a una red sin restricciones.'
            );
          }
        } else if (connState === 'closed') {
          remoteStreamsRef.current.delete(remoteSessionId);
          setRemoteStreams((prev) => {
            if (!(remoteSessionId in prev)) return prev;
            const next = { ...prev };
            delete next[remoteSessionId];
            return next;
          });
        }
      };

      pc.onconnectionstatechange = handleNetworkState;
      pc.oniceconnectionstatechange = handleNetworkState;

      if (myRoleRef.current === 'host' || myRoleRef.current === 'panelist') {
        const direction: RTCRtpTransceiverDirection =
          remoteRole === 'viewer' ? 'sendonly' : 'sendrecv';
        const initialStream = getCurrentCombinedStream();
        const initialVideo = initialStream?.getVideoTracks()[0] ?? null;
        const initialAudio = initialStream?.getAudioTracks()[0] ?? null;

        entry.suppressNegotiation = true;
        pc.addTransceiver(initialVideo || 'video', {
          direction,
          ...(initialStream && initialVideo ? { streams: [initialStream] } : {}),
        });
        pc.addTransceiver(initialAudio || 'audio', {
          direction,
          ...(initialStream && initialAudio ? { streams: [initialStream] } : {}),
        });
        queueMicrotask(() => {
          entry.suppressNegotiation = false;
        });

        pc.onnegotiationneeded = () => {
          if (entry.suppressNegotiation) return;
          const shouldInitiate =
            remoteRole === 'viewer' || mySessionId < remoteSessionId;
          if (shouldInitiate) {
            void renegotiatePeer(entry);
          }
        };
      }

      peersRef.current.set(remoteSessionId, entry);
      return entry;
    },
    [
      mySessionId,
      renegotiatePeer,
      publishMergedRemoteTrack,
      getCurrentCombinedStream,
      handleSignalError,
    ]
  );

  const closeAllPeers = useCallback(() => {
    const entries = Array.from(peersRef.current.entries());
    for (const [sid, entry] of entries) {
      disposePeerEntry(sid, entry);
    }
    signalQueuesRef.current.clear();
    processedSignalsRef.current.clear();
    setRemoteStreams({});
    setConnectionIssue(null);
  }, [disposePeerEntry]);

  const stopAllLocalMedia = useCallback(() => {
    if (cameraStreamRef.current) {
      for (const t of cameraStreamRef.current.getTracks()) t.stop();
      cameraStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      for (const t of screenStreamRef.current.getTracks()) t.stop();
      screenStreamRef.current = null;
    }
    setCameraOn(false);
    setMicOn(false);
    setScreenSharing(false);
    setLocalDisplayStream(null);
    void syncAllPeersWithLocalMedia(null);
  }, [syncAllPeersWithLocalMedia]);

  // Sync panelist media badges to Firestore so UI tiles reflect live cam/mic/screen status
  useEffect(() => {
    if (!devotionalId || !isLive || !isBroadcaster || !myUid) return;
    void updateDevotionalPanelistMedia({
      devotionalId,
      uid: myUid,
      sessionId: mySessionId,
      cameraOn,
      micOn,
      screenSharing,
    });
  }, [devotionalId, isLive, isBroadcaster, myUid, mySessionId, cameraOn, micOn, screenSharing]);

  // Manage outgoing peer connections for broadcasters
  useEffect(() => {
    if (!devotionalId || !isLive) {
      closeAllPeers();
      return;
    }

    if (!isBroadcaster) {
      const activeIds = new Set(activeBroadcasters.map((b) => b.sessionId));
      Array.from(peersRef.current.entries()).forEach(([sid, entry]) => {
        if (!activeIds.has(sid)) {
          disposePeerEntry(sid, entry);
        }
      });
      return;
    }

    const desiredPeers = new Map<string, 'host' | 'panelist' | 'viewer'>();
    for (const b of activeBroadcasters) desiredPeers.set(b.sessionId, b.role);
    for (const v of activeViewers) desiredPeers.set(v.sessionId, 'viewer');

    Array.from(peersRef.current.entries()).forEach(([sid, entry]) => {
      if (!desiredPeers.has(sid)) {
        disposePeerEntry(sid, entry);
      }
    });

    desiredPeers.forEach((role, sid) => {
      if (!peersRef.current.has(sid)) {
        const entry = createPeerEntry(sid, role);
        const shouldInitiate = role === 'viewer' || mySessionId < sid;
        if (shouldInitiate) {
          void renegotiatePeer(entry);
        }
      }
    });
  }, [
    devotionalId,
    isLive,
    isBroadcaster,
    activeBroadcasters,
    activeViewers,
    mySessionId,
    createPeerEntry,
    renegotiatePeer,
    closeAllPeers,
    disposePeerEntry,
  ]);

  // Listen to incoming WebRTC signals addressed to mySessionId
  useEffect(() => {
    if (!devotionalId || !isLive) return;

    const handleSignal = async (sig: DevotionalSignal) => {
      if (processedSignalsRef.current.has(sig.id)) return;
      processedSignalsRef.current.add(sig.id);

      const remotePresence = activePresencesRef.current.find(
        (p) => p.sessionId === sig.fromSessionId
      );
      const remoteRole = remotePresence?.role || sig.fromRole;
      const entry =
        peersRef.current.get(sig.fromSessionId) ||
        createPeerEntry(sig.fromSessionId, remoteRole);

      const pc = entry.pc;
      if (pc.signalingState === 'closed') return;

      try {
        if (sig.kind === 'offer') {
          const desc = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
          const polite = !isBroadcaster || mySessionId > sig.fromSessionId;
          const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
          entry.ignoreOffer = !polite && offerCollision;
          if (entry.ignoreOffer) return;

          await pc.setRemoteDescription(new RTCSessionDescription(desc));
          for (const cand of entry.pendingIce) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          entry.pendingIce = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendDevotionalSignal({
            devotionalId,
            fromSessionId: mySessionId,
            toSessionId: sig.fromSessionId,
            fromUid: myUidRef.current,
            fromRole: myRoleRef.current,
            kind: 'answer',
            payload: JSON.stringify(pc.localDescription),
            onError: handleSignalError,
          });
        } else if (sig.kind === 'answer') {
          if (pc.signalingState === 'have-local-offer') {
            const desc = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
            await pc.setRemoteDescription(new RTCSessionDescription(desc));
            for (const cand of entry.pendingIce) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            entry.pendingIce = [];
            if (entry.needsNegotiation && (pc.signalingState as RTCSignalingState) === 'stable') {
              const pendingRestart = entry.pendingIceRestart;
              entry.needsNegotiation = false;
              entry.pendingIceRestart = false;
              void renegotiatePeer(entry, pendingRestart);
            }
          }
        } else if (sig.kind === 'ice') {
          const cand = JSON.parse(sig.payload) as RTCIceCandidateInit;
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            entry.pendingIce.push(cand);
          }
        }
      } catch {
        // Ignore transient SDP race
      } finally {
        if (isBroadcaster) {
          void deleteDevotionalSignal(devotionalId, sig.id);
        }
      }
    };

    const unsub = subscribeToIncomingDevotionalSignals({
      devotionalId,
      mySessionId,
      onSignal: (sig) => {
        const key = sig.fromSessionId;
        const prevQueue = signalQueuesRef.current.get(key) || Promise.resolve();
        const nextQueue = prevQueue
          .then(() => handleSignal(sig))
          .catch(() => {});
        signalQueuesRef.current.set(key, nextQueue);
      },
      onError: handleSignalError,
    });

    return () => {
      unsub();
    };
  }, [devotionalId, isLive, mySessionId, isBroadcaster, createPeerEntry, renegotiatePeer, handleSignalError]);

  // Teardown on unmount or session end
  useEffect(() => {
    if (!isLive) {
      stopAllLocalMedia();
      closeAllPeers();
    }
  }, [isLive, stopAllLocalMedia, closeAllPeers]);

  useEffect(() => {
    return () => {
      stopAllLocalMedia();
      closeAllPeers();
    };
  }, [stopAllLocalMedia, closeAllPeers]);

  const toggleCamera = useCallback(async () => {
    if (!isBroadcaster) return;
    setMediaError(null);
    try {
      if (cameraOn) {
        if (cameraStreamRef.current) {
          for (const t of cameraStreamRef.current.getVideoTracks()) {
            t.stop();
            cameraStreamRef.current.removeTrack(t);
          }
          if (cameraStreamRef.current.getTracks().length === 0) {
            cameraStreamRef.current = null;
          }
        }
        setCameraOn(false);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Tu navegador no admite acceso a cámara en este contexto seguro.');
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
            audio: false,
          });
        } catch (primaryErr) {
          const primaryName = primaryErr instanceof DOMException ? primaryErr.name : '';
          if (primaryName === 'OverconstrainedError' || primaryName === 'AbortError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw primaryErr;
          }
        }

        if (!cameraStreamRef.current) {
          cameraStreamRef.current = stream;
        } else {
          for (const oldV of cameraStreamRef.current.getVideoTracks()) {
            oldV.stop();
            cameraStreamRef.current.removeTrack(oldV);
          }
          for (const newV of stream.getVideoTracks()) {
            cameraStreamRef.current.addTrack(newV);
          }
        }

        setCameraOn(true);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
        peersRef.current.forEach((entry) => {
          void renegotiatePeer(entry);
        });
      }
    } catch (err) {
      setMediaError(formatMediaDeviceError('camera', err));
    }
  }, [isBroadcaster, cameraOn, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  const toggleMic = useCallback(async () => {
    if (!isBroadcaster) return;
    setMediaError(null);
    try {
      if (micOn) {
        if (cameraStreamRef.current) {
          for (const t of cameraStreamRef.current.getAudioTracks()) {
            t.stop();
            cameraStreamRef.current.removeTrack(t);
          }
          if (cameraStreamRef.current.getTracks().length === 0) {
            cameraStreamRef.current = null;
          }
        }
        setMicOn(false);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Tu navegador no admite micrófono en este contexto seguro.');
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        } catch (primaryErr) {
          const primaryName = primaryErr instanceof DOMException ? primaryErr.name : '';
          if (primaryName === 'OverconstrainedError' || primaryName === 'AbortError') {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          } else {
            throw primaryErr;
          }
        }

        if (!cameraStreamRef.current) {
          cameraStreamRef.current = stream;
        } else {
          for (const oldA of cameraStreamRef.current.getAudioTracks()) {
            oldA.stop();
            cameraStreamRef.current.removeTrack(oldA);
          }
          for (const newA of stream.getAudioTracks()) {
            cameraStreamRef.current.addTrack(newA);
          }
        }
        setMicOn(true);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
        peersRef.current.forEach((entry) => {
          void renegotiatePeer(entry);
        });
      }
    } catch (err) {
      setMediaError(formatMediaDeviceError('microphone', err));
    }
  }, [isBroadcaster, micOn, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  const toggleScreenShare = useCallback(async () => {
    if (!isBroadcaster) return;
    setMediaError(null);
    try {
      if (screenSharing) {
        if (screenStreamRef.current) {
          for (const t of screenStreamRef.current.getTracks()) t.stop();
          screenStreamRef.current = null;
        }
        setScreenSharing(false);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
      } else {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error('Tu navegador no permite compartir pantalla desde esta vista.');
        }
        const display = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        const vTrack = display.getVideoTracks()[0];
        if (vTrack) {
          vTrack.onended = () => {
            screenStreamRef.current = null;
            setScreenSharing(false);
            const next = rebuildLocalDisplayStream();
            void syncAllPeersWithLocalMedia(next);
          };
        }
        screenStreamRef.current = display;
        setScreenSharing(true);
        const combined = rebuildLocalDisplayStream();
        await syncAllPeersWithLocalMedia(combined);
        peersRef.current.forEach((entry) => {
          void renegotiatePeer(entry);
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.toLowerCase().includes('permission denied') && !msg.toLowerCase().includes('cancel')) {
        setMediaError('No se pudo compartir la pantalla en este momento.');
      }
    }
  }, [isBroadcaster, screenSharing, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  return {
    cameraOn,
    micOn,
    screenSharing,
    mediaError,
    connectionIssue,
    localStream: localDisplayStream,
    remoteStreams,
    remoteMediaTick,
    toggleCamera,
    toggleMic,
    toggleScreenShare,
    stopAllLocalMedia,
    clearMediaError: () => setMediaError(null),
    clearConnectionIssue: () => setConnectionIssue(null),
  };
}
