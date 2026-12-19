import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileText,
  Hand,
  Highlighter,
  Lock,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Presentation,
  Radio,
  Send,
  Square,
  StopCircle,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatLeadershipLevelLabel,
  getMonthKeyFromWeekKey,
  LeaderProfile,
  NetworkMember,
  ParsedTeachingSlide,
  PersistedStrokeTool,
  TeachingFileType,
  TeachingParticipant,
  TeachingSession,
  TeachingSlide,
  TeachingStroke,
  VALIDATION_LIMITS,
  WhiteboardTool,
} from '../../types/ddl';
import {
  addTeachingStroke,
  clearTeachingSlideStrokes,
  deleteTeachingStroke,
  markTeachingParticipantJoined,
  saveTeachingDeck,
  startTeachingAndNotifyDownline,
  subscribeToTeachingWorkspace,
  updateTeachingLiveState,
} from '../../firebase/ddlService';
import {
  createBlankTeachingSlide,
  decodeStrokePoints,
  encodeStrokePoints,
  NormalizedPoint,
  parseTeachingPresentationFile,
} from '../../utils/teachingFileParser';

interface TeachingsViewProps {
  leader: LeaderProfile;
  members: NetworkMember[];
  selectedWeek: string;
  visibleTeachings: TeachingSession[];
  selectedTeachingId: string | null;
  onSelectTeachingId: (teachingId: string | null) => void;
}

const BOARD_COLORS = [
  { hex: '#0B1136', label: 'Azul Marino' },
  { hex: '#DC2626', label: 'Rojo' },
  { hex: '#059669', label: 'Esmeralda' },
  { hex: '#D97706', label: 'Ámbar' },
  { hex: '#111827', label: 'Negro' },
] as const;

const STROKE_WIDTHS = [
  { value: 2, label: 'Fino' },
  { value: 4, label: 'Medio' },
  { value: 8, label: 'Grueso' },
] as const;

const BOARD_ZOOM_MIN = 75;
const BOARD_ZOOM_MAX = 225;
const BOARD_ZOOM_STEP = 25;

interface PendingStroke {
  tempId: string;
  slideIndex: number;
  tool: PersistedStrokeTool;
  color: string;
  width: number;
  points: NormalizedPoint[];
  text: string;
}

function buildSvgSmoothPath(points: NormalizedPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * 1000;
    const y = points[0].y * 1000;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.5).toFixed(1)} ${(y + 0.5).toFixed(1)}`;
  }
  let d = `M ${(points[0].x * 1000).toFixed(1)} ${(points[0].y * 1000).toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${(points[i].x * 1000).toFixed(1)} ${(points[i].y * 1000).toFixed(1)}`;
  }
  return d;
}

function renderStrokeElement(
  key: string,
  tool: PersistedStrokeTool,
  color: string,
  width: number,
  points: NormalizedPoint[],
  text: string
) {
  if (points.length === 0) return null;

  if (tool === 'pen') {
    return (
      <path
        key={key}
        d={buildSvgSmoothPath(points)}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (tool === 'highlighter') {
    return (
      <path
        key={key}
        d={buildSvgSmoothPath(points)}
        fill="none"
        stroke={color}
        strokeOpacity={0.34}
        strokeWidth={Math.max(12, width * 3.2)}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (tool === 'rect') {
    const p1 = points[0];
    const p2 = points[points.length - 1];
    const x = Math.min(p1.x, p2.x) * 1000;
    const y = Math.min(p1.y, p2.y) * 1000;
    const w = Math.abs(p2.x - p1.x) * 1000;
    const h = Math.abs(p2.y - p1.y) * 1000;
    return (
      <rect
        key={key}
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (tool === 'arrow') {
    const p1 = points[0];
    const p2 = points[points.length - 1];
    const x1 = p1.x * 1000;
    const y1 = p1.y * 1000;
    const x2 = p2.x * 1000;
    const y2 = p2.y * 1000;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 26;
    const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
    const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
    const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
    const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
    return (
      <g key={key}>
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}`}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </g>
    );
  }

  if (tool === 'text' && text) {
    const pt = points[0];
    return (
      <text
        key={key}
        x={pt.x * 1000}
        y={pt.y * 1000}
        fill={color}
        fontSize={Math.max(22, 18 + width * 2)}
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {text}
      </text>
    );
  }

  return null;
}

export const TeachingsView: React.FC<TeachingsViewProps> = ({
  leader,
  members,
  selectedWeek,
  visibleTeachings,
  selectedTeachingId,
  onSelectTeachingId,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boardViewportRef = useRef<HTMLDivElement | null>(null);
  const lastPointerSentRef = useRef<number>(0);
  const lastScrollSentAtRef = useRef<number>(0);
  const lastScrollSentValRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });
  const scrollFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyingSyncedScrollRef = useRef<boolean>(false);
  const ignoreFollowerScrollUntilRef = useRef<number>(0);
  const lastHostScrollSigRef = useRef<string>('');
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
  } | null>(null);

  // Downline members below this discipler
  const linkedDownline = useMemo(() => {
    const seen = new Set<string>();
    return members.filter((m) => {
      if (!m.linkedUid || m.linkedUid === leader.uid || seen.has(m.linkedUid)) return false;
      seen.add(m.linkedUid);
      return true;
    });
  }, [members, leader.uid]);

  const unlinkedDownlineCount = useMemo(
    () => members.filter((m) => !m.linkedUid).length,
    [members]
  );

  // Live sessions from upline leaders
  const liveUplineSessions = useMemo(
    () =>
      visibleTeachings.filter(
        (t) => t.hostUid !== leader.uid && t.status === 'En Vivo'
      ),
    [visibleTeachings, leader.uid]
  );

  const ownSessions = useMemo(
    () => visibleTeachings.filter((t) => t.hostUid === leader.uid),
    [visibleTeachings, leader.uid]
  );

  // Local draft deck (before saving / starting teaching or while editing)
  const [draftTitle, setDraftTitle] = useState('Enseñanza del Día');
  const [draftFileName, setDraftFileName] = useState('');
  const [draftFileType, setDraftFileType] = useState<TeachingFileType>('blank');
  const [draftSlides, setDraftSlides] = useState<ParsedTeachingSlide[]>([
    createBlankTeachingSlide(0, 'Pizarra compartida en blanco'),
  ]);
  const [draftSlideIdx, setDraftSlideIdx] = useState(0);
  const [draftBoardZoom, setDraftBoardZoom] = useState<number>(100);

  // Active synced workspace state
  const [activeSession, setActiveSession] = useState<TeachingSession | null>(null);
  const [syncedSlides, setSyncedSlides] = useState<TeachingSlide[]>([]);
  const [syncedStrokes, setSyncedStrokes] = useState<TeachingStroke[]>([]);
  const [participants, setParticipants] = useState<TeachingParticipant[]>([]);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Follower slide, zoom & scroll overrides (snap back whenever host updates view)
  const [followerSlideOffset, setFollowerSlideOffset] = useState<number | null>(null);
  const [followerZoomOverride, setFollowerZoomOverride] = useState<number | null>(null);
  const [followerScrollOverride, setFollowerScrollOverride] = useState<boolean>(false);
  const [isPanDragging, setIsPanDragging] = useState<boolean>(false);

  // UI feedback states
  const [uploadingFile, setUploadingFile] = useState(false);
  const [removingFile, setRemovingFile] = useState(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState<string | null>(null);
  const [startingSession, setStartingSession] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fullscreenBoard, setFullscreenBoard] = useState(false);

  // Whiteboard tool state
  const [tool, setTool] = useState<WhiteboardTool>('pen');
  const [color, setColor] = useState<string>(BOARD_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [activeDrawingPoints, setActiveDrawingPoints] = useState<NormalizedPoint[] | null>(null);
  const [pendingStrokes, setPendingStrokes] = useState<PendingStroke[]>([]);
  const [textDraft, setTextDraft] = useState<{
    x: number;
    y: number;
    value: string;
  } | null>(null);

  // Auto-select most relevant teaching if none is selected yet
  useEffect(() => {
    if (selectedTeachingId) {
      const stillExists = visibleTeachings.some((t) => t.id === selectedTeachingId);
      if (stillExists) return;
    }
    const liveUpline = liveUplineSessions[0];
    if (liveUpline) {
      onSelectTeachingId(liveUpline.id);
      return;
    }
    const liveOwn = ownSessions.find((t) => t.status === 'En Vivo');
    if (liveOwn) {
      onSelectTeachingId(liveOwn.id);
      return;
    }
    if (ownSessions[0] && !draftFileName && draftFileType === 'blank') {
      onSelectTeachingId(ownSessions[0].id);
    }
  }, [
    selectedTeachingId,
    visibleTeachings,
    liveUplineSessions,
    ownSessions,
    draftFileName,
    draftFileType,
    onSelectTeachingId,
  ]);

  // Subscribe to selected teaching workspace
  useEffect(() => {
    if (!selectedTeachingId) {
      setActiveSession(null);
      setSyncedSlides([]);
      setSyncedStrokes([]);
      setParticipants([]);
      setFollowerSlideOffset(null);
      setFollowerZoomOverride(null);
      setFollowerScrollOverride(false);
      lastHostScrollSigRef.current = '';
      lastScrollSentValRef.current = { x: -1, y: -1 };
      return;
    }

    const meta = visibleTeachings.find((t) => t.id === selectedTeachingId);
    const isLikelyHost = meta ? meta.hostUid === leader.uid : false;

    setWorkspaceError(null);
    const unsub = subscribeToTeachingWorkspace({
      teachingId: selectedTeachingId,
      viewerUid: leader.uid,
      isHost: isLikelyHost,
      onSession: (sess) => {
        setActiveSession(sess);
        if (sess && sess.hostUid === leader.uid) {
          setDraftTitle(sess.title);
          setDraftFileName(sess.fileName);
          setDraftFileType(sess.fileType);
          setDraftBoardZoom(
            typeof sess.boardZoom === 'number'
              ? Math.max(BOARD_ZOOM_MIN, Math.min(BOARD_ZOOM_MAX, Math.round(sess.boardZoom)))
              : 100
          );
        }
      },
      onSlides: setSyncedSlides,
      onStrokes: setSyncedStrokes,
      onParticipants: setParticipants,
      onError: (err) => setWorkspaceError(err.message),
    });

    if (!isLikelyHost) {
      void markTeachingParticipantJoined(selectedTeachingId, leader.uid);
    }

    return () => unsub();
  }, [selectedTeachingId, leader.uid, visibleTeachings]);

  // Cleanup any queued host scroll sync timer on unmount
  useEffect(() => {
    return () => {
      if (scrollFlushTimerRef.current) {
        clearTimeout(scrollFlushTimerRef.current);
        scrollFlushTimerRef.current = null;
      }
    };
  }, []);

  // Reset follower slide override when host changes slide
  useEffect(() => {
    setFollowerSlideOffset(null);
    setFollowerScrollOverride(false);
  }, [activeSession?.currentSlideIndex, activeSession?.id]);

  // Reset follower zoom override whenever host changes board visibility
  useEffect(() => {
    setFollowerZoomOverride(null);
  }, [activeSession?.boardZoom, activeSession?.id]);

  // Lock page scroll while fullscreen board is open
  useEffect(() => {
    if (!fullscreenBoard) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreenBoard]);

  const isViewingSession = Boolean(selectedTeachingId && activeSession);
  const isHost = activeSession ? activeSession.hostUid === leader.uid : true;
  const isFollower = Boolean(activeSession && activeSession.hostUid !== leader.uid);

  const effectiveZoomPct = useMemo(() => {
    if (isViewingSession && activeSession) {
      const hostZoom =
        typeof activeSession.boardZoom === 'number' ? activeSession.boardZoom : 100;
      const raw =
        isFollower && followerZoomOverride !== null ? followerZoomOverride : hostZoom;
      return Math.max(BOARD_ZOOM_MIN, Math.min(BOARD_ZOOM_MAX, Math.round(raw)));
    }
    return draftBoardZoom;
  }, [isViewingSession, activeSession, isFollower, followerZoomOverride, draftBoardZoom]);

  const hostScrollX =
    typeof activeSession?.boardScrollX === 'number' && Number.isFinite(activeSession.boardScrollX)
      ? Math.max(0, Math.min(1, activeSession.boardScrollX))
      : 0;
  const hostScrollY =
    typeof activeSession?.boardScrollY === 'number' && Number.isFinite(activeSession.boardScrollY)
      ? Math.max(0, Math.min(1, activeSession.boardScrollY))
      : 0;

  const getViewportScrollRatio = useCallback(() => {
    const vp = boardViewportRef.current;
    if (!vp) return { x: 0, y: 0 };
    const maxX = Math.max(0, vp.scrollWidth - vp.clientWidth);
    const maxY = Math.max(0, vp.scrollHeight - vp.clientHeight);
    return {
      x: maxX > 1 ? Math.round(Math.max(0, Math.min(1, vp.scrollLeft / maxX)) * 10000) / 10000 : 0,
      y: maxY > 1 ? Math.round(Math.max(0, Math.min(1, vp.scrollTop / maxY)) * 10000) / 10000 : 0,
    };
  }, []);

  const applyScrollRatioToViewport = useCallback((normX: number, normY: number) => {
    const vp = boardViewportRef.current;
    if (!vp) return;
    const maxX = Math.max(0, vp.scrollWidth - vp.clientWidth);
    const maxY = Math.max(0, vp.scrollHeight - vp.clientHeight);
    const targetLeft = maxX > 1 ? Math.round(Math.max(0, Math.min(1, normX)) * maxX) : 0;
    const targetTop = maxY > 1 ? Math.round(Math.max(0, Math.min(1, normY)) * maxY) : 0;
    if (Math.abs(vp.scrollLeft - targetLeft) <= 1 && Math.abs(vp.scrollTop - targetTop) <= 1) {
      return;
    }
    applyingSyncedScrollRef.current = true;
    ignoreFollowerScrollUntilRef.current = Date.now() + 200;
    vp.scrollLeft = targetLeft;
    vp.scrollTop = targetTop;
    requestAnimationFrame(() => {
      applyingSyncedScrollRef.current = false;
    });
  }, []);

  const resetLocalViewportScroll = useCallback(() => {
    if (scrollFlushTimerRef.current) {
      clearTimeout(scrollFlushTimerRef.current);
      scrollFlushTimerRef.current = null;
    }
    lastScrollSentValRef.current = { x: 0, y: 0 };
    const vp = boardViewportRef.current;
    if (!vp) return;
    applyingSyncedScrollRef.current = true;
    ignoreFollowerScrollUntilRef.current = Date.now() + 200;
    vp.scrollLeft = 0;
    vp.scrollTop = 0;
    requestAnimationFrame(() => {
      applyingSyncedScrollRef.current = false;
    });
  }, []);

  const flushHostScrollToFirestore = useCallback(
    (teachingId: string, force = false) => {
      const { x, y } = getViewportScrollRatio();
      const prev = lastScrollSentValRef.current;
      const edgeChanged =
        ((x === 0 || x === 1) && prev.x !== x) || ((y === 0 || y === 1) && prev.y !== y);
      if (
        !force &&
        !edgeChanged &&
        Math.abs(prev.x - x) < 0.004 &&
        Math.abs(prev.y - y) < 0.004
      ) {
        return;
      }
      lastScrollSentValRef.current = { x, y };
      lastScrollSentAtRef.current = Date.now();
      void updateTeachingLiveState(teachingId, {
        boardScrollX: x,
        boardScrollY: y,
      });
    },
    [getViewportScrollRatio]
  );

  const scheduleHostScrollSync = useCallback(() => {
    if (!isHost || !activeSession || activeSession.status !== 'En Vivo') return;
    const elapsed = Date.now() - lastScrollSentAtRef.current;
    const teachingId = activeSession.id;
    if (elapsed >= 90) {
      if (scrollFlushTimerRef.current) {
        clearTimeout(scrollFlushTimerRef.current);
        scrollFlushTimerRef.current = null;
      }
      flushHostScrollToFirestore(teachingId);
      return;
    }
    if (!scrollFlushTimerRef.current) {
      scrollFlushTimerRef.current = setTimeout(() => {
        scrollFlushTimerRef.current = null;
        flushHostScrollToFirestore(teachingId);
      }, Math.max(20, 90 - elapsed));
    }
  }, [isHost, activeSession, flushHostScrollToFirestore]);

  // Apply host's synced horizontal/vertical scroll on disciples whenever host scrolls or changes slide
  useEffect(() => {
    if (!isFollower || !activeSession) return;
    const sig = `${activeSession.id}:${activeSession.currentSlideIndex}:${hostScrollX}:${hostScrollY}`;
    if (lastHostScrollSigRef.current === sig) return;
    lastHostScrollSigRef.current = sig;
    setFollowerScrollOverride(false);
    const rafId = requestAnimationFrame(() => {
      applyScrollRatioToViewport(hostScrollX, hostScrollY);
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    isFollower,
    activeSession,
    hostScrollX,
    hostScrollY,
    applyScrollRatioToViewport,
  ]);

  // Keep follower locked onto host's scroll ratios across zoom transitions, window resizes, and fullscreen toggles
  useEffect(() => {
    if (!isFollower || !activeSession || followerScrollOverride) return;
    const stageEl = stageRef.current;
    const vpEl = boardViewportRef.current;
    if (!stageEl && !vpEl) return;

    const sync = () => {
      applyScrollRatioToViewport(hostScrollX, hostScrollY);
    };
    const rafId = requestAnimationFrame(sync);

    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver(sync);
    if (stageEl) observer.observe(stageEl);
    if (vpEl) observer.observe(vpEl);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [
    isFollower,
    activeSession,
    followerScrollOverride,
    hostScrollX,
    hostScrollY,
    effectiveZoomPct,
    fullscreenBoard,
    applyScrollRatioToViewport,
  ]);

  const handleBoardViewportScroll = useCallback(() => {
    if (isHost && activeSession && activeSession.status === 'En Vivo') {
      scheduleHostScrollSync();
      return;
    }
    if (isFollower && activeSession) {
      if (applyingSyncedScrollRef.current || Date.now() < ignoreFollowerScrollUntilRef.current) {
        return;
      }
      setFollowerScrollOverride(true);
    }
  }, [isHost, isFollower, activeSession, scheduleHostScrollSync]);

  const hasLoadedFile = useMemo(() => {
    if (draftFileName.trim().length > 0 || draftFileType !== 'blank') return true;
    if (
      isViewingSession &&
      activeSession &&
      activeSession.hostUid === leader.uid &&
      (activeSession.fileName.trim().length > 0 || activeSession.fileType !== 'blank')
    ) {
      return true;
    }
    return false;
  }, [draftFileName, draftFileType, isViewingSession, activeSession, leader.uid]);

  const displayedSlides: Array<{
    slideIndex: number;
    title: string;
    bodyText: string;
    imageDataUrl: string;
  }> = useMemo(() => {
    if (isViewingSession) {
      return syncedSlides.length > 0
        ? syncedSlides
        : [createBlankTeachingSlide(0, activeSession?.title || 'Pizarra')];
    }
    return draftSlides;
  }, [isViewingSession, syncedSlides, activeSession?.title, draftSlides]);

  const activeSlideIndex = useMemo(() => {
    if (isViewingSession && activeSession) {
      const idx =
        isFollower && followerSlideOffset !== null
          ? followerSlideOffset
          : activeSession.currentSlideIndex;
      return Math.max(0, Math.min(displayedSlides.length - 1, idx));
    }
    return Math.max(0, Math.min(displayedSlides.length - 1, draftSlideIdx));
  }, [
    isViewingSession,
    activeSession,
    isFollower,
    followerSlideOffset,
    displayedSlides.length,
    draftSlideIdx,
  ]);

  const currentSlide = displayedSlides[activeSlideIndex] || displayedSlides[0];

  const slideStrokes = useMemo(
    () => syncedStrokes.filter((s) => s.slideIndex === activeSlideIndex),
    [syncedStrokes, activeSlideIndex]
  );

  const canDraw = useMemo(() => {
    if (!isViewingSession) return true;
    if (!activeSession) return true;
    if (activeSession.hostUid === leader.uid) return true;
    return activeSession.status === 'En Vivo' && activeSession.allowDiscipleDraw;
  }, [isViewingSession, activeSession, leader.uid]);

  const handlePrepareNewTeaching = () => {
    onSelectTeachingId(null);
    setActiveSession(null);
    setSyncedSlides([]);
    setSyncedStrokes([]);
    setParticipants([]);
    setDraftTitle('Enseñanza del Día');
    setDraftFileName('');
    setDraftFileType('blank');
    setDraftSlides([createBlankTeachingSlide(0, 'Pizarra compartida en blanco')]);
    setDraftSlideIdx(0);
    setDraftBoardZoom(100);
    setFollowerZoomOverride(null);
    setFollowerScrollOverride(false);
    resetLocalViewportScroll();
    setStatusBanner('Lista nueva pizarra de enseñanza. Puedes cargar un PDF o presentación o iniciar directamente.');
    setErrorMsg(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusBanner(null);
    setUploadingFile(true);
    setUploadProgressLabel('Leyendo archivo...');

    try {
      const parsed = await parseTeachingPresentationFile(file, (cur, total) => {
        setUploadProgressLabel(`Preparando diapositiva ${cur} de ${total}...`);
      });

      const resolvedTitle =
        draftTitle.trim() && draftTitle.trim() !== 'Enseñanza del Día'
          ? draftTitle.trim()
          : parsed.suggestedTitle;

      setDraftTitle(resolvedTitle);
      setDraftFileName(parsed.fileName);
      setDraftFileType(parsed.fileType);
      setDraftSlides(parsed.slides);
      setDraftSlideIdx(0);

      // Save immediately to Firestore as a prepared/updated deck for current owned teaching
      const targetOwnTeachingId =
        activeSession && activeSession.hostUid === leader.uid
          ? activeSession.id
          : undefined;

      setUploadProgressLabel('Guardando diapositivas en la sala...');
      const savedId = await saveTeachingDeck({
        teachingId: targetOwnTeachingId,
        host: leader,
        title: resolvedTitle,
        fileName: parsed.fileName,
        fileType: parsed.fileType,
        slides: parsed.slides,
        status:
          activeSession && activeSession.hostUid === leader.uid && activeSession.status === 'En Vivo'
            ? 'En Vivo'
            : 'Preparada',
        allowDiscipleDraw: activeSession?.allowDiscipleDraw ?? false,
        boardZoom: draftBoardZoom,
      });

      onSelectTeachingId(savedId);
      setStatusBanner(
        parsed.truncatedNotice ||
          `Archivo "${parsed.fileName}" cargado (${parsed.slides.length} ${
            parsed.slides.length === 1 ? 'diapositiva' : 'diapositivas'
          }). Presiona "Iniciar Enseñanza" para avisar a tus discípulos.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo seleccionado.'
      );
    } finally {
      setUploadingFile(false);
      setUploadProgressLabel(null);
    }
  };

  const handleRemoveUploadedFile = async () => {
    if (!hasLoadedFile || uploadingFile || removingFile || startingSession) return;
    setErrorMsg(null);
    setStatusBanner(null);
    setRemovingFile(true);

    try {
      const blankSlide = createBlankTeachingSlide(0, 'Pizarra compartida en blanco');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setDraftFileName('');
      setDraftFileType('blank');
      setDraftSlides([blankSlide]);
      setDraftSlideIdx(0);
      setActiveDrawingPoints(null);
      setTextDraft(null);
      resetLocalViewportScroll();

      if (activeSession && activeSession.hostUid === leader.uid) {
        await saveTeachingDeck({
          teachingId: activeSession.id,
          host: leader,
          title: draftTitle.trim() || activeSession.title || 'Enseñanza del Día',
          fileName: '',
          fileType: 'blank',
          slides: [blankSlide],
          status: activeSession.status === 'En Vivo' ? 'En Vivo' : 'Preparada',
          allowDiscipleDraw: activeSession.allowDiscipleDraw,
          boardZoom: draftBoardZoom,
        });

        if (syncedStrokes.length > 0) {
          await clearTeachingSlideStrokes(
            activeSession.id,
            syncedStrokes.map((s) => s.id)
          );
        }
      }

      setStatusBanner(
        'Archivo eliminado. La pizarra quedó en blanco lista para cargar otro material o dibujar.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo eliminar el archivo cargado.'
      );
    } finally {
      setRemovingFile(false);
    }
  };

  const handleChangeBoardZoom = useCallback(
    async (nextZoom: number) => {
      const clamped = Math.max(BOARD_ZOOM_MIN, Math.min(BOARD_ZOOM_MAX, Math.round(nextZoom)));
      if (isViewingSession && activeSession) {
        if (isHost) {
          setDraftBoardZoom(clamped);
          try {
            await updateTeachingLiveState(activeSession.id, { boardZoom: clamped });
            if (activeSession.status === 'En Vivo') {
              setTimeout(() => {
                flushHostScrollToFirestore(activeSession.id, true);
              }, 200);
            }
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : 'No se pudo sincronizar la visibilidad de la pizarra.'
            );
          }
        } else {
          setFollowerZoomOverride(clamped);
        }
      } else {
        setDraftBoardZoom(clamped);
      }
    },
    [isViewingSession, activeSession, isHost, flushHostScrollToFirestore]
  );

  const handleStartTeaching = async () => {
    setErrorMsg(null);
    setStatusBanner(null);
    setStartingSession(true);

    try {
      const titleToUse = draftTitle.trim() || 'Enseñanza del Día';
      if (titleToUse.length < VALIDATION_LIMITS.TEACHING_TITLE_MIN) {
        throw new Error('Ingresa un título para la enseñanza (mínimo 2 caracteres).');
      }

      const slidesToUse: ParsedTeachingSlide[] =
        isViewingSession && activeSession?.hostUid === leader.uid && syncedSlides.length > 0
          ? syncedSlides.map((s) => ({
              slideIndex: s.slideIndex,
              title: s.title,
              bodyText: s.bodyText,
              imageDataUrl: s.imageDataUrl,
            }))
          : draftSlides;

      const { teachingId, notifiedCount } = await startTeachingAndNotifyDownline({
        teachingId:
          activeSession && activeSession.hostUid === leader.uid ? activeSession.id : undefined,
        host: leader,
        title: titleToUse,
        fileName: draftFileName,
        fileType: draftFileType,
        slides: slidesToUse,
        downlineMembers: members,
        monthKey: getMonthKeyFromWeekKey(selectedWeek),
        allowDiscipleDraw: activeSession?.allowDiscipleDraw ?? false,
        boardZoom: draftBoardZoom,
      });

      onSelectTeachingId(teachingId);

      if (notifiedCount > 0) {
        setStatusBanner(
          `Enseñanza "${titleToUse}" iniciada en vivo. Se envió aviso a ${notifiedCount} ${
            notifiedCount === 1 ? 'miembro vinculado' : 'miembros vinculados'
          } bajo tu línea discipular.`
        );
      } else {
        setStatusBanner(
          `Enseñanza "${titleToUse}" iniciada en vivo. Tus discípulos vinculados verán la pizarra aquí en tiempo real en cuanto ingresen.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo iniciar la enseñanza en vivo.'
      );
    } finally {
      setStartingSession(false);
    }
  };

  const handleEndTeaching = async () => {
    if (!activeSession || activeSession.hostUid !== leader.uid) return;
    setErrorMsg(null);
    try {
      await updateTeachingLiveState(activeSession.id, {
        status: 'Finalizada',
        pointerVisible: false,
      });
      setStatusBanner('La sesión de enseñanza ha sido finalizada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo finalizar la enseñanza.');
    }
  };

  const handleGoToSlide = useCallback(
    async (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(displayedSlides.length - 1, nextIdx));
      if (isViewingSession && activeSession) {
        if (isHost) {
          resetLocalViewportScroll();
          await updateTeachingLiveState(activeSession.id, {
            currentSlideIndex: clamped,
            pointerVisible: false,
            boardScrollX: 0,
            boardScrollY: 0,
          });
        } else {
          setFollowerSlideOffset(clamped);
        }
      } else {
        setDraftSlideIdx(clamped);
        resetLocalViewportScroll();
      }
    },
    [displayedSlides.length, isViewingSession, activeSession, isHost, resetLocalViewportScroll]
  );

  const getNormalizedPointFromEvent = (
    e: React.PointerEvent<HTMLDivElement>
  ): NormalizedPoint | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const ensureOwnedSessionForStroke = async (): Promise<string | null> => {
    if (isViewingSession && activeSession) return activeSession.id;
    // Auto-create local draft teaching document in Firestore so strokes persist & sync cleanly
    const id = await saveTeachingDeck({
      host: leader,
      title: draftTitle.trim() || 'Enseñanza del Día',
      fileName: draftFileName,
      fileType: draftFileType,
      slides: draftSlides,
      status: 'Preparada',
      allowDiscipleDraw: false,
      boardZoom: draftBoardZoom,
    });
    onSelectTeachingId(id);
    return id;
  };

  const commitStroke = async (
    strokeTool: PersistedStrokeTool,
    points: NormalizedPoint[],
    text: string = ''
  ) => {
    const encoded = encodeStrokePoints(points);
    const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setPendingStrokes((prev) => [
      ...prev,
      {
        tempId,
        slideIndex: activeSlideIndex,
        tool: strokeTool,
        color,
        width: strokeWidth,
        points,
        text,
      },
    ]);

    try {
      const targetId = await ensureOwnedSessionForStroke();
      if (!targetId) return;
      await addTeachingStroke({
        teachingId: targetId,
        slideIndex: activeSlideIndex,
        authorUid: leader.uid,
        authorName: leader.displayName,
        tool: strokeTool,
        color,
        width: strokeWidth,
        pointsEncoded: encoded,
        text,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el trazo.');
    } finally {
      setPendingStrokes((prev) => prev.filter((p) => p.tempId !== tempId));
    }
  };

  const handleBoardPointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === 'pan') {
      if (e.pointerType === 'touch') return;
      const vp = boardViewportRef.current;
      if (!vp) return;
      panDragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startLeft: vp.scrollLeft,
        startTop: vp.scrollTop,
      };
      setIsPanDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Safe fallback
      }
      return;
    }

    if (!canDraw) return;
    const pt = getNormalizedPointFromEvent(e);
    if (!pt) return;

    if (tool === 'pointer') {
      if (isHost && activeSession) {
        void updateTeachingLiveState(activeSession.id, {
          pointerVisible: true,
          pointerX: pt.x,
          pointerY: pt.y,
        });
      }
      return;
    }

    if (tool === 'text') {
      setTextDraft({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback
    }
    setActiveDrawingPoints([pt]);
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === 'pan') {
      const drag = panDragRef.current;
      const vp = boardViewportRef.current;
      if (!drag || drag.pointerId !== e.pointerId || !vp) return;
      vp.scrollLeft = drag.startLeft - (e.clientX - drag.startX);
      vp.scrollTop = drag.startTop - (e.clientY - drag.startY);
      return;
    }

    if (!canDraw) return;
    const pt = getNormalizedPointFromEvent(e);
    if (!pt) return;

    if (tool === 'pointer') {
      if (isHost && activeSession && (e.buttons > 0 || e.pointerType === 'mouse')) {
        const now = Date.now();
        if (now - lastPointerSentRef.current >= 95) {
          lastPointerSentRef.current = now;
          void updateTeachingLiveState(activeSession.id, {
            pointerVisible: true,
            pointerX: pt.x,
            pointerY: pt.y,
          });
        }
      }
      return;
    }

    if (!activeDrawingPoints) return;
    if (tool === 'pen' || tool === 'highlighter') {
      const last = activeDrawingPoints[activeDrawingPoints.length - 1];
      const dx = pt.x - last.x;
      const dy = pt.y - last.y;
      if (dx * dx + dy * dy < 0.000012) return;
      setActiveDrawingPoints((prev) => (prev ? [...prev, pt] : [pt]));
    } else {
      setActiveDrawingPoints((prev) => (prev ? [prev[0], pt] : [pt]));
    }
  };

  const handleBoardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === 'pan') {
      const drag = panDragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        panDragRef.current = null;
        setIsPanDragging(false);
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
        if (isHost && activeSession && activeSession.status === 'En Vivo') {
          flushHostScrollToFirestore(activeSession.id, true);
        }
      }
      return;
    }

    if (tool === 'pointer') {
      if (isHost && activeSession && e.pointerType !== 'mouse') {
        void updateTeachingLiveState(activeSession.id, { pointerVisible: false });
      }
      return;
    }

    if (!activeDrawingPoints) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    const finalized = activeDrawingPoints;
    setActiveDrawingPoints(null);
    if (finalized.length >= 1) {
      void commitStroke(tool as PersistedStrokeTool, finalized, '');
    }
  };

  const handleSubmitTextAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textDraft) return;
    const val = textDraft.value.trim();
    const pos = { x: textDraft.x, y: textDraft.y };
    setTextDraft(null);
    if (!val) return;
    await commitStroke('text', [pos], val);
  };

  const handleUndoOwnStroke = async () => {
    if (!activeSession) return;
    const ownOnSlide = slideStrokes.filter((s) => s.authorUid === leader.uid);
    const target = ownOnSlide[ownOnSlide.length - 1];
    if (!target) return;
    await deleteTeachingStroke(activeSession.id, target.id);
  };

  const handleClearSlideBoard = async () => {
    if (!activeSession || !isHost || slideStrokes.length === 0) return;
    await clearTeachingSlideStrokes(
      activeSession.id,
      slideStrokes.map((s) => s.id)
    );
  };

  const activeToolButtonClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'bg-[#0B1136] text-white border-[#0B1136]'
        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
    }`;

  return (
    <div className="space-y-5">
      {/* Live Upline Teaching Banner (for disciples whose discipler started a teaching) */}
      {liveUplineSessions.length > 0 && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2.5 rounded-lg bg-emerald-700 text-white shrink-0">
              <Radio className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                Enseñanza en Vivo de tu Discipulador
              </div>
              <div className="text-sm font-bold text-slate-900 truncate">
                {liveUplineSessions[0].title}
              </div>
              <div className="text-xs text-slate-700">
                Imparte: <strong>{liveUplineSessions[0].hostName}</strong> (
                {formatLeadershipLevelLabel(liveUplineSessions[0].hostLevel)})
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {liveUplineSessions.map((sess) => {
              const alreadyOpen = activeSession?.id === sess.id;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => {
                    onSelectTeachingId(sess.id);
                    void markTeachingParticipantJoined(sess.id, leader.uid);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    alreadyOpen
                      ? 'bg-emerald-800 text-white'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800'
                  }`}
                >
                  <Presentation className="w-4 h-4 shrink-0" />
                  {alreadyOpen ? 'Viendo en Vivo' : `Unirse: ${sess.title.slice(0, 26)}`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary Action Strip: Upload PDF / Presentation + Iniciar Enseñanza */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Presentation className="w-5 h-5 text-[#0B1136] shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                Enseñanzas y Pizarra Interactiva Compartida
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Carga el PDF o presentación del día, presiona <strong>Iniciar Enseñanza</strong> para
              avisar a los miembros bajo tu línea y comparte la pizarra en vivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {visibleTeachings.length > 0 && (
              <select
                aria-label="Seleccionar enseñanza"
                value={selectedTeachingId || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onSelectTeachingId(val || null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 max-w-[240px]"
              >
                <option value="">Nueva / Borrador local</option>
                {visibleTeachings.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.status}] {t.title} — {t.hostUid === leader.uid ? 'Tuya' : t.hostName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handlePrepareNewTeaching}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              Nueva pizarra
            </button>
          </div>
        </div>

        {/* Discipler Controls: Title + Cargar PDF/Presentación + Iniciar Enseñanza */}
        {(!isFollower || !isViewingSession) && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-5 space-y-1">
                <label
                  htmlFor="teaching-title-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Título de la enseñanza del día
                </label>
                <input
                  id="teaching-title-input"
                  type="text"
                  maxLength={VALIDATION_LIMITS.TEACHING_TITLE_MAX}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={() => {
                    if (
                      activeSession &&
                      activeSession.hostUid === leader.uid &&
                      draftTitle.trim().length >= 2 &&
                      draftTitle.trim() !== activeSession.title
                    ) {
                      void updateTeachingLiveState(activeSession.id, {
                        title: draftTitle.trim(),
                      });
                    }
                  }}
                  placeholder="Ej. Fundamentos del Discipulado Fiel"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div className="lg:col-span-7 flex flex-wrap items-center gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.pptx,.png,.jpg,.jpeg,.webp"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={uploadingFile || removingFile || startingSession}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B1136] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  {uploadingFile
                    ? uploadProgressLabel || 'Procesando archivo...'
                    : 'Cargar PDF o Presentación'}
                </button>

                {hasLoadedFile && (
                  <button
                    type="button"
                    disabled={uploadingFile || removingFile || startingSession}
                    onClick={() => void handleRemoveUploadedFile()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    {removingFile ? 'Eliminando...' : 'Eliminar archivo'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={startingSession || uploadingFile || removingFile}
                  onClick={handleStartTeaching}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {activeSession?.status === 'En Vivo' && isHost ? (
                    <>
                      <Send className="w-4 h-4 shrink-0" />
                      {startingSession ? 'Enviando aviso...' : 'Reenviar Aviso a Mi Línea'}
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 shrink-0" />
                      {startingSession ? 'Iniciando...' : 'Iniciar Enseñanza'}
                    </>
                  )}
                </button>

                {activeSession?.status === 'En Vivo' && isHost && (
                  <button
                    type="button"
                    onClick={handleEndTeaching}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <StopCircle className="w-4 h-4 shrink-0" />
                    Finalizar Enseñanza
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  Recibirán aviso{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {linkedDownline.length}
                  </strong>{' '}
                  {linkedDownline.length === 1
                    ? 'miembro vinculado abajo de tu línea'
                    : 'miembros vinculados abajo de tu línea'}
                  {unlinkedDownlineCount > 0 && (
                    <span className="text-slate-500">
                      ({unlinkedDownlineCount} sin código reclamado aún)
                    </span>
                  )}
                </span>

                {draftFileName && (
                  <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                    <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    {draftFileName} ({displayedSlides.length}{' '}
                    {displayedSlides.length === 1 ? 'diapositiva' : 'diapositivas'})
                  </span>
                )}
              </div>

              {activeSession?.status === 'En Vivo' && isHost && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                  Transmitiendo en vivo a tu línea
                </span>
              )}
            </div>
          </div>
        )}

        {statusBanner && (
          <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{statusBanner}</span>
          </div>
        )}

        {(errorMsg || workspaceError) && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
            {errorMsg || workspaceError}
          </div>
        )}
      </div>

      {/* Shared Interactive Whiteboard Frame (Directly below Cargar Archivo & Iniciar Enseñanza) */}
      <div
        className={
          fullscreenBoard
            ? 'fixed inset-0 z-50 bg-slate-950 p-3 sm:p-5 flex flex-col gap-3 overflow-y-auto'
            : 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
        }
      >
        <div
          className={
            fullscreenBoard
              ? 'flex-1 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden min-h-0'
              : 'xl:col-span-9 bg-white border border-slate-200 rounded-xl overflow-hidden'
          }
        >
          {/* Whiteboard Header & Tools */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {isViewingSession && activeSession ? (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide ${
                    activeSession.status === 'En Vivo'
                      ? 'bg-emerald-700 text-white'
                      : activeSession.status === 'Finalizada'
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-blue-100 text-[#0B1136]'
                  }`}
                >
                  {activeSession.status === 'En Vivo' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  )}
                  {activeSession.status}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide bg-slate-200 text-slate-700">
                  Vista Previa
                </span>
              )}

              <span className="text-xs font-semibold text-slate-900 truncate max-w-[260px]">
                {isViewingSession && activeSession ? activeSession.title : draftTitle}
              </span>

              {isFollower && activeSession && (
                <span className="text-xs text-slate-500">
                  · Discipulador: <strong className="text-slate-700">{activeSession.hostName}</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isHost && activeSession && (
                <button
                  type="button"
                  onClick={() =>
                    void updateTeachingLiveState(activeSession.id, {
                      allowDiscipleDraw: !activeSession.allowDiscipleDraw,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSession.allowDiscipleDraw
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                  title="Habilitar o bloquear que los discípulos escriban en la pizarra"
                >
                  {activeSession.allowDiscipleDraw ? (
                    <Unlock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {activeSession.allowDiscipleDraw
                      ? 'Discípulos pueden rayar'
                      : 'Solo el discipulador dibuja'}
                  </span>
                </button>
              )}

              <div
                className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden"
                role="group"
                aria-label="Visibilidad de la pizarra"
              >
                <button
                  type="button"
                  disabled={effectiveZoomPct <= BOARD_ZOOM_MIN}
                  onClick={() => void handleChangeBoardZoom(effectiveZoomPct - BOARD_ZOOM_STEP)}
                  aria-label="Disminuir visibilidad de la pizarra"
                  title="Disminuir visibilidad"
                  className="px-2 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleChangeBoardZoom(100)}
                  title={
                    isHost
                      ? 'Restablecer visibilidad al 100% (se refleja en todos los discípulos)'
                      : 'Restablecer visibilidad al 100%'
                  }
                  className="px-2 py-1 text-xs font-mono font-semibold tabular-nums text-slate-800 border-x border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  {effectiveZoomPct}%
                </button>
                <button
                  type="button"
                  disabled={effectiveZoomPct >= BOARD_ZOOM_MAX}
                  onClick={() => void handleChangeBoardZoom(effectiveZoomPct + BOARD_ZOOM_STEP)}
                  aria-label="Aumentar visibilidad de la pizarra"
                  title="Aumentar visibilidad"
                  className="px-2 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {isFollower &&
                activeSession &&
                followerZoomOverride !== null &&
                followerZoomOverride !== (activeSession.boardZoom ?? 100) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowerZoomOverride(null);
                      setFollowerScrollOverride(false);
                      requestAnimationFrame(() =>
                        applyScrollRatioToViewport(hostScrollX, hostScrollY)
                      );
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B1136] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Vista del discipulador ({activeSession.boardZoom ?? 100}%)
                  </button>
                )}

              {isFollower &&
                activeSession &&
                activeSession.status === 'En Vivo' &&
                followerScrollOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowerScrollOverride(false);
                      applyScrollRatioToViewport(hostScrollX, hostScrollY);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Seguir desplazamiento
                  </button>
                )}

              <button
                type="button"
                onClick={() => setFullscreenBoard((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {fullscreenBoard ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                    Salir
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                    Pantalla completa
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Drawing Tools Bar */}
          <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
            {canDraw ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => setTool('pointer')}
                      className={activeToolButtonClass(tool === 'pointer')}
                    >
                      <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
                      Puntero
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTool('pan')}
                    title="Arrastrar para desplazar la pizarra horizontal o verticalmente"
                    className={activeToolButtonClass(tool === 'pan')}
                  >
                    <Hand className="w-3.5 h-3.5 shrink-0" />
                    Mover
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('pen')}
                    className={activeToolButtonClass(tool === 'pen')}
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                    Lápiz
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('highlighter')}
                    className={activeToolButtonClass(tool === 'highlighter')}
                  >
                    <Highlighter className="w-3.5 h-3.5 shrink-0" />
                    Resaltador
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('arrow')}
                    className={activeToolButtonClass(tool === 'arrow')}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    Flecha
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('rect')}
                    className={activeToolButtonClass(tool === 'rect')}
                  >
                    <Square className="w-3.5 h-3.5 shrink-0" />
                    Recuadro
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('text')}
                    className={activeToolButtonClass(tool === 'text')}
                  >
                    <Type className="w-3.5 h-3.5 shrink-0" />
                    Texto
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Color Swatches */}
                  <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
                    {BOARD_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={c.label}
                        title={c.label}
                        onClick={() => setColor(c.hex)}
                        className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                          color === c.hex
                            ? 'scale-110 ring-2 ring-offset-1 ring-[#0B1136] border-white'
                            : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>

                  {/* Stroke Width */}
                  <div className="flex items-center gap-1">
                    {STROKE_WIDTHS.map((w) => (
                      <button
                        key={w.value}
                        type="button"
                        onClick={() => setStrokeWidth(w.value)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                          strokeWidth === w.value
                            ? 'bg-[#0B1136] text-white border-[#0B1136]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={
                      !activeSession ||
                      slideStrokes.filter((s) => s.authorUid === leader.uid).length === 0
                    }
                    onClick={handleUndoOwnStroke}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5 shrink-0" />
                    Deshacer
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      disabled={!activeSession || slideStrokes.length === 0}
                      onClick={handleClearSlideBoard}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5 shrink-0" />
                      Limpiar
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="w-full flex items-center justify-between gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Modo lectura compartida: estás viendo en vivo la presentación y trazos de tu
                  discipulador.
                </span>
                {followerSlideOffset !== null && activeSession && (
                  <button
                    type="button"
                    onClick={() => setFollowerSlideOffset(null)}
                    className="px-2.5 py-1 rounded-md bg-[#0B1136] text-white text-xs font-semibold cursor-pointer"
                  >
                    Volver con el discipulador (Diap. {activeSession.currentSlideIndex + 1})
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Interactive Slide + Vector Whiteboard Canvas */}
          <div
            ref={boardViewportRef}
            onScroll={handleBoardViewportScroll}
            className={`bg-slate-100 p-3 sm:p-4 flex-1 overflow-auto ${
              fullscreenBoard ? 'min-h-0' : 'max-h-[76vh]'
            }`}
          >
            <div className="w-fit min-w-full min-h-full flex">
              <div
                ref={stageRef}
                onPointerDown={handleBoardPointerDown}
                onPointerMove={handleBoardPointerMove}
                onPointerUp={handleBoardPointerUp}
                onPointerCancel={handleBoardPointerUp}
                onPointerLeave={() => {
                  if (tool === 'pointer' && isHost && activeSession?.pointerVisible) {
                    void updateTeachingLiveState(activeSession.id, { pointerVisible: false });
                  }
                }}
                style={
                  effectiveZoomPct === 100
                    ? undefined
                    : {
                        width: `${Math.round(896 * (effectiveZoomPct / 100))}px`,
                        ...(effectiveZoomPct < 100 ? { maxWidth: '100%' } : {}),
                      }
                }
                className={`relative shrink-0 ${
                  effectiveZoomPct === 100 ? 'w-full max-w-4xl' : ''
                } m-auto bg-white rounded-lg border border-slate-300 shadow-sm overflow-hidden select-none ${
                  canDraw && tool !== 'pan' ? 'touch-none' : 'touch-auto'
                } transition-[width] duration-150 ${
                  tool === 'pan'
                    ? isPanDragging
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : canDraw
                      ? tool === 'pointer'
                        ? 'cursor-crosshair'
                        : tool === 'text'
                          ? 'cursor-text'
                          : 'cursor-crosshair'
                      : 'cursor-default'
                } ${currentSlide?.imageDataUrl ? '' : 'aspect-video'}`}
              >
                {currentSlide?.imageDataUrl ? (
                  <img
                    src={currentSlide.imageDataUrl}
                    alt={currentSlide.title || `Diapositiva ${activeSlideIndex + 1}`}
                    draggable={false}
                    onLoad={() => {
                      if (isFollower && activeSession && !followerScrollOverride) {
                        requestAnimationFrame(() =>
                          applyScrollRatioToViewport(hostScrollX, hostScrollY)
                        );
                      }
                    }}
                    style={{
                      maxHeight: effectiveZoomPct > 100 ? 'none' : '68vh',
                    }}
                    className="block w-full h-auto object-contain mx-auto pointer-events-none"
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col justify-between p-6 sm:p-8 pointer-events-none"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.14) 1px, transparent 1px)',
                      backgroundSize: '28px 28px',
                      fontSize: `${effectiveZoomPct}%`,
                    }}
                  >
                    <div className="space-y-2 max-w-2xl">
                      <div className="text-[0.7em] font-bold uppercase tracking-wider text-blue-800">
                        Pizarra Interactiva · DDL Alas de Águila
                      </div>
                      <h3 className="text-[1.35em] font-bold text-slate-900 leading-tight">
                        {currentSlide?.title || draftTitle}
                      </h3>
                      {currentSlide?.bodyText && (
                        <p className="text-[0.9em] text-slate-700 whitespace-pre-line leading-relaxed pt-2">
                          {currentSlide.bodyText}
                        </p>
                      )}
                    </div>
                    <div className="text-[0.7em] text-slate-400">
                      {canDraw
                        ? 'Usa las herramientas superiores para escribir, señalar o dibujar en tiempo real.'
                        : 'Esperando anotaciones del discipulador...'}
                    </div>
                  </div>
                )}

              {/* Synced Vector Strokes Overlay */}
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {slideStrokes.map((s) =>
                  renderStrokeElement(
                    s.id,
                    s.tool,
                    s.color,
                    s.width,
                    decodeStrokePoints(s.pointsEncoded),
                    s.text
                  )
                )}

                {pendingStrokes
                  .filter((p) => p.slideIndex === activeSlideIndex)
                  .map((p) =>
                    renderStrokeElement(
                      p.tempId,
                      p.tool,
                      p.color,
                      p.width,
                      p.points,
                      p.text
                    )
                  )}

                {activeDrawingPoints &&
                  tool !== 'pointer' &&
                  tool !== 'pan' &&
                  tool !== 'text' &&
                  renderStrokeElement(
                    'active_preview',
                    tool as PersistedStrokeTool,
                    color,
                    strokeWidth,
                    activeDrawingPoints,
                    ''
                  )}
              </svg>

              {/* Synced Real-Time Laser Pointer */}
              {activeSession?.pointerVisible &&
                activeSlideIndex === activeSession.currentSlideIndex && (
                  <div
                    className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-red-600 ring-4 ring-red-500/35 pointer-events-none transition-all duration-75"
                    style={{
                      left: `${activeSession.pointerX * 100}%`,
                      top: `${activeSession.pointerY * 100}%`,
                    }}
                  />
                )}

              {/* Inline Text Annotation Input */}
              {textDraft && (
                <form
                  onSubmit={handleSubmitTextAnnotation}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  className="absolute z-20 flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-1 shadow-lg"
                  style={{
                    left: `${Math.min(72, Math.max(2, textDraft.x * 100))}%`,
                    top: `${Math.min(84, Math.max(4, textDraft.y * 100))}%`,
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={VALIDATION_LIMITS.TEACHING_TEXT_MAX}
                    value={textDraft.value}
                    onChange={(ev) =>
                      setTextDraft((prev) => (prev ? { ...prev, value: ev.target.value } : null))
                    }
                    placeholder="Escribe nota..."
                    className="px-2 py-1 text-xs border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-700 w-40"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 text-xs font-semibold bg-[#0B1136] text-white rounded cursor-pointer"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextDraft(null)}
                    className="px-1.5 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    ✕
                  </button>
                </form>
              )}
              </div>
            </div>
          </div>

          {/* Slide Pagination & Thumbnails */}
          <div className="px-4 py-3 border-t border-slate-200 bg-white space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={activeSlideIndex <= 0}
                onClick={() => void handleGoToSlide(activeSlideIndex - 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                Anterior
              </button>

              <div className="text-xs font-mono tabular-nums text-slate-700">
                Diapositiva <strong>{activeSlideIndex + 1}</strong> de{' '}
                <strong>{displayedSlides.length}</strong>
              </div>

              <button
                type="button"
                disabled={activeSlideIndex >= displayedSlides.length - 1}
                onClick={() => void handleGoToSlide(activeSlideIndex + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Siguiente
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {displayedSlides.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {displayedSlides.map((slide, idx) => {
                  const selected = idx === activeSlideIndex;
                  return (
                    <button
                      key={slide.slideIndex}
                      type="button"
                      onClick={() => void handleGoToSlide(idx)}
                      className={`shrink-0 w-24 rounded-lg border overflow-hidden text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#0B1136] ring-2 ring-[#0B1136]/30'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="aspect-video bg-slate-100 flex items-center justify-center overflow-hidden">
                        {slide.imageDataUrl ? (
                          <img
                            src={slide.imageDataUrl}
                            alt={`Miniatura ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[10px] font-mono text-slate-500">
                            Pág. {idx + 1}
                          </span>
                        )}
                      </div>
                      <div className="px-1.5 py-0.5 text-[10px] font-mono text-slate-700 bg-white truncate">
                        {idx + 1}. {slide.title || 'Lámina'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Side Panel: Connected Disciples & Slide Notes */}
        {!fullscreenBoard && (
          <div className="xl:col-span-3 space-y-4">
            {currentSlide?.bodyText && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Contenido de Diapositiva {activeSlideIndex + 1}
                </div>
                <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed max-h-48 overflow-y-auto">
                  {currentSlide.bodyText}
                </p>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0B1136] shrink-0" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {isHost ? 'Línea Convocada' : 'Sala Compartida'}
                  </h3>
                </div>
                {isHost && (
                  <span className="text-xs font-mono tabular-nums font-bold text-slate-700">
                    {participants.length}
                  </span>
                )}
              </div>

              {isHost ? (
                participants.length === 0 ? (
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Al presionar <strong>Iniciar Enseñanza</strong>, aparecerán aquí los miembros
                    vinculados bajo tu línea discipular que recibieron el aviso.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {participants.map((p) => (
                      <div
                        key={p.id}
                        className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {p.memberName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{p.lineName}</div>
                        </div>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-600 leading-relaxed">
                  Estás conectado en tiempo real a la enseñanza de{' '}
                  <strong>{activeSession?.hostName}</strong>. Cada cambio de página, visibilidad,
                  desplazamiento, puntero o anotación aparecerá automáticamente en tu pantalla.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
