/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AuthGate } from './components/AuthGate';
import { DashboardLayout } from './components/DashboardLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AccessibilityProvider } from './context/AccessibilityContext';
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
import { TeachingsView } from './components/views/TeachingsView';
import { VirtualDevotionalView } from './components/views/VirtualDevotionalView';
import { WorkReportsView } from './components/views/WorkReportsView';
import { auth } from './firebase/config';
import {
  applyLeaderQualifiedLevel,
  batchApplyMemberLevels,
  computeMemberAncestorUplines,
  createFilialBranch,
  createNetworkMember,
  createOfferingRecord,
  createWorkEvidence,
  deleteFilialBranch,
  deleteMonthlyEvidences,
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
  subscribeToPastoralLeaders,
  subscribeToSponsoredProgressFallback,
  subscribeToVisibleDevotionals,
  subscribeToVisibleTeachings,
  subscribeToWeeklyProgress,
  subscribeToWorkReports,
  syncDocumentUplineUids,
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
  getAvailableWeekKeys,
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
  resolveVirtualDevotionalHostQualification,
  TeachingSession,
  VirtualDevotional,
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
  const [baseProgressLogs, setBaseProgressLogs] = useState<WeeklyProgress[]>([]);
  const [sponsoredFallbackLogs, setSponsoredFallbackLogs] = useState<WeeklyProgress[]>([]);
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
  const backfilledUplineSigsRef = useRef<Set<string>>(new Set());

  const [activeSection, setActiveSection] = useState<AppSection>('overview');
  const recentWeeks = useMemo(() => getRecentWeekKeys(6), []);
  const availableWeeks = useMemo(() => getAvailableWeekKeys(), []);
  const [selectedWeek, setSelectedWeek] = useState<string>(() => getIsoWeekKey());
  const watchedProgressWeeks = useMemo(
    () => Array.from(new Set([...recentWeeks, selectedWeek])),
    [recentWeeks, selectedWeek]
  );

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
  const [visibleTeachings, setVisibleTeachings] = useState<TeachingSession[]>([]);
  const [selectedTeachingId, setSelectedTeachingId] = useState<string | null>(null);
  const [visibleDevotionals, setVisibleDevotionals] = useState<VirtualDevotional[]>([]);
  const [selectedDevotionalId, setSelectedDevotionalId] = useState<string | null>(null);
  const [pastoralLeaders, setPastoralLeaders] = useState<LeaderProfile[]>([]);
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
        setBaseProgressLogs([]);
        setSponsoredFallbackLogs([]);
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
        setVisibleTeachings([]);
        setSelectedTeachingId(null);
        setVisibleDevotionals([]);
        setSelectedDevotionalId(null);
        setPastoralLeaders([]);
        setFundDistribution({ ...DEFAULT_FUND_DISTRIBUTION });
        lastPayoutFingerprintRef.current = '';
        lastPoolFingerprintRef.current = '';
        backfilledUplineSigsRef.current.clear();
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
        setBaseProgressLogs(items);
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

    return () => {
      unsubMembers();
      unsubProgress();
      unsubEvidences();
    };
  }, [authReady, firebaseUser, leaderProfile]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || !leaderProfile.linkedMemberId) {
      setOwnMemberRecord(null);
      setOwnProgressLogs([]);
      return;
    }

    const unsubOwnRecord = subscribeToOwnLinkedRecord(
      firebaseUser.uid,
      leaderProfile.linkedMemberId,
      watchedProgressWeeks,
      setOwnMemberRecord,
      setOwnProgressLogs,
      (err) => setAsyncError(err)
    );

    return () => {
      unsubOwnRecord();
    };
  }, [authReady, firebaseUser, leaderProfile, watchedProgressWeeks]);

  const directSponsoredFallbackIdsKey = useMemo(() => {
    if (!firebaseUser || !leaderProfile?.linkedMemberId) return '';
    return members
      .filter(
        (m) =>
          m.sponsorMemberId === leaderProfile.linkedMemberId &&
          m.leaderUid !== firebaseUser.uid &&
          !(m.uplineUids ?? []).includes(firebaseUser.uid)
      )
      .map((m) => m.id)
      .sort()
      .join('|');
  }, [members, firebaseUser, leaderProfile]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || !directSponsoredFallbackIdsKey) {
      setSponsoredFallbackLogs([]);
      return;
    }
    const ids = directSponsoredFallbackIdsKey.split('|').filter(Boolean);
    const unsub = subscribeToSponsoredProgressFallback(
      ids,
      watchedProgressWeeks,
      setSponsoredFallbackLogs
    );
    return () => unsub();
  }, [authReady, firebaseUser, leaderProfile, directSponsoredFallbackIdsKey, watchedProgressWeeks]);

  const progressLogs = useMemo(() => {
    if (sponsoredFallbackLogs.length === 0) return baseProgressLogs;
    const merged = new Map<string, WeeklyProgress>();
    for (const l of sponsoredFallbackLogs) merged.set(l.id, l);
    for (const l of baseProgressLogs) merged.set(l.id, l);
    return Array.from(merged.values());
  }, [baseProgressLogs, sponsoredFallbackLogs]);

  // Automatic idempotent backfill of missing sponsor-chain uplineUids on members, progressLogs, and evidences
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || dataLoading) {
      return;
    }

    const membersById = new Map<string, NetworkMember>();
    for (const m of members) membersById.set(m.id, m);
    if (ownMemberRecord) membersById.set(ownMemberRecord.id, ownMemberRecord);

    const memberUpdates: { memberId: string; uplineUids: string[] }[] = [];
    const progressUpdates: { progressId: string; uplineUids: string[] }[] = [];
    const evidenceUpdates: { evidenceId: string; uplineUids: string[] }[] = [];
    const attemptedSigs: string[] = [];

    for (const m of members) {
      const canSync =
        m.leaderUid === firebaseUser.uid ||
        (isPastoralRole && (m.uplineUids ?? []).includes(firebaseUser.uid));
      if (!canSync) continue;

      const current = m.uplineUids ?? [];
      if (current.length >= 15) continue;

      const expected = computeMemberAncestorUplines({
        sponsorMemberId: m.sponsorMemberId,
        members,
        leader: leaderProfile,
        ownMemberRecord,
        selfMemberId: m.id,
        selfLinkedUid: m.linkedUid,
        ownerLeaderUid: m.leaderUid,
      });

      const missing = expected.filter((u) => !current.includes(u));
      if (missing.length === 0) continue;

      const nextUplines = [...current, ...missing].slice(0, 15);
      const sig = `m:${m.id}:${nextUplines.join(',')}`;
      if (backfilledUplineSigsRef.current.has(sig)) continue;
      backfilledUplineSigsRef.current.add(sig);
      attemptedSigs.push(sig);
      memberUpdates.push({ memberId: m.id, uplineUids: nextUplines });
    }

    for (const log of baseProgressLogs) {
      const member = membersById.get(log.memberId);
      if (!member) continue;
      const canSync =
        log.leaderUid === firebaseUser.uid ||
        (isPastoralRole && (member.uplineUids ?? []).includes(firebaseUser.uid));
      if (!canSync) continue;

      const current = log.uplineUids ?? [];
      if (current.length >= 15) continue;

      const ancestorUplines = computeMemberAncestorUplines({
        sponsorMemberId: member.sponsorMemberId,
        members,
        leader: leaderProfile,
        ownMemberRecord,
        selfMemberId: member.id,
        selfLinkedUid: member.linkedUid,
        ownerLeaderUid: log.leaderUid,
      });
      const expected = Array.from(
        new Set([...(member.uplineUids ?? []), ...ancestorUplines])
      ).filter((u) => u && u !== log.leaderUid);

      const missing = expected.filter((u) => !current.includes(u));
      if (missing.length === 0) continue;

      const nextUplines = [...current, ...missing].slice(0, 15);
      const sig = `p:${log.id}:${nextUplines.join(',')}`;
      if (backfilledUplineSigsRef.current.has(sig)) continue;
      backfilledUplineSigsRef.current.add(sig);
      attemptedSigs.push(sig);
      progressUpdates.push({ progressId: log.id, uplineUids: nextUplines });
    }

    for (const ev of evidences) {
      if (ev.leaderUid !== firebaseUser.uid || ev.memberId === 'GENERAL') continue;
      const targetMember = membersById.get(ev.memberId);
      if (!targetMember) continue;

      const current = ev.uplineUids ?? [];
      if (current.length >= 15) continue;

      const desired = Array.from(
        new Set([
          ...(leaderProfile.uplineUids ?? []),
          ...(ownMemberRecord?.uplineUids ?? []),
          ...(ownMemberRecord && ownMemberRecord.leaderUid !== firebaseUser.uid
            ? [ownMemberRecord.leaderUid]
            : []),
          ...(targetMember.uplineUids ?? []),
          ...(targetMember.leaderUid !== firebaseUser.uid ? [targetMember.leaderUid] : []),
          ...(targetMember.linkedUid && targetMember.linkedUid !== firebaseUser.uid
            ? [targetMember.linkedUid]
            : []),
        ])
      ).filter((u) => u && u !== ev.leaderUid);

      const missing = desired.filter((u) => !current.includes(u));
      if (missing.length === 0) continue;

      const nextUplines = [...current, ...missing].slice(0, 15);
      const sig = `e:${ev.id}:${nextUplines.join(',')}`;
      if (backfilledUplineSigsRef.current.has(sig)) continue;
      backfilledUplineSigsRef.current.add(sig);
      attemptedSigs.push(sig);
      evidenceUpdates.push({ evidenceId: ev.id, uplineUids: nextUplines });
    }

    if (
      memberUpdates.length > 0 ||
      progressUpdates.length > 0 ||
      evidenceUpdates.length > 0
    ) {
      void syncDocumentUplineUids({
        memberUpdates,
        progressUpdates,
        evidenceUpdates,
      }).catch(() => {
        for (const sig of attemptedSigs) {
          backfilledUplineSigsRef.current.delete(sig);
        }
      });
    }
  }, [
    authReady,
    firebaseUser,
    leaderProfile,
    isPastoralRole,
    dataLoading,
    members,
    baseProgressLogs,
    evidences,
    ownMemberRecord,
  ]);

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

  const invitedTeachingIdsKey = useMemo(() => {
    const ids = Array.from(
      new Set(
        receivedNotifications
          .filter((n) => n.type === 'teaching_invite' && Boolean(n.teachingId))
          .map((n) => n.teachingId!)
      )
    );
    return ids.join('|');
  }, [receivedNotifications]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      setVisibleTeachings([]);
      return;
    }
    const invitedIds = invitedTeachingIdsKey.split('|').filter(Boolean);
    const unsub = subscribeToVisibleTeachings({
      uid: firebaseUser.uid,
      authorityUids: authorityPoolUids,
      invitedTeachingIds: invitedIds,
      onData: setVisibleTeachings,
      onError: (err) => setAsyncError(err),
    });
    return () => unsub();
  }, [authReady, firebaseUser, leaderProfile, authorityPoolUids, invitedTeachingIdsKey]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      setVisibleDevotionals([]);
      return;
    }
    const unsub = subscribeToVisibleDevotionals({
      uid: firebaseUser.uid,
      onData: setVisibleDevotionals,
      onError: (err) => setAsyncError(err),
    });
    return () => unsub();
  }, [authReady, firebaseUser, leaderProfile]);

  const devotionalHostQualification = useMemo(() => {
    if (!leaderProfile) return undefined;
    return resolveVirtualDevotionalHostQualification({
      leader: leaderProfile,
      ownMemberRecord,
      ownProgressLogs,
      progressLogs,
      evidences,
      receivedNotifications,
      ownPayouts,
    });
  }, [
    leaderProfile,
    ownMemberRecord,
    ownProgressLogs,
    progressLogs,
    evidences,
    receivedNotifications,
    ownPayouts,
  ]);

  const hasLiveDevotional = useMemo(
    () => visibleDevotionals.some((d) => d.status === 'En Vivo'),
    [visibleDevotionals]
  );

  const isDevotionalHostEligible = Boolean(devotionalHostQualification?.eligible);

  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile || !isDevotionalHostEligible) {
      setPastoralLeaders([]);
      return;
    }
    const unsub = subscribeToPastoralLeaders(
      (items) => setPastoralLeaders(items),
      () => {
        // Keep devotional view usable with downline members even if pastoral query fails temporarily
      }
    );
    return () => unsub();
  }, [authReady, firebaseUser, leaderProfile, isDevotionalHostEligible]);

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
      fundLoading ||
      reportsLoading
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
      const hasLiveEvidencesForMonth = evidences.some(
        (ev) => ev.eventDate.slice(0, 7) === monthKey
      );
      const savedClosedReport =
        closedMonthsMap.get(monthKey) && !hasLiveEvidencesForMonth
          ? workReports.find((r) => r.monthKey === monthKey)
          : undefined;
      const archivedEvidenceByMemberId = new Map<string, number>();
      if (savedClosedReport) {
        for (const md of savedClosedReport.memberDetails) {
          archivedEvidenceByMemberId.set(md.memberId, md.evidencias);
        }
      }

      const resolvedLevelByMemberId = new Map<string, LeadershipLevel>();
      const countsByLevel = new Map<LeadershipLevel, number>();
      for (const m of activeMembers) {
        const { level } = resolveMemberEffectiveLevelForMonth({
          member: m,
          progressLogs,
          evidences,
          monthKey,
          archivedEvidenceCount: archivedEvidenceByMemberId.get(m.id),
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
    reportsLoading,
    members,
    progressLogs,
    evidences,
    offerings,
    fundDistribution,
    closedMonthsMap,
    workReports,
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
      const nextUplines = computeMemberAncestorUplines({
        sponsorMemberId: data.sponsorMemberId,
        members,
        leader: leaderProfile,
        ownMemberRecord,
        selfMemberId: editingMember.id,
        selfLinkedUid: editingMember.linkedUid,
        ownerLeaderUid: editingMember.leaderUid,
      });

      await updateNetworkMember(editingMember.id, {
        fullName: data.fullName,
        leadershipLevel: data.leadershipLevel,
        sponsorMemberId: data.sponsorMemberId,
        lineName: data.lineName,
        status: data.status,
        phone: data.phone,
        notes: data.notes,
        joinedDate: data.joinedDate,
        uplineUids: nextUplines,
      });

      if (data.sponsorMemberId !== editingMember.sponsorMemberId) {
        const updatedSelf: NetworkMember = {
          ...editingMember,
          sponsorMemberId: data.sponsorMemberId,
          uplineUids: nextUplines,
        };
        const projectedMembers = members.map((m) =>
          m.id === editingMember.id ? updatedSelf : m
        );
        const subtreeIds = new Set<string>([editingMember.id]);
        let added = true;
        while (added) {
          added = false;
          for (const m of projectedMembers) {
            if (subtreeIds.has(m.sponsorMemberId) && !subtreeIds.has(m.id)) {
              subtreeIds.add(m.id);
              added = true;
            }
          }
        }
        subtreeIds.delete(editingMember.id);

        const descendantUpdates: { memberId: string; uplineUids: string[] }[] = [];
        const descendantUplineMap = new Map<string, string[]>();
        descendantUplineMap.set(editingMember.id, nextUplines);

        for (const m of projectedMembers) {
          if (!subtreeIds.has(m.id) || m.leaderUid !== firebaseUser.uid) continue;
          const recomputed = computeMemberAncestorUplines({
            sponsorMemberId: m.sponsorMemberId,
            members: projectedMembers,
            leader: leaderProfile,
            ownMemberRecord,
            selfMemberId: m.id,
            selfLinkedUid: m.linkedUid,
            ownerLeaderUid: m.leaderUid,
          });
          descendantUpdates.push({ memberId: m.id, uplineUids: recomputed });
          descendantUplineMap.set(m.id, recomputed);
        }

        const progressUpdates = baseProgressLogs
          .filter(
            (l) =>
              l.leaderUid === firebaseUser.uid &&
              (l.memberId === editingMember.id || subtreeIds.has(l.memberId))
          )
          .map((l) => ({
            progressId: l.id,
            uplineUids: descendantUplineMap.get(l.memberId) ?? nextUplines,
          }));

        if (descendantUpdates.length > 0 || progressUpdates.length > 0) {
          await syncDocumentUplineUids({
            memberUpdates: descendantUpdates,
            progressUpdates,
            evidenceUpdates: [],
          });
        }
      }
    } else {
      const resolvedUplines = computeMemberAncestorUplines({
        sponsorMemberId: data.sponsorMemberId,
        members,
        leader: leaderProfile,
        ownMemberRecord,
        ownerLeaderUid: firebaseUser.uid,
      });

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
        uplineUids: resolvedUplines,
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
            uplineUids: resolvedUplines,
            branchId: leaderProfile.branchId,
            generalPastorUid: leaderProfile.generalPastorUid,
            createdAt: nowPlaceholder,
            updatedAt: nowPlaceholder,
          },
          members,
          ownMemberRecord,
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
    return generateMemberInvitationCode({
      leader: leaderProfile,
      member,
      members,
      ownMemberRecord,
    });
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
    const resolvedUplines = targetMember
      ? Array.from(
          new Set([
            ...(targetMember.uplineUids ?? []),
            ...computeMemberAncestorUplines({
              sponsorMemberId: targetMember.sponsorMemberId,
              members,
              leader: leaderProfile,
              ownMemberRecord,
              selfMemberId: targetMember.id,
              selfLinkedUid: targetMember.linkedUid,
              ownerLeaderUid: targetMember.leaderUid,
            }),
          ])
        )
      : leaderProfile.uplineUids ?? [];

    await upsertWeeklyProgress({
      leaderUid: targetMember?.leaderUid || firebaseUser.uid,
      weekKey: selectedWeek,
      memberUid: targetMember?.linkedUid || '',
      uplineUids: resolvedUplines,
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
      archivedReport: workReports.find((r) => r.monthKey === monthKey),
    });

    await saveWorkReport(payload);
    return payload;
  };

  const handleToggleMonthClosure = async (
    monthKey: string,
    closed: boolean,
    appliedOverrides?: { memberId: string; leadershipLevel: LeadershipLevel }[]
  ): Promise<{ deletedPhotosCount: number }> => {
    if (!leaderProfile) return { deletedPhotosCount: 0 };
    await setMonthClosureStatus({
      pastor: leaderProfile,
      monthKey,
      closed,
    });
    if (closed) {
      // 1. Snapshot evidences, scores, levels, and offerings into WorkReport BEFORE deleting photos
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

      // 2. Delete all evidence photographs of the closed month
      const monthEvidenceIds = evidences
        .filter((ev) => ev.eventDate.slice(0, 7) === monthKey)
        .map((ev) => ev.id);
      const deletedPhotosCount =
        monthEvidenceIds.length > 0 ? await deleteMonthlyEvidences(monthEvidenceIds) : 0;
      return { deletedPhotosCount };
    }
    return { deletedPhotosCount: 0 };
  };

  const handlePurgeClosedMonthEvidences = async (monthKey: string): Promise<number> => {
    if (!leaderProfile || !isPastoralRole) return 0;
    if (!closedMonthsMap.get(monthKey)) {
      throw new Error('Solo se pueden eliminar fotografías de un mes que ya esté cerrado.');
    }
    const monthEvidenceIds = evidences
      .filter((ev) => ev.eventDate.slice(0, 7) === monthKey)
      .map((ev) => ev.id);
    if (monthEvidenceIds.length === 0) return 0;

    await handleGenerateWorkReport(monthKey, true);
    return deleteMonthlyEvidences(monthEvidenceIds);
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
        availableWeeks={availableWeeks}
        onChangeWeek={setSelectedWeek}
        onOpenNewMember={() => handleOpenNewMember('ROOT')}
        onSignOut={() => void signOut(auth)}
        hasLiveTeaching={visibleTeachings.some(
          (t) => t.hostUid !== leaderProfile.uid && t.status === 'En Vivo'
        )}
        hasLiveDevotional={hasLiveDevotional}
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
            workReports={isPastoralRole ? workReports : []}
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
            onJoinTeaching={(teachingId) => {
              setSelectedTeachingId(teachingId);
              setActiveSection('teachings');
            }}
            devotionalHostQualification={devotionalHostQualification}
            hasLiveDevotional={hasLiveDevotional}
            onJoinDevotional={(devotionalId) => {
              setSelectedDevotionalId(devotionalId);
              setActiveSection('devotional');
            }}
            onApplyMemberLevels={handleApplyMemberLevels}
            onOverrideMemberLevel={handleRequestPastoralTestOverride}
            onFinishTestOverride={handleFinishPastoralTestEarly}
            onApplyLeaderLevel={handleApplyLeaderLevel}
            onToggleMonthClosure={handleToggleMonthClosure}
            onPurgeClosedMonthEvidences={
              isPastoralRole ? handlePurgeClosedMonthEvidences : undefined
            }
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
            availableWeeks={availableWeeks}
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
            workReports={isPastoralRole ? workReports : []}
            onOpenNewEvidence={() => setEvidenceModalOpen(true)}
            onDeleteEvidence={handleDeleteEvidence}
            onPurgeClosedMonthEvidences={
              isPastoralRole ? handlePurgeClosedMonthEvidences : undefined
            }
          />
        )}

        {activeSection === 'teachings' && (
          <TeachingsView
            leader={leaderProfile}
            members={members}
            selectedWeek={selectedWeek}
            visibleTeachings={visibleTeachings}
            selectedTeachingId={selectedTeachingId}
            onSelectTeachingId={setSelectedTeachingId}
          />
        )}

        {activeSection === 'devotional' && devotionalHostQualification && (
          <VirtualDevotionalView
            leader={leaderProfile}
            members={members}
            filiales={filiales}
            pastoralLeaders={pastoralLeaders}
            selectedWeek={selectedWeek}
            hostQualification={devotionalHostQualification}
            visibleDevotionals={visibleDevotionals}
            selectedDevotionalId={selectedDevotionalId}
            onSelectDevotionalId={setSelectedDevotionalId}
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
      <AccessibilityProvider>
        <AppShell />
      </AccessibilityProvider>
    </ErrorBoundary>
  );
}
