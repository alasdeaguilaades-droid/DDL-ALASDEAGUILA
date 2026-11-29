/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AuthGate } from './components/AuthGate';
import { DashboardLayout } from './components/DashboardLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AnnouncementModal } from './components/modals/AnnouncementModal';
import { EvidenceModal } from './components/modals/EvidenceModal';
import { MemberModal } from './components/modals/MemberModal';
import { OfferingModal } from './components/modals/OfferingModal';
import { PastoralTestLevelModal } from './components/modals/PastoralTestLevelModal';
import { EducationalModelView } from './components/views/EducationalModelView';
import { EvidenceGalleryView } from './components/views/EvidenceGalleryView';
import { ExecutiveOverview } from './components/views/ExecutiveOverview';
import { FilialesView } from './components/views/FilialesView';
import { GeneralFundView } from './components/views/GeneralFundView';
import { LeaderProfileView } from './components/views/LeaderProfileView';
import { MembersDirectoryView } from './components/views/MembersDirectoryView';
import { SponsorshipTreeView } from './components/views/SponsorshipTreeView';
import { WorkReportsView } from './components/views/WorkReportsView';
import { auth } from './firebase/config';
import {
  applyLeaderQualifiedLevel,
  batchApplyMemberLevels,
  createFilialBranch,
  createNetworkMember,
  createOfferingRecord,
  createWorkEvidence,
  deleteFilialBranch,
  deleteNetworkMember,
  deleteNotificationItem,
  deleteOfferingRecord,
  deleteWorkEvidence,
  fetchLeaderPrivateContact,
  fetchLeaderProfile,
  FilialObservedNetworkData,
  generateMemberInvitationCode,
  getExpectedMemberInvitePrefix,
  markAllNotificationsRead,
  markNotificationRead,
  regenerateFilialInviteCode,
  resolveExpiredMemberLevelTest,
  saveFundSettings,
  saveWorkReport,
  sendLeaderAnnouncement,
  sendMonthClosureNotifications,
  setMonthClosureStatus,
  startPastoralTestLevelOverride,
  subscribeToEvidences,
  subscribeToFilialBranches,
  subscribeToFilialNetworkData,
  subscribeToFundSettings,
  subscribeToMembers,
  subscribeToMonthClosures,
  subscribeToMonthlyFundPools,
  subscribeToNotifications,
  subscribeToOfferings,
  subscribeToOwnLeaderPayouts,
  subscribeToOwnLinkedRecord,
  subscribeToWeeklyProgress,
  subscribeToWorkReports,
  syncLeaderMonthlyPayouts,
  syncMonthlyFundPools,
  syncOwnProfileLeadershipLevel,
  updateFilialBranch,
  updateLeaderProfileData,
  updateNetworkMember,
  upsertWeeklyProgress,
} from './firebase/ddlService';
import {
  AppSection,
  calculateLevelOfferingAllocation,
  computeMemberMonthlyQualifiedLevel,
  DEFAULT_FUND_DISTRIBUTION,
  EvidenceCategory,
  FilialBranch,
  FilialStatus,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  FundDistributionPercentages,
  getCurrentMonthKey,
  getIsoWeekKey,
  getLeaderOfferingPercentage,
  getLeadersSharingLevelCount,
  getMemberTestOverrideRemainingMs,
  getMonthKeyFromWeekKey,
  getRecentMonthKeys,
  getRecentWeekKeys,
  isExemptLeadershipLevel,
  isMemberTestOverrideConfigured,
  LeaderMonthlyPayout,
  LeaderPrivateContact,
  LeaderProfile,
  LeadershipLevel,
  MemberStatus,
  MonthClosure,
  MonthlyFundPool,
  NetworkMember,
  NotificationItem,
  OfferingCategory,
  OfferingRecord,
  PastoralTestOverrideDuration,
  resolveMemberEffectiveLevelForMonth,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
} from './types/ddl';
import { buildWorkReportPayload, WorkReportPayload } from './utils/workReportBuilder';

function AppShell() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [leaderProfile, setLeaderProfile] = useState<LeaderProfile | null>(null);
  const [privateContact, setPrivateContact] = useState<LeaderPrivateContact | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [members, setMembers] = useState<NetworkMember[]>([]);
  const [progressLogs, setProgressLogs] = useState<WeeklyProgress[]>([]);
  const [evidences, setEvidences] = useState<WorkEvidence[]>([]);
  const [ownMemberRecord, setOwnMemberRecord] = useState<NetworkMember | null>(null);
  const [ownProgressLogs, setOwnProgressLogs] = useState<WeeklyProgress[]>([]);
  const [monthClosures, setMonthClosures] = useState<MonthClosure[]>([]);
  const [offerings, setOfferings] = useState<OfferingRecord[]>([]);
  const [ownPayouts, setOwnPayouts] = useState<LeaderMonthlyPayout[]>([]);
  const [monthlyFundPools, setMonthlyFundPools] = useState<MonthlyFundPool[]>([]);
  const [workReports, setWorkReports] = useState<WorkReport[]>([]);
  const [filiales, setFiliales] = useState<FilialBranch[]>([]);
  const [filialesLoading, setFilialesLoading] = useState(false);
  const [filialObservedData, setFilialObservedData] = useState<FilialObservedNetworkData>({
    members: [],
    progressLogs: [],
    evidences: [],
    offerings: [],
  });
  const [fundDistribution, setFundDistribution] = useState<FundDistributionPercentages>(
    () => ({ ...DEFAULT_FUND_DISTRIBUTION })
  );
  const [dataLoading, setDataLoading] = useState(true);
  const [fundLoading, setFundLoading] = useState(false);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [asyncError, setAsyncError] = useState<Error | null>(null);
  const lastPayoutFingerprintRef = useRef<string>('');
  const lastPoolFingerprintRef = useRef<string>('');

  const [activeSection, setActiveSection] = useState<AppSection>('overview');
  const recentWeeks = useMemo(() => getRecentWeekKeys(6), []);
  const [selectedWeek, setSelectedWeek] = useState<string>(() => getIsoWeekKey());

  // Modals
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<NetworkMember | null>(null);
  const [defaultSponsorId, setDefaultSponsorId] = useState<string>('ROOT');
  const [evidenceModalOpen, setEvidenceModalOpen] = useState(false);
  const [offeringModalOpen, setOfferingModalOpen] = useState(false);
  const [offeringNotice, setOfferingNotice] = useState<string | null>(null);
  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [announcementNotice, setAnnouncementNotice] = useState<string | null>(null);
  const [receivedNotifications, setReceivedNotifications] = useState<NotificationItem[]>([]);
  const [sentNotifications, setSentNotifications] = useState<NotificationItem[]>([]);
  const [testOverrideDraft, setTestOverrideDraft] = useState<{
    member: NetworkMember;
    initialLevel: LeadershipLevel;
  } | null>(null);
  const resolvingTestIdsRef = useRef<Set<string>>(new Set());

  const isPastoralRole = leaderProfile
    ? isExemptLeadershipLevel(leaderProfile.leadershipLevel)
    : false;
  const isGeneralPastor = leaderProfile?.leadershipLevel === 'Pastor';

  const closedMonthsMap = useMemo(() => {
    const map = new Map<string, MonthClosure>();
    for (const c of monthClosures) {
      if (c.closed) {
        map.set(c.monthKey, c);
      }
    }
    return map;
  }, [monthClosures]);

  const watchedMonthKeys = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(6));
    set.add(getMonthKeyFromWeekKey(selectedWeek));
    return Array.from(set);
  }, [selectedWeek]);

  // Throw async listener errors into ErrorBoundary
  if (asyncError) {
    throw asyncError;
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setOfferingNotice(null);
      setAnnouncementNotice(null);
      setMemberModalOpen(false);
      setEvidenceModalOpen(false);
      setOfferingModalOpen(false);
      setAnnouncementModalOpen(false);
      setTestOverrideDraft(null);
      resolvingTestIdsRef.current.clear();
      setActiveSection('overview');

      if (!user) {
        setLeaderProfile(null);
        setPrivateContact(null);
        setMembers([]);
        setProgressLogs([]);
        setEvidences([]);
        setOwnMemberRecord(null);
        setOwnProgressLogs([]);
        setMonthClosures([]);
        setOfferings([]);
        setOwnPayouts([]);
        setMonthlyFundPools([]);
        setWorkReports([]);
        setFiliales([]);
        setFilialObservedData({
          members: [],
          progressLogs: [],
          evidences: [],
          offerings: [],
        });
        setFilialesLoading(false);
        setReceivedNotifications([]);
        setSentNotifications([]);
        setFundDistribution({ ...DEFAULT_FUND_DISTRIBUTION });
        lastPayoutFingerprintRef.current = '';
        lastPoolFingerprintRef.current = '';
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      try {
        const profile = await fetchLeaderProfile(user.uid);
        setLeaderProfile(profile);
        if (profile) {
          const contact = await fetchLeaderPrivateContact(user.uid);
          setPrivateContact(contact);
        }
      } catch (err) {
        setAsyncError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setProfileLoading(false);
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // Attach real-time Firestore listeners ONLY when authenticated and profile exists
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      return;
    }

    setDataLoading(true);
    let membersReady = false;
    let progressReady = false;
    let evidencesReady = false;

    const checkAllLoaded = () => {
      if (membersReady && progressReady && evidencesReady) {
        setDataLoading(false);
      }
    };

    const unsubMembers = subscribeToMembers(
      firebaseUser.uid,
      (items) => {
        setMembers(items);
        membersReady = true;
        checkAllLoaded();
      },
      (err) => setAsyncError(err),
      leaderProfile.linkedMemberId
    );

    const unsubProgress = subscribeToWeeklyProgress(
      firebaseUser.uid,
      (items) => {
        setProgressLogs(items);
        progressReady = true;
        checkAllLoaded();
      },
      (err) => setAsyncError(err)
    );

    const unsubEvidences = subscribeToEvidences(
      firebaseUser.uid,
      (items) => {
        setEvidences(items);
        evidencesReady = true;
        checkAllLoaded();
      },
      (err) => setAsyncError(err)
    );

    let unsubOwnRecord: (() => void) | undefined;
    if (leaderProfile.linkedMemberId) {
      unsubOwnRecord = subscribeToOwnLinkedRecord(
        firebaseUser.uid,
        leaderProfile.linkedMemberId,
        recentWeeks,
        setOwnMemberRecord,
        setOwnProgressLogs,
        (err) => setAsyncError(err)
      );
    } else {
      setOwnMemberRecord(null);
      setOwnProgressLogs([]);
    }

    return () => {
      unsubMembers();
      unsubProgress();
      unsubEvidences();
      if (unsubOwnRecord) unsubOwnRecord();
    };
  }, [authReady, firebaseUser, leaderProfile, recentWeeks]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      return;
    }
    const unsubClosures = subscribeToMonthClosures(
      leaderProfile,
      watchedMonthKeys,
      setMonthClosures,
      (err) => setAsyncError(err)
    );
    return () => unsubClosures();
  }, [authReady, firebaseUser, leaderProfile, watchedMonthKeys]);

  // Notifications listener (all authenticated users)
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      setReceivedNotifications([]);
      setSentNotifications([]);
      return;
    }
    const unsubNotifs = subscribeToNotifications(
      firebaseUser.uid,
      setReceivedNotifications,
      setSentNotifications,
      (err) => setAsyncError(err)
    );
    return () => unsubNotifs();
  }, [authReady, firebaseUser, leaderProfile]);

  // Sync official leadershipLevel on own leaders/{uid} profile when updated in linked member record
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || !ownMemberRecord) {
      return;
    }
    if (
      isExemptLeadershipLevel(leaderProfile.leadershipLevel) ||
      isExemptLeadershipLevel(ownMemberRecord.leadershipLevel)
    ) {
      return;
    }
    if (ownMemberRecord.leadershipLevel !== leaderProfile.leadershipLevel) {
      const nextLevel = ownMemberRecord.leadershipLevel;
      void syncOwnProfileLeadershipLevel(firebaseUser.uid, nextLevel)
        .then(() => {
          setLeaderProfile((prev) =>
            prev ? { ...prev, leadershipLevel: nextLevel } : prev
          );
        })
        .catch(() => {});
    }
  }, [authReady, firebaseUser, leaderProfile, ownMemberRecord]);

  // Automatic expiration watcher for timed Pastoral Test Level Overrides (1, 3, or 5 min)
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || dataLoading) {
      return;
    }

    const candidates: { member: NetworkMember; logs: WeeklyProgress[] }[] = [];
    if (isPastoralRole) {
      for (const m of members) {
        if (isMemberTestOverrideConfigured(m)) {
          candidates.push({ member: m, logs: progressLogs });
        }
      }
    }
    if (
      ownMemberRecord &&
      ownMemberRecord.linkedUid === firebaseUser.uid &&
      isMemberTestOverrideConfigured(ownMemberRecord) &&
      !candidates.some((c) => c.member.id === ownMemberRecord.id)
    ) {
      candidates.push({
        member: ownMemberRecord,
        logs: [...ownProgressLogs, ...progressLogs],
      });
    }

    if (candidates.length === 0) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;

    const evaluateExpirations = () => {
      const now = Date.now();
      const monthKey = getCurrentMonthKey();
      let earliestWaitMs = Infinity;

      for (const { member, logs } of candidates) {
        const remainingMs = getMemberTestOverrideRemainingMs(member, now);
        if (remainingMs <= 0) {
          if (resolvingTestIdsRef.current.has(member.id)) continue;
          resolvingTestIdsRef.current.add(member.id);
          const { level } = computeMemberMonthlyQualifiedLevel({
            member,
            progressLogs: logs,
            evidences,
            monthKey,
          });
          void resolveExpiredMemberLevelTest({
            memberId: member.id,
            nextLevel: level,
          })
            .catch(() => {
              // Retry on next cycle if transient failure occurs
            })
            .finally(() => {
              resolvingTestIdsRef.current.delete(member.id);
            });
        } else if (remainingMs < earliestWaitMs) {
          earliestWaitMs = remainingMs;
        }
      }

      if (Number.isFinite(earliestWaitMs)) {
        timerId = setTimeout(evaluateExpirations, Math.min(Math.max(250, earliestWaitMs + 250), 15000));
      }
    };

    evaluateExpirations();

    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [
    authReady,
    firebaseUser,
    leaderProfile,
    isPastoralRole,
    dataLoading,
    members,
    ownMemberRecord,
    progressLogs,
    ownProgressLogs,
    evidences,
  ]);

  useEffect(() => {
    if (!leaderProfile) return;
    if (!isPastoralRole && (activeSection === 'fund' || activeSection === 'reports')) {
      setActiveSection('overview');
    } else if (!isGeneralPastor && activeSection === 'branches') {
      setActiveSection('overview');
    }
  }, [leaderProfile, isPastoralRole, isGeneralPastor, activeSection]);

  // Filiales & live branch observation listeners (Pastor General only)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isGeneralPastor) {
      setFiliales([]);
      setFilialObservedData({
        members: [],
        progressLogs: [],
        evidences: [],
        offerings: [],
      });
      setFilialesLoading(false);
      return;
    }

    setFilialesLoading(true);
    let branchesReady = false;
    let networkReady = false;
    const checkReady = () => {
      if (branchesReady && networkReady) {
        setFilialesLoading(false);
      }
    };

    const unsubBranches = subscribeToFilialBranches(
      firebaseUser.uid,
      (items) => {
        setFiliales(items);
        branchesReady = true;
        checkReady();
      },
      (err) => setAsyncError(err)
    );

    const unsubNetwork = subscribeToFilialNetworkData(
      firebaseUser.uid,
      (data) => {
        setFilialObservedData(data);
        networkReady = true;
        checkReady();
      },
      (err) => setAsyncError(err)
    );

    return () => {
      unsubBranches();
      unsubNetwork();
    };
  }, [authReady, firebaseUser, isGeneralPastor]);

  const authorityPoolUids = useMemo(() => {
    if (!leaderProfile) return [] as string[];
    return Array.from(
      new Set([
        ...(leaderProfile.uplineUids ?? []),
        ...(leaderProfile.sponsorLeaderUid ? [leaderProfile.sponsorLeaderUid] : []),
        ...(ownMemberRecord?.uplineUids ?? []),
        ...(ownMemberRecord?.leaderUid ? [ownMemberRecord.leaderUid] : []),
      ])
    );
  }, [leaderProfile, ownMemberRecord]);

  // Offerings, Payouts, Fund Pools & Fund Settings listeners
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      setOfferings([]);
      setOwnPayouts([]);
      setMonthlyFundPools([]);
      setFundDistribution({ ...DEFAULT_FUND_DISTRIBUTION });
      setFundLoading(false);
      return;
    }

    if (!isPastoralRole) {
      setOfferings([]);
      setWorkReports([]);
      setFundDistribution({ ...DEFAULT_FUND_DISTRIBUTION });
      setFundLoading(false);
      setReportsLoading(false);
      const unsubOwnPayouts = subscribeToOwnLeaderPayouts(
        firebaseUser.uid,
        (items) => setOwnPayouts(items),
        (err) => setAsyncError(err)
      );
      const unsubPools = subscribeToMonthlyFundPools(
        authorityPoolUids,
        watchedMonthKeys,
        (items) => setMonthlyFundPools(items),
        (err) => setAsyncError(err)
      );
      return () => {
        unsubOwnPayouts();
        unsubPools();
      };
    }

    setOwnPayouts([]);
    setMonthlyFundPools([]);
    setFundLoading(true);
    setReportsLoading(true);
    const unsubOfferings = subscribeToOfferings(
      firebaseUser.uid,
      (items) => {
        setOfferings(items);
        setFundLoading(false);
      },
      (err) => setAsyncError(err)
    );

    const unsubFundSettings = subscribeToFundSettings(
      firebaseUser.uid,
      (pct) => setFundDistribution(pct),
      (err) => setAsyncError(err)
    );

    const unsubWorkReports = subscribeToWorkReports(
      firebaseUser.uid,
      (items) => {
        setWorkReports(items);
        setReportsLoading(false);
      },
      (err) => setAsyncError(err)
    );

    return () => {
      unsubOfferings();
      unsubFundSettings();
      unsubWorkReports();
    };
  }, [
    authReady,
    firebaseUser,
    leaderProfile,
    isPastoralRole,
    authorityPoolUids,
    watchedMonthKeys,
  ]);

  // Pastoral Auto-Sync: publish per-leader payouts and level pool slices without exposing global totals
  useEffect(() => {
    if (
      !authReady ||
      !firebaseUser ||
      !leaderProfile ||
      !isPastoralRole ||
      dataLoading ||
      fundLoading
    ) {
      return;
    }

    const activeMembers = members.filter(
      (m) => m.status !== 'Inactivo' && !isExemptLeadershipLevel(m.leadershipLevel)
    );

    const monthTotals = new Map<string, number>();
    for (const mk of getRecentMonthKeys(4)) {
      monthTotals.set(mk, 0);
    }
    monthTotals.set(getCurrentMonthKey(), 0);
    for (const off of offerings) {
      if (off.monthKey) {
        monthTotals.set(off.monthKey, (monthTotals.get(off.monthKey) || 0) + (Number(off.amount) || 0));
      }
    }

    const payoutsToSync: {
      memberId: string;
      memberUid: string;
      monthKey: string;
      leadershipLevel: LeadershipLevel;
      levelPct: number;
      shareOfLevelPct: number;
      effectiveFundPct: number;
      amount: number;
      leadersInLevelCount: number;
    }[] = [];

    const poolsToSync: {
      monthKey: string;
      lineLeaderPct: number;
      lineLeaderPool: number;
      lineLeaderCount: number;
      pastoralLeaderPct: number;
      pastoralLeaderPool: number;
      pastoralLeaderCount: number;
    }[] = [];

    monthTotals.forEach((rawTotalGeneral, monthKey) => {
      const totalGeneral = Math.round(Math.max(0, rawTotalGeneral) * 100) / 100;
      const resolvedLevelByMemberId = new Map<string, LeadershipLevel>();
      const countsByLevel = new Map<LeadershipLevel, number>();
      for (const m of activeMembers) {
        const { level } = resolveMemberEffectiveLevelForMonth({
          member: m,
          progressLogs,
          evidences,
          monthKey,
        });
        resolvedLevelByMemberId.set(m.id, level);
        countsByLevel.set(level, (countsByLevel.get(level) || 0) + 1);
      }
      countsByLevel.set(
        leaderProfile.leadershipLevel,
        (countsByLevel.get(leaderProfile.leadershipLevel) || 0) + 1
      );

      const lineLeaderPct = getLeaderOfferingPercentage('Líder de Línea', fundDistribution);
      const pastoralLeaderPct = getLeaderOfferingPercentage('Líder Pastoral', fundDistribution);

      poolsToSync.push({
        monthKey,
        lineLeaderPct,
        lineLeaderPool: Math.round(((totalGeneral * lineLeaderPct) / 100) * 100) / 100,
        lineLeaderCount: countsByLevel.get('Líder de Línea') || 0,
        pastoralLeaderPct,
        pastoralLeaderPool: Math.round(((totalGeneral * pastoralLeaderPct) / 100) * 100) / 100,
        pastoralLeaderCount: countsByLevel.get('Líder Pastoral') || 0,
      });

      for (const m of activeMembers) {
        const effectiveLevel = resolvedLevelByMemberId.get(m.id) ?? m.leadershipLevel;
        const levelPct = getLeaderOfferingPercentage(effectiveLevel, fundDistribution);
        const count = getLeadersSharingLevelCount(effectiveLevel, countsByLevel) || 1;
        const alloc = calculateLevelOfferingAllocation({
          totalGeneral,
          levelPct,
          leadersInLevelCount: count,
        });
        payoutsToSync.push({
          memberId: m.id,
          memberUid: m.linkedUid || '',
          monthKey,
          leadershipLevel: effectiveLevel,
          levelPct,
          shareOfLevelPct: alloc.shareOfLevelPct,
          effectiveFundPct: alloc.effectiveFundPct,
          amount: alloc.perLeaderAmount,
          leadersInLevelCount: count,
        });
      }
    });

    const poolFingerprint = JSON.stringify(poolsToSync);
    if (poolsToSync.length > 0 && poolFingerprint !== lastPoolFingerprintRef.current) {
      lastPoolFingerprintRef.current = poolFingerprint;
      void syncMonthlyFundPools({
        pastor: leaderProfile,
        pools: poolsToSync,
      }).catch((err) => {
        console.error('Error sincronizando fondos por nivel:', err);
        lastPoolFingerprintRef.current = '';
      });
    }

    const payoutFingerprint = JSON.stringify(payoutsToSync);
    if (payoutsToSync.length > 0 && payoutFingerprint !== lastPayoutFingerprintRef.current) {
      lastPayoutFingerprintRef.current = payoutFingerprint;
      void syncLeaderMonthlyPayouts({
        pastor: leaderProfile,
        payouts: payoutsToSync,
      }).catch((err) => {
        console.error('Error sincronizando ofrendas individuales:', err);
        lastPayoutFingerprintRef.current = '';
      });
    }
  }, [
    authReady,
    firebaseUser,
    leaderProfile,
    isPastoralRole,
    dataLoading,
    fundLoading,
    members,
    progressLogs,
    evidences,
    offerings,
    fundDistribution,
  ]);

  const handleOpenNewMember = (sponsorId: string = 'ROOT') => {
    setEditingMember(null);
    setDefaultSponsorId(sponsorId);
    setMemberModalOpen(true);
  };

  const handleEditMember = (member: NetworkMember) => {
    setEditingMember(member);
    setDefaultSponsorId(member.sponsorMemberId);
    setMemberModalOpen(true);
  };

  const handleSaveMember = async (data: {
    fullName: string;
    leadershipLevel: LeadershipLevel;
    sponsorMemberId: string;
    lineName: string;
    status: MemberStatus;
    phone: string;
    notes: string;
    joinedDate: string;
    generateInvite?: boolean;
  }) => {
    if (!firebaseUser || !leaderProfile) return;
    if (editingMember) {
      await updateNetworkMember(editingMember.id, {
        fullName: data.fullName,
        leadershipLevel: data.leadershipLevel,
        sponsorMemberId: data.sponsorMemberId,
        lineName: data.lineName,
        status: data.status,
        phone: data.phone,
        notes: data.notes,
        joinedDate: data.joinedDate,
      });
    } else {
      const newMemberId = await createNetworkMember({
        leaderUid: firebaseUser.uid,
        fullName: data.fullName,
        leadershipLevel: data.leadershipLevel,
        sponsorMemberId: data.sponsorMemberId,
        lineName: data.lineName,
        status: data.status,
        phone: data.phone,
        notes: data.notes,
        joinedDate: data.joinedDate,
        uplineUids: leaderProfile.uplineUids ?? [],
        branchId: leaderProfile.branchId,
        generalPastorUid: leaderProfile.generalPastorUid,
      });

      if (data.generateInvite && newMemberId) {
        const nowPlaceholder = {
          seconds: Math.floor(Date.now() / 1000),
          nanoseconds: 0,
        } as NetworkMember['createdAt'];
        await generateMemberInvitationCode({
          leader: leaderProfile,
          member: {
            id: newMemberId,
            leaderUid: firebaseUser.uid,
            fullName: data.fullName,
            leadershipLevel: data.leadershipLevel,
            sponsorMemberId: data.sponsorMemberId,
            lineName: data.lineName,
            status: data.status,
            phone: data.phone,
            notes: data.notes,
            joinedDate: data.joinedDate,
            branchId: leaderProfile.branchId,
            generalPastorUid: leaderProfile.generalPastorUid,
            createdAt: nowPlaceholder,
            updatedAt: nowPlaceholder,
          },
        });
      }
    }
  };

  const handleDeleteMember = async (member: NetworkMember) => {
    if (!firebaseUser) return;
    await deleteNetworkMember(
      firebaseUser.uid,
      member.id,
      member.sponsorMemberId,
      member.inviteCode
    );
  };

  const handleGenerateInvite = async (member: NetworkMember): Promise<string> => {
    if (!leaderProfile) throw new Error('Perfil no disponible.');
    return generateMemberInvitationCode({ leader: leaderProfile, member });
  };

  const handleSaveWeeklyProgress = async (params: {
    memberId: string;
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
    diezmoDone?: boolean;
  }) => {
    if (!firebaseUser || !leaderProfile) return;
    const monthKey = getMonthKeyFromWeekKey(selectedWeek);
    const closure = closedMonthsMap.get(monthKey);
    if (closure && !isPastoralRole) {
      throw new Error(
        `El mes ${formatMonthLabel(monthKey)} ya fue cerrado por ${closure.pastorName}. Solo el Pastor General o Pastor de Filial pueden modificar avances después del cierre.`
      );
    }

    const targetMember = members.find((m) => m.id === params.memberId);
    await upsertWeeklyProgress({
      leaderUid: targetMember?.leaderUid || firebaseUser.uid,
      weekKey: selectedWeek,
      memberUid: targetMember?.linkedUid || '',
      uplineUids: targetMember?.uplineUids ?? leaderProfile.uplineUids ?? [],
      branchId: targetMember?.branchId ?? leaderProfile.branchId,
      generalPastorUid: targetMember?.generalPastorUid ?? leaderProfile.generalPastorUid,
      ...params,
    });
  };

  const handleSaveOwnProgress = async (params: {
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
    diezmoDone?: boolean;
  }) => {
    if (!firebaseUser || !ownMemberRecord) return;
    const monthKey = getMonthKeyFromWeekKey(selectedWeek);
    const closure = closedMonthsMap.get(monthKey);
    if (closure && !isPastoralRole) {
      throw new Error(
        `El mes ${formatMonthLabel(monthKey)} ya fue cerrado por ${closure.pastorName}. Solo el Pastor General o Pastor de Filial pueden modificar avances después del cierre.`
      );
    }

    const mergedOwnUplines = Array.from(
      new Set([
        ...(leaderProfile?.uplineUids ?? []),
        ...(ownMemberRecord.uplineUids ?? []),
        ...(ownMemberRecord.leaderUid && ownMemberRecord.leaderUid !== firebaseUser.uid
          ? [ownMemberRecord.leaderUid]
          : []),
      ])
    );

    await upsertWeeklyProgress({
      leaderUid: ownMemberRecord.leaderUid,
      memberId: ownMemberRecord.id,
      weekKey: selectedWeek,
      memberUid: firebaseUser.uid,
      uplineUids: mergedOwnUplines,
      branchId: ownMemberRecord.branchId ?? leaderProfile?.branchId,
      generalPastorUid:
        ownMemberRecord.generalPastorUid ?? leaderProfile?.generalPastorUid,
      ...params,
    });
  };

  const handleSaveEvidence = async (data: {
    title: string;
    category: EvidenceCategory;
    eventDate: string;
    memberId: string;
    lineName: string;
    description: string;
    imageDataUrl: string;
  }) => {
    if (!firebaseUser || !leaderProfile) return;
    const monthKey = data.eventDate.slice(0, 7);
    const closure = closedMonthsMap.get(monthKey);
    if (closure && !isPastoralRole) {
      throw new Error(
        `El mes ${formatMonthLabel(monthKey)} ya fue cerrado por ${closure.pastorName}. Solo el Pastor General o Pastor de Filial pueden agregar evidencias tras el cierre.`
      );
    }

    const targetMember =
      data.memberId !== 'GENERAL'
        ? members.find((m) => m.id === data.memberId) ??
          (ownMemberRecord?.id === data.memberId ? ownMemberRecord : undefined)
        : undefined;

    const mergedUplines = Array.from(
      new Set([
        ...(leaderProfile.uplineUids ?? []),
        ...(ownMemberRecord?.uplineUids ?? []),
        ...(ownMemberRecord && ownMemberRecord.leaderUid !== firebaseUser.uid
          ? [ownMemberRecord.leaderUid]
          : []),
        ...(targetMember?.uplineUids ?? []),
        ...(targetMember && targetMember.leaderUid !== firebaseUser.uid
          ? [targetMember.leaderUid]
          : []),
        ...(targetMember?.linkedUid && targetMember.linkedUid !== firebaseUser.uid
          ? [targetMember.linkedUid]
          : []),
      ])
    );

    await createWorkEvidence({
      leaderUid: firebaseUser.uid,
      uplineUids: mergedUplines,
      branchId: leaderProfile.branchId,
      generalPastorUid: leaderProfile.generalPastorUid,
      ...data,
    });
  };

  const handleDeleteEvidence = async (evidenceId: string) => {
    const target = evidences.find((ev) => ev.id === evidenceId);
    if (target) {
      const monthKey = target.eventDate.slice(0, 7);
      const closure = closedMonthsMap.get(monthKey);
      if (closure && !isPastoralRole) {
        throw new Error(
          `El mes ${formatMonthLabel(monthKey)} está cerrado. Solo Pastor General o Pastor de Filial pueden modificar evidencias.`
        );
      }
    }
    await deleteWorkEvidence(evidenceId);
  };

  const handleGenerateWorkReport = async (
    monthKey: string,
    monthClosedOverride?: boolean,
    appliedOverrides?: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ): Promise<WorkReportPayload | undefined> => {
    if (!leaderProfile || !isPastoralRole) return undefined;
    const overrideMap = new Map<string, LeadershipLevel>();
    if (appliedOverrides) {
      for (const item of appliedOverrides) {
        overrideMap.set(item.memberId, item.leadershipLevel);
      }
    }
    const isClosed =
      typeof monthClosedOverride === 'boolean'
        ? monthClosedOverride
        : Boolean(closedMonthsMap.get(monthKey));

    const payload = buildWorkReportPayload({
      pastor: leaderProfile,
      monthKey,
      monthClosed: isClosed,
      members,
      progressLogs,
      evidences,
      offerings,
      fundDistribution,
      levelOverrides: overrideMap.size > 0 ? overrideMap : undefined,
    });

    await saveWorkReport(payload);
    return payload;
  };

  const handleToggleMonthClosure = async (
    monthKey: string,
    closed: boolean,
    appliedOverrides?: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ) => {
    if (!leaderProfile) return;
    await setMonthClosureStatus({
      pastor: leaderProfile,
      monthKey,
      closed,
    });
    if (closed) {
      const reportPayload = await handleGenerateWorkReport(
        monthKey,
        true,
        appliedOverrides
      );
      if (reportPayload) {
        const memberById = new Map<string, NetworkMember>();
        for (const m of members) {
          memberById.set(m.id, m);
        }
        const recipients = reportPayload.memberDetails
          .map((detail) => {
            const m = memberById.get(detail.memberId);
            if (!m || !m.linkedUid) return null;
            return {
              memberId: m.id,
              recipientUid: m.linkedUid,
              memberName: m.fullName,
              lineName: m.lineName || detail.lineName,
              previousLevel: detail.previousLevel,
              achievedLevel: detail.finalLevel,
              monthlyPoints: detail.totalPoints,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        if (recipients.length > 0) {
          await sendMonthClosureNotifications({
            pastor: leaderProfile,
            monthKey,
            recipients,
          });
        }
      }
    }
  };

  const handleUpdateLeaderProfile = async (data: {
    displayName: string;
    leadershipLevel: LeadershipLevel;
    branch: string;
    ministryGoal: string;
    phone: string;
    email: string;
  }) => {
    if (!firebaseUser || !leaderProfile) return;
    await updateLeaderProfileData({
      uid: firebaseUser.uid,
      displayName: data.displayName,
      leadershipLevel: data.leadershipLevel,
      branch: data.branch,
      ministryGoal: data.ministryGoal,
      photoURL: leaderProfile.photoURL,
      email: data.email,
      phone: data.phone,
    });

    const refreshed = await fetchLeaderProfile(firebaseUser.uid);
    if (refreshed) setLeaderProfile(refreshed);
    const refreshedContact = await fetchLeaderPrivateContact(firebaseUser.uid);
    if (refreshedContact) setPrivateContact(refreshedContact);
  };

  const handleApplyMemberLevels = async (
    updates: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ) => {
    await batchApplyMemberLevels(updates);
  };

  const handleRequestPastoralTestOverride = async (
    memberId: string,
    nextLevel: LeadershipLevel
  ) => {
    if (!isPastoralRole) return;
    const target = members.find((m) => m.id === memberId);
    if (!target) return;
    setTestOverrideDraft({ member: target, initialLevel: nextLevel });
  };

  const handleConfirmPastoralTestOverride = async (data: {
    member: NetworkMember;
    nextLevel: LeadershipLevel;
    durationMinutes: PastoralTestOverrideDuration;
  }) => {
    await startPastoralTestLevelOverride({
      memberId: data.member.id,
      nextLevel: data.nextLevel,
      durationMinutes: data.durationMinutes,
    });
    const { level: monthlyLevel } = computeMemberMonthlyQualifiedLevel({
      member: data.member,
      progressLogs,
      evidences,
      monthKey: getCurrentMonthKey(),
    });
    setAnnouncementNotice(
      `Prueba temporal aplicada: ${data.member.fullName} estará en ${formatLeadershipLevelLabel(
        data.nextLevel
      )} por ${data.durationMinutes} ${
        data.durationMinutes === 1 ? 'minuto' : 'minutos'
      }; al finalizar pasará automáticamente a ${formatLeadershipLevelLabel(monthlyLevel)}.`
    );
  };

  const handleFinishPastoralTestEarly = async (memberId: string) => {
    if (!isPastoralRole) return;
    const target = members.find((m) => m.id === memberId);
    if (!target) return;
    const { level: monthlyLevel } = computeMemberMonthlyQualifiedLevel({
      member: target,
      progressLogs,
      evidences,
      monthKey: getCurrentMonthKey(),
    });
    await resolveExpiredMemberLevelTest({
      memberId: target.id,
      nextLevel: monthlyLevel,
    });
  };

  const handleApplyLeaderLevel = async (nextLevel: LeadershipLevel) => {
    if (!firebaseUser) return;
    await applyLeaderQualifiedLevel(firebaseUser.uid, nextLevel);
    const refreshed = await fetchLeaderProfile(firebaseUser.uid);
    if (refreshed) setLeaderProfile(refreshed);
  };

  const handleSaveOffering = async (data: {
    lineName: string;
    amount: number;
    category: OfferingCategory;
    offeringDate: string;
    notes: string;
  }) => {
    if (!firebaseUser || !leaderProfile) return;
    const mergedUplines = Array.from(
      new Set([
        ...(leaderProfile.uplineUids ?? []),
        ...(ownMemberRecord?.uplineUids ?? []),
        ...(ownMemberRecord && ownMemberRecord.leaderUid !== firebaseUser.uid
          ? [ownMemberRecord.leaderUid]
          : []),
      ])
    );

    await createOfferingRecord({
      leader: leaderProfile,
      lineName: data.lineName,
      amount: data.amount,
      category: data.category,
      offeringDate: data.offeringDate,
      notes: data.notes,
      uplineUids: mergedUplines,
    });

    setOfferingNotice(
      `Ofrenda registrada para la línea "${data.lineName}" (${data.offeringDate}).`
    );
  };

  const handleDeleteOffering = async (offeringId: string) => {
    await deleteOfferingRecord(offeringId);
  };

  const handleSaveFundDistribution = async (next: FundDistributionPercentages) => {
    if (!leaderProfile) return;
    await saveFundSettings(leaderProfile, next);
  };

  const handleSendAnnouncement = async (data: {
    recipients: NetworkMember[];
    title: string;
    message: string;
  }): Promise<number> => {
    if (!leaderProfile) return 0;
    const sent = await sendLeaderAnnouncement({
      sender: leaderProfile,
      recipients: data.recipients,
      title: data.title,
      message: data.message,
      monthKey: getMonthKeyFromWeekKey(selectedWeek),
    });
    setAnnouncementNotice(
      `Aviso "${data.title}" enviado a ${sent} ${sent === 1 ? 'perfil' : 'perfiles'} de tu línea discipular.`
    );
    return sent;
  };

  const handleMarkNotificationRead = async (id: string, read: boolean = true) => {
    await markNotificationRead(id, read);
  };

  const handleMarkAllNotificationsRead = async (ids: string[]) => {
    await markAllNotificationsRead(ids);
  };

  const handleDeleteNotification = async (id: string) => {
    await deleteNotificationItem(id);
  };

  if (!authReady || profileLoading) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        authLoading={true}
        needsProfile={false}
        onProfileCreated={setLeaderProfile}
      />
    );
  }

  if (!firebaseUser || !leaderProfile) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        authLoading={false}
        needsProfile={Boolean(firebaseUser && !leaderProfile)}
        onProfileCreated={async (profile) => {
          setLeaderProfile(profile);
          if (firebaseUser) {
            const contact = await fetchLeaderPrivateContact(firebaseUser.uid);
            setPrivateContact(contact);
          }
        }}
      />
    );
  }

  return (
    <>
      <DashboardLayout
        leader={leaderProfile}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        selectedWeek={selectedWeek}
        availableWeeks={recentWeeks}
        onChangeWeek={setSelectedWeek}
        onOpenNewMember={() => handleOpenNewMember('ROOT')}
        onSignOut={() => void signOut(auth)}
      >
        {activeSection === 'overview' && (
          <ExecutiveOverview
            key={leaderProfile.uid}
            leader={leaderProfile}
            members={members}
            progressLogs={progressLogs}
            evidences={evidences}
            ownMemberRecord={ownMemberRecord}
            ownProgressLogs={ownProgressLogs}
            closedMonths={closedMonthsMap}
            offerings={isPastoralRole ? offerings : []}
            ownPayouts={ownPayouts}
            monthlyFundPools={monthlyFundPools}
            fundDistribution={fundDistribution}
            selectedWeek={selectedWeek}
            recentWeeks={recentWeeks}
            loading={dataLoading}
            onNavigate={setActiveSection}
            onOpenNewMember={() => handleOpenNewMember('ROOT')}
            onOpenNewEvidence={() => setEvidenceModalOpen(true)}
            onOpenNewOffering={() => {
              setOfferingNotice(null);
              setOfferingModalOpen(true);
            }}
            offeringNotice={offeringNotice}
            onDismissOfferingNotice={() => setOfferingNotice(null)}
            announcementNotice={announcementNotice}
            onDismissAnnouncementNotice={() => setAnnouncementNotice(null)}
            receivedNotifications={receivedNotifications}
            sentNotifications={sentNotifications}
            onOpenNewAnnouncement={() => {
              setAnnouncementNotice(null);
              setAnnouncementModalOpen(true);
            }}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onDeleteNotification={handleDeleteNotification}
            onApplyMemberLevels={handleApplyMemberLevels}
            onOverrideMemberLevel={handleRequestPastoralTestOverride}
            onFinishTestOverride={handleFinishPastoralTestEarly}
            onApplyLeaderLevel={handleApplyLeaderLevel}
            onToggleMonthClosure={handleToggleMonthClosure}
          />
        )}

        {activeSection === 'tree' && (
          <SponsorshipTreeView
            leader={leaderProfile}
            members={members}
            progressLogs={progressLogs}
            evidences={evidences}
            ownMemberRecord={ownMemberRecord}
            ownProgressLogs={ownProgressLogs}
            selectedWeek={selectedWeek}
            closedMonths={closedMonthsMap}
            onAddUnderSponsor={(sponsorId) => handleOpenNewMember(sponsorId)}
            onEditMember={handleEditMember}
            onQuickSaveProgress={handleSaveWeeklyProgress}
            onGenerateInvite={handleGenerateInvite}
            onOverrideMemberLevel={handleRequestPastoralTestOverride}
            onFinishTestOverride={handleFinishPastoralTestEarly}
          />
        )}

        {activeSection === 'education' && (
          <EducationalModelView
            currentLeaderUid={leaderProfile.uid}
            isPastoralRole={isPastoralRole}
            closedMonths={closedMonthsMap}
            members={members}
            progressLogs={progressLogs}
            ownMemberRecord={ownMemberRecord}
            ownProgressLogs={ownProgressLogs}
            selectedWeek={selectedWeek}
            availableWeeks={recentWeeks}
            onChangeWeek={setSelectedWeek}
            onSaveProgress={handleSaveWeeklyProgress}
            onSaveOwnProgress={handleSaveOwnProgress}
            onOpenNewMember={() => handleOpenNewMember('ROOT')}
          />
        )}

        {activeSection === 'members' && (
          <MembersDirectoryView
            leader={leaderProfile}
            members={members}
            progressLogs={progressLogs}
            evidences={evidences}
            selectedWeek={selectedWeek}
            onAddNewMember={(sponsorId) => handleOpenNewMember(sponsorId || 'ROOT')}
            onEditMember={handleEditMember}
            onDeleteMember={handleDeleteMember}
            onGenerateInvite={handleGenerateInvite}
            onOverrideMemberLevel={handleRequestPastoralTestOverride}
            onFinishTestOverride={handleFinishPastoralTestEarly}
          />
        )}

        {activeSection === 'evidences' && (
          <EvidenceGalleryView
            evidences={evidences}
            members={members}
            currentLeaderUid={leaderProfile.uid}
            isPastoralRole={isPastoralRole}
            closedMonths={closedMonthsMap}
            onOpenNewEvidence={() => setEvidenceModalOpen(true)}
            onDeleteEvidence={handleDeleteEvidence}
          />
        )}

        {activeSection === 'branches' && isGeneralPastor && (
          <FilialesView
            generalPastor={leaderProfile}
            filiales={filiales}
            observedData={filialObservedData}
            loading={filialesLoading}
            onCreateFilial={async (data) =>
              createFilialBranch({
                generalPastor: leaderProfile,
                ...data,
                existingPrefixes: filiales.map((f) => f.branchCodePrefix),
              })
            }
            onUpdateFilial={async (data: {
              branchId: string;
              branchName: string;
              pastorName: string;
              cityOrZone: string;
              notes: string;
              status: FilialStatus;
            }) => updateFilialBranch(data)}
            onRegenerateFilialCode={async (branch, nextPastorName) =>
              regenerateFilialInviteCode({
                generalPastor: leaderProfile,
                branch,
                nextPastorName,
              })
            }
            onDeleteFilial={async (branch) => deleteFilialBranch(branch)}
          />
        )}

        {activeSection === 'fund' && isPastoralRole && (
          <GeneralFundView
            leader={leaderProfile}
            offerings={offerings}
            distribution={fundDistribution}
            loading={fundLoading}
            onOpenNewOffering={() => {
              setOfferingNotice(null);
              setOfferingModalOpen(true);
            }}
            onDeleteOffering={handleDeleteOffering}
            onSaveDistribution={handleSaveFundDistribution}
          />
        )}

        {activeSection === 'reports' && isPastoralRole && (
          <WorkReportsView
            leader={leaderProfile}
            reports={workReports}
            closedMonths={closedMonthsMap}
            progressLogs={progressLogs}
            evidences={evidences}
            offerings={offerings}
            loading={reportsLoading || dataLoading || fundLoading}
            onGenerateReport={async (monthKey) => {
              await handleGenerateWorkReport(monthKey);
            }}
            onBackToProfile={() => setActiveSection('profile')}
          />
        )}

        {activeSection === 'profile' && (
          <LeaderProfileView
            leader={leaderProfile}
            privateContact={privateContact}
            emailFallback={firebaseUser.email || ''}
            onUpdateProfile={handleUpdateLeaderProfile}
            onOpenWorkReports={
              isPastoralRole ? () => setActiveSection('reports') : undefined
            }
            onSignOut={() => void signOut(auth)}
          />
        )}
      </DashboardLayout>

      <MemberModal
        isOpen={memberModalOpen}
        editingMember={editingMember}
        defaultSponsorId={defaultSponsorId}
        allMembers={members}
        currentLeaderUid={leaderProfile.uid}
        leaderDisplayName={leaderProfile.displayName}
        isPastoralRole={isPastoralRole}
        memberInvitePrefix={getExpectedMemberInvitePrefix(leaderProfile)}
        onClose={() => setMemberModalOpen(false)}
        onSave={handleSaveMember}
        onGenerateInvite={handleGenerateInvite}
      />

      <EvidenceModal
        isOpen={evidenceModalOpen}
        members={members}
        currentLeaderUid={leaderProfile.uid}
        isPastoralRole={isPastoralRole}
        closedMonths={closedMonthsMap}
        ownMemberRecord={ownMemberRecord}
        onClose={() => setEvidenceModalOpen(false)}
        onSave={handleSaveEvidence}
      />

      <OfferingModal
        isOpen={offeringModalOpen}
        members={members}
        ownMemberRecord={ownMemberRecord}
        leaderBranch={leaderProfile.branch}
        onClose={() => setOfferingModalOpen(false)}
        onSave={handleSaveOffering}
      />

      <AnnouncementModal
        isOpen={announcementModalOpen}
        members={members}
        onClose={() => setAnnouncementModalOpen(false)}
        onSend={handleSendAnnouncement}
      />

      {(() => {
        const draftMonthly = testOverrideDraft
          ? computeMemberMonthlyQualifiedLevel({
              member: testOverrideDraft.member,
              progressLogs,
              evidences,
              monthKey: getCurrentMonthKey(),
            })
          : { level: 'Oyente' as LeadershipLevel, totalPoints: 0 };
        return (
          <PastoralTestLevelModal
            isOpen={Boolean(testOverrideDraft)}
            member={testOverrideDraft?.member ?? null}
            initialLevel={testOverrideDraft?.initialLevel ?? 'Oyente'}
            monthlyQualifiedLevel={draftMonthly.level}
            monthlyPoints={draftMonthly.totalPoints}
            onClose={() => setTestOverrideDraft(null)}
            onConfirm={handleConfirmPastoralTestOverride}
          />
        );
      })()}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
