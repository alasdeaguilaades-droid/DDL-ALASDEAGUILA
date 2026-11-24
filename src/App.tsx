/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AuthGate } from './components/AuthGate';
import { DashboardLayout } from './components/DashboardLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EvidenceModal } from './components/modals/EvidenceModal';
import { MemberModal } from './components/modals/MemberModal';
import { OfferingModal } from './components/modals/OfferingModal';
import { EducationalModelView } from './components/views/EducationalModelView';
import { EvidenceGalleryView } from './components/views/EvidenceGalleryView';
import { ExecutiveOverview } from './components/views/ExecutiveOverview';
import { GeneralFundView } from './components/views/GeneralFundView';
import { LeaderProfileView } from './components/views/LeaderProfileView';
import { MembersDirectoryView } from './components/views/MembersDirectoryView';
import { SponsorshipTreeView } from './components/views/SponsorshipTreeView';
import { WorkReportsView } from './components/views/WorkReportsView';
import { auth } from './firebase/config';
import {
  applyLeaderQualifiedLevel,
  batchApplyMemberLevels,
  createNetworkMember,
  createOfferingRecord,
  createWorkEvidence,
  deleteNetworkMember,
  deleteOfferingRecord,
  deleteWorkEvidence,
  fetchLeaderPrivateContact,
  fetchLeaderProfile,
  generateMemberInvitationCode,
  saveFundSettings,
  saveWorkReport,
  setMonthClosureStatus,
  subscribeToEvidences,
  subscribeToFundSettings,
  subscribeToMembers,
  subscribeToMonthClosures,
  subscribeToOfferings,
  subscribeToOwnLeaderPayouts,
  subscribeToOwnLinkedRecord,
  subscribeToWeeklyProgress,
  subscribeToWorkReports,
  syncLeaderMonthlyPayouts,
  updateLeaderProfileData,
  updateNetworkMember,
  upsertWeeklyProgress,
} from './firebase/ddlService';
import {
  AppSection,
  calculateLevelOfferingAllocation,
  DEFAULT_FUND_DISTRIBUTION,
  EvidenceCategory,
  formatMonthLabel,
  FundDistributionPercentages,
  getCurrentMonthKey,
  getIsoWeekKey,
  getLeaderOfferingPercentage,
  getLeadersSharingLevelCount,
  getMonthKeyFromWeekKey,
  getRecentMonthKeys,
  getRecentWeekKeys,
  isExemptLeadershipLevel,
  LeaderMonthlyPayout,
  LeaderPrivateContact,
  LeaderProfile,
  LeadershipLevel,
  MemberStatus,
  MonthClosure,
  NetworkMember,
  OfferingCategory,
  OfferingRecord,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
} from './types/ddl';
import { buildWorkReportPayload } from './utils/workReportBuilder';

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
  const [workReports, setWorkReports] = useState<WorkReport[]>([]);
  const [fundDistribution, setFundDistribution] = useState<FundDistributionPercentages>(
    () => ({ ...DEFAULT_FUND_DISTRIBUTION })
  );
  const [dataLoading, setDataLoading] = useState(true);
  const [fundLoading, setFundLoading] = useState(false);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [asyncError, setAsyncError] = useState<Error | null>(null);
  const lastPayoutFingerprintRef = useRef<string>('');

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

  const isPastoralRole = leaderProfile
    ? isExemptLeadershipLevel(leaderProfile.leadershipLevel)
    : false;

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
        setWorkReports([]);
        setFundDistribution({ ...DEFAULT_FUND_DISTRIBUTION });
        lastPayoutFingerprintRef.current = '';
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

  useEffect(() => {
    if (
      leaderProfile &&
      !isPastoralRole &&
      (activeSection === 'fund' || activeSection === 'reports')
    ) {
      setActiveSection('overview');
    }
  }, [leaderProfile, isPastoralRole, activeSection]);

  // Offerings, Payouts & Fund Settings listeners
  useEffect(() => {
    if (!authReady || !firebaseUser || !leaderProfile) {
      setOfferings([]);
      setOwnPayouts([]);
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
      return () => unsubOwnPayouts();
    }

    setOwnPayouts([]);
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
  }, [authReady, firebaseUser, leaderProfile, isPastoralRole]);

  // Pastoral Auto-Sync: compute per-leader divided payouts for each active month without exposing global totals
  useEffect(() => {
    if (
      !authReady ||
      !firebaseUser ||
      !leaderProfile ||
      !isPastoralRole ||
      dataLoading ||
      fundLoading ||
      members.length === 0
    ) {
      return;
    }

    const activeMembers = members.filter((m) => m.status !== 'Inactivo');
    if (activeMembers.length === 0) return;

    const countsByLevel = new Map<LeadershipLevel, number>();
    for (const m of activeMembers) {
      countsByLevel.set(m.leadershipLevel, (countsByLevel.get(m.leadershipLevel) || 0) + 1);
    }
    countsByLevel.set(
      leaderProfile.leadershipLevel,
      (countsByLevel.get(leaderProfile.leadershipLevel) || 0) + 1
    );

    const monthTotals = new Map<string, number>();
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

    monthTotals.forEach((totalGeneral, monthKey) => {
      for (const m of activeMembers) {
        const levelPct = getLeaderOfferingPercentage(m.leadershipLevel, fundDistribution);
        const count = getLeadersSharingLevelCount(m.leadershipLevel, countsByLevel) || 1;
        const alloc = calculateLevelOfferingAllocation({
          totalGeneral,
          levelPct,
          leadersInLevelCount: count,
        });
        payoutsToSync.push({
          memberId: m.id,
          memberUid: m.linkedUid || '',
          monthKey,
          leadershipLevel: m.leadershipLevel,
          levelPct,
          shareOfLevelPct: alloc.shareOfLevelPct,
          effectiveFundPct: alloc.effectiveFundPct,
          amount: alloc.perLeaderAmount,
          leadersInLevelCount: count,
        });
      }
    });

    const fingerprint = JSON.stringify(payoutsToSync);
    if (fingerprint === lastPayoutFingerprintRef.current) return;
    lastPayoutFingerprintRef.current = fingerprint;

    void syncLeaderMonthlyPayouts({
      pastor: leaderProfile,
      payouts: payoutsToSync,
    }).catch(() => {
      lastPayoutFingerprintRef.current = '';
    });
  }, [
    authReady,
    firebaseUser,
    leaderProfile,
    isPastoralRole,
    dataLoading,
    fundLoading,
    members,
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
      ...params,
    });
  };

  const handleSaveOwnProgress = async (params: {
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
  }) => {
    if (!firebaseUser || !ownMemberRecord) return;
    const monthKey = getMonthKeyFromWeekKey(selectedWeek);
    const closure = closedMonthsMap.get(monthKey);
    if (closure && !isPastoralRole) {
      throw new Error(
        `El mes ${formatMonthLabel(monthKey)} ya fue cerrado por ${closure.pastorName}. Solo el Pastor General o Pastor de Filial pueden modificar avances después del cierre.`
      );
    }

    await upsertWeeklyProgress({
      leaderUid: ownMemberRecord.leaderUid,
      memberId: ownMemberRecord.id,
      weekKey: selectedWeek,
      memberUid: firebaseUser.uid,
      uplineUids: ownMemberRecord.uplineUids ?? [],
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
  ) => {
    if (!leaderProfile || !isPastoralRole) return;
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
      await handleGenerateWorkReport(monthKey, true, appliedOverrides);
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

  const handleOverrideMemberLevel = async (
    memberId: string,
    nextLevel: LeadershipLevel
  ) => {
    await batchApplyMemberLevels([{ memberId, leadershipLevel: nextLevel }]);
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
            leader={leaderProfile}
            members={members}
            progressLogs={progressLogs}
            evidences={evidences}
            ownMemberRecord={ownMemberRecord}
            ownProgressLogs={ownProgressLogs}
            closedMonths={closedMonthsMap}
            offerings={isPastoralRole ? offerings : []}
            ownPayouts={ownPayouts}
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
            onApplyMemberLevels={handleApplyMemberLevels}
            onApplyLeaderLevel={handleApplyLeaderLevel}
            onToggleMonthClosure={handleToggleMonthClosure}
          />
        )}

        {activeSection === 'tree' && (
          <SponsorshipTreeView
            leader={leaderProfile}
            members={members}
            progressLogs={progressLogs}
            selectedWeek={selectedWeek}
            closedMonths={closedMonthsMap}
            onAddUnderSponsor={(sponsorId) => handleOpenNewMember(sponsorId)}
            onEditMember={handleEditMember}
            onQuickSaveProgress={handleSaveWeeklyProgress}
            onGenerateInvite={handleGenerateInvite}
            onOverrideMemberLevel={handleOverrideMemberLevel}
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
            selectedWeek={selectedWeek}
            onAddNewMember={(sponsorId) => handleOpenNewMember(sponsorId || 'ROOT')}
            onEditMember={handleEditMember}
            onDeleteMember={handleDeleteMember}
            onGenerateInvite={handleGenerateInvite}
            onOverrideMemberLevel={handleOverrideMemberLevel}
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
            onGenerateReport={(monthKey) => handleGenerateWorkReport(monthKey)}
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
