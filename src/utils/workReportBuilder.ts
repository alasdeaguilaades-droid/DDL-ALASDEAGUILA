import {
  calculateLevelOfferingAllocation,
  calculateMonthlyQualificationPoints,
  calculateProgressPct,
  EVIDENCE_CATEGORIES,
  FundDistributionPercentages,
  getLeaderOfferingPercentage,
  getLeadersSharingLevelCount,
  getMonthKeyFromWeekKey,
  isExemptLeadershipLevel,
  LEADERSHIP_LEVELS,
  LeaderProfile,
  LeadershipLevel,
  NetworkMember,
  resolveMemberEffectiveLevelForMonth,
  OfferingRecord,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
  WorkReportEvidenceCategoryCount,
  WorkReportEvidenceItem,
  WorkReportFundBucket,
  WorkReportFundLineTotal,
  WorkReportLevelCount,
  WorkReportLineSummary,
  WorkReportMemberDetail,
} from '../types/ddl';

export type WorkReportPayload = Omit<WorkReport, 'id' | 'generatedAt' | 'updatedAt'>;

export function buildWorkReportPayload(params: {
  pastor: LeaderProfile;
  monthKey: string;
  monthClosed: boolean;
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  offerings: OfferingRecord[];
  fundDistribution: FundDistributionPercentages;
  levelOverrides?: Map<string, LeadershipLevel>;
  archivedReport?: WorkReport;
}): WorkReportPayload {
  const {
    pastor,
    monthKey,
    monthClosed,
    members,
    progressLogs,
    evidences,
    offerings,
    fundDistribution,
    levelOverrides,
    archivedReport,
  } = params;

  const pastorLevel: 'Pastor' | 'Pastor de Filial' =
    pastor.leadershipLevel === 'Pastor de Filial' ? 'Pastor de Filial' : 'Pastor';

  const memberById = new Map<string, NetworkMember>();
  for (const m of members) {
    memberById.set(m.id, m);
  }

  const monthLogs = progressLogs.filter(
    (log) => getMonthKeyFromWeekKey(log.weekKey) === monthKey
  );
  const logsByMember = new Map<string, WeeklyProgress[]>();
  for (const log of monthLogs) {
    const arr = logsByMember.get(log.memberId) || [];
    arr.push(log);
    logsByMember.set(log.memberId, arr);
  }

  const monthEvidences = evidences.filter((ev) => ev.eventDate.slice(0, 7) === monthKey);
  const monthOfferings = offerings.filter((off) => off.monthKey === monthKey);
  const useArchivedEvidence =
    monthClosed &&
    monthEvidences.length === 0 &&
    Boolean(archivedReport && archivedReport.evidenceSummary.totalCount > 0);
  const archivedMemberEvidences = new Map<string, number>();
  const archivedLineEvidences = new Map<string, number>();
  if (useArchivedEvidence && archivedReport) {
    for (const md of archivedReport.memberDetails) {
      archivedMemberEvidences.set(md.memberId, md.evidencias);
    }
    for (const ld of archivedReport.linesBreakdown) {
      archivedLineEvidences.set(ld.lineName, ld.evidencias);
    }
  }

  const totalOfferings =
    Math.round(
      monthOfferings.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
    ) / 100;

  // Resolve post-closure levels & level counts for active offering division
  const resolvedLevels = new Map<string, LeadershipLevel>();
  const activeLevelCounts = new Map<LeadershipLevel, number>();
  const structureLevelCounts = new Map<LeadershipLevel, number>();

  for (const lvl of LEADERSHIP_LEVELS) {
    activeLevelCounts.set(lvl, 0);
    structureLevelCounts.set(lvl, 0);
  }

  const effectiveMembers =
    pastorLevel === 'Pastor'
      ? members.filter((m) => m.leadershipLevel !== 'Pastor de Filial')
      : members;

  for (const m of effectiveMembers) {
    const finalLevel =
      levelOverrides?.get(m.id) ??
      resolveMemberEffectiveLevelForMonth({
        member: m,
        progressLogs,
        evidences,
        monthKey,
        archivedEvidenceCount: useArchivedEvidence
          ? archivedMemberEvidences.get(m.id)
          : undefined,
      }).level;
    resolvedLevels.set(m.id, finalLevel);
    structureLevelCounts.set(finalLevel, (structureLevelCounts.get(finalLevel) || 0) + 1);
    if (m.status !== 'Inactivo') {
      activeLevelCounts.set(finalLevel, (activeLevelCounts.get(finalLevel) || 0) + 1);
    }
  }
  activeLevelCounts.set(
    pastor.leadershipLevel,
    (activeLevelCounts.get(pastor.leadershipLevel) || 0) + 1
  );

  let activeMembersCount = 0;
  let trackingMembersCount = 0;
  let inactiveMembersCount = 0;
  let frontlineCount = 0;

  let totalAudios = 0;
  let totalDevocionales = 0;
  let totalResumenes = 0;
  let totalSociales = 0;
  let totalDiezmos = 0;
  let pointsSum = 0;

  const memberDetails: WorkReportMemberDetail[] = [];

  for (const m of effectiveMembers) {
    if (m.status === 'Activo') activeMembersCount += 1;
    else if (m.status === 'En Seguimiento') trackingMembersCount += 1;
    else inactiveMembersCount += 1;

    if (m.sponsorMemberId === 'ROOT') frontlineCount += 1;

    const finalLevel = resolvedLevels.get(m.id) ?? m.leadershipLevel;
    const logs = logsByMember.get(m.id) || [];

    let audios = 0;
    let devocionales = 0;
    let resumenes = 0;
    let sociales = 0;
    let diezmos = 0;
    for (const l of logs) {
      audios += l.audioDiarioCount;
      devocionales += l.devocionalesCount;
      if (l.resumenLecturaDone) resumenes += 1;
      if (l.reunionSocialDone) sociales += 1;
      if (l.diezmoDone) diezmos += 1;
    }

    const seenEvIds = new Set<string>();
    for (const ev of monthEvidences) {
      const matches =
        ev.memberId === m.id ||
        (ev.memberId === 'GENERAL' && ev.leaderUid === m.leaderUid) ||
        (Boolean(m.linkedUid) &&
          ev.memberId === 'GENERAL' &&
          ev.leaderUid === m.linkedUid);
      if (matches) {
        seenEvIds.add(ev.id);
      }
    }
    const evidencias =
      seenEvIds.size > 0
        ? seenEvIds.size
        : useArchivedEvidence
          ? archivedMemberEvidences.get(m.id) ?? 0
          : 0;

    const pts = calculateMonthlyQualificationPoints({
      audios,
      devocionales,
      resumenes,
      sociales,
      evidencias,
      diezmos,
    });

    totalAudios += audios;
    totalDevocionales += devocionales;
    totalResumenes += resumenes;
    totalSociales += sociales;
    if (diezmos >= 1) totalDiezmos += 1;
    pointsSum += pts.totalPoints;

    const levelPct = getLeaderOfferingPercentage(finalLevel, fundDistribution);
    const countInLevel = getLeadersSharingLevelCount(finalLevel, activeLevelCounts) || 1;
    const monthlyOfferingAmount =
      m.status === 'Inactivo'
        ? 0
        : calculateLevelOfferingAllocation({
            totalGeneral: totalOfferings,
            levelPct,
            leadersInLevelCount: countInLevel,
          }).perLeaderAmount;

    const sponsorName =
      m.sponsorMemberId === 'ROOT'
        ? pastor.displayName
        : memberById.get(m.sponsorMemberId)?.fullName || 'Red Directa';

    memberDetails.push({
      memberId: m.id,
      fullName: m.fullName.slice(0, 100),
      lineName: (m.lineName || 'Sin Línea').slice(0, 80),
      sponsorName: sponsorName.slice(0, 100),
      status: m.status,
      previousLevel: m.leadershipLevel,
      finalLevel,
      weeksLogged: logs.length,
      audios,
      devocionales,
      resumenes,
      sociales,
      evidencias,
      diezmos,
      totalPoints: pts.totalPoints,
      monthlyOfferingAmount,
    });
  }

  memberDetails.sort(
    (a, b) => b.totalPoints - a.totalPoints || a.fullName.localeCompare(b.fullName, 'es')
  );

  // Weekly compliance average across month logs
  const avgWeeklyCompliancePct =
    monthLogs.length > 0
      ? Math.round(
          monthLogs.reduce((acc, log) => acc + calculateProgressPct(log), 0) /
            monthLogs.length
        )
      : 0;

  const avgQualificationPoints =
    memberDetails.length > 0 ? Math.round(pointsSum / memberDetails.length) : 0;

  // Offerings grouped by line
  const offeringsByLine = new Map<string, { total: number; count: number }>();
  for (const off of monthOfferings) {
    const key = (off.lineName || 'Sin Línea').slice(0, 80);
    const cur = offeringsByLine.get(key) || { total: 0, count: 0 };
    cur.total += Number(off.amount) || 0;
    cur.count += 1;
    offeringsByLine.set(key, cur);
  }

  const fundLineTotals: WorkReportFundLineTotal[] = Array.from(offeringsByLine.entries())
    .map(([lineName, val]) => ({
      lineName,
      total: Math.round(val.total * 100) / 100,
      count: val.count,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 200);

  // Discipleship lines breakdown (combining members + offerings lines)
  const lineNamesSet = new Set<string>();
  for (const m of memberDetails) lineNamesSet.add(m.lineName);
  for (const l of fundLineTotals) lineNamesSet.add(l.lineName);

  const linesBreakdown: WorkReportLineSummary[] = Array.from(lineNamesSet)
    .map((lineName) => {
      const lineMembers = memberDetails.filter((m) => m.lineName === lineName);
      const activeCount = lineMembers.filter((m) => m.status !== 'Inactivo').length;
      const linePts = lineMembers.reduce((acc, m) => acc + m.totalPoints, 0);
      const lineEvCount = useArchivedEvidence
        ? archivedLineEvidences.get(lineName) ?? 0
        : monthEvidences.filter(
            (ev) =>
              ev.lineName === lineName ||
              lineMembers.some((m) => m.memberId === ev.memberId)
          ).length;

      return {
        lineName,
        totalMembers: lineMembers.length,
        activeMembers: activeCount,
        avgPoints:
          lineMembers.length > 0 ? Math.round(linePts / lineMembers.length) : 0,
        audios: lineMembers.reduce((acc, m) => acc + m.audios, 0),
        devocionales: lineMembers.reduce((acc, m) => acc + m.devocionales, 0),
        resumenes: lineMembers.reduce((acc, m) => acc + m.resumenes, 0),
        sociales: lineMembers.reduce((acc, m) => acc + m.sociales, 0),
        evidencias: lineEvCount,
        diezmos: lineMembers.filter((m) => (m.diezmos ?? 0) >= 1).length,
        offeringsTotal:
          Math.round((offeringsByLine.get(lineName)?.total || 0) * 100) / 100,
      };
    })
    .sort((a, b) => b.avgPoints - a.avgPoints || b.totalMembers - a.totalMembers)
    .slice(0, 200);

  const levelCounts: WorkReportLevelCount[] = LEADERSHIP_LEVELS.map((level) => ({
    level,
    count: structureLevelCounts.get(level) || 0,
  }));

  const pastoralBucketLabel =
    pastorLevel === 'Pastor de Filial' ? 'Pastor de Filial' : 'Pastor General';

  const fundBuckets: WorkReportFundBucket[] = [
    {
      label: pastoralBucketLabel,
      pct: Number(fundDistribution.pastorYFilial) || 0,
      amount:
        Math.round(
          ((totalOfferings * (Number(fundDistribution.pastorYFilial) || 0)) / 100) * 100
        ) / 100,
    },
    {
      label: 'Líderes Pastorales',
      pct: Number(fundDistribution.lideresPastorales) || 0,
      amount:
        Math.round(
          ((totalOfferings * (Number(fundDistribution.lideresPastorales) || 0)) / 100) *
            100
        ) / 100,
    },
    {
      label: 'Proyectos y Ayuda Social',
      pct: Number(fundDistribution.proyectosInfraestructura) || 0,
      amount:
        Math.round(
          ((totalOfferings * (Number(fundDistribution.proyectosInfraestructura) || 0)) /
            100) *
            100
        ) / 100,
    },
    {
      label: 'Ahorro General',
      pct: Number(fundDistribution.ahorroGeneral) || 0,
      amount:
        Math.round(
          ((totalOfferings * (Number(fundDistribution.ahorroGeneral) || 0)) / 100) * 100
        ) / 100,
    },
    {
      label: 'Diezmo',
      pct: Number(fundDistribution.ayudaSocial) || 0,
      amount:
        Math.round(
          ((totalOfferings * (Number(fundDistribution.ayudaSocial) || 0)) / 100) * 100
        ) / 100,
    },
  ];

  // Evidences metadata (never embeds imageDataUrl to keep report light & under Firestore 1MB)
  const categoryCounts = new Map<string, number>();
  for (const cat of EVIDENCE_CATEGORIES) {
    categoryCounts.set(cat, 0);
  }
  for (const ev of monthEvidences) {
    categoryCounts.set(ev.category, (categoryCounts.get(ev.category) || 0) + 1);
  }
  const byCategory: WorkReportEvidenceCategoryCount[] = EVIDENCE_CATEGORIES.map(
    (category) => ({
      category,
      count: categoryCounts.get(category) || 0,
    })
  );

  const evidenceItems: WorkReportEvidenceItem[] = monthEvidences
    .slice(0, 100)
    .map((ev) => ({
      id: ev.id,
      title: ev.title.slice(0, 120),
      category: ev.category,
      eventDate: ev.eventDate,
      lineName: (ev.lineName || 'General').slice(0, 80),
      memberName: (
        ev.memberId === 'GENERAL'
          ? 'Actividad General'
          : memberById.get(ev.memberId)?.fullName || 'Miembro'
      ).slice(0, 100),
    }));

  if (!isExemptLeadershipLevel(pastor.leadershipLevel)) {
    throw new Error('Solo el Pastor General o Pastor de Filial pueden generar Reportes de la Obra.');
  }

  const resolvedEvidenceSummary =
    useArchivedEvidence && archivedReport
      ? archivedReport.evidenceSummary
      : {
          totalCount: monthEvidences.length,
          byCategory,
          items: evidenceItems,
        };

  const resolvedTotalEvidencias =
    useArchivedEvidence && archivedReport
      ? archivedReport.pillarsSummary.totalEvidencias
      : monthEvidences.length;

  return {
    pastorUid: pastor.uid,
    pastorName: pastor.displayName.trim().slice(0, 100),
    pastorLevel,
    branch: pastor.branch.trim().slice(0, 100),
    monthKey,
    monthClosed,
    structureSummary: {
      totalMembers: effectiveMembers.length,
      activeMembers: activeMembersCount,
      trackingMembers: trackingMembersCount,
      inactiveMembers: inactiveMembersCount,
      frontlineCount,
      totalLines: lineNamesSet.size,
      levelCounts,
    },
    pillarsSummary: {
      avgQualificationPoints,
      avgWeeklyCompliancePct,
      totalAudios,
      totalDevocionales,
      totalResumenes,
      totalSociales,
      totalEvidencias: resolvedTotalEvidencias,
      totalDiezmos,
    },
    fundSummary: {
      totalOfferings,
      offeringsCount: monthOfferings.length,
      distribution: { ...fundDistribution },
      buckets: fundBuckets,
      lineTotals: fundLineTotals,
    },
    linesBreakdown,
    memberDetails: memberDetails.slice(0, 500),
    evidenceSummary: resolvedEvidenceSummary,
  };
}
