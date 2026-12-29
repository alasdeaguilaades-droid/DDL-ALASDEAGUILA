import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteDevotionalSignal,
  sendDevotionalSignal,
  subscribeToIncomingDevotionalSignals,
  updateDevotionalPanelistMedia,
} from '../firebase/ddlService';
import { DevotionalPresence, DevotionalSignal } from '../types/ddl';

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function getClientEnvTurnServers(): RTCIceServer[] {
  const rawUrls = (import.meta.env.VITE_TURN_URLS as string | undefined) || '';
  const username = (import.meta.env.VITE_TURN_USERNAME as string | undefined) || '';
  const credential = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined) || '';
  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u.startsWith('turn:') || u.startsWith('turns:') || u.startsWith('stun:'));
  if (urls.length === 0 || !username || !credential) return [];
  return [{ urls, username, credential }];
}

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

function isInAppBrowser(): boolean {
  try {
    const ua = navigator.userAgent || '';
    return /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|BytedanceWebview|TikTok|;\s*wv\)/i.test(
      ua
    );
  } catch {
    return false;
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const lowerMsg = (err instanceof Error ? err.message : '').toLowerCase();
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    lowerMsg.includes('permission denied') ||
    lowerMsg.includes('not allowed')
  );
}

function isNotFoundError(err: unknown): boolean {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  return name === 'NotFoundError' || name === 'DevicesNotFoundError';
}

function isHardwareBusyError(err: unknown): boolean {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  return name === 'NotReadableError' || name === 'TrackStartError';
}

type LegacyNavigator = Navigator & {
  getUserMedia?: (
    constraints: MediaStreamConstraints,
    success: (stream: MediaStream) => void,
    error: (err: unknown) => void
  ) => void;
  webkitGetUserMedia?: LegacyNavigator['getUserMedia'];
  mozGetUserMedia?: LegacyNavigator['getUserMedia'];
};

function requestUserMediaRaw(constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }
  const nav = (typeof navigator !== 'undefined' ? navigator : null) as LegacyNavigator | null;
  const legacyGetUserMedia =
    nav?.getUserMedia || nav?.webkitGetUserMedia || nav?.mozGetUserMedia || null;
  if (legacyGetUserMedia) {
    return new Promise<MediaStream>((resolve, reject) => {
      legacyGetUserMedia.call(nav, constraints, resolve, reject);
    });
  }
  const err = new Error('UNSUPPORTED_MEDIA_DEVICES');
  err.name = 'NotSupportedError';
  return Promise.reject(err);
}

function requestUserMediaWithTimeout(
  constraints: MediaStreamConstraints,
  timeoutMs: number = 15000
): Promise<MediaStream> {
  return new Promise<MediaStream>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error(`La solicitud tardó más de ${Math.round(timeoutMs / 1000)} segundos.`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);

    requestUserMediaRaw(constraints).then(
      (stream) => {
        clearTimeout(timer);
        if (settled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        settled = true;
        resolve(stream);
      },
      (err) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        reject(err);
      }
    );
  });
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireCameraStream(): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
      audio: false,
    },
    { video: { facingMode: 'user' }, audio: false },
    { video: true, audio: false },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      const stream = await requestUserMediaWithTimeout(attempts[i], 15000);
      if (stream.getVideoTracks().some((t) => t.readyState === 'live')) {
        return stream;
      }
      stream.getTracks().forEach((t) => t.stop());
      const noTrackErr = new Error('La cámara no entregó imagen activa.');
      noTrackErr.name = 'TrackStartError';
      lastErr = noTrackErr;
    } catch (err) {
      lastErr = err;
      if (isPermissionDeniedError(err) || isNotFoundError(err)) {
        throw err;
      }
      const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
      if (name === 'NotSupportedError' || name === 'TimeoutError') {
        throw err;
      }
      if (isHardwareBusyError(err)) {
        await delayMs(280);
      }
    }
  }
  throw lastErr || new Error('No se pudo activar la cámara.');
}

async function acquireMicStream(): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    },
    { audio: true, video: false },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      const stream = await requestUserMediaWithTimeout(attempts[i], 15000);
      if (stream.getAudioTracks().some((t) => t.readyState === 'live')) {
        return stream;
      }
      stream.getTracks().forEach((t) => t.stop());
      const noTrackErr = new Error('El micrófono no entregó señal de audio.');
      noTrackErr.name = 'TrackStartError';
      lastErr = noTrackErr;
    } catch (err) {
      lastErr = err;
      if (isPermissionDeniedError(err) || isNotFoundError(err)) {
        throw err;
      }
      const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
      if (name === 'NotSupportedError' || name === 'TimeoutError') {
        throw err;
      }
      if (isHardwareBusyError(err)) {
        await delayMs(280);
      }
    }
  }
  throw lastErr || new Error('No se pudo activar el micrófono.');
}

function formatMediaDeviceError(kind: 'camera' | 'microphone', err: unknown): string {
  const label = kind === 'camera' ? 'la cámara' : 'el micrófono';
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : '';
  const inApp = isInAppBrowser();

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return `Este navegador no permite activar ${label} porque la dirección no es segura (HTTPS). Ábrela desde https://ddl-alasdeaguila.vercel.app en Google Chrome.`;
  }

  if (name === 'NotSupportedError' || msg === 'UNSUPPORTED_MEDIA_DEVICES') {
    return inApp
      ? `El navegador interno (ej. WhatsApp/Facebook) bloquea ${label}. Toca el menú (⋮) y elige "Abrir en Chrome" o en tu navegador principal.`
      : `Este navegador no admite activar ${label} aquí. Abre la aplicación en Google Chrome actualizado.`;
  }

  if (name === 'TimeoutError') {
    return `${label === 'la cámara' ? 'La cámara' : 'El micrófono'} tardó demasiado en responder en este celular. Cierra otras apps en segundo plano, recarga la página o reinicia el navegador y vuelve a intentar.`;
  }

  if (isPermissionDeniedError(err)) {
    if (isFeatureBlockedByPolicy(kind)) {
      return `El acceso a ${label} está bloqueado por la vista embebida actual. Abre la aplicación directamente en una pestaña de Google Chrome y autoriza el permiso.`;
    }
    if (inApp) {
      return `El navegador interno de la app bloqueó ${label} aunque Chrome tenga permiso. Toca el menú (⋮) y selecciona "Abrir en Chrome".`;
    }
    return `El navegador bloqueó ${label}. Revisa en Ajustes del celular → Aplicaciones → Chrome → Permisos (y en el ícono de candado junto a la dirección web) que esté en "Permitir", luego recarga la página.`;
  }

  if (isHardwareBusyError(err)) {
    return `No se pudo iniciar ${label} porque otra aplicación o pestaña la está ocupando (o el sistema del celular la dejó trabada). Cierra apps como WhatsApp/Meet/Cámara, bloquea/desbloquea el celular o reinicia Chrome e inténtalo de nuevo.`;
  }

  if (isNotFoundError(err)) {
    return `No se encontró ${kind === 'camera' ? 'ninguna cámara' : 'ningún micrófono'} disponible en este dispositivo.`;
  }

  const codeHint = name ? ` (${name})` : '';
  return msg
    ? `No se pudo activar ${label}${codeHint}: ${msg}`
    : `No se pudo acceder a ${label} del dispositivo${codeHint}.`;
}

type ExtendedRtpEncoding = RTCRtpEncodingParameters & {
  priority?: 'very-low' | 'low' | 'medium' | 'high';
  networkPriority?: 'very-low' | 'low' | 'medium' | 'high';
};

function applySenderEncodingParams(
  sender: RTCRtpSender,
  kind: 'audio' | 'video',
  isScreen: boolean = false
) {
  if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
    return;
  }
  if (!sender.track) return;
  try {
    const params = sender.getParameters();
    // Never synthesize encodings before SDP negotiation has populated them
    if (!params.encodings || params.encodings.length === 0) {
      return;
    }
    const enc = params.encodings[0] as ExtendedRtpEncoding;
    if (kind === 'audio') {
      enc.maxBitrate = 48_000;
      if ('priority' in enc) enc.priority = 'high';
      if ('networkPriority' in enc) enc.networkPriority = 'high';
    } else if (isScreen) {
      enc.maxBitrate = 650_000;
      enc.maxFramerate = 12;
      if ('priority' in enc) enc.priority = 'medium';
      if ('networkPriority' in enc) enc.networkPriority = 'medium';
    } else {
      enc.maxBitrate = 380_000;
      enc.maxFramerate = 24;
      if ('priority' in enc) enc.priority = 'low';
      if ('networkPriority' in enc) enc.networkPriority = 'low';
    }
    void sender.setParameters(params).catch(() => {});
  } catch {
    // Ignore unsupported encoding parameter fields on older mobile browsers
  }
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
  failedTimer: ReturnType<typeof setTimeout> | null;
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
  const [cameraBusy, setCameraBusy] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [connectionIssue, setConnectionIssue] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteMediaTick, setRemoteMediaTick] = useState(0);
  const [iceServersReady, setIceServersReady] = useState(false);
  const [turnConfigured, setTurnConfigured] = useState<boolean | null>(null);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraBusyRef = useRef(false);
  const micBusyRef = useRef(false);
  const [localDisplayStream, setLocalDisplayStream] = useState<MediaStream | null>(null);

  const iceServersRef = useRef<RTCIceServer[]>([...getClientEnvTurnServers(), ...DEFAULT_STUN_SERVERS]);
  const turnConfiguredRef = useRef<boolean | null>(null);
  turnConfiguredRef.current = turnConfigured;
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const signalQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const prevSessionIdRef = useRef<string>(mySessionId);
  const mediaTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMediaTickAtRef = useRef<number>(0);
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

  // Fetch ephemeral TURN relay credentials from /api/turn-credentials before opening peer connections
  useEffect(() => {
    if (!isLive || !devotionalId) {
      setIceServersReady(false);
      return;
    }

    let cancelled = false;
    const envTurn = getClientEnvTurnServers();
    if (envTurn.length > 0) {
      iceServersRef.current = [...envTurn, ...DEFAULT_STUN_SERVERS];
      setTurnConfigured(true);
    }

    const loadTurnCredentials = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch('/api/turn-credentials', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            iceServers?: RTCIceServer[];
            turnConfigured?: boolean;
          };
          if (!cancelled && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
            const combined = [...envTurn, ...data.iceServers, ...DEFAULT_STUN_SERVERS];
            iceServersRef.current = combined;
            setTurnConfigured(Boolean(data.turnConfigured) || envTurn.length > 0);
          } else if (!cancelled && envTurn.length === 0) {
            setTurnConfigured(false);
          }
        } else if (!cancelled && envTurn.length === 0) {
          setTurnConfigured(false);
        }
      } catch {
        if (!cancelled && envTurn.length === 0) {
          setTurnConfigured(false);
        }
      } finally {
        clearTimeout(timer);
        if (!cancelled) {
          setIceServersReady(true);
        }
      }
    };

    void loadTurnCredentials();
    return () => {
      cancelled = true;
    };
  }, [isLive, devotionalId]);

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

  const syncTrackToPeer = useCallback(async (entry: PeerEntry, stream: MediaStream | null): Promise<boolean> => {
    const pc = entry.pc;
    if (pc.signalingState === 'closed') return false;

    const desiredVideo = stream?.getVideoTracks()[0] ?? null;
    const desiredAudio = stream?.getAudioTracks()[0] ?? null;
    const desiredDirection: RTCRtpTransceiverDirection =
      entry.remoteRole === 'viewer' ? 'sendonly' : 'sendrecv';
    const isScreenVideo = Boolean(
      desiredVideo && screenStreamRef.current?.getVideoTracks().some((t) => t.id === desiredVideo.id)
    );

    const transceivers = pc.getTransceivers();
    const findTransceiver = (kind: 'video' | 'audio', fallbackMid: string) =>
      transceivers.find(
        (t) =>
          t.mid !== null &&
          (t.sender.track?.kind === kind ||
            t.receiver.track?.kind === kind ||
            (t.mid === fallbackMid && !t.sender.track && !t.receiver.track))
      ) ||
      transceivers.find(
        (t) =>
          t.sender.track?.kind === kind ||
          t.receiver.track?.kind === kind ||
          (t.mid === fallbackMid && !t.sender.track && !t.receiver.track)
      );
    const videoTransceiver = findTransceiver('video', '0');
    const audioTransceiver = findTransceiver('audio', '1');

    const ensureDirection = (t: RTCRtpTransceiver): boolean => {
      const needsUpdate =
        t.direction !== 'stopped' &&
        (t.direction !== desiredDirection ||
          (t.currentDirection !== null &&
            t.currentDirection !== undefined &&
            t.currentDirection !== 'stopped' &&
            t.currentDirection !== desiredDirection));
      if (needsUpdate && t.direction !== desiredDirection) {
        try {
          t.direction = desiredDirection;
        } catch {
          // Ignore browsers disallowing direction updates in current state
        }
      }
      return needsUpdate;
    };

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

    const applySafeIfConnected = (sender: RTCRtpSender, kind: 'audio' | 'video', isScreen: boolean) => {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        applySenderEncodingParams(sender, kind, isScreen);
      }
    };

    let needsRenegotiation = false;

    if (desiredVideo) {
      if (videoTransceiver) {
        const hadTrack = Boolean(videoTransceiver.sender.track);
        const trackChanged = videoTransceiver.sender.track?.id !== desiredVideo.id;
        const dirChanged = ensureDirection(videoTransceiver);
        await videoTransceiver.sender.replaceTrack(desiredVideo).catch(() => {});
        setSenderStreamsSafe(videoTransceiver.sender, stream);
        applySafeIfConnected(videoTransceiver.sender, 'video', isScreenVideo);
        if (!hadTrack || trackChanged || dirChanged) {
          needsRenegotiation = true;
        }
      } else if (stream) {
        pc.addTrack(desiredVideo, stream);
        needsRenegotiation = true;
      }
    } else if (videoTransceiver && videoTransceiver.sender.track) {
      await videoTransceiver.sender.replaceTrack(null).catch(() => {});
    }

    if (desiredAudio) {
      if (audioTransceiver) {
        const hadTrack = Boolean(audioTransceiver.sender.track);
        const dirChanged = ensureDirection(audioTransceiver);
        await audioTransceiver.sender.replaceTrack(desiredAudio).catch(() => {});
        setSenderStreamsSafe(audioTransceiver.sender, stream);
        applySafeIfConnected(audioTransceiver.sender, 'audio', false);
        if (!hadTrack || dirChanged) {
          needsRenegotiation = true;
        }
      } else if (stream) {
        pc.addTrack(desiredAudio, stream);
        needsRenegotiation = true;
      }
    } else if (audioTransceiver && audioTransceiver.sender.track) {
      await audioTransceiver.sender.replaceTrack(null).catch(() => {});
    }

    return needsRenegotiation;
  }, []);

  const syncAllPeersWithLocalMedia = useCallback(
    async (stream: MediaStream | null): Promise<boolean> => {
      const tasks: Promise<boolean>[] = [];
      peersRef.current.forEach((entry) => {
        tasks.push(syncTrackToPeer(entry, stream));
      });
      const results = await Promise.all(tasks);
      return results.some(Boolean);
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

  const scheduleMediaTick = useCallback(() => {
    const now = Date.now();
    const minIntervalMs = 250;
    const elapsed = now - lastMediaTickAtRef.current;
    if (elapsed >= minIntervalMs) {
      lastMediaTickAtRef.current = now;
      if (mediaTickTimerRef.current) {
        clearTimeout(mediaTickTimerRef.current);
        mediaTickTimerRef.current = null;
      }
      setRemoteMediaTick((n) => n + 1);
    } else if (!mediaTickTimerRef.current) {
      mediaTickTimerRef.current = setTimeout(() => {
        mediaTickTimerRef.current = null;
        lastMediaTickAtRef.current = Date.now();
        setRemoteMediaTick((n) => n + 1);
      }, minIntervalMs - elapsed);
    }
  }, []);

  const publishMergedRemoteTrack = useCallback(
    (remoteSessionId: string, track: MediaStreamTrack) => {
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

      track.onunmute = scheduleMediaTick;
      track.onmute = scheduleMediaTick;
      track.onended = scheduleMediaTick;

      if (streamIsNew || trackListChanged) {
        const nextStream = new MediaStream(targetStream.getTracks());
        remoteStreamsRef.current.set(remoteSessionId, nextStream);
        setRemoteStreams((prev) => ({
          ...prev,
          [remoteSessionId]: nextStream,
        }));
      }
      scheduleMediaTick();
    },
    [scheduleMediaTick]
  );

  const disposePeerEntry = useCallback((sid: string, entry: PeerEntry) => {
    if (entry.disconnectTimer) {
      clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    if (entry.failedTimer) {
      clearTimeout(entry.failedTimer);
      entry.failedTimer = null;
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
    (
      remoteSessionId: string,
      remoteRole: 'host' | 'panelist' | 'viewer',
      isAnswerer: boolean = false
    ): PeerEntry => {
      const existing = peersRef.current.get(remoteSessionId);
      if (existing && existing.pc.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: myRoleRef.current === 'viewer' ? 0 : 2,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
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
        failedTimer: null,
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
          if (entry.failedTimer) {
            clearTimeout(entry.failedTimer);
            entry.failedTimer = null;
          }
          if (myRoleRef.current === 'host' || myRoleRef.current === 'panelist') {
            for (const sender of pc.getSenders()) {
              if (sender.track?.kind === 'audio') {
                applySenderEncodingParams(sender, 'audio', false);
              } else if (sender.track?.kind === 'video') {
                const isScreen = Boolean(
                  screenStreamRef.current?.getVideoTracks().some((t) => t.id === sender.track?.id)
                );
                applySenderEncodingParams(sender, 'video', isScreen);
              }
            }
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
            }, 3500);
          }
          return;
        }

        if (connState === 'failed' || iceState === 'failed') {
          if (myRoleRef.current === 'host' || myRoleRef.current === 'panelist') {
            if (entry.iceRetryCount < 3) {
              entry.iceRetryCount += 1;
              void renegotiatePeer(entry, true);
            } else if (!entry.failedTimer) {
              entry.failedTimer = setTimeout(() => {
                entry.failedTimer = null;
                if (
                  pc.signalingState !== 'closed' &&
                  (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed')
                ) {
                  setConnectionIssue(
                    turnConfiguredRef.current
                      ? 'Se perdió la conexión de audio/video con uno de los panelistas. Pulsa "Reconectar sala".'
                      : 'No hay conexión directa con uno de los panelistas sin servidor puente (TURN). Pulsa "Reconectar sala".'
                  );
                }
              }, 2000);
            }
          } else if (!entry.failedTimer) {
            entry.failedTimer = setTimeout(() => {
              entry.failedTimer = null;
              if (
                pc.signalingState !== 'closed' &&
                (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed')
              ) {
                setConnectionIssue(
                  turnConfiguredRef.current
                    ? 'No se pudo establecer el enlace de video/audio en esta red. Pulsa "Reintentar audio y video".'
                    : 'Esta red bloquea la conexión directa entre redes distintas sin servidor puente (TURN). Pulsa "Reintentar audio y video" o configura el servidor TURN.'
                );
              }
            }, 2500);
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
        // Only the offerer adds transceivers up front. Answerers MUST wait for setRemoteDescription(offer)
        // so the peer connection keeps exactly 2 matched transceivers (video + audio) instead of 4.
        if (!isAnswerer) {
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
        }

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
      for (const t of cameraStreamRef.current.getTracks()) {
        t.onended = null;
        t.stop();
      }
      cameraStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      for (const t of screenStreamRef.current.getTracks()) {
        t.onended = null;
        t.stop();
      }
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

  // Reset all peer connections cleanly whenever mySessionId changes (e.g. manual reconnect)
  useEffect(() => {
    if (prevSessionIdRef.current !== mySessionId) {
      prevSessionIdRef.current = mySessionId;
      closeAllPeers();
    }
  }, [mySessionId, closeAllPeers]);

  // Manage outgoing peer connections for broadcasters (wait for TURN/STUN config first)
  useEffect(() => {
    if (!devotionalId || !isLive) {
      closeAllPeers();
      return;
    }
    if (!iceServersReady) return;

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
    iceServersReady,
    isBroadcaster,
    activeBroadcasters,
    activeViewers,
    mySessionId,
    createPeerEntry,
    renegotiatePeer,
    closeAllPeers,
    disposePeerEntry,
  ]);

  // Surface a retry prompt if a viewer stays connected to the room with no live media peer after 12s
  useEffect(() => {
    if (!devotionalId || !isLive || !iceServersReady || isBroadcaster) return;
    if (activeBroadcasters.length === 0) return;

    const timer = setTimeout(() => {
      let hasConnectedPeer = false;
      peersRef.current.forEach((entry) => {
        if (
          entry.pc.connectionState === 'connected' ||
          entry.pc.iceConnectionState === 'connected' ||
          entry.pc.iceConnectionState === 'completed'
        ) {
          hasConnectedPeer = true;
        }
      });
      if (!hasConnectedPeer) {
        setConnectionIssue((prev) =>
          prev ||
          (turnConfiguredRef.current
            ? 'Aún no llega la señal de video y audio del anfitrión. Pulsa "Reintentar audio y video".'
            : 'No se pudo conectar el video/audio entre redes distintas sin servidor puente (TURN). Pulsa "Reintentar audio y video" o configura TURN en Vercel.')
        );
      }
    }, 12_000);

    return () => clearTimeout(timer);
  }, [devotionalId, isLive, iceServersReady, isBroadcaster, activeBroadcasters.length, mySessionId]);

  // Listen to incoming WebRTC signals addressed to mySessionId
  useEffect(() => {
    if (!devotionalId || !isLive || !iceServersReady) return;

    const handleSignal = async (sig: DevotionalSignal) => {
      if (processedSignalsRef.current.has(sig.id)) return;
      processedSignalsRef.current.add(sig.id);

      const remotePresence = activePresencesRef.current.find(
        (p) => p.sessionId === sig.fromSessionId
      );
      const remoteRole = remotePresence?.role || sig.fromRole;
      const entry =
        peersRef.current.get(sig.fromSessionId) ||
        createPeerEntry(sig.fromSessionId, remoteRole, sig.kind === 'offer');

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
          // Ensure broadcasters attach their latest local cam/mic onto the exact matched sendrecv transceivers
          // created by the remote offer BEFORE generating the answer (prevents 1-way audio/video after glare).
          if (isBroadcaster) {
            await syncTrackToPeer(entry, getCurrentCombinedStream());
          }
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
  }, [
    devotionalId,
    isLive,
    iceServersReady,
    mySessionId,
    isBroadcaster,
    createPeerEntry,
    renegotiatePeer,
    syncTrackToPeer,
    getCurrentCombinedStream,
    handleSignalError,
  ]);

  // Teardown on unmount or session end
  useEffect(() => {
    if (!isLive) {
      stopAllLocalMedia();
      closeAllPeers();
    }
  }, [isLive, stopAllLocalMedia, closeAllPeers]);

  useEffect(() => {
    return () => {
      if (mediaTickTimerRef.current) {
        clearTimeout(mediaTickTimerRef.current);
        mediaTickTimerRef.current = null;
      }
      stopAllLocalMedia();
      closeAllPeers();
    };
  }, [stopAllLocalMedia, closeAllPeers]);

  const toggleCamera = useCallback(async () => {
    if (!isBroadcaster || cameraBusyRef.current) return;
    cameraBusyRef.current = true;
    setCameraBusy(true);
    setMediaError(null);
    try {
      if (cameraOn) {
        if (cameraStreamRef.current) {
          for (const t of cameraStreamRef.current.getVideoTracks()) {
            t.onended = null;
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
        const stream = await acquireCameraStream();

        if (!cameraStreamRef.current) {
          cameraStreamRef.current = stream;
        } else {
          for (const oldV of cameraStreamRef.current.getVideoTracks()) {
            oldV.onended = null;
            oldV.stop();
            cameraStreamRef.current.removeTrack(oldV);
          }
        }
        for (const newV of stream.getVideoTracks()) {
          newV.onended = () => {
            if (cameraStreamRef.current) {
              cameraStreamRef.current.removeTrack(newV);
              if (cameraStreamRef.current.getTracks().length === 0) {
                cameraStreamRef.current = null;
              }
            }
            setCameraOn(false);
            setMediaError('El dispositivo detuvo la cámara inesperadamente. Pulsa "Activar Cámara" para retomarla.');
            const next = rebuildLocalDisplayStream();
            void syncAllPeersWithLocalMedia(next);
          };
          if (cameraStreamRef.current !== stream) {
            cameraStreamRef.current.addTrack(newV);
          }
        }

        setCameraOn(true);
        const combined = rebuildLocalDisplayStream();
        const needsReneg = await syncAllPeersWithLocalMedia(combined);
        if (needsReneg) {
          peersRef.current.forEach((entry) => {
            void renegotiatePeer(entry);
          });
        }
      }
    } catch (err) {
      setMediaError(formatMediaDeviceError('camera', err));
    } finally {
      cameraBusyRef.current = false;
      setCameraBusy(false);
    }
  }, [isBroadcaster, cameraOn, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  const toggleMic = useCallback(async () => {
    if (!isBroadcaster || micBusyRef.current) return;
    micBusyRef.current = true;
    setMicBusy(true);
    setMediaError(null);
    try {
      if (micOn) {
        if (cameraStreamRef.current) {
          for (const t of cameraStreamRef.current.getAudioTracks()) {
            t.onended = null;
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
        const stream = await acquireMicStream();

        if (!cameraStreamRef.current) {
          cameraStreamRef.current = stream;
        } else {
          for (const oldA of cameraStreamRef.current.getAudioTracks()) {
            oldA.onended = null;
            oldA.stop();
            cameraStreamRef.current.removeTrack(oldA);
          }
        }
        for (const newA of stream.getAudioTracks()) {
          newA.onended = () => {
            if (cameraStreamRef.current) {
              cameraStreamRef.current.removeTrack(newA);
              if (cameraStreamRef.current.getTracks().length === 0) {
                cameraStreamRef.current = null;
              }
            }
            setMicOn(false);
            setMediaError('El dispositivo detuvo el micrófono inesperadamente. Pulsa "Activar Micrófono" para retomarlo.');
            const next = rebuildLocalDisplayStream();
            void syncAllPeersWithLocalMedia(next);
          };
          if (cameraStreamRef.current !== stream) {
            cameraStreamRef.current.addTrack(newA);
          }
        }
        setMicOn(true);
        const combined = rebuildLocalDisplayStream();
        const needsReneg = await syncAllPeersWithLocalMedia(combined);
        if (needsReneg) {
          peersRef.current.forEach((entry) => {
            void renegotiatePeer(entry);
          });
        }
      }
    } catch (err) {
      setMediaError(formatMediaDeviceError('microphone', err));
    } finally {
      micBusyRef.current = false;
      setMicBusy(false);
    }
  }, [isBroadcaster, micOn, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  const toggleScreenShare = useCallback(async (): Promise<boolean> => {
    if (!isBroadcaster) return false;
    setMediaError(null);
    try {
      if (screenSharing) {
        if (screenStreamRef.current) {
          for (const t of screenStreamRef.current.getTracks()) t.stop();
          screenStreamRef.current = null;
        }
        setScreenSharing(false);
        const combined = rebuildLocalDisplayStream();
        const needsReneg = await syncAllPeersWithLocalMedia(combined);
        if (needsReneg) {
          peersRef.current.forEach((entry) => {
            void renegotiatePeer(entry);
          });
        }
        return true;
      }

      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('Tu navegador no permite compartir pantalla desde esta vista.');
      }
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const vTrack = display.getVideoTracks()[0];
      if (!vTrack) {
        for (const t of display.getTracks()) t.stop();
        throw new Error('No se recibió señal de video de la pantalla seleccionada.');
      }
      if ('contentHint' in vTrack) {
        vTrack.contentHint = 'detail';
      }
      vTrack.onended = () => {
        screenStreamRef.current = null;
        setScreenSharing(false);
        const next = rebuildLocalDisplayStream();
        void syncAllPeersWithLocalMedia(next).then((needsReneg) => {
          if (needsReneg) {
            peersRef.current.forEach((entry) => {
              void renegotiatePeer(entry);
            });
          }
        });
      };
      screenStreamRef.current = display;
      setScreenSharing(true);
      const combined = rebuildLocalDisplayStream();
      const needsReneg = await syncAllPeersWithLocalMedia(combined);
      if (needsReneg) {
        peersRef.current.forEach((entry) => {
          void renegotiatePeer(entry);
        });
      }
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
      const msg = (err instanceof Error ? err.message : '').toLowerCase();
      const userCancelled =
        name === 'AbortError' ||
        (name === 'NotAllowedError' && !msg.includes('policy')) ||
        msg.includes('permission denied') ||
        msg.includes('cancel');
      if (!userCancelled) {
        setMediaError(
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo compartir la pantalla en este momento.'
        );
      }
      return false;
    }
  }, [isBroadcaster, screenSharing, rebuildLocalDisplayStream, syncAllPeersWithLocalMedia, renegotiatePeer]);

  return {
    cameraOn,
    micOn,
    cameraBusy,
    micBusy,
    screenSharing,
    mediaError,
    connectionIssue,
    turnConfigured,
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
