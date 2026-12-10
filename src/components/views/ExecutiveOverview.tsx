import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Bell,
  BookOpenCheck,
  Camera,
  Check,
  CheckCheck,
  CircleDollarSign,
  Clock,
  FlaskConical,
  GitFork,
  Lock,
  Megaphone,
  Plus,
  Presentation,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  AppSection,
  calculateLevelOfferingAllocation,
  calculateMonthlyEducationalPct,
  calculateMonthlyQualificationPoints,
  calculateProgressPct,
  DEFAULT_FUND_DISTRIBUTION,
  formatCurrency,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  formatRemainingCountdown,
  formatWeekLabel,
  FundDistributionPercentages,
  getComplianceStatus,
  getCurrentMonthKey,
  getLeaderOfferingPercentage,
  getLeadersSharingLevelCount,
  getMemberTestOverrideRemainingMs,
  getMonthKeyFromWeekKey,
  getNextTierTarget,
  getQualifiedLevelFromMonthlyPoints,
  getRecentMonthKeys,
  isExemptLeadershipLevel,
  isMemberTestOverrideConfigured,
  LEADER_OFFERING_TIERS,
  LEADERSHIP_LEVELS,
  LeaderMonthlyPayout,
  LeaderProfile,
  LeadershipLevel,
  MEMBER_ASSIGNABLE_LEVELS,
  MonthClosure,
  MONTHLY_TARGETS,
  MonthlyFundPool,
  NetworkMember,
  NotificationItem,
  OfferingRecord,
  QUALIFICATION_TIERS,
  VirtualDevotionalHostQualification,
  WEEKLY_TARGETS,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
} from '../../types/ddl';

interface ExecutiveOverviewProps {
  leader: LeaderProfile;
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  ownMemberRecord?: NetworkMember | null;
  ownProgressLogs?: WeeklyProgress[];
  closedMonths?: Map<string, MonthClosure>;
  workReports?: WorkReport[];
  offerings?: OfferingRecord[];
  ownPayouts?: LeaderMonthlyPayout[];
  monthlyFundPools?: MonthlyFundPool[];
  fundDistribution?: FundDistributionPercentages;
  selectedWeek: string;
  recentWeeks: string[];
  loading: boolean;
  onNavigate: (section: AppSection) => void;
  onOpenNewMember: () => void;
  onOpenNewEvidence: () => void;
  onOpenNewOffering: () => void;
  offeringNotice?: string | null;
  onDismissOfferingNotice?: () => void;
  announcementNotice?: string | null;
  onDismissAnnouncementNotice?: () => void;
  receivedNotifications?: NotificationItem[];
  sentNotifications?: NotificationItem[];
  onOpenNewAnnouncement?: () => void;
  onMarkNotificationRead?: (id: string, read?: boolean) => Promise<void>;
  onMarkAllNotificationsRead?: (ids: string[]) => Promise<void>;
  onDeleteNotification?: (id: string) => Promise<void>;
  onJoinTeaching?: (teachingId: string) => void;
  devotionalHostQualification?: VirtualDevotionalHostQualification;
  hasLiveDevotional?: boolean;
  onJoinDevotional?: (devotionalId: string) => void;
  onApplyMemberLevels: (
    updates: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ) => Promise<void>;
  onOverrideMemberLevel?: (memberId: string, nextLevel: LeadershipLevel) => Promise<void>;
  onFinishTestOverride?: (memberId: string) => Promise<void>;
  onApplyLeaderLevel: (nextLevel: LeadershipLevel) => Promise<void>;
  onToggleMonthClosure?: (
    monthKey: string,
    closed: boolean,
    appliedOverrides?: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ) => Promise<{ deletedPhotosCount: number } | void>;
  onPurgeClosedMonthEvidences?: (monthKey: string) => Promise<number>;
}

export const ExecutiveOverview: React.FC<ExecutiveOverviewProps> = ({
  leader,
  members,
  progressLogs,
  evidences,
  ownMemberRecord,
  ownProgressLogs = [],
  closedMonths,
  workReports = [],
  offerings = [],
  ownPayouts = [],
  monthlyFundPools = [],
  fundDistribution = DEFAULT_FUND_DISTRIBUTION,
  selectedWeek,
  recentWeeks,
  loading,
  onNavigate,
  onOpenNewMember,
  onOpenNewEvidence,
  onOpenNewOffering,
  offeringNotice,
  onDismissOfferingNotice,
  announcementNotice,
  onDismissAnnouncementNotice,
  receivedNotifications = [],
  sentNotifications = [],
  onOpenNewAnnouncement,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onJoinTeaching,
  devotionalHostQualification,
  hasLiveDevotional = false,
  onJoinDevotional,
  onApplyMemberLevels,
  onOverrideMemberLevel,
  onFinishTestOverride,
  onApplyLeaderLevel,
  onToggleMonthClosure,
  onPurgeClosedMonthEvidences,
}) => {
  const availableMonths = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(4));
    for (const log of progressLogs) {
      set.add(getMonthKeyFromWeekKey(log.weekKey));
    }
    for (const log of ownProgressLogs) {
      set.add(getMonthKeyFromWeekKey(log.weekKey));
    }
    for (const ev of evidences) {
      if (ev.eventDate) set.add(ev.eventDate.slice(0, 7));
    }
    for (const off of offerings) {
      if (off.monthKey) set.add(off.monthKey);
    }
    for (const p of ownPayouts) {
      if (p.monthKey) set.add(p.monthKey);
    }
    for (const pool of monthlyFundPools) {
      if (pool.monthKey) set.add(pool.monthKey);
    }
    if (closedMonths) {
      closedMonths.forEach((_v, k) => set.add(k));
    }
    set.add(getMonthKeyFromWeekKey(selectedWeek));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [
    progressLogs,
    ownProgressLogs,
    evidences,
    offerings,
    ownPayouts,
    monthlyFundPools,
    closedMonths,
    selectedWeek,
  ]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getMonthKeyFromWeekKey(selectedWeek)
  );
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [confirmBulkClosure, setConfirmBulkClosure] = useState(false);
  const [togglingClosure, setTogglingClosure] = useState(false);
  const [purgingPhotos, setPurgingPhotos] = useState(false);
  const [applyingLeader, setApplyingLeader] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [overridingId, setOverridingId] = useState<string | null>(null);
  const [lastLevelBackup, setLastLevelBackup] = useState<
    { memberId: string; leadershipLevel: LeadershipLevel }[]
  >([]);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'received' | 'sent'>('received');
  const [markingAllNotifs, setMarkingAllNotifs] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canPastoralOverride = isExemptLeadershipLevel(leader.leadershipLevel);
  const canMakeAnnouncement = members.length > 0;
  const hasActiveTestOverrides = useMemo(
    () =>
      Boolean(ownMemberRecord && isMemberTestOverrideConfigured(ownMemberRecord)) ||
      members.some((m) => isMemberTestOverrideConfigured(m)),
    [ownMemberRecord, members]
  );

  useEffect(() => {
    if (!hasActiveTestOverrides) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveTestOverrides]);
  const unreadNotifications = useMemo(
    () => receivedNotifications.filter((n) => !n.read),
    [receivedNotifications]
  );
  const currentMonthKey = getCurrentMonthKey();
  const selectedMonthClosure = closedMonths?.get(selectedMonth);
  const isSelectedMonthClosed = Boolean(selectedMonthClosure);
  const lockedByClosure = isSelectedMonthClosed && !canPastoralOverride;

  const progressByMemberAndWeek = useMemo(() => {
    const map = new Map<string, WeeklyProgress>();
    for (const log of progressLogs) {
      map.set(`${log.memberId}_${log.weekKey}`, log);
    }
    return map;
  }, [progressLogs]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status !== 'Inactivo'),
    [members]
  );

  const frontlineCount = useMemo(() => {
    const idSet = new Set(members.map((m) => m.id));
    const memberByLinkedUid = new Map<string, NetworkMember>();
    for (const m of members) {
      if (m.linkedUid) memberByLinkedUid.set(m.linkedUid, m);
    }

    return members.filter((m) => {
      if (m.sponsorMemberId !== 'ROOT' && idSet.has(m.sponsorMemberId)) {
        return false;
      }
      if (m.leaderUid !== leader.uid && memberByLinkedUid.has(m.leaderUid)) {
        return false;
      }
      return (
        m.sponsorMemberId === 'ROOT' ||
        (Boolean(leader.linkedMemberId) && m.sponsorMemberId === leader.linkedMemberId) ||
        !idSet.has(m.sponsorMemberId)
      );
    }).length;
  }, [members, leader.uid, leader.linkedMemberId]);

  const weekStats = useMemo(() => {
    const targetList = activeMembers.length > 0 ? activeMembers : members;
    const total = targetList.length;
    if (total === 0) {
      return {
        globalPct: 0,
        audioPct: 0,
        audioAvgDays: 0,
        devPct: 0,
        devAvgDays: 0,
        readingPct: 0,
        readingDoneCount: 0,
        socialPct: 0,
        socialDoneCount: 0,
        evaluatedCount: 0,
      };
    }

    let pctSum = 0;
    let audioSum = 0;
    let devSum = 0;
    let readingCount = 0;
    let socialCount = 0;

    for (const m of targetList) {
      const log = progressByMemberAndWeek.get(`${m.id}_${selectedWeek}`);
      pctSum += calculateProgressPct(log);
      if (log) {
        audioSum += log.audioDiarioCount;
        devSum += log.devocionalesCount;
        if (log.resumenLecturaDone) readingCount += 1;
        if (log.reunionSocialDone) socialCount += 1;
      }
    }

    return {
      globalPct: Math.round(pctSum / total),
      audioPct: Math.round((audioSum / (total * WEEKLY_TARGETS.AUDIOS)) * 100),
      audioAvgDays: Number((audioSum / total).toFixed(1)),
      devPct: Math.round((devSum / (total * WEEKLY_TARGETS.DEVOCIONALES)) * 100),
      devAvgDays: Number((devSum / total).toFixed(1)),
      readingPct: Math.round((readingCount / total) * 100),
      readingDoneCount: readingCount,
      socialPct: Math.round((socialCount / total) * 100),
      socialDoneCount: socialCount,
      evaluatedCount: total,
    };
  }, [activeMembers, members, progressByMemberAndWeek, selectedWeek]);

  // Current month educational compliance:
  // - Pastor / Pastor de Filial: all active members in the structure
  // - Others: personal record (ownMemberRecord) + disciples in their line
  const monthlyEducationalStats = useMemo(() => {
    const downlinePool = activeMembers.length > 0 ? activeMembers : members;
    const evaluatedMembers: NetworkMember[] = [];
    const seenMemberIds = new Set<string>();

    if (!canPastoralOverride && ownMemberRecord) {
      evaluatedMembers.push(ownMemberRecord);
      seenMemberIds.add(ownMemberRecord.id);
    }

    for (const m of downlinePool) {
      if (!seenMemberIds.has(m.id)) {
        evaluatedMembers.push(m);
        seenMemberIds.add(m.id);
      }
    }

    const total = evaluatedMembers.length;
    const disciplesCount = evaluatedMembers.filter(
      (m) => !ownMemberRecord || m.id !== ownMemberRecord.id
    ).length;

    let scopeLabel = `Todos los miembros (${total})`;
    if (!canPastoralOverride) {
      if (ownMemberRecord && disciplesCount > 0) {
        scopeLabel = `Progreso personal y línea (${total})`;
      } else if (ownMemberRecord) {
        scopeLabel = 'Progreso personal';
      } else {
        scopeLabel = `Tu línea (${total})`;
      }
    }

    if (total === 0) {
      return {
        globalPct: 0,
        evaluatedCount: 0,
        scopeLabel,
      };
    }

    const logsByMemberWeek = new Map<string, Map<string, WeeklyProgress>>();
    const registerLog = (log: WeeklyProgress) => {
      if (getMonthKeyFromWeekKey(log.weekKey) !== currentMonthKey) return;
      let weekMap = logsByMemberWeek.get(log.memberId);
      if (!weekMap) {
        weekMap = new Map<string, WeeklyProgress>();
        logsByMemberWeek.set(log.memberId, weekMap);
      }
      weekMap.set(log.weekKey, log);
    };

    for (const log of progressLogs) registerLog(log);
    for (const log of ownProgressLogs) registerLog(log);

    let pctSum = 0;
    for (const m of evaluatedMembers) {
      const weekMap = logsByMemberWeek.get(m.id);
      let audios = 0;
      let devocionales = 0;
      let resumenes = 0;
      let sociales = 0;
      if (weekMap) {
        weekMap.forEach((l) => {
          audios += l.audioDiarioCount;
          devocionales += l.devocionalesCount;
          if (l.resumenLecturaDone) resumenes += 1;
          if (l.reunionSocialDone) sociales += 1;
        });
      }
      pctSum += calculateMonthlyEducationalPct({
        audios,
        devocionales,
        resumenes,
        sociales,
      });
    }

    return {
      globalPct: Math.round(pctSum / total),
      evaluatedCount: total,
      scopeLabel,
    };
  }, [
    canPastoralOverride,
    ownMemberRecord,
    activeMembers,
    members,
    progressLogs,
    ownProgressLogs,
    currentMonthKey,
  ]);

  const monthEvidences = useMemo(
    () => evidences.filter((ev) => ev.eventDate.slice(0, 7) === selectedMonth),
    [evidences, selectedMonth]
  );

  const selectedMonthReport = useMemo(
    () => workReports.find((r) => r.monthKey === selectedMonth) || null,
    [workReports, selectedMonth]
  );

  const usingArchivedClosedEvidence = Boolean(
    isSelectedMonthClosed &&
      monthEvidences.length === 0 &&
      selectedMonthReport &&
      selectedMonthReport.evidenceSummary.totalCount > 0
  );

  const archivedMemberEvidencesMap = useMemo(() => {
    const map = new Map<string, number>();
    if (usingArchivedClosedEvidence && selectedMonthReport) {
      for (const detail of selectedMonthReport.memberDetails) {
        map.set(detail.memberId, detail.evidencias);
      }
    }
    return map;
  }, [usingArchivedClosedEvidence, selectedMonthReport]);

  const evidenceKpiStatus = useMemo(() => {
    let currentMonthCount = 0;
    let staleClosedCount = 0;
    for (const ev of evidences) {
      const mk = ev.eventDate.slice(0, 7);
      if (mk === currentMonthKey) currentMonthCount += 1;
      if (closedMonths?.get(mk)) staleClosedCount += 1;
    }
    return {
      currentMonthCount,
      staleClosedCount,
      hasClosedMonths: (closedMonths?.size ?? 0) > 0,
    };
  }, [evidences, currentMonthKey, closedMonths]);

  // Monthly qualification (80% Educational Pillars + 10% Photo Evidences + 10% Diezmo [>= 1/month])
  const monthlyQualificationRows = useMemo(() => {
    const monthLogsByMember = new Map<string, WeeklyProgress[]>();
    for (const log of progressLogs) {
      if (getMonthKeyFromWeekKey(log.weekKey) === selectedMonth) {
        const list = monthLogsByMember.get(log.memberId) || [];
        list.push(log);
        monthLogsByMember.set(log.memberId, list);
      }
    }

    return members.map((member) => {
      const logs = monthLogsByMember.get(member.id) || [];
      const seenWeeks = new Set<string>();
      let audios = 0;
      let devocionales = 0;
      let resumenes = 0;
      let sociales = 0;
      let diezmos = 0;

      for (const l of logs) {
        if (seenWeeks.has(l.weekKey)) continue;
        seenWeeks.add(l.weekKey);
        audios += l.audioDiarioCount;
        devocionales += l.devocionalesCount;
        if (l.resumenLecturaDone) resumenes += 1;
        if (l.reunionSocialDone) sociales += 1;
        if (l.diezmoDone) diezmos += 1;
      }

      const seenEvIds = new Set<string>();
      let devCaptures = 0;
      let socialPhotos = 0;
      for (const ev of monthEvidences) {
        const matches =
          ev.memberId === member.id ||
          (!member.linkedUid &&
            ev.memberId === 'GENERAL' &&
            ev.leaderUid === member.leaderUid) ||
          (Boolean(member.linkedUid) &&
            ev.memberId === 'GENERAL' &&
            ev.leaderUid === member.linkedUid);
        if (!matches || seenEvIds.has(ev.id)) continue;
        seenEvIds.add(ev.id);
        if (ev.category === 'Devocional Virtual') devCaptures += 1;
        else if (ev.category === 'Reunión Social Semanal') socialPhotos += 1;
      }
      const evidencias =
        seenEvIds.size > 0
          ? seenEvIds.size
          : usingArchivedClosedEvidence
            ? archivedMemberEvidencesMap.get(member.id) ?? 0
            : 0;

      const pts = calculateMonthlyQualificationPoints({
        audios,
        devocionales,
        resumenes,
        sociales,
        evidencias,
        diezmos,
      });

      const exempt = isExemptLeadershipLevel(member.leadershipLevel);
      const qualifiedLevel = exempt
        ? member.leadershipLevel
        : getQualifiedLevelFromMonthlyPoints(pts.totalPoints);
      const currentIdx = LEADERSHIP_LEVELS.indexOf(member.leadershipLevel);
      const nextIdx = LEADERSHIP_LEVELS.indexOf(qualifiedLevel);
      const needsUpdate = !exempt && qualifiedLevel !== member.leadershipLevel;
      const trendLabel = exempt
        ? 'Exento (Cargo Pastoral)'
        : nextIdx > currentIdx
          ? 'Asciende de nivel'
          : nextIdx < currentIdx
            ? 'Ajuste por puntos'
            : 'Mantiene nivel';

      const nextTarget = getNextTierTarget(pts.totalPoints);

      return {
        member,
        weeksLogged: seenWeeks.size,
        audios,
        devocionales,
        resumenes,
        sociales,
        evidencias,
        diezmos,
        devCaptures,
        socialPhotos,
        evidenceArchived: usingArchivedClosedEvidence && seenEvIds.size === 0,
        totalPoints: pts.totalPoints,
        audioPts: pts.audioPts,
        devPts: pts.devPts,
        readingPts: pts.readingPts,
        socialPts: pts.socialPts,
        evidencePts: pts.evidencePts,
        diezmoPts: pts.diezmoPts,
        exempt,
        qualifiedLevel,
        needsUpdate,
        trendLabel,
        direction: nextIdx > currentIdx ? 'up' : nextIdx < currentIdx ? 'down' : 'same',
        nextTarget,
      };
    });
  }, [
    members,
    progressLogs,
    monthEvidences,
    selectedMonth,
    usingArchivedClosedEvidence,
    archivedMemberEvidencesMap,
  ]);

  const monthEvidenceTotals = useMemo(() => {
    if (usingArchivedClosedEvidence && selectedMonthReport) {
      let devCaptures = 0;
      let socialPhotos = 0;
      for (const c of selectedMonthReport.evidenceSummary.byCategory) {
        if (c.category === 'Devocional Virtual') devCaptures = c.count;
        if (c.category === 'Reunión Social Semanal') socialPhotos = c.count;
      }
      return {
        totalPhotos: selectedMonthReport.evidenceSummary.totalCount,
        devCaptures,
        socialPhotos,
        isArchivedAndCleared: true,
      };
    }
    let devCaptures = 0;
    let socialPhotos = 0;
    for (const ev of monthEvidences) {
      if (ev.category === 'Devocional Virtual') devCaptures += 1;
      if (ev.category === 'Reunión Social Semanal') socialPhotos += 1;
    }
    return {
      totalPhotos: monthEvidences.length,
      devCaptures,
      socialPhotos,
      isArchivedAndCleared: false,
    };
  }, [monthEvidences, usingArchivedClosedEvidence, selectedMonthReport]);

  const leaderQualification = useMemo(() => {
    const exempt = isExemptLeadershipLevel(leader.leadershipLevel);
    const basis =
      monthlyQualificationRows.length > 0 ? monthlyQualificationRows : [];
    const avgMonthlyPoints =
      basis.length > 0
        ? Math.round(
            basis.reduce((acc, r) => acc + r.totalPoints, 0) / basis.length
          )
        : 0;
    const projectedLevel = exempt
      ? leader.leadershipLevel
      : getQualifiedLevelFromMonthlyPoints(avgMonthlyPoints);
    const nextTarget = getNextTierTarget(avgMonthlyPoints);

    return {
      exempt,
      avgMonthlyPoints,
      projectedLevel,
      needsUpdate: !exempt && projectedLevel !== leader.leadershipLevel,
      nextTarget,
    };
  }, [leader.leadershipLevel, monthlyQualificationRows]);

  const pendingMemberUpdates = useMemo(
    () =>
      monthlyQualificationRows
        .filter((r) => r.needsUpdate && canPastoralOverride)
        .map((r) => ({
          memberId: r.member.id,
          leadershipLevel: r.qualifiedLevel,
          previousLevel: r.member.leadershipLevel,
        })),
    [monthlyQualificationRows, canPastoralOverride]
  );

  const ownMonthlyStanding = useMemo(() => {
    if (!ownMemberRecord) return null;
    const weekMap = new Map<string, WeeklyProgress>();
    for (const l of progressLogs) {
      if (l.memberId === ownMemberRecord.id && getMonthKeyFromWeekKey(l.weekKey) === selectedMonth) {
        weekMap.set(l.weekKey, l);
      }
    }
    for (const l of ownProgressLogs) {
      if (getMonthKeyFromWeekKey(l.weekKey) === selectedMonth) {
        weekMap.set(l.weekKey, l);
      }
    }

    let audios = 0;
    let devocionales = 0;
    let resumenes = 0;
    let sociales = 0;
    let diezmos = 0;
    weekMap.forEach((l) => {
      audios += l.audioDiarioCount;
      devocionales += l.devocionalesCount;
      if (l.resumenLecturaDone) resumenes += 1;
      if (l.reunionSocialDone) sociales += 1;
      if (l.diezmoDone) diezmos += 1;
    });

    const ownSeenIds = new Set<string>();
    for (const ev of monthEvidences) {
      if (
        ev.memberId === ownMemberRecord.id ||
        (ev.memberId === 'GENERAL' &&
          (ev.leaderUid === leader.uid ||
            (Boolean(ownMemberRecord.linkedUid) && ev.leaderUid === ownMemberRecord.linkedUid)))
      ) {
        ownSeenIds.add(ev.id);
      }
    }
    const evidencias = ownSeenIds.size;

    const pts = calculateMonthlyQualificationPoints({
      audios,
      devocionales,
      resumenes,
      sociales,
      evidencias,
      diezmos,
    });
    const exempt = isExemptLeadershipLevel(ownMemberRecord.leadershipLevel);
    const projectedLevel = exempt
      ? ownMemberRecord.leadershipLevel
      : getQualifiedLevelFromMonthlyPoints(pts.totalPoints);
    return {
      audios,
      devocionales,
      resumenes,
      sociales,
      evidencias,
      diezmos,
      diezmoPts: pts.diezmoPts,
      totalPoints: pts.totalPoints,
      exempt,
      projectedLevel,
      nextTarget: getNextTierTarget(pts.totalPoints),
    };
  }, [ownMemberRecord, ownProgressLogs, progressLogs, monthEvidences, leader.uid, selectedMonth]);

  const lineBreakdown = useMemo(() => {
    const groups = new Map<string, NetworkMember[]>();
    for (const m of members) {
      const key = m.lineName || 'Sin Línea';
      const arr = groups.get(key) || [];
      arr.push(m);
      groups.set(key, arr);
    }

    return Array.from(groups.entries())
      .map(([lineName, list]) => {
        const active = list.filter((m) => m.status !== 'Inactivo');
        const basis = active.length > 0 ? active : list;
        let pctTotal = 0;
        let readingDone = 0;
        let socialDone = 0;
        for (const m of basis) {
          const log = progressByMemberAndWeek.get(`${m.id}_${selectedWeek}`);
          pctTotal += calculateProgressPct(log);
          if (log?.resumenLecturaDone) readingDone += 1;
          if (log?.reunionSocialDone) socialDone += 1;
        }
        const avgPct = basis.length > 0 ? Math.round(pctTotal / basis.length) : 0;
        return {
          lineName,
          totalMembers: list.length,
          activeCount: active.length,
          avgPct,
          readingDone,
          socialDone,
          basisCount: basis.length,
        };
      })
      .sort((a, b) => b.avgPct - a.avgPct || b.totalMembers - a.totalMembers);
  }, [members, progressByMemberAndWeek, selectedWeek]);

  const weeklyTrend = useMemo(() => {
    const targetList = activeMembers.length > 0 ? activeMembers : members;
    const ordered = [...recentWeeks].reverse();
    return ordered.map((wk) => {
      if (targetList.length === 0) return { weekKey: wk, pct: 0 };
      let sum = 0;
      for (const m of targetList) {
        sum += calculateProgressPct(progressByMemberAndWeek.get(`${m.id}_${wk}`));
      }
      return {
        weekKey: wk,
        pct: Math.round(sum / targetList.length),
      };
    });
  }, [activeMembers, members, progressByMemberAndWeek, recentWeeks]);

  const levelDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lvl of MEMBER_ASSIGNABLE_LEVELS) {
      counts.set(lvl, 0);
    }
    const rowByMemberId = new Map(monthlyQualificationRows.map((r) => [r.member.id, r]));
    for (const m of members) {
      if (isExemptLeadershipLevel(m.leadershipLevel)) continue;
      const isTestActive =
        isMemberTestOverrideConfigured(m) && selectedMonth === currentMonthKey;
      const effectiveLvl = isTestActive
        ? m.leadershipLevel
        : rowByMemberId.get(m.id)?.qualifiedLevel ?? m.leadershipLevel;
      counts.set(effectiveLvl, (counts.get(effectiveLvl) || 0) + 1);
    }
    return MEMBER_ASSIGNABLE_LEVELS.map((lvl) => ({
      level: lvl,
      count: counts.get(lvl) || 0,
    }));
  }, [members, monthlyQualificationRows, selectedMonth, currentMonthKey]);

  const handleApplySingleMember = async (
    memberId: string,
    previousLevel: LeadershipLevel,
    nextLevel: LeadershipLevel,
    name: string
  ) => {
    setApplyingId(memberId);
    setAppliedNotice(null);
    try {
      await onApplyMemberLevels([{ memberId, leadershipLevel: nextLevel }]);
      setLastLevelBackup([{ memberId, leadershipLevel: previousLevel }]);
      setAppliedNotice(
        `Nivel actualizado: ${name} ahora es ${formatLeadershipLevelLabel(nextLevel)}.`
      );
    } finally {
      setApplyingId(null);
    }
  };

  const handlePastoralManualOverride = async (
    member: NetworkMember,
    nextLevel: LeadershipLevel
  ) => {
    if (nextLevel === member.leadershipLevel) return;
    if (onOverrideMemberLevel) {
      await onOverrideMemberLevel(member.id, nextLevel);
      return;
    }
    setOverridingId(member.id);
    setAppliedNotice(null);
    try {
      await onApplyMemberLevels([{ memberId: member.id, leadershipLevel: nextLevel }]);
      setLastLevelBackup([{ memberId: member.id, leadershipLevel: member.leadershipLevel }]);
      setAppliedNotice(
        `Ajuste pastoral aplicado: ${member.fullName} quedó en ${formatLeadershipLevelLabel(
          nextLevel
        )}.`
      );
    } finally {
      setOverridingId(null);
    }
  };

  const handleApplyAllPending = async () => {
    if (!canPastoralOverride) return;
    setApplyingBulk(true);
    setAppliedNotice(null);
    try {
      const backup = pendingMemberUpdates.map((u) => ({
        memberId: u.memberId,
        leadershipLevel: u.previousLevel,
      }));
      const updatesToApply = pendingMemberUpdates.map((u) => ({
        memberId: u.memberId,
        leadershipLevel: u.leadershipLevel,
      }));
      if (updatesToApply.length > 0) {
        await onApplyMemberLevels(updatesToApply);
      }
      let deletedPhotosCount = 0;
      if (onToggleMonthClosure && !isSelectedMonthClosed) {
        const res = await onToggleMonthClosure(selectedMonth, true, updatesToApply);
        if (res && typeof res.deletedPhotosCount === 'number') {
          deletedPhotosCount = res.deletedPhotosCount;
        }
      }
      const photoSummary =
        deletedPhotosCount > 0
          ? `, se eliminaron ${deletedPhotosCount} ${
              deletedPhotosCount === 1 ? 'foto de evidencia' : 'fotos de evidencia'
            } del mes y se actualizó Evidencias de Labor`
          : ' (sin fotos de evidencia pendientes por depurar en ese mes)';
      setLastLevelBackup(backup);
      setConfirmBulkClosure(false);
      setAppliedNotice(
        pendingMemberUpdates.length > 0
          ? `Cierre de ${formatMonthLabel(selectedMonth)} aplicado: se actualizaron ${pendingMemberUpdates.length} niveles, se cerró el registro mensual, se generó el Reporte de la Obra, se notificó a las líneas discipulares${photoSummary}.`
          : `Mes ${formatMonthLabel(selectedMonth)} cerrado oficialmente, Reporte de la Obra almacenado, notificaciones enviadas${photoSummary}.`
      );
    } finally {
      setApplyingBulk(false);
    }
  };

  const handleToggleMonthClosure = async (closed: boolean) => {
    if (!canPastoralOverride || !onToggleMonthClosure) return;
    setTogglingClosure(true);
    setAppliedNotice(null);
    try {
      const res = await onToggleMonthClosure(selectedMonth, closed);
      const deletedCount = res && typeof res.deletedPhotosCount === 'number' ? res.deletedPhotosCount : 0;
      setAppliedNotice(
        closed
          ? `Mes ${formatMonthLabel(selectedMonth)} cerrado${
              deletedCount > 0
                ? ` y ${deletedCount} ${
                    deletedCount === 1 ? 'foto de evidencia eliminada' : 'fotos de evidencia eliminadas'
                  } (estado de Evidencias de Labor actualizado)`
                : ''
            }. Solo Pastor General y Pastor de Filial conservan permisos de edición.`
          : `Mes ${formatMonthLabel(selectedMonth)} reabierto. Todos los líderes y discípulos pueden editar avances y evidencias nuevamente.`
      );
    } finally {
      setTogglingClosure(false);
    }
  };

  const handlePurgeSelectedMonthEvidences = async () => {
    if (!canPastoralOverride || !onPurgeClosedMonthEvidences || !isSelectedMonthClosed) return;
    setPurgingPhotos(true);
    setAppliedNotice(null);
    try {
      const deletedCount = await onPurgeClosedMonthEvidences(selectedMonth);
      setAppliedNotice(
        deletedCount > 0
          ? `Se eliminaron ${deletedCount} ${
              deletedCount === 1 ? 'foto de evidencia' : 'fotos de evidencia'
            } de ${formatMonthLabel(selectedMonth)} (respaldadas en Reportes de la Obra) y se actualizó el estado de Evidencias de Labor.`
          : `No había fotografías pendientes en ${formatMonthLabel(selectedMonth)}.`
      );
    } finally {
      setPurgingPhotos(false);
    }
  };

  const handleRevertLastChange = async () => {
    if (lastLevelBackup.length === 0) return;
    setReverting(true);
    try {
      await onApplyMemberLevels(lastLevelBackup);
      const count = lastLevelBackup.length;
      setLastLevelBackup([]);
      setAppliedNotice(
        `Se revirtieron ${count} ${count === 1 ? 'cambio' : 'cambios'} al nivel anterior.`
      );
    } finally {
      setReverting(false);
    }
  };

  const handleApplyLeaderUpdate = async () => {
    if (!leaderQualification.needsUpdate) return;
    setApplyingLeader(true);
    setAppliedNotice(null);
    try {
      await onApplyLeaderLevel(leaderQualification.projectedLevel);
      setAppliedNotice(
        `Tu nivel de liderazgo se actualizó a ${formatLeadershipLevelLabel(
          leaderQualification.projectedLevel
        )}.`
      );
    } finally {
      setApplyingLeader(false);
    }
  };

  const monthOfferings = useMemo(
    () => offerings.filter((off) => off.monthKey === selectedMonth),
    [offerings, selectedMonth]
  );

  const leaderOfferingSummary = useMemo(() => {
    const isOwnTestActive = Boolean(
      ownMemberRecord &&
        isMemberTestOverrideConfigured(ownMemberRecord) &&
        selectedMonth === currentMonthKey
    );
    const effectiveLevel: LeadershipLevel = isExemptLeadershipLevel(leader.leadershipLevel)
      ? leader.leadershipLevel
      : ownMemberRecord
        ? isOwnTestActive
          ? ownMemberRecord.leadershipLevel
          : ownMonthlyStanding?.projectedLevel ?? ownMemberRecord.leadershipLevel
        : leaderQualification.projectedLevel;

    // Non-pastoral view: compute strictly personal share from upline MonthlyFundPool or published LeaderMonthlyPayout
    if (!canPastoralOverride) {
      const baseLevelPct = getLeaderOfferingPercentage(effectiveLevel, fundDistribution);
      const emptyTierRows: {
        level: LeadershipLevel;
        description: string;
        levelPct: number;
        countInLevel: number;
        sharingCount: number;
        isSharedPastoral: boolean;
        poolAmount: number;
        perLeaderAmount: number;
        shareOfLevelPct: number;
        effectiveFundPct: number;
        isCurrent: boolean;
      }[] = [];

      const matchingPayouts = ownPayouts
        .filter((p) => p.monthKey === selectedMonth)
        .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));

      const exactPayout =
        matchingPayouts
          .filter((p) => p.leadershipLevel === effectiveLevel)
          .sort(
            (a, b) =>
              (Number(b.amount) > 0 ? 1 : 0) - (Number(a.amount) > 0 ? 1 : 0) ||
              (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)
          )[0] || null;

      const getPoolSlice = (pool: MonthlyFundPool) => {
        if (effectiveLevel === 'Líder de Línea') {
          return {
            pct: Number(pool.lineLeaderPct) || baseLevelPct,
            poolAmount: Number(pool.lineLeaderPool) || 0,
            baseCount: Number(pool.lineLeaderCount) || 0,
          };
        }
        if (effectiveLevel === 'Líder Pastoral') {
          return {
            pct: Number(pool.pastoralLeaderPct) || baseLevelPct,
            poolAmount: Number(pool.pastoralLeaderPool) || 0,
            baseCount: Number(pool.pastoralLeaderCount) || 0,
          };
        }
        return { pct: baseLevelPct, poolAmount: 0, baseCount: 0 };
      };

      const matchingPools = monthlyFundPools
        .filter((pool) => pool.monthKey === selectedMonth)
        .sort((a, b) => {
          const sa = getPoolSlice(a).poolAmount;
          const sb = getPoolSlice(b).poolAmount;
          return (
            (sb > 0 ? 1 : 0) - (sa > 0 ? 1 : 0) ||
            sb - sa ||
            (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)
          );
        });

      const bestPool = matchingPools[0] || null;
      const bestSlice = bestPool ? getPoolSlice(bestPool) : null;

      let resolvedAmount = 0;
      let resolvedLevelPct = baseLevelPct;
      let resolvedSharePct = baseLevelPct > 0 ? 100 : 0;
      let resolvedEffectiveFundPct = baseLevelPct;
      let resolvedLeadersCount = 1;
      let hasPublishedPayout = false;

      if (baseLevelPct === 0) {
        hasPublishedPayout = true;
      } else if (bestPool && bestSlice && (bestSlice.poolAmount > 0 || !exactPayout || exactPayout.amount === 0)) {
        const payoutFromPoolPastor = matchingPayouts.find(
          (p) => p.pastorUid === bestPool.pastorUid
        );
        const alreadyCountedAtLevel = Boolean(
          payoutFromPoolPastor && payoutFromPoolPastor.leadershipLevel === effectiveLevel
        );
        const changedFromAnotherLevel = Boolean(
          payoutFromPoolPastor && payoutFromPoolPastor.leadershipLevel !== effectiveLevel
        );
        const sharingCount = alreadyCountedAtLevel
          ? Math.max(1, bestSlice.baseCount)
          : changedFromAnotherLevel
            ? Math.max(1, bestSlice.baseCount + 1)
            : Math.max(1, bestSlice.baseCount);

        resolvedLevelPct = bestSlice.pct;
        resolvedLeadersCount = sharingCount;
        resolvedAmount = Math.round((bestSlice.poolAmount / sharingCount) * 100) / 100;
        resolvedSharePct = Math.round((100 / sharingCount) * 10) / 10;
        resolvedEffectiveFundPct = Math.round((bestSlice.pct / sharingCount) * 10) / 10;
        hasPublishedPayout = true;
      } else if (exactPayout) {
        resolvedLevelPct = exactPayout.levelPct;
        resolvedSharePct = exactPayout.shareOfLevelPct;
        resolvedEffectiveFundPct = exactPayout.effectiveFundPct;
        resolvedLeadersCount = exactPayout.leadersInLevelCount;
        resolvedAmount = exactPayout.amount;
        hasPublishedPayout = true;
      }

      return {
        effectiveLevel,
        isTestActive: isOwnTestActive,
        hasPublishedPayout,
        levelPct: resolvedLevelPct,
        shareOfLevelPct: resolvedSharePct,
        effectiveFundPct: resolvedEffectiveFundPct,
        leadersInLevelCount: resolvedLeadersCount,
        amount: resolvedAmount,
        totalGeneral: 0,
        offeringsCount: 0,
        fundBreakdown: null as null | {
          infraPct: number;
          infraAmount: number;
          ahorroPct: number;
          ahorroAmount: number;
          ayudaPct: number;
          ayudaAmount: number;
          lideresPoolPct: number;
          lideresPoolAmount: number;
          pastorPoolPct: number;
          pastorPoolAmount: number;
        },
        tierRows: emptyTierRows,
      };
    }

    // Pastoral view: full calculation across active members per leadership level (based on monthly progress / active test)
    const totalGeneral =
      Math.round(
        monthOfferings.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
      ) / 100;

    const rowByMemberId = new Map(monthlyQualificationRows.map((r) => [r.member.id, r]));
    const countsByLevel = new Map<LeadershipLevel, number>();
    for (const m of activeMembers) {
      if (isExemptLeadershipLevel(m.leadershipLevel)) continue;
      const isTestActive =
        isMemberTestOverrideConfigured(m) && selectedMonth === currentMonthKey;
      const memberLevel: LeadershipLevel = isTestActive
        ? m.leadershipLevel
        : rowByMemberId.get(m.id)?.qualifiedLevel ?? m.leadershipLevel;
      countsByLevel.set(memberLevel, (countsByLevel.get(memberLevel) || 0) + 1);
    }
    countsByLevel.set(effectiveLevel, (countsByLevel.get(effectiveLevel) || 0) + 1);

    const visibleTiers = LEADER_OFFERING_TIERS.filter((tier) =>
      effectiveLevel === 'Pastor de Filial'
        ? tier.level !== 'Pastor'
        : tier.level !== 'Pastor de Filial'
    );

    const tierRows = visibleTiers.map((tier) => {
      const levelPct = getLeaderOfferingPercentage(tier.level, fundDistribution);
      const countInLevel = countsByLevel.get(tier.level) || 0;
      const sharingCount = getLeadersSharingLevelCount(tier.level, countsByLevel);
      const alloc = calculateLevelOfferingAllocation({
        totalGeneral,
        levelPct,
        leadersInLevelCount: countInLevel > 0 ? sharingCount : 0,
      });

      return {
        level: tier.level,
        description: tier.description,
        levelPct,
        countInLevel,
        sharingCount,
        isSharedPastoral: false,
        poolAmount: alloc.poolAmount,
        perLeaderAmount: alloc.perLeaderAmount,
        shareOfLevelPct: alloc.shareOfLevelPct,
        effectiveFundPct: alloc.effectiveFundPct,
        isCurrent: tier.level === effectiveLevel,
      };
    });

    const myRow = tierRows.find((r) => r.level === effectiveLevel);
    const infraPct = Number(fundDistribution.proyectosInfraestructura) || 0;
    const ahorroPct = Number(fundDistribution.ahorroGeneral) || 0;
    const ayudaPct = Number(fundDistribution.ayudaSocial) || 0;
    const lideresPoolPct = Number(fundDistribution.lideresPastorales) || 0;
    const pastorPoolPct = Number(fundDistribution.pastorYFilial) || 0;

    return {
      effectiveLevel,
      isTestActive: isOwnTestActive,
      hasPublishedPayout: true,
      levelPct: myRow?.levelPct ?? getLeaderOfferingPercentage(effectiveLevel, fundDistribution),
      shareOfLevelPct: myRow?.shareOfLevelPct ?? 100,
      effectiveFundPct: myRow?.effectiveFundPct ?? 0,
      leadersInLevelCount: myRow?.sharingCount ?? 1,
      amount: myRow?.perLeaderAmount ?? 0,
      totalGeneral,
      offeringsCount: monthOfferings.length,
      fundBreakdown: {
        infraPct,
        infraAmount: Math.round(((totalGeneral * infraPct) / 100) * 100) / 100,
        ahorroPct,
        ahorroAmount: Math.round(((totalGeneral * ahorroPct) / 100) * 100) / 100,
        ayudaPct,
        ayudaAmount: Math.round(((totalGeneral * ayudaPct) / 100) * 100) / 100,
        lideresPoolPct,
        lideresPoolAmount: Math.round(((totalGeneral * lideresPoolPct) / 100) * 100) / 100,
        pastorPoolPct,
        pastorPoolAmount: Math.round(((totalGeneral * pastorPoolPct) / 100) * 100) / 100,
      },
      tierRows,
    };
  }, [
    canPastoralOverride,
    leader.leadershipLevel,
    ownMemberRecord,
    ownMonthlyStanding,
    leaderQualification.projectedLevel,
    monthlyQualificationRows,
    currentMonthKey,
    ownPayouts,
    monthlyFundPools,
    monthOfferings,
    activeMembers,
    fundDistribution,
    selectedMonth,
  ]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6 h-64 animate-pulse" />
      </div>
    );
  }

  const globalStatus = getComplianceStatus(monthlyEducationalStats.globalPct);
  const displayedAchievedLevel: LeadershipLevel = leaderQualification.exempt
    ? leader.leadershipLevel
    : ownMemberRecord && ownMonthlyStanding
      ? ownMonthlyStanding.projectedLevel
      : leaderQualification.projectedLevel;

  const formatNotifDate = (ts?: { seconds: number }): string => {
    if (!ts || typeof ts.seconds !== 'number') return 'Reciente';
    return new Date(ts.seconds * 1000).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      {/* Executive Header Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500">
            {formatLeadershipLevelLabel(leader.leadershipLevel)} · {leader.branch} ·{' '}
            {formatWeekLabel(selectedWeek)}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Bienvenido, {leader.displayName}
          </h2>
          {leader.ministryGoal && (
            <p className="text-sm text-slate-600">{leader.ministryGoal}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setNotifTab('received');
              setNotificationsOpen(true);
            }}
            aria-label="Abrir notificaciones"
            className="relative inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Bell className="w-4 h-4 text-[#0B1136]" />
            <span className="hidden sm:inline">Notificaciones</span>
            {unreadNotifications.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-mono font-bold text-white bg-red-600 rounded-full">
                {unreadNotifications.length > 99 ? '99+' : unreadNotifications.length}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!canMakeAnnouncement}
            onClick={() => onOpenNewAnnouncement?.()}
            title={
              canMakeAnnouncement
                ? 'Enviar un aviso a los discípulos bajo tu línea'
                : 'Agrega al menos una persona bajo tu línea discipular para habilitar los avisos'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            <Megaphone className="w-4 h-4" />
            Hacer un aviso
          </button>

          <button
            type="button"
            disabled={!devotionalHostQualification?.eligible}
            onClick={() => onNavigate('devotional')}
            title={
              devotionalHostQualification?.reason ||
              'Solo Pastor General, Pastor de Filial o miembros que alcanzaron Líder Pastoral el mes anterior'
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer ${
              hasLiveDevotional
                ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Video className="w-4 h-4 shrink-0" />
            <span>DEVOCIONAL VIRTUAL</span>
            {hasLiveDevotional && (
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('education')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <BookOpenCheck className="w-4 h-4" />
            Registrar Avance Semanal
          </button>
          <button
            type="button"
            onClick={onOpenNewEvidence}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Subir Evidencia
          </button>
          <button
            type="button"
            onClick={onOpenNewOffering}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1136] border border-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            <CircleDollarSign className="w-4 h-4" />
            Registrar Ofrenda
          </button>
        </div>
      </section>

      {unreadNotifications.length > 0 && (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/80 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-4 h-4 text-[#0B1136] shrink-0" />
            <span className="truncate">
              Tienes <strong>{unreadNotifications.length}</strong>{' '}
              {unreadNotifications.length === 1 ? 'notificación nueva' : 'notificaciones nuevas'}
              {unreadNotifications[0]?.title ? `: "${unreadNotifications[0].title}"` : '.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNotifTab('received');
              setNotificationsOpen(true);
            }}
            className="px-3 py-1.5 bg-[#0B1136] text-white font-semibold rounded-md hover:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver notificaciones
          </button>
        </div>
      )}

      {offeringNotice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{offeringNotice}</span>
          </div>
          {onDismissOfferingNotice && (
            <button
              type="button"
              onClick={onDismissOfferingNotice}
              aria-label="Cerrar alerta"
              className="p-1 text-emerald-700 hover:text-emerald-950 rounded cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {announcementNotice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 shrink-0" />
            <span>{announcementNotice}</span>
          </div>
          {onDismissAnnouncementNotice && (
            <button
              type="button"
              onClick={onDismissAnnouncementNotice}
              aria-label="Cerrar alerta"
              className="p-1 text-emerald-700 hover:text-emerald-950 rounded cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Miembros en Red</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {members.length}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {frontlineCount} frontales directos · {activeMembers.length} activos
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cumplimiento Educativo</span>
            <BookOpenCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
              {monthlyEducationalStats.globalPct}%
            </span>
            <span className={`text-xs font-semibold ${globalStatus.textClass}`}>
              {globalStatus.label}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            {monthlyEducationalStats.scopeLabel} · {formatMonthLabel(currentMonthKey)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Líneas Discipulares</span>
            <GitFork className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {lineBreakdown.length}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tree')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            Explorar árbol de red
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Evidencias de Labor</span>
            <Camera className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
            {evidences.length}
          </div>
          <div
            className={`text-[11px] font-medium ${
              evidenceKpiStatus.staleClosedCount > 0 ? 'text-amber-700' : 'text-slate-500'
            }`}
          >
            {evidenceKpiStatus.staleClosedCount > 0
              ? `${evidenceKpiStatus.staleClosedCount} de mes cerrado pendientes por borrar`
              : evidenceKpiStatus.hasClosedMonths
                ? `Mes actual: ${evidenceKpiStatus.currentMonthCount} · Meses cerrados depurados`
                : `Mes actual: ${evidenceKpiStatus.currentMonthCount} activas en galería`}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('evidences')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            Ver galería fotográfica
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* NEW SECTION: Nivel de Liderazgo Actual en Base al Progreso Mensual */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Award className="w-4 h-4 text-[#0B1136]" />
              <span>Sistema de Puntos y Cierre de Mes</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900">
              Nivel de Liderazgo Actual en Base al Progreso Mensual
            </h3>
            <p className="text-xs text-slate-500 max-w-2xl">
              Calificación mensual (100 pts): <strong>80% modelo educativo</strong> (
              {MONTHLY_TARGETS.AUDIOS} audios, {MONTHLY_TARGETS.DEVOCIONALES} devocionales virtuales
              [3/sem], {MONTHLY_TARGETS.RESUMENES} resúmenes de lectura [1/sem],{' '}
              {MONTHLY_TARGETS.REUNIONES_SOCIALES} reuniones sociales [1/sem]) +{' '}
              <strong>10% evidencias fotográficas</strong> ({MONTHLY_TARGETS.EVIDENCIAS} fotos/mes)
              + <strong>10% Diezmo</strong> (al menos 1 vez en el mes). Modificable cualquier día
              mientras no se haya aplicado cierre de mes. Pastor de Filial y Pastor General quedan
              exentos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Mes de calificación"
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setAppliedNotice(null);
                setConfirmBulkClosure(false);
              }}
              className="px-3 py-2 text-xs font-mono font-medium border border-slate-300 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {availableMonths.map((mk) => (
                <option key={mk} value={mk}>
                  {formatMonthLabel(mk)}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={lockedByClosure}
              onClick={onOpenNewEvidence}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Subir Captura / Foto
            </button>

            {canPastoralOverride && !isSelectedMonthClosed && !confirmBulkClosure && (
              <button
                type="button"
                disabled={applyingBulk || togglingClosure}
                onClick={() => setConfirmBulkClosure(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                {pendingMemberUpdates.length > 0
                  ? `Aplicar Cierre de Mes (${pendingMemberUpdates.length})`
                  : 'Cerrar Mes'}
              </button>
            )}

            {canPastoralOverride && isSelectedMonthClosed && onToggleMonthClosure && (
              <button
                type="button"
                disabled={togglingClosure}
                onClick={() => void handleToggleMonthClosure(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-800 bg-white text-xs font-semibold rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                {togglingClosure ? 'Reabriendo...' : 'Reabrir Mes'}
              </button>
            )}
          </div>
        </div>

        {confirmBulkClosure && canPastoralOverride && (
          <div className="mx-6 mt-5 p-4 rounded-lg border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 text-amber-950">
              <div className="font-semibold">
                {selectedMonth === currentMonthKey
                  ? 'El mes en curso aún no ha culminado'
                  : `Confirmar cierre de ${formatMonthLabel(selectedMonth)}`}
              </div>
              <p className="text-amber-900">
                {pendingMemberUpdates.length > 0
                  ? `Se actualizará el nivel de liderazgo de ${pendingMemberUpdates.length} miembros, se generará el Reporte de la Obra, se bloqueará la edición para no pastorales`
                  : 'Se generará el Reporte de la Obra, se bloqueará la modificación de avances para no pastorales'}
                {monthEvidences.length > 0
                  ? ` y se eliminarán las ${monthEvidences.length} fotografías de evidencia de ${formatMonthLabel(
                      selectedMonth
                    )}.`
                  : ' y se limpiarán las evidencias fotográficas de ese mes.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={applyingBulk}
                onClick={() => void handleApplyAllPending()}
                className="px-3.5 py-2 bg-[#0B1136] text-white font-semibold rounded-md hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
              >
                {applyingBulk ? 'Cerrando...' : 'Confirmar cierre'}
              </button>
              <button
                type="button"
                disabled={applyingBulk}
                onClick={() => setConfirmBulkClosure(false)}
                className="px-3 py-2 text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {isSelectedMonthClosed && selectedMonthClosure ? (
          <div
            className={`mx-6 mt-5 p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
              lockedByClosure
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : monthEvidences.length > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-blue-200 bg-blue-50/70 text-blue-950'
            }`}
          >
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                <strong>Mes cerrado ({formatMonthLabel(selectedMonth)}):</strong> Cerrado por{' '}
                {selectedMonthClosure.pastorName} (
                {formatLeadershipLevelLabel(selectedMonthClosure.pastorLevel)}).{' '}
                {lockedByClosure
                  ? 'Solo el Pastor General o Pastor de Filial pueden modificar avances tras el cierre.'
                  : monthEvidences.length > 0
                    ? `Aún hay ${monthEvidences.length} fotografías de evidencia pendientes de eliminar de este mes cerrado.`
                    : 'Las fotografías de evidencia de este mes fueron depuradas tras el cierre y respaldadas en Reportes de la Obra.'}
              </span>
            </div>
            {canPastoralOverride && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {monthEvidences.length > 0 && onPurgeClosedMonthEvidences && (
                  <button
                    type="button"
                    disabled={purgingPhotos}
                    onClick={() => void handlePurgeSelectedMonthEvidences()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white font-semibold rounded-md hover:bg-red-700 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {purgingPhotos
                      ? 'Eliminando...'
                      : `Eliminar ${monthEvidences.length} fotos del mes`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-blue-300 text-[#0B1136] font-semibold rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Ver Reporte de la Obra
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-6 mt-4 text-xs text-slate-600">
            Estado de {formatMonthLabel(selectedMonth)}:{' '}
            <span className="font-semibold text-emerald-700">Abierto</span> · Los avances y
            evidencias pueden modificarse cualquier día del mes hasta el cierre pastoral.
          </div>
        )}

        {canPastoralOverride && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg border border-blue-200 bg-blue-50/70 text-xs text-blue-950 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0B1136] shrink-0" />
            <span>
              <strong>Permiso Pastoral activo:</strong> El ajuste manual en <em>Nivel Actual</em> se
              utiliza únicamente para pruebas temporales (1, 3 o 5 minutos) y al concluir restaura
              el nivel del discípulo según su progreso del mes.
            </span>
          </div>
        )}

        {appliedNotice && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{appliedNotice}</span>
            </div>
            {lastLevelBackup.length > 0 && (
              <button
                type="button"
                disabled={reverting}
                onClick={() => void handleRevertLastChange()}
                className="px-3 py-1 bg-white border border-emerald-300 text-emerald-900 font-semibold rounded-md hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
              >
                {reverting ? 'Revirtiendo...' : 'Revertir último cambio'}
              </button>
            )}
          </div>
        )}

        {/* Leader Qualification Summary + 5-Tier Reference Scale */}
        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 border-b border-slate-200">
          {/* Leader Personal Monthly Standing */}
          <div className="lg:col-span-5 space-y-4">
            <div className="text-xs font-medium text-slate-500">
              Tu Nivel de Liderazgo ({formatMonthLabel(selectedMonth)})
            </div>

            {leaderQualification.exempt ? (
              <>
                <div className="space-y-1">
                  <div className="text-2xl font-bold text-slate-900">
                    {formatLeadershipLevelLabel(leader.leadershipLevel)}
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Exento de calificación mensual por puntos (Pastor de Filial / Pastor General)
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Promedio mensual de puntos de tu red</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {leaderQualification.avgMonthlyPoints} / {MONTHLY_TARGETS.MAX_POINTS} pts
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B1136] rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, leaderQualification.avgMonthlyPoints)}%`,
                      }}
                    />
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Evidencias del mes: {monthEvidenceTotals.totalPhotos} fotos{' '}
                    {monthEvidenceTotals.isArchivedAndCleared
                      ? 'respaldadas al cierre (depuradas)'
                      : 'totales'}{' '}
                    ({monthEvidenceTotals.devCaptures} devocional ·{' '}
                    {monthEvidenceTotals.socialPhotos} social)
                  </div>
                </div>
              </>
            ) : ownMemberRecord && ownMonthlyStanding ? (
              <>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[#0B1136]">
                    Nivel alcanzado según tu progreso del mes
                  </div>
                  <div className="text-2xl font-bold text-slate-900">
                    {formatLeadershipLevelLabel(ownMonthlyStanding.projectedLevel)}
                  </div>
                  <div className="text-xs text-slate-600">
                    Línea: <strong className="text-slate-800">{ownMemberRecord.lineName}</strong> ·
                    Nivel oficial asignado:{' '}
                    <strong className="text-slate-800">
                      {formatLeadershipLevelLabel(ownMemberRecord.leadershipLevel)}
                    </strong>
                  </div>
                  {isMemberTestOverrideConfigured(ownMemberRecord) && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-[11px] font-medium text-blue-950">
                      <FlaskConical className="w-3.5 h-3.5 text-[#0B1136] shrink-0" />
                      <span>
                        Nivel de prueba temporal activo (
                        <span className="font-mono font-bold">
                          {formatRemainingCountdown(
                            getMemberTestOverrideRemainingMs(ownMemberRecord, nowMs)
                          )}
                        </span>{' '}
                        rest.) · Al concluir volverá a tu nivel del mes
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Tu puntuación personal del mes</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {ownMonthlyStanding.totalPoints} / {MONTHLY_TARGETS.MAX_POINTS} pts
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B1136] rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, ownMonthlyStanding.totalPoints)}%`,
                      }}
                    />
                  </div>
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    Audios {ownMonthlyStanding.audios}/{MONTHLY_TARGETS.AUDIOS} · Dev{' '}
                    {ownMonthlyStanding.devocionales}/{MONTHLY_TARGETS.DEVOCIONALES} · Lect{' '}
                    {ownMonthlyStanding.resumenes}/{MONTHLY_TARGETS.RESUMENES} · Soc{' '}
                    {ownMonthlyStanding.sociales}/{MONTHLY_TARGETS.REUNIONES_SOCIALES} · Fotos{' '}
                    {ownMonthlyStanding.evidencias}/{MONTHLY_TARGETS.EVIDENCIAS} · Diezmo{' '}
                    {ownMonthlyStanding.diezmos >= 1 ? 'Sí (10%)' : '0/1'}
                  </div>
                  {ownMonthlyStanding.nextTarget.nextLevel ? (
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      Faltan {ownMonthlyStanding.nextTarget.pointsRemaining} pts para alcanzar{' '}
                      {ownMonthlyStanding.nextTarget.nextLevel}
                    </div>
                  ) : (
                    <div className="text-xs font-medium text-emerald-700">
                      ¡Alcanzaste el nivel máximo calificable por puntos!
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[#0B1136]">
                    Nivel alcanzado según tu progreso del mes
                  </div>
                  <div className="text-2xl font-bold text-slate-900">
                    {formatLeadershipLevelLabel(leaderQualification.projectedLevel)}
                  </div>
                  <div className="text-xs text-slate-600">
                    Nivel actual en perfil:{' '}
                    <span className="font-semibold text-slate-900">
                      {formatLeadershipLevelLabel(leader.leadershipLevel)}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Promedio mensual de puntos de tu red</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {leaderQualification.avgMonthlyPoints} / {MONTHLY_TARGETS.MAX_POINTS} pts
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B1136] rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, leaderQualification.avgMonthlyPoints)}%`,
                      }}
                    />
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Evidencias del mes: {monthEvidenceTotals.totalPhotos} fotos{' '}
                    {monthEvidenceTotals.isArchivedAndCleared
                      ? 'respaldadas al cierre (depuradas)'
                      : 'totales'}{' '}
                    ({monthEvidenceTotals.devCaptures} devocional ·{' '}
                    {monthEvidenceTotals.socialPhotos} social)
                  </div>
                  {leaderQualification.nextTarget.nextLevel && (
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      Faltan {leaderQualification.nextTarget.pointsRemaining} pts para alcanzar{' '}
                      {leaderQualification.nextTarget.nextLevel}
                    </div>
                  )}
                </div>

                {leaderQualification.needsUpdate && !isSelectedMonthClosed && (
                  <button
                    type="button"
                    disabled={applyingLeader}
                    onClick={() => void handleApplyLeaderUpdate()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1136] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {applyingLeader
                      ? 'Actualizando...'
                      : `Actualizar mi nivel a ${formatLeadershipLevelLabel(
                          leaderQualification.projectedLevel
                        )}`}
                  </button>
                )}
              </>
            )}
          </div>

          {/* 5-Tier Points Table */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">
                Escalafón Mensual (100 pts: 80% Modelo + 10% Fotos + 10% Diezmo)
              </span>
              <span className="text-slate-500 font-mono">
                30 audios · 12 dev (3/sem) · 4 resúmenes · 4 sociales ·{' '}
                {MONTHLY_TARGETS.EVIDENCIAS} fotos · 1+ diezmo/mes
              </span>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden text-xs">
              {QUALIFICATION_TIERS.map((tier) => {
                const isReachedTier = !leaderQualification.exempt && tier.level === displayedAchievedLevel;
                return (
                  <div
                    key={tier.level}
                    className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                      isReachedTier ? 'bg-blue-50/75' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <span
                        className={`font-semibold ${
                          isReachedTier ? 'text-[#0B1136]' : 'text-slate-900'
                        }`}
                      >
                        {tier.level}
                      </span>
                      {isReachedTier && (
                        <span className="ml-1.5 font-semibold text-[#0B1136]">
                          · Alcanzado este mes
                        </span>
                      )}
                      <span className="text-slate-500 ml-2">{tier.summary}</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-800 font-medium shrink-0">
                      {tier.minPoints}–{tier.maxPoints} pts · {tier.pctRange}
                    </div>
                  </div>
                );
              })}
              <div
                className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-slate-600 ${
                  leaderQualification.exempt ? 'bg-blue-50/75' : 'bg-slate-50'
                }`}
              >
                <span className="font-semibold text-slate-800">
                  Pastor de Filial / Pastor General
                  {leaderQualification.exempt && (
                    <span className="ml-1.5 font-semibold text-[#0B1136]">· Tu cargo</span>
                  )}
                </span>
                <span className="font-medium text-blue-800">
                  Exentos de calificación mensual por puntos
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Member Monthly Qualification Table */}
        {members.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Miembro / Línea</th>
                  <th className="py-3 px-4">Nivel Actual</th>
                  <th className="py-3 px-4">Cumplimiento Metas del Mes</th>
                  <th className="py-3 px-4 text-right">Puntos ({formatMonthLabel(selectedMonth)})</th>
                  <th className="py-3 px-4">Nivel Proyectado Siguiente Mes</th>
                  <th className="py-3 px-6 text-right">Cierre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {monthlyQualificationRows.map((row) => {
                  const isOwned = row.member.leaderUid === leader.uid;
                  return (
                    <tr key={row.member.id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900">{row.member.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {row.member.lineName} · {row.weeksLogged} sem. registradas
                          {!isOwned ? ' · Sub-red' : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-slate-800 font-medium">
                        {canPastoralOverride ? (
                          <div className="space-y-1">
                            <select
                              aria-label={`Nivel actual de ${row.member.fullName}`}
                              disabled={overridingId === row.member.id}
                              value={row.member.leadershipLevel}
                              onChange={(e) =>
                                void handlePastoralManualOverride(
                                  row.member,
                                  e.target.value as LeadershipLevel
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:opacity-60"
                            >
                              {MEMBER_ASSIGNABLE_LEVELS.map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  {formatLeadershipLevelLabel(lvl)}
                                </option>
                              ))}
                            </select>
                            {isMemberTestOverrideConfigured(row.member) && (
                              <div className="flex items-center gap-2 text-[11px] text-blue-800 font-mono">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  Prueba:{' '}
                                  {formatRemainingCountdown(
                                    getMemberTestOverrideRemainingMs(row.member, nowMs)
                                  )}
                                </span>
                                {onFinishTestOverride && (
                                  <button
                                    type="button"
                                    disabled={overridingId === row.member.id}
                                    onClick={async () => {
                                      setOverridingId(row.member.id);
                                      try {
                                        await onFinishTestOverride(row.member.id);
                                      } finally {
                                        setOverridingId(null);
                                      }
                                    }}
                                    className="font-sans font-semibold text-[#0B1136] hover:underline cursor-pointer"
                                  >
                                    Finalizar
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          formatLeadershipLevelLabel(row.member.leadershipLevel)
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs font-mono tabular-nums text-slate-800">
                          Audios {row.audios}/{MONTHLY_TARGETS.AUDIOS} · Dev {row.devocionales}/
                          {MONTHLY_TARGETS.DEVOCIONALES} · Lect {row.resumenes}/
                          {MONTHLY_TARGETS.RESUMENES} · Soc {row.sociales}/
                          {MONTHLY_TARGETS.REUNIONES_SOCIALES}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                          Fotos: {row.evidencias}/{MONTHLY_TARGETS.EVIDENCIAS}{' '}
                          {row.evidenceArchived
                            ? '(respaldadas al cierre)'
                            : `(${row.devCaptures} devocional · ${row.socialPhotos} social)`}{' '}
                          · Diezmo:{' '}
                          <span className={row.diezmos >= 1 ? 'text-emerald-700 font-semibold' : ''}>
                            {row.diezmos >= 1 ? 'Sí (10%)' : 'Pendiente (0%)'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {row.totalPoints} / {MONTHLY_TARGETS.MAX_POINTS} pts
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-400">
                          {row.audioPts}+{row.devPts}+{row.readingPts}+{row.socialPts}+
                          {row.evidencePts}+{row.diezmoPts} pts
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {row.exempt ? (
                          <div>
                            <div className="text-xs font-semibold text-blue-800">
                              Exento ({formatLeadershipLevelLabel(row.member.leadershipLevel)})
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Cargo pastoral permanente
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div
                              className={`text-xs font-semibold ${
                                row.direction === 'up'
                                  ? 'text-emerald-700'
                                  : row.direction === 'down'
                                    ? 'text-amber-700'
                                    : 'text-slate-800'
                              }`}
                            >
                              {formatLeadershipLevelLabel(row.qualifiedLevel)} · {row.trendLabel}
                            </div>
                            {row.nextTarget.nextLevel && (
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                Faltan {row.nextTarget.pointsRemaining} pts para{' '}
                                {row.nextTarget.nextLevel}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-6 text-right">
                        {row.exempt ? (
                          <span className="text-xs text-slate-400">No aplica</span>
                        ) : !canPastoralOverride ? (
                          <span className="text-xs text-slate-400">Solo Pastoral</span>
                        ) : row.needsUpdate ? (
                          <button
                            type="button"
                            disabled={applyingId === row.member.id}
                            onClick={() =>
                              void handleApplySingleMember(
                                row.member.id,
                                row.member.leadershipLevel,
                                row.qualifiedLevel,
                                row.member.fullName
                              )
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1136] rounded-md hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            {applyingId === row.member.id ? 'Aplicando...' : 'Aplicar Nivel'}
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700">Al día</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ofrenda del líder */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <CircleDollarSign className="w-4 h-4 text-[#0B1136]" />
              <span>
                {formatLeadershipLevelLabel(leaderOfferingSummary.effectiveLevel)} ·{' '}
                {formatMonthLabel(selectedMonth)}
              </span>
            </div>
            <h3 className="text-lg font-bold text-slate-900">Ofrenda del líder</h3>
            <p className="text-xs text-slate-500">
              {canPastoralOverride
                ? `Cálculo y desglose detallado según el nivel de progreso de los líderes activos en ${formatMonthLabel(selectedMonth)}.`
                : `Monto individual que te corresponde en ${formatMonthLabel(selectedMonth)} de acuerdo a tu nivel de liderazgo según tu progreso.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canPastoralOverride ? (
              <button
                type="button"
                onClick={() => onNavigate('fund')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                Ver Fondo General DDL
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenNewOffering}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1136] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <CircleDollarSign className="w-3.5 h-3.5" />
                Registrar Ofrenda
              </button>
            )}
          </div>
        </div>

        {canPastoralOverride ? (
          <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Pastoral Personal Allocation */}
            <div className="lg:col-span-5 space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-500">
                  Tu nivel vigente
                </div>
                <div className="text-xl font-bold text-slate-900">
                  {formatLeadershipLevelLabel(leaderOfferingSummary.effectiveLevel)}
                </div>
                <div className="text-xs text-slate-600 font-mono tabular-nums">
                  Porcentaje del nivel: <strong className="text-[#0B1136]">{leaderOfferingSummary.levelPct}%</strong> · Porcentaje superior pastoral
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-1.5">
                <div className="text-xs font-medium text-slate-500">
                  Ofrenda que te toca en {formatMonthLabel(selectedMonth)}
                </div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="text-3xl font-bold font-mono tabular-nums text-[#0B1136]">
                    {formatCurrency(leaderOfferingSummary.amount)}
                  </span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                    ({leaderOfferingSummary.shareOfLevelPct}% de ese {leaderOfferingSummary.levelPct}% · {leaderOfferingSummary.effectiveFundPct}% del total)
                  </span>
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  Ofrenda General del mes: {formatCurrency(leaderOfferingSummary.totalGeneral)} ({leaderOfferingSummary.offeringsCount} registros) · {leaderOfferingSummary.leadersInLevelCount}{' '}
                  {leaderOfferingSummary.leadersInLevelCount === 1 ? 'líder' : 'líderes'} en tu nivel
                </div>
              </div>
            </div>

            {/* Detailed Per-Level Division Table (Pastoral Only) */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  Desglose del 100% del Fondo General DDL por Destino y Nivel
                </span>
                <span className="text-slate-500 font-mono tabular-nums">
                  Ofrenda general: {formatCurrency(leaderOfferingSummary.totalGeneral)}
                </span>
              </div>

              {leaderOfferingSummary.fundBreakdown && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div>
                    <div className="font-semibold text-slate-800">
                      Proyectos y Ayuda, Ahorro y Diezmo (
                      {Math.round(
                        (leaderOfferingSummary.fundBreakdown.infraPct +
                          leaderOfferingSummary.fundBreakdown.ahorroPct +
                          leaderOfferingSummary.fundBreakdown.ayudaPct) *
                          10
                      ) / 10}
                      %)
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums mt-0.5">
                      Proy. y Ayuda {leaderOfferingSummary.fundBreakdown.infraPct}% · Ahorro{' '}
                      {leaderOfferingSummary.fundBreakdown.ahorroPct}% · Diezmo{' '}
                      {leaderOfferingSummary.fundBreakdown.ayudaPct}%
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-800">
                      Niveles de Liderazgo ({leaderOfferingSummary.fundBreakdown.lideresPoolPct}%)
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums mt-0.5">
                      {formatCurrency(leaderOfferingSummary.fundBreakdown.lideresPoolAmount)} entre
                      Líder de Línea y Líder Pastoral
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold text-[#0B1136]">
                      Cobertura Pastoral ({leaderOfferingSummary.fundBreakdown.pastorPoolPct}%)
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums mt-0.5">
                      {formatCurrency(leaderOfferingSummary.fundBreakdown.pastorPoolAmount)}{' '}
                      {leader.leadershipLevel === 'Pastor de Filial'
                        ? 'exclusivo Pastor de Filial'
                        : 'exclusivo Pastor General'}
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <th className="py-2.5 px-3.5">Nivel</th>
                      <th className="py-2.5 px-3 text-right">Líderes</th>
                      <th className="py-2.5 px-3 text-right">Fondo del Nivel</th>
                      <th className="py-2.5 px-3.5 text-right">Ofrenda c/u y % del Nivel</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {leaderOfferingSummary.tierRows.map((row) => (
                      <tr
                        key={row.level}
                        className={row.isCurrent ? 'bg-blue-50/70' : 'bg-white'}
                      >
                        <td className="py-2.5 px-3.5">
                          <span
                            className={`font-semibold ${
                              row.isCurrent ? 'text-[#0B1136]' : 'text-slate-900'
                            }`}
                          >
                            {formatLeadershipLevelLabel(row.level)}
                          </span>
                          {row.isCurrent && (
                            <span className="ml-1.5 font-semibold text-[#0B1136]">· Tú</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.countInLevel}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.levelPct}%{row.isSharedPastoral ? ' (comp.)' : ''} ·{' '}
                          {formatCurrency(row.poolAmount)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                          {row.countInLevel === 0 ? (
                            <span className="text-slate-400">Sin líderes en nivel</span>
                          ) : row.levelPct === 0 ? (
                            <span className="text-slate-500">$0.00 (0%)</span>
                          ) : (
                            <div>
                              <span className="font-bold text-slate-900">
                                {formatCurrency(row.perLeaderAmount)}
                              </span>
                              <span className="text-slate-600 ml-1.5">
                                ({row.shareOfLevelPct}% de ese {row.levelPct}% · {row.effectiveFundPct}% total)
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          /* Non-Pastoral View: Strictly their own monthly offering & percentage only */
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Ofrenda que te corresponde en {formatMonthLabel(selectedMonth)}
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#0B1136]">
                  {formatCurrency(leaderOfferingSummary.amount)}
                </span>
                {leaderOfferingSummary.levelPct === 0 ? (
                  <span className="text-xs font-medium text-slate-600">
                    0% · El nivel{' '}
                    {formatLeadershipLevelLabel(leaderOfferingSummary.effectiveLevel)} aún no percibe
                    porcentaje de ofrenda
                  </span>
                ) : leaderOfferingSummary.hasPublishedPayout ? (
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                    Te corresponde {leaderOfferingSummary.shareOfLevelPct}% de ese{' '}
                    {leaderOfferingSummary.levelPct}% ({leaderOfferingSummary.effectiveFundPct}% de
                    la ofrenda del mes)
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">
                    Nivel {formatLeadershipLevelLabel(leaderOfferingSummary.effectiveLevel)} ({leaderOfferingSummary.levelPct}% del fondo); pendiente de sincronización pastoral del monto para {formatMonthLabel(selectedMonth)}.
                  </span>
                )}
              </div>
            </div>

            <div className="text-left sm:text-right text-xs text-slate-500 shrink-0">
              <div>
                {leaderOfferingSummary.isTestActive ? 'Nivel en prueba:' : 'Nivel del mes:'}{' '}
                <strong className="text-slate-900">
                  {formatLeadershipLevelLabel(leaderOfferingSummary.effectiveLevel)}
                </strong>
              </div>
              {leaderOfferingSummary.hasPublishedPayout && leaderOfferingSummary.levelPct > 0 && (
                <div className="font-mono tabular-nums mt-0.5">
                  Dividido entre {leaderOfferingSummary.leadersInLevelCount}{' '}
                  {leaderOfferingSummary.leadersInLevelCount === 1 ? 'líder' : 'líderes'} en este
                  nivel
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {members.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <h3 className="text-lg font-semibold text-slate-900">
            Aún no tienes miembros asignados en tu red
          </h3>
          <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            Comienza agregando a tus primeros miembros o frontales directos para construir tus
            líneas discipulares y dar seguimiento estadístico a los cuatro pilares educativos.
          </p>
          <button
            type="button"
            onClick={onOpenNewMember}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Agregar Primer Miembro
          </button>
        </section>
      ) : (
        <>
          {/* 4 Educational Pillars & 6-Week Trend */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Estadísticas del Modelo Educativo
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Desempeño de {weekStats.evaluatedCount} miembros evaluados en{' '}
                    {formatWeekLabel(selectedWeek)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('education')}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                >
                  Editar hoja semanal
                </button>
              </div>

              <div className="space-y-4">
                {[
                  {
                    label: '01. Audio Diario',
                    detail: `Promedio ${weekStats.audioAvgDays} de ${WEEKLY_TARGETS.AUDIOS} días`,
                    pct: weekStats.audioPct,
                  },
                  {
                    label: '02. Devocionales Virtuales',
                    detail: `Promedio ${weekStats.devAvgDays} de ${WEEKLY_TARGETS.DEVOCIONALES} sesiones`,
                    pct: weekStats.devPct,
                  },
                  {
                    label: '03. Resúmenes de Lectura Semanal (1/sem)',
                    detail: `${weekStats.readingDoneCount} de ${weekStats.evaluatedCount} entregados`,
                    pct: weekStats.readingPct,
                  },
                  {
                    label: '04. Reunión Social Semanal (1/sem)',
                    detail: `${weekStats.socialDoneCount} de ${weekStats.evaluatedCount} asistentes`,
                    pct: weekStats.socialPct,
                  },
                ].map((pillar) => {
                  const st = getComplianceStatus(pillar.pct);
                  return (
                    <div key={pillar.label} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium text-slate-800">{pillar.label}</span>
                        <div className="flex items-center gap-3 text-xs">
                          <span className="text-slate-500">{pillar.detail}</span>
                          <span className="font-mono font-semibold tabular-nums text-slate-900 w-10 text-right">
                            {pillar.pct}%
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${st.barClass}`}
                          style={{ width: `${pillar.pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
              <div className="border-b border-slate-200 pb-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Tendencia de Cumplimiento (6 Semanas)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Evolución semanal consolidada del grupo
                </p>
              </div>

              <div className="grid grid-cols-6 gap-2.5 items-end h-44 pt-4">
                {weeklyTrend.map((point) => {
                  const isCurrent = point.weekKey === selectedWeek;
                  const shortWeek = point.weekKey.split('-')[1] || point.weekKey;
                  return (
                    <div key={point.weekKey} className="flex flex-col items-center gap-2 h-full justify-end">
                      <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                        {point.pct}%
                      </span>
                      <div className="w-full max-w-[36px] bg-slate-100 rounded-t-md h-28 flex items-end overflow-hidden">
                        <div
                          className={`w-full rounded-t-md transition-all duration-300 ${
                            isCurrent ? 'bg-[#0B1136]' : 'bg-blue-600/75'
                          }`}
                          style={{ height: `${Math.max(4, point.pct)}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">{shortWeek}</span>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Distribución por Nivel de Liderazgo
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {levelDistribution.map((item) => (
                    <div key={item.level} className="flex items-center justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600 truncate pr-2">
                        {formatLeadershipLevelLabel(item.level)}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Discipular Lines Performance Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Rendimiento por Línea Discipular
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparativa estadística de tus ramas activas en {formatWeekLabel(selectedWeek)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tree')}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                Abrir mapa de líneas
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-6">Línea Discipular</th>
                    <th className="py-3 px-4 text-right">Miembros</th>
                    <th className="py-3 px-4 text-right">Resúmenes Lectura</th>
                    <th className="py-3 px-4 text-right">Reunión Social</th>
                    <th className="py-3 px-6 text-right">Cumplimiento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {lineBreakdown.map((row) => {
                    const st = getComplianceStatus(row.avgPct);
                    return (
                      <tr key={row.lineName} className="hover:bg-slate-50/75 transition-colors">
                        <td className="py-3 px-6 font-medium text-slate-900">{row.lineName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.totalMembers}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.readingDone}/{row.basisCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.socialDone}/{row.basisCount}
                        </td>
                        <td className="py-3 px-6 text-right">
                          <span className={`font-mono font-semibold tabular-nums ${st.textClass}`}>
                            {row.avgPct}% · {st.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Notifications Drawer / Modal */}
      {notificationsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="notifications-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden my-auto max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2.5">
                <Bell className="w-5 h-5 text-[#0B1136]" />
                <h2 id="notifications-modal-title" className="text-lg font-semibold text-slate-900">
                  Centro de Notificaciones
                </h2>
                {unreadNotifications.length > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-mono font-bold text-white bg-red-600 rounded-full">
                    {unreadNotifications.length} nuevas
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                aria-label="Cerrar notificaciones"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNotifTab('received')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    notifTab === 'received'
                      ? 'bg-[#0B1136] text-white border-[#0B1136]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  Recibidas ({receivedNotifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotifTab('sent')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    notifTab === 'sent'
                      ? 'bg-[#0B1136] text-white border-[#0B1136]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  Enviadas ({sentNotifications.length})
                </button>
              </div>

              <div className="flex items-center gap-2">
                {notifTab === 'received' && unreadNotifications.length > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    disabled={markingAllNotifs}
                    onClick={async () => {
                      setMarkingAllNotifs(true);
                      try {
                        await onMarkAllNotificationsRead(unreadNotifications.map((n) => n.id));
                      } finally {
                        setMarkingAllNotifs(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1136] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    {markingAllNotifs ? 'Marcando...' : 'Marcar todas leídas'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canMakeAnnouncement}
                  onClick={() => {
                    setNotificationsOpen(false);
                    onOpenNewAnnouncement?.();
                  }}
                  title={
                    canMakeAnnouncement
                      ? 'Enviar un aviso a tu línea discipular'
                      : 'Agrega al menos una persona bajo tu línea discipular'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  Hacer un aviso
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-3 flex-1">
              {notifTab === 'received' ? (
                receivedNotifications.length === 0 ? (
                  <div className="text-center py-10 space-y-2">
                    <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-sm font-medium text-slate-700">
                      No tienes notificaciones todavía
                    </div>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      Aquí recibirás las felicitaciones de cierre de mes y los avisos enviados por
                      tus líderes pastorales.
                    </p>
                  </div>
                ) : (
                  receivedNotifications.map((notif) => {
                    const isClosure = notif.type === 'month_closure';
                    const isTeachingInvite = notif.type === 'teaching_invite';
                    const isDevotionalInvite = notif.type === 'devotional_invite';
                    return (
                      <div
                        key={notif.id}
                        className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                          notif.read
                            ? 'border-slate-200 bg-white'
                            : isTeachingInvite || isDevotionalInvite
                              ? 'border-emerald-300 bg-emerald-50/70'
                              : isClosure
                                ? 'border-blue-300 bg-blue-50/70'
                                : 'border-amber-300 bg-amber-50/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`p-2 rounded-lg shrink-0 ${
                                isTeachingInvite || isDevotionalInvite
                                  ? 'bg-emerald-700 text-white'
                                  : isClosure
                                    ? 'bg-[#0B1136] text-white'
                                    : 'bg-slate-100 text-[#0B1136]'
                              }`}
                            >
                              {isDevotionalInvite ? (
                                <Video className="w-4 h-4" />
                              ) : isTeachingInvite ? (
                                <Presentation className="w-4 h-4" />
                              ) : isClosure ? (
                                <Sparkles className="w-4 h-4" />
                              ) : (
                                <Megaphone className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-slate-500">
                                  {isDevotionalInvite
                                    ? 'Devocional Virtual en Vivo'
                                    : isTeachingInvite
                                      ? 'Enseñanza en Vivo'
                                      : isClosure
                                        ? 'Cierre de Mes'
                                        : 'Aviso de Línea'}
                                  {notif.lineName ? ` · ${notif.lineName}` : ''}
                                </span>
                                {!notif.read && (
                                  <span className="text-[11px] font-bold text-red-700">
                                    · Nueva
                                  </span>
                                )}
                              </div>
                              <h3 className="text-sm font-bold text-slate-900">{notif.title}</h3>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {onMarkNotificationRead && (
                              <button
                                type="button"
                                onClick={() => void onMarkNotificationRead(notif.id, !notif.read)}
                                title={notif.read ? 'Marcar como no leída' : 'Marcar como leída'}
                                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                              >
                                {notif.read ? 'No leída' : 'Leída'}
                              </button>
                            )}
                            {onDeleteNotification && (
                              <button
                                type="button"
                                onClick={() => void onDeleteNotification(notif.id)}
                                aria-label="Eliminar notificación"
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                          {notif.message}
                        </p>

                        {isTeachingInvite && notif.teachingId && onJoinTeaching && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (!notif.read && onMarkNotificationRead) {
                                  void onMarkNotificationRead(notif.id, true);
                                }
                                setNotificationsOpen(false);
                                onJoinTeaching(notif.teachingId!);
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                            >
                              <Presentation className="w-4 h-4 shrink-0" />
                              Unirse a la enseñanza
                            </button>
                          </div>
                        )}

                        {isDevotionalInvite && notif.devotionalId && onJoinDevotional && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (!notif.read && onMarkNotificationRead) {
                                  void onMarkNotificationRead(notif.id, true);
                                }
                                setNotificationsOpen(false);
                                onJoinDevotional(notif.devotionalId!);
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                            >
                              <Video className="w-4 h-4 shrink-0" />
                              Unirse como Panelista
                            </button>
                          </div>
                        )}

                        {isClosure && notif.achievedLevel && (
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-700 pt-1">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#0B1136]">
                              <Award className="w-3.5 h-3.5" />
                              Nivel alcanzado: {formatLeadershipLevelLabel(notif.achievedLevel as LeadershipLevel)}
                            </span>
                            <span>{notif.monthlyPoints}/100 pts</span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-[11px] text-slate-500">
                          <span>
                            De: <strong className="text-slate-700">{notif.senderName}</strong> (
                            {formatLeadershipLevelLabel(notif.senderLevel)})
                          </span>
                          <span className="font-mono">{formatNotifDate(notif.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })
                )
              ) : sentNotifications.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <Megaphone className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-sm font-medium text-slate-700">
                    Aún no has enviado avisos
                  </div>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Usa el botón "Hacer un aviso" cuando tengas miembros bajo tu línea discipular.
                  </p>
                </div>
              ) : (
                sentNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-slate-500">
                          {notif.type === 'month_closure'
                            ? 'Cierre de Mes'
                            : notif.type === 'devotional_invite'
                              ? 'Convocatoria a Devocional Virtual'
                              : notif.type === 'teaching_invite'
                                ? 'Convocatoria a Enseñanza'
                                : 'Aviso Enviado'}
                          {notif.lineName ? ` · Línea ${notif.lineName}` : ''}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{notif.title}</h3>
                      </div>
                      {onDeleteNotification && (
                        <button
                          type="button"
                          onClick={() => void onDeleteNotification(notif.id)}
                          aria-label="Eliminar aviso enviado"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                      {notif.message}
                    </p>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      <span>{notif.read ? 'Leída por destinatario' : 'Pendiente de lectura'}</span>
                      <span className="font-mono">{formatNotifDate(notif.createdAt)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
