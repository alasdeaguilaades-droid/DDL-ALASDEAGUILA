import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Columns2,
  Copy,
  ExternalLink,
  LayoutGrid,
  Link2,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Play,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  recordDevotionalAttendance,
  sendDevotionalMessageOrEmoji,
  subscribeToDevotionalRoom,
  swapDevotionalStage,
  updateDevotionalRoomSettings,
  upsertDevotionalPresence,
} from '../../firebase/ddlService';
import { useDevotionalWebRTC } from '../../hooks/useDevotionalWebRTC';
import {
  DevotionalMessage,
  DevotionalPanelist,
  DevotionalPresence,
  formatLeadershipLevelLabel,
  normalizeGoogleMeetUrl,
  RELIGIOUS_EMOJIS,
  VALIDATION_LIMITS,
  VirtualDevotional,
} from '../../types/ddl';

interface VirtualDevotionalStageProps {
  devotionalId: string;
  initialDevotional?: VirtualDevotional | null;
  mode: 'host' | 'panelist' | 'viewer';
  viewerUid: string;
  initialDisplayName: string;
  onExit: () => void;
  onEndDevotional?: () => Promise<void>;
  onOpenManagePanelists?: () => void;
  skipInitialAttendanceLog?: boolean;
}

function createUniqueSessionId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}_${Date.now().toString(36)}`.slice(0, 48);
}

interface VideoTilePlayerProps {
  stream: MediaStream | null;
  muted: boolean;
  speakerMuted: boolean;
  autoplayBlocked: boolean;
  audioUnlockTick: number;
  mediaTick?: number;
  hasActiveVideo: boolean;
  name: string;
  subtitle: string;
  role: 'host' | 'panelist';
  micOn: boolean;
  screenSharing: boolean;
  isOnStage: boolean;
  canSwap: boolean;
  large?: boolean;
  fullscreenFit?: boolean;
  onAutoplayBlocked?: () => void;
  onSwapToStage: () => void;
}

interface HiddenRemoteAudioPlayerProps {
  stream: MediaStream | null;
  speakerMuted: boolean;
  autoplayBlocked: boolean;
  audioUnlockTick: number;
  mediaTick?: number;
  onAutoplayBlocked?: () => void;
}

const HiddenRemoteAudioPlayer: React.FC<HiddenRemoteAudioPlayerProps> = ({
  stream,
  speakerMuted,
  autoplayBlocked,
  audioUnlockTick,
  mediaTick = 0,
  onAutoplayBlocked,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const effectiveMuted = speakerMuted || autoplayBlocked;

  const tryPlay = useCallback(
    (force: boolean) => {
      const el = audioRef.current;
      if (!el || !stream) return;
      const hasLiveAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
      if (!hasLiveAudio) return;
      if (!force && !el.paused) return;

      void el.play().catch((err: unknown) => {
        const errName =
          err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' && !effectiveMuted) {
          el.muted = true;
          onAutoplayBlocked?.();
          void el.play().catch(() => {});
        }
      });
    },
    [stream, effectiveMuted, onAutoplayBlocked]
  );

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const srcChanged = el.srcObject !== stream;
    const muteChanged = el.muted !== effectiveMuted;
    if (srcChanged) {
      el.srcObject = stream;
    }
    el.muted = effectiveMuted;
    if (!effectiveMuted) {
      el.volume = 1;
    }

    if (stream && (srcChanged || muteChanged || el.paused)) {
      tryPlay(srcChanged || muteChanged);
    }
  }, [stream, effectiveMuted, audioUnlockTick, mediaTick, tryPlay]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      data-local="false"
      muted={effectiveMuted}
      onCanPlay={() => tryPlay(false)}
      onLoadedMetadata={() => tryPlay(false)}
      className="sr-only"
    />
  );
};

const VideoTilePlayer: React.FC<VideoTilePlayerProps> = ({
  stream,
  muted,
  speakerMuted,
  autoplayBlocked,
  audioUnlockTick,
  mediaTick = 0,
  hasActiveVideo,
  name,
  subtitle,
  role,
  micOn,
  screenSharing,
  isOnStage,
  canSwap,
  large = false,
  fullscreenFit = false,
  onAutoplayBlocked,
  onSwapToStage,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasDecodedFrame, setHasDecodedFrame] = useState(false);
  const effectiveMuted = muted || speakerMuted || autoplayBlocked;

  const videoTrackLive = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && (muted || !t.muted))
  );

  useEffect(() => {
    if (!videoTrackLive) {
      setHasDecodedFrame(false);
    }
  }, [videoTrackLive]);

  const tryPlay = useCallback(
    (force: boolean) => {
      const el = videoRef.current;
      if (!el || !stream) return;
      if (!force && !el.paused) return;

      const hasLiveAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
      void el.play().catch((err: unknown) => {
        const errName =
          err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' && !effectiveMuted && hasLiveAudio) {
          el.muted = true;
          onAutoplayBlocked?.();
          void el.play().catch(() => {});
        }
      });
    },
    [stream, effectiveMuted, onAutoplayBlocked]
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const srcChanged = el.srcObject !== stream;
    const muteChanged = el.muted !== effectiveMuted;
    if (srcChanged) {
      el.srcObject = stream;
    }
    el.muted = effectiveMuted;
    if (!effectiveMuted) {
      el.volume = 1;
    }

    if (stream && (srcChanged || muteChanged || el.paused)) {
      tryPlay(srcChanged || muteChanged);
    }
  }, [stream, effectiveMuted, hasActiveVideo, audioUnlockTick, mediaTick, tryPlay]);

  const showVideoElement = Boolean(
    videoTrackLive && hasActiveVideo && (muted || hasDecodedFrame)
  );
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-[#080D2B] border transition-colors flex flex-col justify-between ${
        isOnStage ? 'border-emerald-500 ring-2 ring-emerald-500/35' : 'border-slate-700/80'
      } ${
        fullscreenFit
          ? 'aspect-video w-full flex-1 min-h-0 max-h-[calc(100vh-110px)] mx-auto'
          : large
            ? 'aspect-video min-h-[280px] sm:min-h-[380px] w-full'
            : 'aspect-video min-h-[170px] w-full'
      }`}
    >
      {/* Unconditionally positioned video layer so overlay badges never clip or shift */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        data-local={muted ? 'true' : 'false'}
        muted={effectiveMuted}
        onCanPlay={() => tryPlay(false)}
        onLoadedMetadata={() => tryPlay(false)}
        onLoadedData={(e) => {
          if (e.currentTarget.videoWidth > 0) setHasDecodedFrame(true);
        }}
        onPlaying={(e) => {
          if (e.currentTarget.videoWidth > 0) setHasDecodedFrame(true);
        }}
        onEmptied={() => setHasDecodedFrame(false)}
        className={`absolute inset-0 w-full h-full ${
          screenSharing ? 'object-contain bg-slate-950' : 'object-cover'
        } ${showVideoElement ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {!showVideoElement && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#0B1136] via-[#111A4D] to-[#080D2B]">
          <div
            className={`rounded-full flex items-center justify-center font-bold text-white border border-white/20 bg-white/10 ${
              large ? 'w-20 h-20 text-2xl' : 'w-12 h-12 text-base'
            }`}
          >
            {initials || 'DDL'}
          </div>
          <div className={`mt-3 font-semibold text-white truncate max-w-[90%] ${large ? 'text-base' : 'text-xs'}`}>
            {name}
          </div>
          <div className="text-[11px] text-blue-200/90 truncate max-w-[90%]">{subtitle}</div>
        </div>
      )}

      {/* Top overlay badges */}
      <div className="relative z-10 p-2.5 flex items-start justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`px-2 py-0.5 text-[10px] font-semibold rounded-md ${
              role === 'host'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-blue-600/90 text-white'
            }`}
          >
            {role === 'host' ? 'Anfitrión' : 'Panelista'}
          </span>
          {screenSharing && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded-md">
              <MonitorUp className="w-3 h-3" />
              Pantalla
            </span>
          )}
          {isOnStage && (
            <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 rounded-md">
              En Escenario
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <span
            className={`p-1.5 rounded-md ${
              micOn ? 'bg-emerald-600/90 text-white' : 'bg-slate-900/80 text-slate-300'
            }`}
            title={micOn ? 'Micrófono activo' : 'Micrófono silenciado'}
          >
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </span>
        </div>
      </div>

      {/* Bottom nameplate & swap trigger */}
      <div className="relative z-10 p-2.5 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent flex flex-col items-start gap-1.5">
        <div className="min-w-0 w-full">
          <div className="text-xs font-semibold text-white truncate">{name}</div>
          <div className="text-[11px] text-slate-300 truncate">{subtitle}</div>
        </div>

        {canSwap && !isOnStage && (
          <button
            type="button"
            onClick={onSwapToStage}
            className="touch-manipulation inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-amber-400 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeftRight className="w-3 h-3" />
            Pasar a escenario
          </button>
        )}
      </div>
    </div>
  );
};

export const VirtualDevotionalStage: React.FC<VirtualDevotionalStageProps> = ({
  devotionalId,
  initialDevotional = null,
  mode,
  viewerUid,
  initialDisplayName,
  onExit,
  onEndDevotional,
  onOpenManagePanelists,
  skipInitialAttendanceLog = false,
}) => {
  const [devotional, setDevotional] = useState<VirtualDevotional | null>(initialDevotional);
  const [panelists, setPanelists] = useState<DevotionalPanelist[]>([]);
  const [presenceList, setPresenceList] = useState<DevotionalPresence[]>([]);
  const [messages, setMessages] = useState<DevotionalMessage[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState<string>(() => {
    if (mode !== 'viewer') return initialDisplayName;
    const propClean = initialDisplayName?.trim() || '';
    if (propClean && propClean.toLowerCase() !== 'invitado') {
      return propClean;
    }
    try {
      const saved = window.sessionStorage.getItem('ddl_guest_viewer_name');
      return saved || propClean || 'Invitado';
    } catch {
      return propClean || 'Invitado';
    }
  });

  useEffect(() => {
    if (mode !== 'viewer' || viewerUid) return;
    const propClean = initialDisplayName?.trim() || '';
    if (propClean && propClean.toLowerCase() !== 'invitado') {
      setGuestName(propClean);
    }
  }, [mode, viewerUid, initialDisplayName]);

  const [messageInput, setMessageInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [endingConfirm, setEndingConfirm] = useState(false);
  const [endingBusy, setEndingBusy] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [audioUnlockTick, setAudioUnlockTick] = useState(0);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [attendeesOpen, setAttendeesOpen] = useState(false);
  const [roomConfirmed, setRoomConfirmed] = useState(false);
  const [viewerJoinedStream, setViewerJoinedStream] = useState<boolean>(() => mode !== 'viewer');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [turnWarningDismissed, setTurnWarningDismissed] = useState(false);
  const [meetCopied, setMeetCopied] = useState(false);
  const [meetUrlDraft, setMeetUrlDraft] = useState('');
  const [savingMeetUrl, setSavingMeetUrl] = useState(false);
  const [floatingEmojis, setFloatingEmojis] = useState<
    { id: string; emoji: string; senderName: string; offsetPct: number }[]
  >([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const seenEmojiIdsRef = useRef<Set<string>>(new Set());
  const emojiTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const unlockAudioCtxRef = useRef<AudioContext | null>(null);
  const attendanceLoggedRef = useRef<string | null>(null);
  const guestNameRef = useRef(guestName);
  guestNameRef.current = guestName;

  const handleAutoplayBlocked = useCallback(() => {
    setAutoplayBlocked(true);
  }, []);

  const effectiveRole: 'host' | 'panelist' | 'viewer' = useMemo(() => {
    if (!devotional) return mode;
    if (viewerUid && devotional.hostUid === viewerUid) return 'host';
    if (viewerUid && devotional.panelistUids.includes(viewerUid)) return 'panelist';
    return 'viewer';
  }, [devotional, viewerUid, mode]);

  const mySessionId = useMemo(
    () => createUniqueSessionId(effectiveRole),
    [effectiveRole, reconnectTick]
  );

  const isLive = devotional?.status === 'En Vivo';
  const safeMeetUrl = useMemo(
    () => normalizeGoogleMeetUrl(devotional?.meetUrl || ''),
    [devotional?.meetUrl]
  );
  const isMeetMode = Boolean(safeMeetUrl);
  const isHost = effectiveRole === 'host';
  const isPanelist = effectiveRole === 'panelist';
  const isBroadcaster = isHost || isPanelist;
  const waitingViewerClick = !isMeetMode && effectiveRole === 'viewer' && !viewerJoinedStream;
  const isViewerFullscreen = !isMeetMode && effectiveRole === 'viewer' && (isFullscreen || pseudoFullscreen);
  const canSwapStage = Boolean(
    !isMeetMode && isLive && (isHost || (isPanelist && devotional?.allowPanelistSwap))
  );

  useEffect(() => {
    setMeetUrlDraft(devotional?.meetUrl || '');
  }, [devotional?.meetUrl]);

  // Sync native browser fullscreen state (including Escape exit)
  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;
      setIsFullscreen(Boolean(fsEl));
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  // Support Escape key and scroll lock in fallback fullscreen mode
  useEffect(() => {
    if (!pseudoFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPseudoFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pseudoFullscreen]);

  // Resume remote audio/video after backgrounding or screen dimming and keep screen awake while live (WebRTC mode only)
  useEffect(() => {
    if (!isLive || isMeetMode || !viewerJoinedStream) return;

    type WakeLockSentinelLike = { release: () => Promise<void> };
    type NavigatorWithWakeLock = Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };

    let wakeLockSentinel: WakeLockSentinelLike | null = null;
    let disposed = false;

    const requestWakeLock = async () => {
      const nav = navigator as NavigatorWithWakeLock;
      if (!nav.wakeLock || document.visibilityState !== 'visible' || disposed) return;
      try {
        if (wakeLockSentinel) return;
        const sentinel = await nav.wakeLock.request('screen');
        if (disposed) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLockSentinel = sentinel;
      } catch {
        // Wake lock unsupported or blocked by low-power mode
      }
    };

    const resumeMediaElements = () => {
      if (speakerMuted || autoplayBlocked) return;
      document.querySelectorAll('video, audio').forEach((mediaEl) => {
        const el = mediaEl as HTMLMediaElement;
        if (el.dataset.local === 'true') return;
        if (el.srcObject && el.paused) {
          el.muted = false;
          el.volume = 1;
          void el.play().catch(() => {});
        }
      });
      setAudioUnlockTick((n) => n + 1);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resumeMediaElements();
        void requestWakeLock();
      } else {
        wakeLockSentinel = null;
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockSentinel) {
        void wakeLockSentinel.release().catch(() => {});
        wakeLockSentinel = null;
      }
    };
  }, [isLive, isMeetMode, viewerJoinedStream, speakerMuted, autoplayBlocked]);

  // Subscribe to devotional room + panelists + presence + messages (gated on server-confirmed doc)
  useEffect(() => {
    setRoomConfirmed(false);
    setRoomError(null);
    const unsub = subscribeToDevotionalRoom({
      devotionalId,
      onDevotional: setDevotional,
      onPanelists: setPanelists,
      onPresence: setPresenceList,
      onMessages: setMessages,
      onServerConfirmed: setRoomConfirmed,
      onError: (err) => setRoomError(err.message),
    });
    return () => unsub();
  }, [devotionalId]);

  // Keep clock ticking for active presence threshold
  useEffect(() => {
    setNowMs(Date.now());
  }, [presenceList.length]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const activePresences = useMemo(
    () =>
      presenceList.filter(
        (p) => (p.lastSeenMs || 0) > 0 && nowMs - (p.lastSeenMs || 0) <= 90_000
      ),
    [presenceList, nowMs]
  );

  const connectedCounts = useMemo(() => {
    const uniqueSessions = new Map<string, DevotionalPresence>();
    for (const p of activePresences) {
      uniqueSessions.set(p.sessionId, p);
    }
    if (isLive && !uniqueSessions.has(mySessionId)) {
      uniqueSessions.set(mySessionId, {
        id: mySessionId,
        devotionalId,
        sessionId: mySessionId,
        uid: viewerUid,
        role: effectiveRole,
        displayName: guestName || 'Invitado',
        lastSeenMs: nowMs,
        updatedAt: null as unknown as DevotionalPresence['updatedAt'],
      });
    }
    let panelCount = 0;
    let viewerCount = 0;
    uniqueSessions.forEach((p) => {
      if (p.role === 'host' || p.role === 'panelist') panelCount += 1;
      else viewerCount += 1;
    });
    const list = Array.from(uniqueSessions.values()).sort((a, b) => {
      const rank = (r: DevotionalPresence['role']) => (r === 'host' ? 0 : r === 'panelist' ? 1 : 2);
      const diff = rank(a.role) - rank(b.role);
      if (diff !== 0) return diff;
      return (a.displayName || '').localeCompare(b.displayName || '', 'es');
    });
    return {
      total: uniqueSessions.size,
      panelCount,
      viewerCount,
      list,
    };
  }, [activePresences, isLive, mySessionId, devotionalId, viewerUid, effectiveRole, guestName, nowMs]);

  // Heartbeat presence while devotional is confirmed live on server
  useEffect(() => {
    if (!devotionalId || !isLive || !roomConfirmed) return;

    const getCleanName = () =>
      (isBroadcaster ? initialDisplayName : guestNameRef.current).trim() || 'Invitado';

    const pushAlive = () => {
      void upsertDevotionalPresence({
        devotionalId,
        sessionId: mySessionId,
        uid: isBroadcaster ? viewerUid : '',
        role: effectiveRole,
        displayName: getCleanName(),
        active: true,
        onError: (err) => setRoomError(err.message),
      });
    };

    pushAlive();
    const intervalId = setInterval(pushAlive, 18_000);

    const handlePageHide = () => {
      void upsertDevotionalPresence({
        devotionalId,
        sessionId: mySessionId,
        uid: isBroadcaster ? viewerUid : '',
        role: effectiveRole,
        displayName: getCleanName(),
        active: false,
      });
    };

    window.addEventListener('pagehide', handlePageHide);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener('pagehide', handlePageHide);
      handlePageHide();
    };
  }, [devotionalId, isLive, roomConfirmed, mySessionId, isBroadcaster, viewerUid, effectiveRole, initialDisplayName]);

  // Record permanent attendance once per session entry for Devotional Reports
  useEffect(() => {
    if (!devotionalId || !isLive || !roomConfirmed || skipInitialAttendanceLog) return;
    if (attendanceLoggedRef.current === devotionalId) return;
    // Host attendance is already recorded when starting the devotional
    if (isHost && devotional?.hostUid === viewerUid) {
      attendanceLoggedRef.current = devotionalId;
      return;
    }
    const cleanName = (isBroadcaster ? initialDisplayName : guestNameRef.current).trim();
    if (!cleanName || cleanName.toLowerCase() === 'invitado') return;
    attendanceLoggedRef.current = devotionalId;
    void recordDevotionalAttendance({
      devotionalId,
      displayName: cleanName,
      role: effectiveRole,
      uid: viewerUid || '',
      source: viewerUid ? 'plataforma' : 'web_publica',
    });
  }, [
    devotionalId,
    isLive,
    roomConfirmed,
    skipInitialAttendanceLog,
    isHost,
    devotional?.hostUid,
    viewerUid,
    isBroadcaster,
    initialDisplayName,
    effectiveRole,
  ]);

  // WebRTC Audio / Video / Screen Share Engine (disabled in Google Meet mode to save resources and Firestore writes)
  const webrtc = useDevotionalWebRTC({
    devotionalId,
    isLive: Boolean(isLive && roomConfirmed && !isMeetMode),
    mySessionId,
    myUid: viewerUid,
    myRole: effectiveRole,
    activePresences,
  });

  // Clean up pending floating emoji timers and audio unlock context on unmount
  useEffect(() => {
    const timers = emojiTimersRef.current;
    return () => {
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
      if (unlockAudioCtxRef.current && unlockAudioCtxRef.current.state !== 'closed') {
        void unlockAudioCtxRef.current.close().catch(() => {});
        unlockAudioCtxRef.current = null;
      }
    };
  }, []);

  // Trigger floating religious emoji animations with independent timers per reaction
  useEffect(() => {
    const recentThreshold = Date.now() - 5000;
    const newBursts: { id: string; emoji: string; senderName: string; offsetPct: number }[] = [];
    for (const msg of messages) {
      if (msg.kind === 'emoji' && msg.emoji && !seenEmojiIdsRef.current.has(msg.id)) {
        seenEmojiIdsRef.current.add(msg.id);
        if (msg.createdAtMs >= recentThreshold) {
          newBursts.push({
            id: msg.id,
            emoji: msg.emoji,
            senderName: msg.senderName,
            offsetPct: 12 + Math.floor(Math.random() * 68),
          });
        }
      }
    }
    if (newBursts.length > 0) {
      setFloatingEmojis((prev) => [...prev.slice(-4), ...newBursts].slice(-6));
      for (const burst of newBursts) {
        const existingTimer = emojiTimersRef.current.get(burst.id);
        if (existingTimer) clearTimeout(existingTimer);
        const timerId = setTimeout(() => {
          emojiTimersRef.current.delete(burst.id);
          setFloatingEmojis((prev) => prev.filter((item) => item.id !== burst.id));
        }, 2800);
        emojiTimersRef.current.set(burst.id, timerId);
      }
    }
  }, [messages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSaveGuestName = (val: string) => {
    setGuestName(val);
    try {
      window.sessionStorage.setItem('ddl_guest_viewer_name', val);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSendEmoji = async (emoji: string) => {
    if (!isLive) return;
    setRoomError(null);
    setChatError(null);
    try {
      await sendDevotionalMessageOrEmoji({
        devotionalId,
        kind: 'emoji',
        emoji,
        senderRole: effectiveRole,
        senderName: (isBroadcaster ? initialDisplayName : guestName) || 'Invitado',
        senderSessionId: mySessionId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar la reacción.';
      setChatError(msg);
      setRoomError(msg);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLive || !messageInput.trim()) return;
    setSendingMsg(true);
    setRoomError(null);
    setChatError(null);
    try {
      await sendDevotionalMessageOrEmoji({
        devotionalId,
        kind: 'chat',
        text: messageInput,
        senderRole: effectiveRole,
        senderName: (isBroadcaster ? initialDisplayName : guestName) || 'Invitado',
        senderSessionId: mySessionId,
      });
      setMessageInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar el mensaje.';
      setChatError(msg);
      setRoomError(msg);
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSwapStage = async (targetUid: string, switchToSpotlight: boolean = true) => {
    if (!canSwapStage || !devotional) return;
    try {
      await swapDevotionalStage({
        devotionalId: devotional.id,
        activeStageUid: targetUid,
        stageMode: switchToSpotlight ? 'spotlight' : devotional.stageMode,
      });
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'No se pudo intercambiar pantalla.');
    }
  };

  const handleToggleScreenAndMaybeFocus = async () => {
    const starting = !webrtc.screenSharing;
    const changed = await webrtc.toggleScreenShare();
    if (changed && starting && canSwapStage && devotional && viewerUid) {
      await swapDevotionalStage({
        devotionalId: devotional.id,
        activeStageUid: viewerUid,
        stageMode: 'spotlight',
      }).catch(() => {});
    }
  };

  const handleConfirmEnd = async () => {
    if (!onEndDevotional) return;
    setEndingBusy(true);
    try {
      webrtc.stopAllLocalMedia();
      await onEndDevotional();
    } finally {
      setEndingBusy(false);
      setEndingConfirm(false);
    }
  };

  const handleCopyMeetUrl = async () => {
    if (!safeMeetUrl) return;
    try {
      await navigator.clipboard.writeText(safeMeetUrl);
      setMeetCopied(true);
      setTimeout(() => setMeetCopied(false), 2500);
    } catch {
      setRoomError('No se pudo copiar automáticamente. Puedes copiar el enlace mostrado abajo.');
    }
  };

  const handleSaveMeetUrlUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devotional || !isHost) return;
    const normalized = normalizeGoogleMeetUrl(meetUrlDraft);
    if (!normalized) {
      setRoomError(
        'El enlace de Google Meet no es válido. Debe comenzar con https://meet.google.com/...'
      );
      return;
    }
    setSavingMeetUrl(true);
    setRoomError(null);
    try {
      await updateDevotionalRoomSettings({
        devotionalId: devotional.id,
        meetUrl: normalized,
      });
      setSettingsOpen(false);
    } catch (err) {
      setRoomError(
        err instanceof Error ? err.message : 'No se pudo actualizar el enlace de Google Meet.'
      );
    } finally {
      setSavingMeetUrl(false);
    }
  };

  // Resolve active stream for each panelist
  const sessionByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const pr of activePresences) {
      if (pr.uid && (pr.role === 'host' || pr.role === 'panelist')) {
        map.set(pr.uid, pr.sessionId);
      }
    }
    return map;
  }, [activePresences]);

  const effectivePanelists = useMemo(() => {
    if (panelists.length > 0) return panelists;
    if (!devotional) return [];
    return [
      {
        id: devotional.hostUid,
        devotionalId: devotional.id,
        hostUid: devotional.hostUid,
        uid: devotional.hostUid,
        name: devotional.hostName,
        level: devotional.hostLevel,
        role: 'host' as const,
        sessionId: sessionByUid.get(devotional.hostUid) || '',
        cameraOn: false,
        micOn: false,
        screenSharing: false,
        updatedAt: devotional.updatedAt,
      },
    ];
  }, [panelists, devotional, sessionByUid]);

  const stagePanelist =
    effectivePanelists.find((p) => p.uid === devotional?.activeStageUid) ||
    effectivePanelists[0] ||
    null;

  const secondaryPanelists = effectivePanelists.filter(
    (p) => !stagePanelist || p.uid !== stagePanelist.uid
  );

  const getStreamForPanelist = (p: DevotionalPanelist): {
    stream: MediaStream | null;
    isLocal: boolean;
    hasActiveVideo: boolean;
    micOn: boolean;
    screenSharing: boolean;
  } => {
    const isSelf = isBroadcaster && p.uid === viewerUid;
    if (isSelf) {
      return {
        stream: webrtc.localStream,
        isLocal: true,
        hasActiveVideo: webrtc.cameraOn || webrtc.screenSharing,
        micOn: webrtc.micOn,
        screenSharing: webrtc.screenSharing,
      };
    }
    const activePresenceSid = sessionByUid.get(p.uid) || '';
    const remoteSid =
      (activePresenceSid && webrtc.remoteStreams[activePresenceSid] ? activePresenceSid : '') ||
      (p.sessionId && webrtc.remoteStreams[p.sessionId] ? p.sessionId : '') ||
      activePresenceSid ||
      p.sessionId ||
      '';
    const rStream = remoteSid ? webrtc.remoteStreams[remoteSid] ?? null : null;
    const remoteVideoTracks = rStream
      ? rStream.getVideoTracks().filter((t) => t.readyState === 'live')
      : [];
    const hasUnmutedVideoTrack = remoteVideoTracks.some((t) => !t.muted);
    return {
      stream: rStream,
      isLocal: false,
      hasActiveVideo:
        remoteVideoTracks.length > 0 && (p.cameraOn || p.screenSharing || hasUnmutedVideoTrack),
      micOn: p.micOn,
      screenSharing: p.screenSharing,
    };
  };

  const handleUnlockAudio = () => {
    setViewerJoinedStream(true);
    setAutoplayBlocked(false);
    setSpeakerMuted(false);
    setAudioUnlockTick((n) => n + 1);

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!unlockAudioCtxRef.current || unlockAudioCtxRef.current.state === 'closed') {
          unlockAudioCtxRef.current = new AudioCtx();
        }
        const ctx = unlockAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
      }
    } catch {
      // Ignore Web Audio API restrictions
    }

    document.querySelectorAll('video, audio').forEach((mediaEl) => {
      const el = mediaEl as HTMLMediaElement;
      if (el.dataset.local !== 'true') {
        el.muted = false;
        el.volume = 1;
        void el.play().catch(() => {});
      }
    });
  };

  const handleToggleFullscreen = async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const currentFsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;
    if (currentFsEl) {
      try {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // Ignore fullscreen exit rejection
      }
      setIsFullscreen(false);
      setPseudoFullscreen(false);
      return;
    }

    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      return;
    }

    const container = stageContainerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;

    if (container) {
      try {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
          setIsFullscreen(true);
          return;
        }
        if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
          setIsFullscreen(true);
          return;
        }
      } catch {
        // Fallback for iOS Safari / restricted iframe environments
      }
    }

    setPseudoFullscreen(true);
  };

  if (!devotional) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <div className="text-sm font-medium text-slate-700">
          {roomError || 'Cargando sala del Devocional Virtual...'}
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>
      </div>
    );
  }

  if (devotional.status === 'Finalizado') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-slate-100 text-[#0B1136] flex items-center justify-center mx-auto">
          <Radio className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Devocional Virtual Finalizado</h2>
        <p className="text-sm text-slate-600">
          La transmisión <strong>{devotional.title}</strong> dirigida por{' '}
          <strong>{devotional.hostName}</strong> ha concluido. ¡Dios te bendiga!
        </p>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>
      </div>
    );
  }

  const canWriteChat =
    isLive && (isBroadcaster || devotional.allowViewerChat);

  return (
    <div className="space-y-4">
      {/* Broadcast Top Header */}
      <div className="bg-[#0B1136] text-white rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-bold bg-red-600 text-white rounded-md">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              EN VIVO
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setAttendeesOpen((prev) => !prev)}
                aria-expanded={attendeesOpen}
                title="Ver quiénes están conectados"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-mono font-semibold bg-white/10 hover:bg-white/20 text-blue-100 rounded-md tabular-nums transition-colors cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Conectados: {connectedCounts.total}
              </button>

              {attendeesOpen && (
                <div className="absolute left-0 top-full mt-2 z-40 w-64 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800">
                      Conectados ahora ({connectedCounts.total})
                    </span>
                    <button
                      type="button"
                      aria-label="Cerrar lista de conectados"
                      onClick={() => setAttendeesOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {connectedCounts.list.map((person) => {
                      const roleText =
                        person.role === 'host'
                          ? 'Anfitrión'
                          : person.role === 'panelist'
                            ? 'Panelista'
                            : 'Espectador';
                      return (
                        <div
                          key={person.sessionId}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-medium text-slate-800 truncate">
                            {person.displayName || 'Invitado'}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                              person.role === 'host'
                                ? 'bg-amber-100 text-amber-800'
                                : person.role === 'panelist'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {roleText}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <span className="text-xs text-blue-200 truncate">
              Anfitrión: <strong className="text-white">{devotional.hostName}</strong> (
              {formatLeadershipLevelLabel(devotional.hostLevel)})
            </span>
          </div>

          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white truncate">
            {devotional.title}
          </h2>
          {devotional.topic && (
            <p className="text-xs text-blue-200 line-clamp-2">{devotional.topic}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {effectiveRole === 'viewer' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white/10 text-blue-100 rounded-lg">
              <ShieldCheck className="w-3.5 h-3.5" />
              Modo Espectador
            </span>
          )}

          {!isMeetMode && (
            <button
              type="button"
              onClick={() => {
                if (speakerMuted || autoplayBlocked) {
                  handleUnlockAudio();
                } else {
                  setSpeakerMuted(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors cursor-pointer"
              title={speakerMuted || autoplayBlocked ? 'Activar sonido del seminario' : 'Silenciar sonido entrante'}
            >
              {speakerMuted || autoplayBlocked ? (
                <VolumeX className="w-4 h-4 text-amber-300" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
              <span>{speakerMuted || autoplayBlocked ? 'Activar audio' : 'Audio activo'}</span>
            </button>
          )}

          {!isMeetMode && effectiveRole === 'viewer' && (
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              title={isViewerFullscreen ? 'Salir de pantalla completa' : 'Ver transmisión en pantalla completa'}
            >
              {isViewerFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
              <span>{isViewerFullscreen ? 'Salir pantalla completa' : 'Pantalla completa'}</span>
            </button>
          )}

          {canSwapStage && (
            <div className="inline-flex rounded-lg bg-white/10 p-0.5">
              <button
                type="button"
                onClick={() =>
                  void updateDevotionalRoomSettings({
                    devotionalId: devotional.id,
                    stageMode: 'spotlight',
                  })
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  devotional.stageMode === 'spotlight'
                    ? 'bg-white text-[#0B1136]'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                Escenario
              </button>
              <button
                type="button"
                onClick={() =>
                  void updateDevotionalRoomSettings({
                    devotionalId: devotional.id,
                    stageMode: 'forum',
                  })
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  devotional.stageMode === 'forum'
                    ? 'bg-white text-[#0B1136]'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Foro ({effectivePanelists.length})
              </button>
            </div>
          )}

          {!isMeetMode && isHost && onOpenManagePanelists && (
            <button
              type="button"
              onClick={onOpenManagePanelists}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Panelistas ({effectivePanelists.length})
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors cursor-pointer"
              aria-label="Configuración del foro"
              title="Permisos del foro y espectadores"
            >
              <Settings2 className="w-4 h-4" />
            </button>
          )}

          {isHost && onEndDevotional ? (
            endingConfirm ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={endingBusy}
                  onClick={() => void handleConfirmEnd()}
                  className="px-3 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {endingBusy ? 'Finalizando...' : 'Confirmar fin'}
                </button>
                <button
                  type="button"
                  onClick={() => setEndingConfirm(false)}
                  className="px-2.5 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEndingConfirm(true)}
                className="px-3.5 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Finalizar Devocional Virtual
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Salir
            </button>
          )}
        </div>
      </div>

      {/* Host Forum Permissions Drawer */}
      {isHost && settingsOpen && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              {!isMeetMode && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={devotional.allowPanelistSwap}
                    onChange={(e) =>
                      void updateDevotionalRoomSettings({
                        devotionalId: devotional.id,
                        allowPanelistSwap: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-[#0B1136] focus:ring-blue-700"
                  />
                  Permitir que los panelistas intercambien pantalla en el foro
                </label>
              )}
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={devotional.allowViewerChat}
                  onChange={(e) =>
                    void updateDevotionalRoomSettings({
                      devotionalId: devotional.id,
                      allowViewerChat: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-[#0B1136] focus:ring-blue-700"
                />
                Permitir mensajes cortos de espectadores invitados
              </label>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cerrar
            </button>
          </div>

          {isMeetMode && (
            <form
              onSubmit={(e) => void handleSaveMeetUrlUpdate(e)}
              className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end gap-2.5"
            >
              <div className="flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="update-meet-url" className="text-xs font-semibold text-slate-800">
                    Cambiar enlace de Google Meet en vivo
                  </label>
                  <a
                    href="https://meet.google.com/new"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                  >
                    Crear reunión nueva
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <input
                  id="update-meet-url"
                  type="url"
                  maxLength={VALIDATION_LIMITS.DEVOTIONAL_MEET_URL_MAX}
                  value={meetUrlDraft}
                  onChange={(e) => setMeetUrlDraft(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="submit"
                disabled={savingMeetUrl}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-55 whitespace-nowrap cursor-pointer"
              >
                {savingMeetUrl ? 'Guardando...' : 'Actualizar enlace'}
              </button>
            </form>
          )}
        </div>
      )}

      {!isMeetMode && isLive && isHost && webrtc.turnConfigured === false && !turnWarningDismissed && (
        <div className="p-3 rounded-lg border border-blue-200 bg-blue-50 text-xs text-slate-800 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="font-semibold text-[#0B1136]">
              Puente entre redes distintas (TURN) pendiente de configurar
            </div>
            <p className="text-slate-700 leading-relaxed">
              Actualmente solo hay conexión directa (STUN), por lo que espectadores en datos móviles (LTE/5G) o redes externas podrían no ver el video. Agrega las variables gratuitas{' '}
              <code className="px-1 py-0.5 bg-white border border-blue-200 rounded text-[11px]">CLOUDFLARE_TURN_KEY_ID</code> y{' '}
              <code className="px-1 py-0.5 bg-white border border-blue-200 rounded text-[11px]">CLOUDFLARE_TURN_API_TOKEN</code> (o{' '}
              <code className="px-1 py-0.5 bg-white border border-blue-200 rounded text-[11px]">METERED_DOMAIN</code> /{' '}
              <code className="px-1 py-0.5 bg-white border border-blue-200 rounded text-[11px]">METERED_API_KEY</code>) en Vercel para habilitar transmisión en cualquier red.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTurnWarningDismissed(true)}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(roomError || webrtc.mediaError || webrtc.connectionIssue) && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span className="flex-1 min-w-[200px]">
            {roomError || webrtc.mediaError || webrtc.connectionIssue}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {webrtc.connectionIssue && (
              <button
                type="button"
                onClick={() => {
                  webrtc.clearConnectionIssue();
                  setAutoplayBlocked(false);
                  setSpeakerMuted(false);
                  setReconnectTick((n) => n + 1);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1136] hover:bg-blue-950 rounded-md cursor-pointer"
              >
                {isBroadcaster ? 'Reconectar sala' : 'Reintentar audio y video'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRoomError(null);
                webrtc.clearMediaError();
                webrtc.clearConnectionIssue();
              }}
              className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {!isMeetMode && autoplayBlocked && !speakerMuted && !waitingViewerClick && (
        <div className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-emerald-950">
            <Volume2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Tu navegador silenció el audio automático de la transmisión. Presiona el botón para
              escuchar a los panelistas en vivo.
            </span>
          </div>
          <button
            type="button"
            onClick={handleUnlockAudio}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            Escuchar audio en vivo
          </button>
        </div>
      )}

      {/* Main Split: Stage & Panelists + Live Reactions / Short Chat */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Stage + Controls */}
        <div className="xl:col-span-8 space-y-4">
          {isMeetMode ? (
            <div className="relative bg-gradient-to-br from-[#0B1136] via-[#111A4D] to-[#080D2B] text-white rounded-xl p-6 sm:p-10 border-2 border-emerald-500/85 space-y-6 overflow-hidden">
              {/* Floating religious emoji reactions overlay */}
              {floatingEmojis.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 bottom-4 top-4 z-10 overflow-hidden"
                >
                  {floatingEmojis.map((item) => (
                    <div
                      key={item.id}
                      style={{ left: `${item.offsetPct}%` }}
                      className="absolute bottom-3 animate-pulse flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/85 border border-white/20 text-xs text-white shadow-lg"
                    >
                      <span className="text-lg leading-none">{item.emoji}</span>
                      <span className="text-[10px] font-medium text-blue-100 max-w-[90px] truncate">
                        {item.senderName}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative z-20 flex flex-col items-center text-center space-y-4 max-w-xl mx-auto">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 rounded-md">
                  <Video className="w-3.5 h-3.5" />
                  Videollamada en Google Meet
                </span>

                <div className="space-y-2">
                  <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    {devotional.title}
                  </h3>
                  <p className="text-sm text-blue-100 leading-relaxed">
                    {isHost
                      ? 'La transmisión está activa en Google Meet. Comparte el enlace o toca el botón verde para abrir la videollamada.'
                      : `Tu asistencia quedó registrada como "${isBroadcaster ? initialDisplayName : guestName}". Toca el botón verde para entrar a la videollamada en Google Meet.`}
                  </p>
                </div>

                <div className="w-full pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
                  <a
                    href={safeMeetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="touch-manipulation inline-flex items-center justify-center gap-2.5 px-7 py-3.5 text-sm sm:text-base font-bold text-white bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] rounded-xl shadow-lg transition-all"
                  >
                    <Video className="w-5 h-5 shrink-0" />
                    Abrir Google Meet
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyMeetUrl()}
                    className="touch-manipulation inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl transition-colors cursor-pointer"
                  >
                    {meetCopied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                        ¡Enlace copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        Copiar enlace
                      </>
                    )}
                  </button>
                </div>

                <div className="w-full px-3.5 py-2.5 rounded-lg bg-black/25 border border-white/10 flex items-center justify-center gap-2 text-xs text-blue-200">
                  <Link2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate font-mono">{safeMeetUrl}</span>
                </div>

                <p className="text-[11px] text-blue-200/85 leading-relaxed">
                  {isHost
                    ? 'Si la llamada gratuita llega a 60 minutos, puedes crear un enlace nuevo y actualizarlo desde el botón de configuración (engranaje) arriba.'
                    : 'En celular se abrirá directamente la app de Google Meet. Puedes volver a esta pestaña cuando quieras para enviar saludos o emojis.'}
                </p>
              </div>
            </div>
          ) : (
            <>
          <div
            ref={stageContainerRef}
            className={
              pseudoFullscreen
                ? 'fixed inset-0 z-50 bg-slate-950 p-3 sm:p-5 border-2 border-emerald-500 flex flex-col justify-center gap-3 overflow-y-auto'
                : isFullscreen
                  ? 'relative bg-slate-950 p-3 sm:p-6 border-2 border-emerald-500 flex flex-col justify-center gap-3 w-full h-full overflow-y-auto'
                  : 'relative bg-slate-950 rounded-xl p-3 sm:p-4 border-2 border-emerald-500/85 space-y-3'
            }
          >
            {/* Explicit centered Ver Ahora gate for viewers to unlock browser video & audio autoplay */}
            {waitingViewerClick && (
              <div className="absolute inset-0 z-30 rounded-xl bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center gap-4">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold bg-red-600 text-white rounded-md">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  TRANSMISIÓN EN VIVO
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {devotional.title}
                  </h3>
                  <p className="text-xs text-blue-200">
                    Anfitrión: {devotional.hostName} · Presiona el botón para activar el video y audio en vivo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleUnlockAudio}
                  className="inline-flex items-center gap-2.5 px-7 py-3.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] rounded-xl shadow-lg transition-all cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-white" />
                  Ver Ahora
                </button>
              </div>
            )}

            {/* Floating religious emoji reactions overlay */}
            {floatingEmojis.length > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 bottom-16 top-8 z-20 overflow-hidden"
              >
                {floatingEmojis.map((item) => (
                  <div
                    key={item.id}
                    style={{ left: `${item.offsetPct}%` }}
                    className="absolute bottom-3 animate-pulse flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/85 border border-white/20 text-xs text-white shadow-lg"
                  >
                    <span className="text-lg leading-none">{item.emoji}</span>
                    <span className="text-[10px] font-medium text-blue-100 max-w-[90px] truncate">
                      {item.senderName}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {effectiveRole === 'viewer' ? (
              <>
                {stagePanelist && (() => {
                  const media = getStreamForPanelist(stagePanelist);
                  return (
                    <VideoTilePlayer
                      stream={media.stream}
                      muted={media.isLocal}
                      speakerMuted={speakerMuted || waitingViewerClick}
                      autoplayBlocked={autoplayBlocked}
                      audioUnlockTick={audioUnlockTick}
                      mediaTick={webrtc.remoteMediaTick}
                      hasActiveVideo={media.hasActiveVideo}
                      name={stagePanelist.name}
                      subtitle={formatLeadershipLevelLabel(stagePanelist.level)}
                      role={stagePanelist.role}
                      micOn={media.micOn}
                      screenSharing={media.screenSharing}
                      isOnStage={true}
                      canSwap={false}
                      large={true}
                      fullscreenFit={isViewerFullscreen}
                      onAutoplayBlocked={handleAutoplayBlocked}
                      onSwapToStage={() => {}}
                    />
                  );
                })()}

                {/* Keep background panelist audio playing while keeping their UI compact */}
                {secondaryPanelists.map((p) => {
                  const media = getStreamForPanelist(p);
                  if (media.isLocal) return null;
                  return (
                    <HiddenRemoteAudioPlayer
                      key={`audio-${p.uid}`}
                      stream={media.stream}
                      speakerMuted={speakerMuted || waitingViewerClick}
                      autoplayBlocked={autoplayBlocked}
                      audioUnlockTick={audioUnlockTick}
                      mediaTick={webrtc.remoteMediaTick}
                      onAutoplayBlocked={handleAutoplayBlocked}
                    />
                  );
                })}

                {(secondaryPanelists.length > 0 || !waitingViewerClick) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {secondaryPanelists.length > 0 && (
                        <>
                          <span className="text-[11px] font-medium text-slate-400 mr-0.5">
                            En sala:
                          </span>
                          {secondaryPanelists.map((p) => {
                            const media = getStreamForPanelist(p);
                            return (
                              <span
                                key={p.uid}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-900/90 border border-slate-800 text-[11px] text-slate-200"
                                title={`${p.role === 'host' ? 'Anfitrión' : 'Panelista'}: ${p.name}`}
                              >
                                {media.micOn ? (
                                  <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
                                ) : (
                                  <MicOff className="w-3 h-3 text-slate-500 shrink-0" />
                                )}
                                <span className="text-[10px] font-semibold text-emerald-300">
                                  {p.role === 'host' ? 'Anfitrión' : 'Panelista'}
                                </span>
                                <span className="font-medium text-white truncate max-w-[160px]">
                                  {p.name}
                                </span>
                              </span>
                            );
                          })}
                        </>
                      )}
                    </div>

                    {!waitingViewerClick && (
                      <div className="flex items-center gap-2 ml-auto shrink-0">
                        {isViewerFullscreen && (
                          <button
                            type="button"
                            onClick={() => {
                              if (speakerMuted || autoplayBlocked) {
                                handleUnlockAudio();
                              } else {
                                setSpeakerMuted(true);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors cursor-pointer"
                          >
                            {speakerMuted || autoplayBlocked ? (
                              <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                            )}
                            <span>{speakerMuted || autoplayBlocked ? 'Activar audio' : 'Audio activo'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleToggleFullscreen()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer"
                          title={
                            isViewerFullscreen
                              ? 'Salir de pantalla completa'
                              : 'Ver transmisión en pantalla completa'
                          }
                        >
                          {isViewerFullscreen ? (
                            <Minimize2 className="w-3.5 h-3.5" />
                          ) : (
                            <Maximize2 className="w-3.5 h-3.5" />
                          )}
                          <span>{isViewerFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : devotional.stageMode === 'spotlight' && stagePanelist ? (
              <>
                {(() => {
                  const media = getStreamForPanelist(stagePanelist);
                  return (
                    <VideoTilePlayer
                      stream={media.stream}
                      muted={media.isLocal}
                      speakerMuted={speakerMuted || waitingViewerClick}
                      autoplayBlocked={autoplayBlocked}
                      audioUnlockTick={audioUnlockTick}
                      mediaTick={webrtc.remoteMediaTick}
                      hasActiveVideo={media.hasActiveVideo}
                      name={stagePanelist.name}
                      subtitle={formatLeadershipLevelLabel(stagePanelist.level)}
                      role={stagePanelist.role}
                      micOn={media.micOn}
                      screenSharing={media.screenSharing}
                      isOnStage={true}
                      canSwap={false}
                      large={true}
                      onAutoplayBlocked={handleAutoplayBlocked}
                      onSwapToStage={() => {}}
                    />
                  );
                })()}

                {secondaryPanelists.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {secondaryPanelists.map((p) => {
                      const media = getStreamForPanelist(p);
                      return (
                        <VideoTilePlayer
                          key={p.uid}
                          stream={media.stream}
                          muted={media.isLocal}
                          speakerMuted={speakerMuted || waitingViewerClick}
                          autoplayBlocked={autoplayBlocked}
                          audioUnlockTick={audioUnlockTick}
                          mediaTick={webrtc.remoteMediaTick}
                          hasActiveVideo={media.hasActiveVideo}
                          name={p.name}
                          subtitle={formatLeadershipLevelLabel(p.level)}
                          role={p.role}
                          micOn={media.micOn}
                          screenSharing={media.screenSharing}
                          isOnStage={false}
                          canSwap={canSwapStage}
                          onAutoplayBlocked={handleAutoplayBlocked}
                          onSwapToStage={() => void handleSwapStage(p.uid, true)}
                        />
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div
                className={`grid gap-3 ${
                  effectivePanelists.length <= 1
                    ? 'grid-cols-1'
                    : effectivePanelists.length === 2
                      ? 'grid-cols-1 md:grid-cols-2'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {effectivePanelists.map((p) => {
                  const media = getStreamForPanelist(p);
                  return (
                    <VideoTilePlayer
                      key={p.uid}
                      stream={media.stream}
                      muted={media.isLocal}
                      speakerMuted={speakerMuted || waitingViewerClick}
                      autoplayBlocked={autoplayBlocked}
                      audioUnlockTick={audioUnlockTick}
                      mediaTick={webrtc.remoteMediaTick}
                      hasActiveVideo={media.hasActiveVideo}
                      name={p.name}
                      subtitle={formatLeadershipLevelLabel(p.level)}
                      role={p.role}
                      micOn={media.micOn}
                      screenSharing={media.screenSharing}
                      isOnStage={devotional.activeStageUid === p.uid}
                      canSwap={canSwapStage}
                      large={effectivePanelists.length === 1}
                      onAutoplayBlocked={handleAutoplayBlocked}
                      onSwapToStage={() => void handleSwapStage(p.uid, true)}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Broadcaster Controls Dock (Host & Selected Panelists only) */}
          {isBroadcaster && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={webrtc.cameraBusy}
                    onClick={() => void webrtc.toggleCamera()}
                    className={`touch-manipulation inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-65 disabled:cursor-wait ${
                      webrtc.cameraOn
                        ? 'bg-[#0B1136] text-white border-[#0B1136]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 active:bg-slate-100'
                    }`}
                  >
                    {webrtc.cameraBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : webrtc.cameraOn ? (
                      <Video className="w-4 h-4" />
                    ) : (
                      <VideoOff className="w-4 h-4" />
                    )}
                    {webrtc.cameraBusy
                      ? webrtc.cameraOn
                        ? 'Apagando cámara...'
                        : 'Activando cámara...'
                      : webrtc.cameraOn
                        ? 'Cámara Activa'
                        : 'Activar Cámara'}
                  </button>

                  <button
                    type="button"
                    disabled={webrtc.micBusy}
                    onClick={() => void webrtc.toggleMic()}
                    className={`touch-manipulation inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-65 disabled:cursor-wait ${
                      webrtc.micOn
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 active:bg-slate-100'
                    }`}
                  >
                    {webrtc.micBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : webrtc.micOn ? (
                      <Mic className="w-4 h-4" />
                    ) : (
                      <MicOff className="w-4 h-4" />
                    )}
                    {webrtc.micBusy
                      ? webrtc.micOn
                        ? 'Apagando mic...'
                        : 'Activando micrófono...'
                      : webrtc.micOn
                        ? 'Micrófono Activo'
                        : 'Activar Micrófono'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleScreenAndMaybeFocus()}
                    className={`touch-manipulation inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      webrtc.screenSharing
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 active:bg-slate-100'
                    }`}
                  >
                    {webrtc.screenSharing ? (
                      <MonitorOff className="w-4 h-4" />
                    ) : (
                      <MonitorUp className="w-4 h-4" />
                    )}
                    {webrtc.screenSharing ? 'Dejar de compartir' : 'Compartir Pantalla'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      webrtc.clearConnectionIssue();
                      handleUnlockAudio();
                      setReconnectTick((n) => n + 1);
                    }}
                    title="Restablecer conexiones de audio y video con todos los panelistas y espectadores"
                    className="touch-manipulation inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reconectar
                  </button>
                </div>

                {canSwapStage && devotional.activeStageUid !== viewerUid && (
                  <button
                    type="button"
                    onClick={() => void handleSwapStage(viewerUid, true)}
                    className="touch-manipulation inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    Pasar mi pantalla al escenario
                  </button>
                )}
              </div>

              {webrtc.mediaError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900 flex items-start justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words">{webrtc.mediaError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => webrtc.clearMediaError()}
                    className="p-1 text-red-600 hover:text-red-900 shrink-0 cursor-pointer"
                    aria-label="Cerrar aviso"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>

        {/* Right Column: Spectator Reactions (Religious Emojis) & Short Messages */}
        <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden h-[560px]">
          <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Interacción y Emojis
              </h3>
              <p className="text-[11px] text-slate-500">
                Visible para anfitrión, panelistas y conectados ({connectedCounts.total})
              </p>
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#0B1136] tabular-nums">
              {connectedCounts.panelCount} pan · {connectedCounts.viewerCount} esp
            </span>
          </div>

          {/* Guest Display Name (only for external unauthenticated spectators) */}
          {effectiveRole === 'viewer' && !viewerUid && (
            <div className="px-4 py-2.5 border-b border-slate-200 bg-blue-50/50 flex items-center gap-2">
              <label htmlFor="guest-viewer-name" className="text-[11px] font-semibold text-slate-700 shrink-0">
                Tu nombre:
              </label>
              <input
                id="guest-viewer-name"
                type="text"
                maxLength={VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX}
                value={guestName}
                onChange={(e) => handleSaveGuestName(e.target.value)}
                placeholder="Invitado"
                className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          )}

          {/* Religious Emojis Quick Strip */}
          <div className="px-4 py-3 border-b border-slate-200 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-600">
              Enviar emoji religioso en vivo
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {RELIGIOUS_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={!isLive}
                  onClick={() => void handleSendEmoji(emoji)}
                  title={`Enviar ${emoji}`}
                  className="h-9 flex items-center justify-center text-lg rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 active:scale-95 transition-all disabled:opacity-40 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
            {chatError && (
              <div className="mt-1.5 p-2 rounded-md bg-red-50 border border-red-200 text-[11px] text-red-800 flex items-center justify-between gap-2">
                <span className="truncate">{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  className="text-red-600 hover:text-red-900 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50/60">
            {messages.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500 space-y-1">
                <p className="font-medium text-slate-700">Aún no hay mensajes ni reacciones</p>
                <p>Envía un emoji 🙏 o un mensaje corto de ánimo para los panelistas.</p>
              </div>
            ) : (
              messages.map((msg) => {
                const roleLabel =
                  msg.senderRole === 'host'
                    ? 'Anfitrión'
                    : msg.senderRole === 'panelist'
                      ? 'Panelista'
                      : 'Invitado';
                return (
                  <div
                    key={msg.id}
                    className={`rounded-lg px-3 py-2 text-xs border ${
                      msg.senderRole === 'host'
                        ? 'bg-amber-50/80 border-amber-200'
                        : msg.senderRole === 'panelist'
                          ? 'bg-blue-50/70 border-blue-200'
                          : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="font-semibold text-slate-900 truncate">
                        {msg.senderName}{' '}
                        <span className="font-normal text-[10px] text-slate-500">
                          · {roleLabel}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {new Date(msg.createdAtMs).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    {msg.kind === 'emoji' ? (
                      <div className="text-xl leading-tight py-0.5">{msg.emoji}</div>
                    ) : (
                      <p className="text-slate-700 break-words leading-relaxed">{msg.text}</p>
                    )}
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Short Message Composer */}
          <form onSubmit={handleSendChat} className="p-3 border-t border-slate-200 bg-white space-y-1.5">
            {canWriteChat ? (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.DEVOTIONAL_MESSAGE_MAX}
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    placeholder="Escribe un mensaje corto (ej. ¡Amén, gloria a Dios!)..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !messageInput.trim()}
                    aria-label="Enviar mensaje corto"
                    className="inline-flex items-center justify-center p-2 bg-[#0B1136] text-white rounded-lg hover:bg-blue-950 disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                  <span>Mensaje breve visible en el foro</span>
                  <span>
                    {messageInput.length}/{VALIDATION_LIMITS.DEVOTIONAL_MESSAGE_MAX}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-center text-xs text-slate-500 py-1">
                El anfitrión deshabilitó temporalmente los mensajes escritos; puedes seguir enviando
                emojis religiosos arriba.
              </div>
            )}
          </form>
        </aside>
      </div>
    </div>
  );
};
