import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FlaskConical,
  GitFork,
  KeyRound,
  ListTree,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  calculateProgressPct,
  computeMemberMonthlyQualifiedLevel,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  formatRemainingCountdown,
  formatWeekLabel,
  getComplianceStatus,
  getMemberTestOverrideRemainingMs,
  getMonthKeyFromWeekKey,
  isExemptLeadershipLevel,
  isMemberTestOverrideConfigured,
  LeaderProfile,
  LeadershipLevel,
  MEMBER_ASSIGNABLE_LEVELS,
  MonthClosure,
  NetworkMember,
  SponsorshipNode,
  WEEKLY_TARGETS,
  WeeklyProgress,
  WorkEvidence,
} from '../../types/ddl';

interface SponsorshipTreeViewProps {
  leader: LeaderProfile;
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  evidences?: WorkEvidence[];
  ownMemberRecord?: NetworkMember | null;
  ownProgressLogs?: WeeklyProgress[];
  selectedWeek: string;
  closedMonths?: Map<string, MonthClosure>;
  onAddUnderSponsor: (sponsorMemberId: string) => void;
  onEditMember: (member: NetworkMember) => void;
  onQuickSaveProgress: (params: {
    memberId: string;
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
    diezmoDone?: boolean;
  }) => Promise<void>;
  onGenerateInvite?: (member: NetworkMember) => Promise<string>;
  onOverrideMemberLevel?: (memberId: string, nextLevel: LeadershipLevel) => Promise<void>;
  onFinishTestOverride?: (memberId: string) => Promise<void>;
}

type MapViewMode = 'tree' | 'outline';
type TreeZoomMode = 'fit' | 'manual';

interface FitTreeViewportProps {
  zoomMode: TreeZoomMode;
  manualZoom: number;
  fitHeightToo?: boolean;
  onFitScaleChange?: (scale: number) => void;
  children: React.ReactNode;
}

const FitTreeViewport: React.FC<FitTreeViewportProps> = ({
  zoomMode,
  manualZoom,
  fitHeightToo = false,
  onFitScaleChange,
  children,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const viewportEl = viewportRef.current;
    const contentEl = contentRef.current;
    if (!viewportEl || !contentEl) return;

    const measure = () => {
      const vw = viewportEl.clientWidth;
      const vh = viewportEl.clientHeight;
      setViewportSize((prev) =>
        prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh }
      );

      const cw = contentEl.offsetWidth;
      const ch = contentEl.offsetHeight;
      setNaturalSize((prev) =>
        prev.width === cw && prev.height === ch ? prev : { width: cw, height: ch }
      );
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(viewportEl);
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, []);

  const fitScale = useMemo(() => {
    if (viewportSize.width <= 0 || naturalSize.width <= 0) return 1;
    const widthRatio = Math.max(0.1, viewportSize.width - 8) / naturalSize.width;
    let ratio = widthRatio;
    if (fitHeightToo && viewportSize.height > 0 && naturalSize.height > 0) {
      const heightRatio = Math.max(0.1, viewportSize.height - 8) / naturalSize.height;
      ratio = Math.min(widthRatio, heightRatio);
    }
    return Math.max(0.22, Math.min(1, Number(ratio.toFixed(3))));
  }, [viewportSize, naturalSize, fitHeightToo]);

  useEffect(() => {
    onFitScaleChange?.(fitScale);
  }, [fitScale, onFitScaleChange]);

  const appliedScale = zoomMode === 'fit' ? fitScale : manualZoom;
  const scaledWidth =
    naturalSize.width > 0 ? Math.ceil(naturalSize.width * appliedScale) : undefined;
  const scaledHeight =
    naturalSize.height > 0 ? Math.ceil(naturalSize.height * appliedScale) : undefined;

  return (
    <div
      ref={viewportRef}
      className={`w-full ${fitHeightToo ? 'h-full overflow-auto' : 'overflow-x-auto overflow-y-hidden'}`}
    >
      <div
        className="mx-auto relative"
        style={
          scaledWidth && scaledHeight
            ? { width: `${scaledWidth}px`, height: `${scaledHeight}px` }
            : undefined
        }
      >
        <div
          ref={contentRef}
          className="w-max"
          style={
            appliedScale !== 1
              ? {
                  transform: `scale(${appliedScale})`,
                  transformOrigin: 'top left',
                }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export const SponsorshipTreeView: React.FC<SponsorshipTreeViewProps> = ({
  leader,
  members,
  progressLogs,
  evidences = [],
  ownMemberRecord = null,
  ownProgressLogs = [],
  selectedWeek,
  closedMonths,
  onAddUnderSponsor,
  onEditMember,
  onQuickSaveProgress,
  onGenerateInvite,
  onOverrideMemberLevel,
  onFinishTestOverride,
}) => {
  const [viewMode, setViewMode] = useState<MapViewMode>('tree');
  const [searchQuery, setSearchQuery] = useState('');
  const [lineFilter, setLineFilter] = useState<string>('ALL');
  const [hiddenLines, setHiddenLines] = useState<Set<string>>(new Set());
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [overridingLevel, setOverridingLevel] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isTreeFullscreen, setIsTreeFullscreen] = useState(false);
  const [treeZoomMode, setTreeZoomMode] = useState<TreeZoomMode>('fit');
  const [treeZoom, setTreeZoom] = useState<number>(1);
  const [computedFitScale, setComputedFitScale] = useState<number>(1);
  const enteredNativeFullscreenRef = useRef(false);

  const effectiveTreeZoom = treeZoomMode === 'fit' ? computedFitScale : treeZoom;

  const handleStepTreeZoom = (delta: number) => {
    const base = treeZoomMode === 'fit' ? computedFitScale : treeZoom;
    const next = Math.max(0.25, Math.min(1.3, Number((base + delta).toFixed(2))));
    setTreeZoomMode('manual');
    setTreeZoom(next);
  };

  const canPastoralOverride = isExemptLeadershipLevel(leader.leadershipLevel);

  const hasActiveTests = useMemo(
    () => members.some((m) => isMemberTestOverrideConfigured(m)),
    [members]
  );

  useEffect(() => {
    if (!hasActiveTests) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveTests]);

  const exitTreeFullscreen = () => {
    setIsTreeFullscreen(false);
    if (document.fullscreenElement) {
      enteredNativeFullscreenRef.current = false;
      void document.exitFullscreen().catch(() => {});
    }
  };

  const enterTreeFullscreen = () => {
    setIsTreeFullscreen(true);
    const requestFn = document.documentElement.requestFullscreen?.bind(
      document.documentElement
    );
    if (requestFn) {
      void requestFn()
        .then(() => {
          enteredNativeFullscreenRef.current = true;
        })
        .catch(() => {
          enteredNativeFullscreenRef.current = false;
        });
    }
  };

  useEffect(() => {
    if (viewMode !== 'tree' && isTreeFullscreen) {
      exitTreeFullscreen();
    }
  }, [viewMode, isTreeFullscreen]);

  useEffect(() => {
    if (!isTreeFullscreen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitTreeFullscreen();
      }
    };
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && enteredNativeFullscreenRef.current) {
        enteredNativeFullscreenRef.current = false;
        setIsTreeFullscreen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [isTreeFullscreen]);
  const selectedWeekMonth = getMonthKeyFromWeekKey(selectedWeek);
  const activeClosure = closedMonths?.get(selectedWeekMonth);
  const lockedByClosure = Boolean(activeClosure && !canPastoralOverride);

  const progressMap = useMemo(() => {
    const map = new Map<string, WeeklyProgress>();
    for (const log of progressLogs) {
      if (log.weekKey === selectedWeek) {
        map.set(log.memberId, log);
      }
    }
    return map;
  }, [progressLogs, selectedWeek]);

  const monthlyStandingByMemberId = useMemo(() => {
    const map = new Map<string, { level: LeadershipLevel; totalPoints: number }>();
    for (const m of members) {
      map.set(
        m.id,
        computeMemberMonthlyQualifiedLevel({
          member: m,
          progressLogs,
          evidences,
          monthKey: selectedWeekMonth,
        })
      );
    }
    return map;
  }, [members, progressLogs, evidences, selectedWeekMonth]);

  const getDisplayedMemberStanding = (member: NetworkMember) => {
    const monthly = monthlyStandingByMemberId.get(member.id) ?? {
      level: member.leadershipLevel,
      totalPoints: 0,
    };
    const isExempt = isExemptLeadershipLevel(member.leadershipLevel);
    const isTestActive = isMemberTestOverrideConfigured(member);
    const level: LeadershipLevel =
      isExempt || isTestActive ? member.leadershipLevel : monthly.level;
    return {
      level,
      monthlyLevel: monthly.level,
      totalPoints: monthly.totalPoints,
      isExempt,
      isTestActive,
    };
  };

  const ownRootDisplayedLevel = useMemo<LeadershipLevel>(() => {
    if (isExemptLeadershipLevel(leader.leadershipLevel)) {
      return leader.leadershipLevel;
    }
    if (ownMemberRecord) {
      if (isMemberTestOverrideConfigured(ownMemberRecord)) {
        return ownMemberRecord.leadershipLevel;
      }
      const combinedLogs = [...ownProgressLogs, ...progressLogs];
      return computeMemberMonthlyQualifiedLevel({
        member: ownMemberRecord,
        progressLogs: combinedLogs,
        evidences,
        monthKey: selectedWeekMonth,
      }).level;
    }
    return leader.leadershipLevel;
  }, [
    leader.leadershipLevel,
    ownMemberRecord,
    ownProgressLogs,
    progressLogs,
    evidences,
    selectedWeekMonth,
  ]);

  const lineStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of members) {
      const key = m.lineName || 'Sin Línea';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [members]);

  const treeRoots = useMemo(() => {
    const filtered = members.filter((m) => {
      const lineKey = m.lineName || 'Sin Línea';
      if (lineFilter !== 'ALL' && lineKey !== lineFilter) return false;
      if (hiddenLines.has(lineKey)) return false;
      return true;
    });

    const idSet = new Set(filtered.map((m) => m.id));
    const memberByLinkedUid = new Map<string, NetworkMember>();
    for (const m of filtered) {
      if (m.linkedUid) memberByLinkedUid.set(m.linkedUid, m);
    }

    const childrenByParent = new Map<string, NetworkMember[]>();

    for (const m of filtered) {
      let parentKey = 'ROOT';
      if (m.sponsorMemberId !== 'ROOT' && idSet.has(m.sponsorMemberId)) {
        parentKey = m.sponsorMemberId;
      } else if (m.leaderUid !== leader.uid && memberByLinkedUid.has(m.leaderUid)) {
        parentKey = memberByLinkedUid.get(m.leaderUid)!.id;
      }
      const arr = childrenByParent.get(parentKey) || [];
      arr.push(m);
      childrenByParent.set(parentKey, arr);
    }

    const visited = new Set<string>();
    const buildNode = (member: NetworkMember, depth: number): SponsorshipNode => {
      visited.add(member.id);
      const rawChildren = childrenByParent.get(member.id) || [];
      const childNodes = rawChildren
        .filter((c) => !visited.has(c.id))
        .map((c) => buildNode(c, depth + 1));

      const downlineTotal = childNodes.reduce((acc, ch) => acc + 1 + ch.totalDownline, 0);
      const completionPct = calculateProgressPct(progressMap.get(member.id));

      return {
        member,
        depth,
        children: childNodes,
        totalDownline: downlineTotal,
        completionPct,
      };
    };

    const roots = childrenByParent.get('ROOT') || [];
    return roots.map((r) => buildNode(r, 1));
  }, [members, lineFilter, hiddenLines, progressMap, leader.uid]);

  const matchesSearch = (node: SponsorshipNode): boolean => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const displayedLevel = getDisplayedMemberStanding(node.member).level;
    if (
      node.member.fullName.toLowerCase().includes(q) ||
      displayedLevel.toLowerCase().includes(q) ||
      formatLeadershipLevelLabel(displayedLevel).toLowerCase().includes(q) ||
      node.member.lineName.toLowerCase().includes(q)
    ) {
      return true;
    }
    return node.children.some(matchesSearch);
  };

  const visibleRoots = useMemo(
    () => treeRoots.filter(matchesSearch),
    [treeRoots, searchQuery, monthlyStandingByMemberId]
  );

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId]
  );

  const selectedStanding = selectedMember
    ? getDisplayedMemberStanding(selectedMember)
    : null;
  const selectedLog = selectedMember ? progressMap.get(selectedMember.id) : undefined;

  const canDiscipleUnderMember = (member: NetworkMember): boolean =>
    member.leaderUid === leader.uid ||
    (Boolean(leader.linkedMemberId) && member.sponsorMemberId === leader.linkedMemberId) ||
    (member.uplineUids ?? []).includes(leader.uid);

  const canEditMemberProgress = (member: NetworkMember): boolean =>
    member.leaderUid === leader.uid ||
    canPastoralOverride ||
    (Boolean(leader.linkedMemberId) && member.sponsorMemberId === leader.linkedMemberId);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllNodes = () => setCollapsedIds(new Set());
  const collapseAllNodes = () => {
    const allWithChildren = new Set<string>();
    const walk = (nodes: SponsorshipNode[]) => {
      for (const n of nodes) {
        if (n.children.length > 0) {
          allWithChildren.add(n.member.id);
          walk(n.children);
        }
      }
    };
    walk(treeRoots);
    setCollapsedIds(allWithChildren);
  };

  const toggleLineVisibility = (lineName: string) => {
    setHiddenLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineName)) next.delete(lineName);
      else next.add(lineName);
      return next;
    });
  };

  const showAllLines = () => setHiddenLines(new Set());
  const hideAllLines = () => setHiddenLines(new Set(lineStats.map((l) => l.name)));

  const handleMetricChange = async (
    patch: Partial<{
      audioDiarioCount: number;
      devocionalesCount: number;
      resumenLecturaDone: boolean;
      resumenLecturaTema: string;
      reunionSocialDone: boolean;
      diezmoDone: boolean;
    }>
  ) => {
    if (!selectedMember) return;
    setSavingProgress(true);
    try {
      await onQuickSaveProgress({
        memberId: selectedMember.id,
        audioDiarioCount: patch.audioDiarioCount ?? selectedLog?.audioDiarioCount ?? 0,
        devocionalesCount: patch.devocionalesCount ?? selectedLog?.devocionalesCount ?? 0,
        resumenLecturaDone: patch.resumenLecturaDone ?? selectedLog?.resumenLecturaDone ?? false,
        resumenLecturaTema: patch.resumenLecturaTema ?? selectedLog?.resumenLecturaTema ?? '',
        reunionSocialDone: patch.reunionSocialDone ?? selectedLog?.reunionSocialDone ?? false,
        diezmoDone: patch.diezmoDone ?? selectedLog?.diezmoDone ?? false,
      });
    } finally {
      setSavingProgress(false);
    }
  };

  // Schematic (Esquema) node renderer
  const renderOutlineNode = (node: SponsorshipNode) => {
    if (!matchesSearch(node)) return null;
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedIds.has(node.member.id);
    const isSelected = selectedMemberId === node.member.id;
    const st = getComplianceStatus(node.completionPct);
    const standing = getDisplayedMemberStanding(node.member);

    return (
      <div key={node.member.id} className="select-none">
        <div
          onClick={() => setSelectedMemberId(node.member.id)}
          className={`group flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
            isSelected
              ? 'border-[#0B1136] bg-blue-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                aria-label={isCollapsed ? 'Extender línea' : 'Esconder línea'}
                title={isCollapsed ? 'Extender línea' : 'Esconder línea'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(node.member.id);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded cursor-pointer"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-6 shrink-0" />
            )}

            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                {node.member.fullName}
              </div>
              <div className="text-xs text-slate-500 truncate">
                <span className="font-medium text-slate-700">
                  {formatLeadershipLevelLabel(standing.level)}
                </span>
                {standing.isTestActive ? ' (Prueba)' : ''} · {node.member.lineName} · Gen{' '}
                <span className="font-mono tabular-nums">{node.depth}</span> · Red:{' '}
                <span className="font-mono tabular-nums">{node.totalDownline}</span>
                {node.member.linkedUid ? ' · Vinculado' : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 ml-auto">
            <div className="text-right">
              <div className={`text-xs font-mono font-semibold tabular-nums ${st.textClass}`}>
                {node.completionPct}% · {st.label}
              </div>
              <div className="text-[11px] text-slate-400">{node.member.status}</div>
            </div>

            {hasChildren && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(node.member.id);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                {isCollapsed ? `Extender (${node.totalDownline})` : 'Esconder'}
              </button>
            )}

            {canDiscipleUnderMember(node.member) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddUnderSponsor(node.member.id);
                }}
                title="Discipular nuevo miembro bajo este integrante"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Discipular
              </button>
            )}
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="ml-5 sm:ml-7 pl-4 border-l border-slate-200 mt-2 space-y-2">
            {node.children.map((child) => renderOutlineNode(child))}
          </div>
        )}
      </div>
    );
  };

  // Visual Tree Diagram (Vista Árbol) recursive branch renderer
  const renderTreeBranch = (node: SponsorshipNode) => {
    const visibleChildren = node.children.filter(matchesSearch);
    const hasChildren = visibleChildren.length > 0;
    const isCollapsed = collapsedIds.has(node.member.id);
    const isSelected = selectedMemberId === node.member.id;
    const st = getComplianceStatus(node.completionPct);
    const standing = getDisplayedMemberStanding(node.member);

    return (
      <div className="flex flex-col items-center">
        {/* Node Card */}
        <div
          onClick={() => setSelectedMemberId(node.member.id)}
          className={`w-48 shrink-0 rounded-lg border p-3 text-left transition-colors cursor-pointer ${
            isSelected
              ? 'border-[#0B1136] bg-blue-50/80 ring-1 ring-[#0B1136]'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
            {node.member.fullName}
          </div>
          <div className="text-[11px] text-slate-500 truncate mt-0.5">
            <span className="font-medium text-slate-700">
              {formatLeadershipLevelLabel(standing.level)}
            </span>
            {standing.isTestActive ? ' (Prueba)' : ''} · {node.member.lineName}
            {node.member.linkedUid ? ' · Vinculado' : ''}
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="font-mono tabular-nums text-slate-500">
              Gen {node.depth} · Red {node.totalDownline}
            </span>
            <span className={`font-mono font-semibold tabular-nums ${st.textClass}`}>
              {node.completionPct}%
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between gap-1.5">
            {canDiscipleUnderMember(node.member) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddUnderSponsor(node.member.id);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3 h-3 shrink-0" />
                Discipular
              </button>
            )}

            {node.children.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(node.member.id);
                }}
                className={`inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isCollapsed
                    ? 'bg-[#0B1136] text-white border-[#0B1136]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {isCollapsed ? (
                  <>
                    <ChevronRight className="w-3 h-3 shrink-0" />
                    Extender ({node.totalDownline})
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3 shrink-0" />
                    Esconder
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Children Connectors */}
        {hasChildren && !isCollapsed && (
          <div className="flex flex-col items-center">
            <div className="w-px h-5 bg-slate-300" />
            <div className="flex items-start justify-center">
              {visibleChildren.map((child, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === visibleChildren.length - 1;
                const isOnly = visibleChildren.length === 1;
                return (
                  <div key={child.member.id} className="flex flex-col items-center relative px-1.5">
                    {!isOnly && (
                      <div
                        className={`absolute top-0 h-px bg-slate-300 ${
                          isFirst
                            ? 'left-1/2 right-0'
                            : isLast
                              ? 'left-0 right-1/2'
                              : 'inset-x-0'
                        }`}
                      />
                    )}
                    <div className="w-px h-5 bg-slate-300" />
                    {renderTreeBranch(child)}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderVisibleLinesSection = (compact: boolean = false) => {
    if (lineStats.length === 0 && viewMode !== 'tree') return null;

    return (
      <section
        className={`bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3 ${
          compact ? 'rounded-none border-x-0 border-t-0 px-5 py-2.5' : 'rounded-xl px-4 py-3'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 mr-1">
            Líneas discipulares visibles:
          </span>
          {lineStats.length === 0 ? (
            <span className="text-xs text-slate-400">Sin líneas registradas aún</span>
          ) : (
            lineStats.map((line) => {
              const isHidden = hiddenLines.has(line.name);
              return (
                <button
                  key={line.name}
                  type="button"
                  onClick={() => toggleLineVisibility(line.name)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    isHidden
                      ? 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-700'
                      : 'bg-blue-50/70 border-blue-200 text-[#0B1136] hover:bg-blue-100/70'
                  }`}
                >
                  {isHidden ? (
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {line.name} ({line.count})
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 text-xs">
          {lineStats.length > 0 && (
            <>
              <button
                type="button"
                onClick={showAllLines}
                className="font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                Extender todas
              </button>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={hideAllLines}
                className="font-medium text-slate-600 hover:underline whitespace-nowrap cursor-pointer"
              >
                Esconder todas
              </button>
            </>
          )}

          {viewMode === 'tree' && !compact && (
            <button
              type="button"
              onClick={enterTreeFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1136] rounded-md hover:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              Pantalla completa
            </button>
          )}
        </div>
      </section>
    );
  };

  const renderZoomControls = () => (
    <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg shrink-0">
      <button
        type="button"
        onClick={() => setTreeZoomMode('fit')}
        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
          treeZoomMode === 'fit'
            ? 'bg-white text-slate-900 shadow-sm'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        Encajar
      </button>
      <button
        type="button"
        onClick={() => handleStepTreeZoom(-0.15)}
        aria-label="Alejar árbol"
        title="Alejar"
        className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-colors cursor-pointer"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          setTreeZoomMode('manual');
          setTreeZoom(1);
        }}
        title="Restablecer al 100%"
        className="px-1.5 py-1 text-xs font-mono tabular-nums text-slate-700 hover:text-slate-900 whitespace-nowrap cursor-pointer"
      >
        {Math.round(effectiveTreeZoom * 100)}%
      </button>
      <button
        type="button"
        onClick={() => handleStepTreeZoom(0.15)}
        aria-label="Acercar árbol"
        title="Acercar"
        className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-colors cursor-pointer"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderTreeDiagramCanvas = () => (
    <div className="min-w-max flex flex-col items-center py-2 mx-auto">
      {/* Leader Root Node */}
      <div className="w-64 rounded-xl bg-[#0B1136] text-white p-4 text-center space-y-1.5">
        <div className="text-[11px] font-mono text-blue-200 truncate">
          CABECERA DE RED · {leader.branch}
        </div>
        <div className="text-base font-bold truncate">{leader.displayName}</div>
        <div className="text-xs text-slate-300">
          {formatLeadershipLevelLabel(ownRootDisplayedLevel)} · Red:{' '}
          <span className="font-mono tabular-nums">{members.length}</span>
        </div>
        <button
          type="button"
          onClick={() => onAddUnderSponsor('ROOT')}
          className="mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-[#0B1136] rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5 shrink-0" />
          Discipular Frontal
        </button>
      </div>

      {visibleRoots.length === 0 ? (
        <div className="mt-6 text-center space-y-3 max-w-sm">
          <p className="text-sm text-slate-600">
            {members.length === 0
              ? 'Aún no hay miembros en tu red discipular.'
              : hiddenLines.size > 0
                ? 'Todas las líneas visibles están escondidas. Usa los botones superiores para extender las líneas que deseas observar.'
                : 'No se encontraron coincidencias para la búsqueda.'}
          </p>
          {hiddenLines.size > 0 && members.length > 0 && (
            <button
              type="button"
              onClick={showAllLines}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
            >
              Extender todas las líneas
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center">
          <div className="w-px h-6 bg-slate-300" />
          <div className="flex items-start justify-center">
            {visibleRoots.map((rootNode, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === visibleRoots.length - 1;
              const isOnly = visibleRoots.length === 1;
              return (
                <div
                  key={rootNode.member.id}
                  className="flex flex-col items-center relative px-2"
                >
                  {!isOnly && (
                    <div
                      className={`absolute top-0 h-px bg-slate-300 ${
                        isFirst
                          ? 'left-1/2 right-0'
                          : isLast
                            ? 'left-0 right-1/2'
                            : 'inset-x-0'
                      }`}
                    />
                  )}
                  <div className="w-px h-6 bg-slate-300" />
                  {renderTreeBranch(rootNode)}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Primary Toolbar: Search, Filter, View Mode Switcher, Global Actions */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, nivel o línea..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <select
            aria-label="Filtrar por línea discipular"
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="ALL">Todas las líneas ({lineStats.length})</option>
            {lineStats.map((line) => (
              <option key={line.name} value={line.name}>
                {line.name} ({line.count})
              </option>
            ))}
          </select>

          {/* Segmented View Mode Switcher: Árbol vs Esquema */}
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0 self-start sm:self-auto"
            role="group"
            aria-label="Modo de visualización del mapa"
          >
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'tree'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitFork className="w-3.5 h-3.5" />
              Vista Árbol
            </button>
            <button
              type="button"
              onClick={() => setViewMode('outline')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'outline'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              Vista Esquema
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={expandAllNodes}
            className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            Extender ramas
          </button>
          <button
            type="button"
            onClick={collapseAllNodes}
            className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            Esconder ramas
          </button>
          <button
            type="button"
            onClick={() => onAddUnderSponsor('ROOT')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo Frontal
          </button>
        </div>
      </section>

      {/* Per-Line Visibility Controls (Extend / Hide entire Discipular Lines + Fullscreen when Vista Árbol is active) */}
      {renderVisibleLinesSection(false)}

      {/* Main Map + Member Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section
          className={`space-y-3 min-w-0 ${
            viewMode === 'tree' && !selectedMember ? 'xl:col-span-12' : 'xl:col-span-8'
          }`}
        >
          {viewMode === 'outline' ? (
            <>
              {/* Leader Root Card in Outline Mode */}
              <div className="bg-[#0B1136] text-white rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-mono text-blue-200">
                    CABECERA DE RED · {leader.branch}
                  </div>
                  <div className="text-lg font-bold mt-0.5">{leader.displayName}</div>
                  <div className="text-xs text-slate-300">
                    {formatLeadershipLevelLabel(ownRootDisplayedLevel)} · Total en red:{' '}
                    <span className="font-mono tabular-nums">{members.length}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAddUnderSponsor('ROOT')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white text-[#0B1136] rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Discipular Frontal
                </button>
              </div>

              {visibleRoots.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                  <p className="text-sm font-medium text-slate-700">
                    {members.length === 0
                      ? 'No hay miembros registrados en tu mapa de líneas discipulares.'
                      : hiddenLines.size > 0
                        ? 'Las líneas seleccionadas están escondidas. Haz clic en "Extender todas" para observarlas.'
                        : 'No se encontraron miembros con los filtros aplicados.'}
                  </p>
                  {members.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => onAddUnderSponsor('ROOT')}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Agregar Primer Frontal
                    </button>
                  ) : (
                    hiddenLines.size > 0 && (
                      <button
                        type="button"
                        onClick={showAllLines}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
                      >
                        Extender todas las líneas
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div className="pl-2 sm:pl-4 border-l border-slate-300 space-y-2.5">
                  {visibleRoots.map((rootNode) => renderOutlineNode(rootNode))}
                </div>
              )}
            </>
          ) : (
            /* Visual Tree Diagram Mode (Vista Árbol) */
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <p className="text-xs text-slate-500">
                  {selectedMember
                    ? `Seleccionado: ${selectedMember.fullName}`
                    : 'Haz clic en cualquier integrante del árbol para abrir su ficha y registrar su avance semanal.'}
                </p>
                {renderZoomControls()}
              </div>
              <FitTreeViewport
                zoomMode={treeZoomMode}
                manualZoom={treeZoom}
                onFitScaleChange={setComputedFitScale}
              >
                {renderTreeDiagramCanvas()}
              </FitTreeViewport>
            </div>
          )}
        </section>

        {/* Member Inspector & Quick Weekly Scorecard */}
        {(viewMode === 'outline' || selectedMember) && (
          <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 sticky top-22">
            {!selectedMember ? (
              <div className="py-10 text-center space-y-2">
                <div className="text-sm font-semibold text-slate-800">
                  Selecciona un miembro del mapa
                </div>
                <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                  Haz clic en cualquier integrante de tus líneas discipulares para revisar su ficha y
                  actualizar su avance semanal del modelo educativo.
                </p>
              </div>
            ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {selectedMember.fullName}
                  </h3>
                  <div className="text-xs text-slate-600 mt-0.5">
                    <span className="font-semibold text-slate-800">
                      {formatLeadershipLevelLabel(selectedStanding?.level ?? selectedMember.leadershipLevel)}
                    </span>
                    {selectedStanding?.isTestActive ? ' (Prueba)' : ''} · {selectedMember.lineName}
                  </div>
                  <div className="text-xs text-slate-500 font-mono mt-1">
                    Mes ({formatMonthLabel(selectedWeekMonth)}):{' '}
                    {selectedStanding?.totalPoints ?? 0} pts
                    {selectedStanding?.isTestActive
                      ? ` · Según progreso: ${formatLeadershipLevelLabel(selectedStanding.monthlyLevel)}`
                      : ''}
                  </div>
                  <div className="text-xs text-slate-400 font-mono mt-0.5">
                    Ingreso: {selectedMember.joinedDate}
                    {selectedMember.linkedUid ? ' · Cuenta vinculada' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedMember.leaderUid === leader.uid && (
                    <button
                      type="button"
                      onClick={() => onEditMember(selectedMember)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedMemberId(null)}
                    aria-label="Cerrar ficha de miembro"
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Invitation / Linking Box for owned members */}
              {selectedMember.leaderUid === leader.uid && !selectedMember.linkedUid && (
                <div className="pb-3 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
                  {selectedMember.inviteCode ? (
                    <>
                      <div>
                        <span className="text-slate-500">Código invitación: </span>
                        <span className="font-mono font-semibold text-[#0B1136] select-all">
                          {selectedMember.inviteCode}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(selectedMember.inviteCode!);
                            setCopiedInvite(true);
                            setTimeout(() => setCopiedInvite(false), 2000);
                          } catch {
                            // Ignore
                          }
                        }}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium cursor-pointer"
                      >
                        {copiedInvite ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-slate-500">Sin vincular cuenta propia</span>
                      {onGenerateInvite && (
                        <button
                          type="button"
                          disabled={generatingInvite}
                          onClick={async () => {
                            setGeneratingInvite(true);
                            try {
                              await onGenerateInvite(selectedMember);
                            } finally {
                              setGeneratingInvite(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-[#0B1136] hover:underline cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          {generatingInvite ? 'Generando...' : 'Generar código'}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Pastoral Level Override (Test Mode: 1, 3, or 5 min) */}
              {canPastoralOverride && onOverrideMemberLevel && (
                <div className="pb-3 border-b border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="inspector-pastoral-level"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
                    >
                      <FlaskConical className="w-3.5 h-3.5 text-[#0B1136]" />
                      Ajuste Pastoral de Nivel DDL (Pruebas)
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    Solo para pruebas (1, 3 o 5 min). Al finalizar volverá al nivel según su
                    progreso del mes.
                  </p>
                  <select
                    id="inspector-pastoral-level"
                    disabled={overridingLevel}
                    value={selectedStanding?.level ?? selectedMember.leadershipLevel}
                    onChange={async (e) => {
                      const nextLvl = e.target.value as LeadershipLevel;
                      const currentDisplayed =
                        selectedStanding?.level ?? selectedMember.leadershipLevel;
                      if (nextLvl === currentDisplayed) return;
                      setOverridingLevel(true);
                      try {
                        await onOverrideMemberLevel(selectedMember.id, nextLvl);
                      } finally {
                        setOverridingLevel(false);
                      }
                    }}
                    className="w-full px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:opacity-60"
                  >
                    {MEMBER_ASSIGNABLE_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatLeadershipLevelLabel(lvl)}
                      </option>
                    ))}
                  </select>

                  {isMemberTestOverrideConfigured(selectedMember) && (
                    <div className="p-2 rounded-lg border border-blue-200 bg-blue-50 text-[11px] text-blue-950 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold">
                        <Clock className="w-3 h-3 text-[#0B1136]" />
                        Prueba:{' '}
                        {formatRemainingCountdown(
                          getMemberTestOverrideRemainingMs(selectedMember, nowMs)
                        )}
                      </span>
                      {onFinishTestOverride && (
                        <button
                          type="button"
                          disabled={overridingLevel}
                          onClick={async () => {
                            setOverridingLevel(true);
                            try {
                              await onFinishTestOverride(selectedMember.id);
                            } finally {
                              setOverridingLevel(false);
                            }
                          }}
                          className="font-semibold text-[#0B1136] hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Finalizar ahora
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Avance en {formatWeekLabel(selectedWeek)}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {calculateProgressPct(selectedLog)}%
                  </span>
                </div>

                {lockedByClosure && activeClosure ? (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2">
                    Mes cerrado ({formatMonthLabel(selectedWeekMonth)}) por{' '}
                    {activeClosure.pastorName}. Solo el Pastor General o Pastor de Filial pueden
                    modificar registros.
                  </p>
                ) : !canEditMemberProgress(selectedMember) ? (
                  <p className="text-[11px] text-slate-500">
                    Avance semanal registrado por su discipulador directo (solo lectura).
                  </p>
                ) : null}

                {/* Audio Diario */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Audio Diario (días escuchados)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedLog?.audioDiarioCount ?? 0}/7
                    </span>
                  </div>
                  <div className="grid grid-cols-8 gap-1">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((val) => {
                      const canEdit =
                        !lockedByClosure && canEditMemberProgress(selectedMember);
                      return (
                        <button
                          key={val}
                          type="button"
                          disabled={savingProgress || !canEdit}
                          onClick={() => void handleMetricChange({ audioDiarioCount: val })}
                          className={`py-1.5 text-xs font-mono rounded border transition-colors disabled:opacity-60 cursor-pointer ${
                            (selectedLog?.audioDiarioCount ?? 0) === val
                              ? 'bg-[#0B1136] text-white border-[#0B1136]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Devocionales Virtuales */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Devocionales Virtuales ({WEEKLY_TARGETS.DEVOCIONALES}/sem)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedLog?.devocionalesCount ?? 0}/{WEEKLY_TARGETS.DEVOCIONALES}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[0, 1, 2, 3].map((val) => {
                      const canEdit =
                        !lockedByClosure && canEditMemberProgress(selectedMember);
                      return (
                        <button
                          key={val}
                          type="button"
                          disabled={savingProgress || !canEdit}
                          onClick={() => void handleMetricChange({ devocionalesCount: val })}
                          className={`py-1.5 text-xs font-mono rounded border transition-colors disabled:opacity-60 cursor-pointer ${
                            (selectedLog?.devocionalesCount ?? 0) === val
                              ? 'bg-[#0B1136] text-white border-[#0B1136]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Resumen de Lectura Semanal & Reunión Social */}
                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-between p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-medium text-slate-700">
                      Resumen de Lectura ({WEEKLY_TARGETS.RESUMENES}/sem) ·{' '}
                      <span className="font-mono">
                        {selectedLog?.resumenLecturaDone ? '1/1' : '0/1'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      disabled={
                        savingProgress ||
                        lockedByClosure ||
                        !canEditMemberProgress(selectedMember)
                      }
                      checked={Boolean(selectedLog?.resumenLecturaDone)}
                      onChange={(e) =>
                        void handleMetricChange({ resumenLecturaDone: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0B1136]"
                    />
                  </label>

                  <label className="flex items-center justify-between p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-medium text-slate-700">
                      Reunión Social ({WEEKLY_TARGETS.REUNIONES_SOCIALES}/sem) ·{' '}
                      <span className="font-mono">
                        {selectedLog?.reunionSocialDone ? '1/1' : '0/1'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      disabled={
                        savingProgress ||
                        lockedByClosure ||
                        !canEditMemberProgress(selectedMember)
                      }
                      checked={Boolean(selectedLog?.reunionSocialDone)}
                      onChange={(e) =>
                        void handleMetricChange({ reunionSocialDone: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0B1136]"
                    />
                  </label>

                  <label className="flex items-center justify-between p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-medium text-slate-700">
                      Diezmo (10% · 1+/mes) ·{' '}
                      <span className="font-mono">
                        {selectedLog?.diezmoDone ? '1/1' : '0/1'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      disabled={
                        savingProgress ||
                        lockedByClosure ||
                        !canEditMemberProgress(selectedMember)
                      }
                      checked={Boolean(selectedLog?.diezmoDone)}
                      onChange={(e) =>
                        void handleMetricChange({ diezmoDone: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0B1136]"
                    />
                  </label>
                </div>

                {selectedMember.notes && (
                  <div className="pt-2 border-t border-slate-200 text-xs text-slate-600">
                    <span className="font-medium text-slate-700 block mb-1">Notas:</span>
                    {selectedMember.notes}
                  </div>
                )}
              </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Fullscreen Tree Workspace Overlay (Vista Árbol) */}
      {isTreeFullscreen && viewMode === 'tree' && (
        <div
          className="fixed inset-0 z-40 bg-slate-50 flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Vista Árbol en Pantalla Completa"
        >
          <div className="bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">
                Mapa de Líneas Discipulares · Vista Árbol
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums truncate">
                {leader.displayName} · {leader.branch} · {members.length} miembros en red
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar miembro..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700 w-44 sm:w-56"
                />
              </div>

              {renderZoomControls()}

              <button
                type="button"
                onClick={expandAllNodes}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                Extender ramas
              </button>
              <button
                type="button"
                onClick={collapseAllNodes}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                Esconder ramas
              </button>

              <button
                type="button"
                onClick={() => onAddUnderSponsor('ROOT')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nuevo Frontal
              </button>

              <button
                type="button"
                onClick={exitTreeFullscreen}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                Salir de pantalla completa
              </button>
            </div>
          </div>

          {renderVisibleLinesSection(true)}

          <div className="flex-1 min-h-0 flex">
            <div className="flex-1 min-w-0 p-4 sm:p-6 bg-slate-50">
              <FitTreeViewport
                zoomMode={treeZoomMode}
                manualZoom={treeZoom}
                fitHeightToo
                onFitScaleChange={setComputedFitScale}
              >
                {renderTreeDiagramCanvas()}
              </FitTreeViewport>
            </div>

            {selectedMember && (
              <aside className="hidden lg:block w-88 border-l border-slate-200 bg-white overflow-y-auto p-5 shrink-0">
                <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 mb-4">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {selectedMember.fullName}
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {formatLeadershipLevelLabel(selectedStanding?.level ?? selectedMember.leadershipLevel)}
                      {selectedStanding?.isTestActive ? ' (Prueba)' : ''} · {selectedMember.lineName}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      Progreso {formatMonthLabel(selectedWeekMonth)}: {selectedStanding?.totalPoints ?? 0} pts
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {selectedMember.leaderUid === leader.uid && (
                      <button
                        type="button"
                        onClick={() => onEditMember(selectedMember)}
                        className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedMemberId(null)}
                      aria-label="Cerrar ficha"
                      className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700">
                      {formatWeekLabel(selectedWeek)}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {calculateProgressPct(selectedLog)}%
                    </span>
                  </div>
                  <div className="text-slate-600 font-mono tabular-nums space-y-1">
                    <div>
                      Audios: {selectedLog?.audioDiarioCount ?? 0}/7 · Dev:{' '}
                      {selectedLog?.devocionalesCount ?? 0}/{WEEKLY_TARGETS.DEVOCIONALES}
                    </div>
                    <div>
                      Lectura: {selectedLog?.resumenLecturaDone ? '1/1' : '0/1'} · Social:{' '}
                      {selectedLog?.reunionSocialDone ? '1/1' : '0/1'} · Diezmo:{' '}
                      {selectedLog?.diezmoDone ? '1/1' : '0/1'}
                    </div>
                  </div>
                  {canDiscipleUnderMember(selectedMember) && (
                    <button
                      type="button"
                      onClick={() => onAddUnderSponsor(selectedMember.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Discipular bajo este miembro
                    </button>
                  )}
                </div>
              </aside>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

