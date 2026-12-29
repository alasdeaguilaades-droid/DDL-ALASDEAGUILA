import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BranchInvitation,
  DEFAULT_FUND_DISTRIBUTION,
  DevotionalAttendance,
  DevotionalMessage,
  DevotionalPanelist,
  DevotionalPresence,
  DevotionalQualificationRefType,
  DevotionalSignal,
  DevotionalStageMode,
  EvidenceCategory,
  FilialBranch,
  FilialStatus,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  FundDistributionPercentages,
  Invitation,
  isExemptLeadershipLevel,
  LEADERSHIP_LEVELS,
  LeaderMonthlyPayout,
  LeaderPrivateContact,
  LeaderProfile,
  LeadershipLevel,
  MemberStatus,
  MonthClosure,
  MonthlyFundPool,
  NetworkMember,
  normalizeAttendeeKey,
  normalizeGoogleMeetUrl,
  NotificationItem,
  OfferingCategory,
  OfferingRecord,
  ParsedTeachingSlide,
  PastoralTestOverrideDuration,
  PersistedStrokeTool,
  RELIGIOUS_EMOJIS,
  TeachingFileType,
  TeachingParticipant,
  TeachingSession,
  TeachingSlide,
  TeachingStatus,
  TeachingStroke,
  VALIDATION_LIMITS,
  VirtualDevotional,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
} from '../types/ddl';
import { WorkReportPayload } from '../utils/workReportBuilder';
import { db, handleFirestoreError, OperationType } from './config';

function clampString(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

function sanitizeUidList(uids?: string[]): string[] {
  if (!uids || uids.length === 0) return [];
  const unique: string[] = [];
  for (const id of uids) {
    if (id && VALIDATION_LIMITS.ID_REGEX.test(id) && !unique.includes(id)) {
      unique.push(id);
    }
  }
  return unique.slice(-15);
}

export function computeMemberAncestorUplines(params: {
  sponsorMemberId: string;
  members: NetworkMember[];
  leader: LeaderProfile;
  ownMemberRecord?: NetworkMember | null;
  selfMemberId?: string;
  selfLinkedUid?: string;
  ownerLeaderUid?: string;
}): string[] {
  const {
    sponsorMemberId,
    members,
    leader,
    ownMemberRecord,
    selfMemberId,
    selfLinkedUid,
    ownerLeaderUid,
  } = params;

  const byId = new Map<string, NetworkMember>();
  const byLinkedUid = new Map<string, NetworkMember>();
  for (const m of members) {
    byId.set(m.id, m);
    if (m.linkedUid) {
      byLinkedUid.set(m.linkedUid, m);
    }
  }

  const collected = new Set<string>();
  const addUid = (uid?: string) => {
    if (!uid || !VALIDATION_LIMITS.ID_REGEX.test(uid)) return;
    if (selfLinkedUid && uid === selfLinkedUid) return;
    if (ownerLeaderUid && uid === ownerLeaderUid) return;
    collected.add(uid);
  };

  for (const u of leader.uplineUids ?? []) addUid(u);
  if (ownMemberRecord) {
    for (const u of ownMemberRecord.uplineUids ?? []) addUid(u);
    if (ownMemberRecord.leaderUid !== leader.uid) {
      addUid(ownMemberRecord.leaderUid);
    }
  }
  if (leader.sponsorLeaderUid) {
    addUid(leader.sponsorLeaderUid);
  }
  if (ownerLeaderUid && ownerLeaderUid !== leader.uid) {
    addUid(leader.uid);
  }

  const visited = new Set<string>();
  if (selfMemberId) visited.add(selfMemberId);

  let cursorId =
    sponsorMemberId && sponsorMemberId !== 'ROOT'
      ? sponsorMemberId
      : ownerLeaderUid && byLinkedUid.has(ownerLeaderUid)
        ? byLinkedUid.get(ownerLeaderUid)!.id
        : 'ROOT';

  while (cursorId && cursorId !== 'ROOT' && !visited.has(cursorId)) {
    visited.add(cursorId);
    const sponsor = byId.get(cursorId);
    if (!sponsor) {
      if (ownMemberRecord && ownMemberRecord.id === cursorId) {
        addUid(ownMemberRecord.linkedUid);
        addUid(ownMemberRecord.leaderUid);
        for (const u of ownMemberRecord.uplineUids ?? []) addUid(u);
      }
      break;
    }

    addUid(sponsor.linkedUid);
    addUid(sponsor.leaderUid);
    for (const u of sponsor.uplineUids ?? []) addUid(u);

    if (sponsor.sponsorMemberId && sponsor.sponsorMemberId !== 'ROOT') {
      cursorId = sponsor.sponsorMemberId;
    } else if (sponsor.leaderUid && byLinkedUid.has(sponsor.leaderUid)) {
      cursorId = byLinkedUid.get(sponsor.leaderUid)!.id;
    } else {
      break;
    }
  }

  return sanitizeUidList(Array.from(collected));
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function deriveFallbackBranchPrefix(branchId: string): string {
  let hash = 0;
  for (let i = 0; i < branchId.length; i++) {
    hash = (hash * 31 + branchId.charCodeAt(i)) % 360;
  }
  const digit = String(Math.floor(hash / 36) % 10);
  const alnum = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[hash % 34] || '1';
  return `F${digit}${alnum}`;
}

export function getExpectedMemberInvitePrefix(leader: LeaderProfile): string {
  if (!leader.branchId) return 'DDL';
  if (
    leader.branchCodePrefix &&
    VALIDATION_LIMITS.BRANCH_CODE_PREFIX_REGEX.test(leader.branchCodePrefix)
  ) {
    return leader.branchCodePrefix;
  }
  return deriveFallbackBranchPrefix(leader.branchId);
}

function createRandomInviteCode(prefix: string = 'DDL'): string {
  const safePrefix =
    VALIDATION_LIMITS.BRANCH_CODE_PREFIX_REGEX.test(prefix) || prefix === 'DDL'
      ? prefix
      : 'DDL';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  }
  return `${safePrefix}-${suffix}`;
}

function createFilialBranchInviteCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  }
  return `FIL-${suffix}`;
}

function pickNextBranchCodePrefix(existingPrefixes: string[]): string {
  const used = new Set(existingPrefixes.map((p) => p.trim().toUpperCase()));
  for (let i = 1; i <= 99; i++) {
    const candidate = `F${String(i).padStart(2, '0')}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  const digits = '0123456789';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    const d = digits[Math.floor(Math.random() * digits.length)];
    const c = chars[Math.floor(Math.random() * chars.length)];
    const candidate = `F${d}${c}`;
    if (!used.has(candidate) && VALIDATION_LIMITS.BRANCH_CODE_PREFIX_REGEX.test(candidate)) {
      return candidate;
    }
  }
  return 'F9Z';
}

export async function fetchLeaderProfile(uid: string): Promise<LeaderProfile | null> {
  const path = `leaders/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'leaders', uid));
    if (!snap.exists()) return null;
    return snap.data() as LeaderProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchLeaderPrivateContact(uid: string): Promise<LeaderPrivateContact | null> {
  const path = `leaders/${uid}/private/contact`;
  try {
    const snap = await getDoc(doc(db, 'leaders', uid, 'private', 'contact'));
    if (!snap.exists()) return null;
    return snap.data() as LeaderPrivateContact;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function lookupInvitationByCode(rawCode: string): Promise<Invitation | null> {
  const code = rawCode.trim().toUpperCase();
  if (!VALIDATION_LIMITS.INVITE_CODE_REGEX.test(code)) {
    return null;
  }
  const path = `invitations/${code}`;
  try {
    const snap = await getDoc(doc(db, 'invitations', code));
    if (!snap.exists()) return null;
    return snap.data() as Invitation;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function lookupBranchInvitationByCode(
  rawCode: string
): Promise<BranchInvitation | null> {
  const code = rawCode.trim().toUpperCase();
  if (!VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(code)) {
    return null;
  }
  const path = `branchInvitations/${code}`;
  try {
    const snap = await getDoc(doc(db, 'branchInvitations', code));
    if (!snap.exists()) return null;
    return snap.data() as BranchInvitation;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function generateMemberInvitationCode(params: {
  leader: LeaderProfile;
  member: NetworkMember;
  members?: NetworkMember[];
  ownMemberRecord?: NetworkMember | null;
}): Promise<string> {
  const { leader, member, members = [], ownMemberRecord } = params;
  if (member.linkedUid) {
    throw new Error('Este miembro ya tiene una cuenta vinculada en la plataforma.');
  }

  const expectedPrefix = getExpectedMemberInvitePrefix(leader);

  // Reuse existing unclaimed code only if valid and matching current church/filial exclusive prefix
  if (
    member.inviteCode &&
    VALIDATION_LIMITS.INVITE_CODE_REGEX.test(member.inviteCode) &&
    member.inviteCode.startsWith(`${expectedPrefix}-`)
  ) {
    try {
      const existingInv = await getDoc(doc(db, 'invitations', member.inviteCode));
      if (existingInv.exists() && (existingInv.data() as Invitation).claimedByUid === '') {
        return member.inviteCode;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `invitations/${member.inviteCode}`);
    }
  }

  let candidate = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = createRandomInviteCode(expectedPrefix);
    try {
      const snap = await getDoc(doc(db, 'invitations', code));
      if (!snap.exists()) {
        candidate = code;
        break;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `invitations/${code}`);
    }
  }

  if (!candidate) {
    throw new Error('No se pudo generar un código único. Intenta nuevamente.');
  }

  const resolvedUplines = sanitizeUidList([
    ...(member.uplineUids ?? []),
    ...computeMemberAncestorUplines({
      sponsorMemberId: member.sponsorMemberId,
      members,
      leader,
      ownMemberRecord,
      selfMemberId: member.id,
      selfLinkedUid: member.linkedUid,
      ownerLeaderUid: member.leaderUid,
    }),
  ]).slice(-14);

  const invPath = `invitations/${candidate}`;
  try {
    const batch = writeBatch(db);
    const invPayload: Record<string, unknown> = {
      code: candidate,
      issuerUid: leader.uid,
      issuerName: clampString(leader.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      issuerUplineUids: resolvedUplines,
      memberId: member.id,
      memberName: clampString(member.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      lineName: clampString(member.lineName, VALIDATION_LIMITS.LINE_NAME_MAX),
      leadershipLevel: member.leadershipLevel,
      branch: clampString(leader.branch, VALIDATION_LIMITS.BRANCH_MAX),
      claimedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (leader.branchId) {
      invPayload.branchId = clampString(leader.branchId, 128);
      invPayload.branchCodePrefix = expectedPrefix;
      invPayload.generalPastorUid = clampString(leader.generalPastorUid, 128);
    }

    batch.set(doc(db, 'invitations', candidate), invPayload);
    batch.update(doc(db, 'members', member.id), {
      inviteCode: candidate,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return candidate;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, invPath);
  }
}

export async function claimInvitationAndRegisterLeader(params: {
  uid: string;
  displayName: string;
  branch: string;
  ministryGoal: string;
  photoURL: string;
  email: string;
  phone: string;
  invitationCode: string;
}): Promise<{
  sponsorLeaderUid: string;
  linkedMemberId: string;
  uplineUids: string[];
  branch: string;
  branchId?: string;
  branchCodePrefix?: string;
  generalPastorUid?: string;
}> {
  const displayName = clampString(params.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const branch = clampString(params.branch, VALIDATION_LIMITS.BRANCH_MAX);
  const ministryGoal = clampString(params.ministryGoal, VALIDATION_LIMITS.MINISTRY_GOAL_MAX);
  const photoURL = clampString(params.photoURL, VALIDATION_LIMITS.PHOTO_URL_MAX);
  const email = clampString(params.email, VALIDATION_LIMITS.EMAIL_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);
  const code = params.invitationCode.trim().toUpperCase();

  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre completo debe tener al menos 2 caracteres.');
  }
  if (branch.length < VALIDATION_LIMITS.BRANCH_MIN) {
    throw new Error('La filial o iglesia debe tener al menos 2 caracteres.');
  }
  if (!VALIDATION_LIMITS.INVITE_CODE_REGEX.test(code)) {
    throw new Error(
      'El código de invitación debe tener formato DDL-XXXXXX o el prefijo exclusivo de tu filial.'
    );
  }

  const invitation = await lookupInvitationByCode(code);
  if (!invitation) {
    throw new Error('El código de invitación no existe o fue revocado.');
  }
  if (invitation.claimedByUid) {
    throw new Error('Este código de invitación ya fue utilizado por otra cuenta.');
  }
  if (invitation.issuerUid === params.uid) {
    throw new Error('No puedes vincular tu cuenta usando una invitación generada por ti mismo.');
  }

  const uplineUids = sanitizeUidList([
    ...(invitation.issuerUplineUids || []),
    invitation.issuerUid,
  ]);
  const initialLevel: LeadershipLevel = 'Oyente';
  const effectiveBranch = invitation.branchId
    ? clampString(invitation.branch || branch, VALIDATION_LIMITS.BRANCH_MAX)
    : branch;

  const leaderDocPayload: Record<string, unknown> = {
    uid: params.uid,
    displayName,
    leadershipLevel: initialLevel,
    branch: effectiveBranch,
    ministryGoal,
    photoURL,
    sponsorLeaderUid: invitation.issuerUid,
    linkedMemberId: invitation.memberId,
    uplineUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (invitation.branchId) {
    leaderDocPayload.branchId = clampString(invitation.branchId, 128);
    if (invitation.branchCodePrefix) {
      leaderDocPayload.branchCodePrefix = clampString(invitation.branchCodePrefix, 8);
    }
    if (invitation.generalPastorUid) {
      leaderDocPayload.generalPastorUid = clampString(invitation.generalPastorUid, 128);
    }
  }

  const batchPath = `invitations/${code}`;
  try {
    // Batch 1: claim invitation, link member document as Oyente, and create leader profile as Oyente atomically
    const batch = writeBatch(db);
    batch.update(doc(db, 'invitations', code), {
      claimedByUid: params.uid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'members', invitation.memberId), {
      linkedUid: params.uid,
      leadershipLevel: initialLevel,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'leaders', params.uid), leaderDocPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }

  // Separate write for private contact (rule verifies leaders/{uid} already exists)
  const privatePath = `leaders/${params.uid}/private/contact`;
  try {
    await setDoc(doc(db, 'leaders', params.uid, 'private', 'contact'), {
      uid: params.uid,
      email: email || 'sin-correo@ddl.local',
      phone,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, privatePath);
  }

  return {
    sponsorLeaderUid: invitation.issuerUid,
    linkedMemberId: invitation.memberId,
    uplineUids,
    branch: effectiveBranch,
    branchId: invitation.branchId || undefined,
    branchCodePrefix: invitation.branchCodePrefix || undefined,
    generalPastorUid: invitation.generalPastorUid || undefined,
  };
}

export async function claimBranchInvitationAndRegisterPastor(params: {
  uid: string;
  displayName: string;
  branch: string;
  ministryGoal: string;
  photoURL: string;
  email: string;
  phone: string;
  invitationCode: string;
}): Promise<{
  branch: string;
  branchId: string;
  branchCodePrefix: string;
  generalPastorUid: string;
  branchInviteCode: string;
}> {
  const displayName = clampString(params.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const ministryGoal = clampString(params.ministryGoal, VALIDATION_LIMITS.MINISTRY_GOAL_MAX);
  const photoURL = clampString(params.photoURL, VALIDATION_LIMITS.PHOTO_URL_MAX);
  const email = clampString(params.email, VALIDATION_LIMITS.EMAIL_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);
  const code = params.invitationCode.trim().toUpperCase();

  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre completo debe tener al menos 2 caracteres.');
  }
  if (!VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(code)) {
    throw new Error('El código de Pastor de Filial debe tener formato FIL-XXXXXX.');
  }

  const branchInv = await lookupBranchInvitationByCode(code);
  if (!branchInv) {
    throw new Error('El código de filial no existe o fue revocado por el Pastor General.');
  }
  if (branchInv.claimedByUid) {
    throw new Error('Este código de filial ya fue utilizado por otra cuenta.');
  }
  if (branchInv.generalPastorUid === params.uid) {
    throw new Error('El Pastor General no puede reclamar un código de Pastor de Filial en su propia cuenta.');
  }

  const effectiveBranch = clampString(
    branchInv.branchName || params.branch,
    VALIDATION_LIMITS.BRANCH_MAX
  );

  const batchPath = `branchInvitations/${code}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'branchInvitations', code), {
      claimedByUid: params.uid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'branches', branchInv.branchId), {
      filialPastorUid: params.uid,
      pastorName: displayName,
      status: 'Activa',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'leaders', params.uid), {
      uid: params.uid,
      displayName,
      leadershipLevel: 'Pastor de Filial',
      branch: effectiveBranch,
      ministryGoal,
      photoURL,
      uplineUids: [],
      branchId: branchInv.branchId,
      branchCodePrefix: branchInv.branchCodePrefix,
      generalPastorUid: branchInv.generalPastorUid,
      branchInviteCode: code,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }

  const privatePath = `leaders/${params.uid}/private/contact`;
  try {
    await setDoc(doc(db, 'leaders', params.uid, 'private', 'contact'), {
      uid: params.uid,
      email: email || 'sin-correo@ddl.local',
      phone,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, privatePath);
  }

  return {
    branch: effectiveBranch,
    branchId: branchInv.branchId,
    branchCodePrefix: branchInv.branchCodePrefix,
    generalPastorUid: branchInv.generalPastorUid,
    branchInviteCode: code,
  };
}

export async function updateLeaderProfileData(params: {
  uid: string;
  displayName: string;
  leadershipLevel: LeadershipLevel;
  branch: string;
  ministryGoal: string;
  photoURL: string;
  email: string;
  phone: string;
}): Promise<void> {
  const displayName = clampString(params.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const branch = clampString(params.branch, VALIDATION_LIMITS.BRANCH_MAX);
  const ministryGoal = clampString(params.ministryGoal, VALIDATION_LIMITS.MINISTRY_GOAL_MAX);
  const photoURL = clampString(params.photoURL, VALIDATION_LIMITS.PHOTO_URL_MAX);
  const email = clampString(params.email, VALIDATION_LIMITS.EMAIL_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);

  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre completo debe tener al menos 2 caracteres.');
  }
  if (branch.length < VALIDATION_LIMITS.BRANCH_MIN) {
    throw new Error('La filial o iglesia debe tener al menos 2 caracteres.');
  }

  const profilePath = `leaders/${params.uid}`;
  try {
    await updateDoc(doc(db, 'leaders', params.uid), {
      displayName,
      leadershipLevel: params.leadershipLevel,
      branch,
      ministryGoal,
      photoURL,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }

  const privatePath = `leaders/${params.uid}/private/contact`;
  try {
    const existingPrivate = await getDoc(doc(db, 'leaders', params.uid, 'private', 'contact'));
    if (existingPrivate.exists()) {
      await updateDoc(doc(db, 'leaders', params.uid, 'private', 'contact'), {
        email: email || 'sin-correo@ddl.local',
        phone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'leaders', params.uid, 'private', 'contact'), {
        uid: params.uid,
        email: email || 'sin-correo@ddl.local',
        phone,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, privatePath);
  }
}

export function subscribeToMembers(
  leaderUid: string,
  onData: (members: NetworkMember[]) => void,
  onError: (err: Error) => void,
  excludeMemberId?: string
): () => void {
  const path = 'members';
  const directMap = new Map<string, NetworkMember>();
  const downlineMap = new Map<string, NetworkMember>();
  const sponsoredMap = new Map<string, NetworkMember>();
  const validLinkedMemberId =
    excludeMemberId && VALIDATION_LIMITS.ID_REGEX.test(excludeMemberId)
      ? excludeMemberId
      : '';
  let directReady = false;
  let downlineReady = false;
  let sponsoredReady = !validLinkedMemberId;

  const emitMerged = () => {
    if (!directReady || !downlineReady || !sponsoredReady) return;
    const merged = new Map<string, NetworkMember>();
    sponsoredMap.forEach((v, k) => merged.set(k, v));
    downlineMap.forEach((v, k) => merged.set(k, v));
    directMap.forEach((v, k) => merged.set(k, v));
    if (excludeMemberId) merged.delete(excludeMemberId);
    const list = Array.from(merged.values());
    list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
    onData(list);
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubDirect = onSnapshot(
    query(collection(db, path), where('leaderUid', '==', leaderUid)),
    (snapshot) => {
      directMap.clear();
      for (const d of snapshot.docs) {
        directMap.set(d.id, { id: d.id, ...(d.data() as Omit<NetworkMember, 'id'>) });
      }
      directReady = true;
      emitMerged();
    },
    handleErr
  );

  const unsubDownline = onSnapshot(
    query(collection(db, path), where('uplineUids', 'array-contains', leaderUid)),
    (snapshot) => {
      downlineMap.clear();
      for (const d of snapshot.docs) {
        downlineMap.set(d.id, { id: d.id, ...(d.data() as Omit<NetworkMember, 'id'>) });
      }
      downlineReady = true;
      emitMerged();
    },
    handleErr
  );

  const unsubSponsored = validLinkedMemberId
    ? onSnapshot(
        query(collection(db, path), where('sponsorMemberId', '==', validLinkedMemberId)),
        (snapshot) => {
          sponsoredMap.clear();
          for (const d of snapshot.docs) {
            sponsoredMap.set(d.id, { id: d.id, ...(d.data() as Omit<NetworkMember, 'id'>) });
          }
          sponsoredReady = true;
          emitMerged();
        },
        handleErr
      )
    : null;

  return () => {
    unsubDirect();
    unsubDownline();
    if (unsubSponsored) unsubSponsored();
  };
}

export function subscribeToWeeklyProgress(
  leaderUid: string,
  onData: (logs: WeeklyProgress[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'weeklyProgress';
  const directMap = new Map<string, WeeklyProgress>();
  const downlineMap = new Map<string, WeeklyProgress>();
  let directReady = false;
  let downlineReady = false;

  const emitMerged = () => {
    if (!directReady || !downlineReady) return;
    const merged = new Map<string, WeeklyProgress>();
    downlineMap.forEach((v, k) => merged.set(k, v));
    directMap.forEach((v, k) => merged.set(k, v));
    onData(Array.from(merged.values()));
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubDirect = onSnapshot(
    query(collection(db, path), where('leaderUid', '==', leaderUid)),
    (snapshot) => {
      directMap.clear();
      for (const d of snapshot.docs) {
        directMap.set(d.id, { id: d.id, ...(d.data() as Omit<WeeklyProgress, 'id'>) });
      }
      directReady = true;
      emitMerged();
    },
    handleErr
  );

  const unsubDownline = onSnapshot(
    query(collection(db, path), where('uplineUids', 'array-contains', leaderUid)),
    (snapshot) => {
      downlineMap.clear();
      for (const d of snapshot.docs) {
        downlineMap.set(d.id, { id: d.id, ...(d.data() as Omit<WeeklyProgress, 'id'>) });
      }
      downlineReady = true;
      emitMerged();
    },
    handleErr
  );

  return () => {
    unsubDirect();
    unsubDownline();
  };
}

export function subscribeToSponsoredProgressFallback(
  memberIds: string[],
  weeks: string[],
  onData: (logs: WeeklyProgress[]) => void
): () => void {
  const cleanMemberIds = Array.from(
    new Set(memberIds.filter((id) => VALIDATION_LIMITS.ID_REGEX.test(id)))
  );
  const cleanWeeks = Array.from(
    new Set(weeks.filter((w) => VALIDATION_LIMITS.WEEK_REGEX.test(w)))
  );

  if (cleanMemberIds.length === 0 || cleanWeeks.length === 0) {
    onData([]);
    return () => {};
  }

  const logMap = new Map<string, WeeklyProgress>();
  const emit = () => {
    onData(Array.from(logMap.values()));
  };

  const unsubs: (() => void)[] = [];
  for (const memberId of cleanMemberIds) {
    for (const wk of cleanWeeks) {
      const logId = `${memberId}_${wk}`;
      const unsub = onSnapshot(
        doc(db, 'weeklyProgress', logId),
        (snap) => {
          if (snap.exists()) {
            logMap.set(snap.id, {
              id: snap.id,
              ...(snap.data() as Omit<WeeklyProgress, 'id'>),
            });
          } else {
            logMap.delete(logId);
          }
          emit();
        },
        () => {
          // Ignore missing or transient reads for pre-backfill progress docs
        }
      );
      unsubs.push(unsub);
    }
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export function subscribeToEvidences(
  leaderUid: string,
  onData: (items: WorkEvidence[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'evidences';
  const directMap = new Map<string, WorkEvidence>();
  const downlineMap = new Map<string, WorkEvidence>();
  let directReady = false;
  let downlineReady = false;

  const emitMerged = () => {
    if (!directReady || !downlineReady) return;
    const merged = new Map<string, WorkEvidence>();
    downlineMap.forEach((v, k) => merged.set(k, v));
    directMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values());
    list.sort((a, b) => b.eventDate.localeCompare(a.eventDate));
    onData(list);
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubDirect = onSnapshot(
    query(collection(db, path), where('leaderUid', '==', leaderUid)),
    (snapshot) => {
      directMap.clear();
      for (const d of snapshot.docs) {
        directMap.set(d.id, { id: d.id, ...(d.data() as Omit<WorkEvidence, 'id'>) });
      }
      directReady = true;
      emitMerged();
    },
    handleErr
  );

  const unsubDownline = onSnapshot(
    query(collection(db, path), where('uplineUids', 'array-contains', leaderUid)),
    (snapshot) => {
      downlineMap.clear();
      for (const d of snapshot.docs) {
        downlineMap.set(d.id, { id: d.id, ...(d.data() as Omit<WorkEvidence, 'id'>) });
      }
      downlineReady = true;
      emitMerged();
    },
    handleErr
  );

  return () => {
    unsubDirect();
    unsubDownline();
  };
}

export function subscribeToOwnLinkedRecord(
  uid: string,
  linkedMemberId: string,
  recentWeeks: string[],
  onMember: (member: NetworkMember | null) => void,
  onProgress: (logs: WeeklyProgress[]) => void,
  onError: (err: Error) => void
): () => void {
  const memberPath = `members/${linkedMemberId}`;
  const preClaimMap = new Map<string, WeeklyProgress>();
  const taggedMap = new Map<string, WeeklyProgress>();

  const emitLogs = () => {
    const merged = new Map<string, WeeklyProgress>();
    preClaimMap.forEach((v, k) => merged.set(k, v));
    taggedMap.forEach((v, k) => merged.set(k, v));
    onProgress(Array.from(merged.values()));
  };

  const recentWeekUnsubs: (() => void)[] = recentWeeks.map((wk) => {
    const logId = `${linkedMemberId}_${wk}`;
    return onSnapshot(
      doc(db, 'weeklyProgress', logId),
      (snap) => {
        if (snap.exists()) {
          preClaimMap.set(snap.id, {
            id: snap.id,
            ...(snap.data() as Omit<WeeklyProgress, 'id'>),
          });
        } else {
          preClaimMap.delete(logId);
        }
        emitLogs();
      },
      () => {
        // Ignore transient or missing pre-claim doc reads
      }
    );
  });

  const unsubMember = onSnapshot(
    doc(db, 'members', linkedMemberId),
    (snap) => {
      if (!snap.exists()) {
        onMember(null);
        return;
      }
      onMember({ id: snap.id, ...(snap.data() as Omit<NetworkMember, 'id'>) });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, memberPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubLogs = onSnapshot(
    query(collection(db, 'weeklyProgress'), where('memberUid', '==', uid)),
    (snapshot) => {
      taggedMap.clear();
      for (const d of snapshot.docs) {
        taggedMap.set(d.id, { id: d.id, ...(d.data() as Omit<WeeklyProgress, 'id'>) });
      }
      emitLogs();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'weeklyProgress');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    for (const unsub of recentWeekUnsubs) {
      unsub();
    }
    unsubMember();
    unsubLogs();
  };
}

export async function createNetworkMember(params: {
  leaderUid: string;
  fullName: string;
  leadershipLevel: LeadershipLevel;
  sponsorMemberId: string;
  lineName: string;
  status: MemberStatus;
  phone: string;
  notes: string;
  joinedDate: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
}): Promise<string> {
  const fullName = clampString(params.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.NOTES_MAX);
  const sponsorMemberId = clampString(params.sponsorMemberId, 128) || 'ROOT';
  const uplineUids = sanitizeUidList(params.uplineUids);
  const branchId = clampString(params.branchId, 128);
  const generalPastorUid = clampString(params.generalPastorUid, 128);

  if (fullName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre del miembro debe tener al menos 2 caracteres.');
  }
  if (lineName.length < VALIDATION_LIMITS.LINE_NAME_MIN) {
    throw new Error('El nombre de la línea debe tener al menos 2 caracteres.');
  }
  if (!VALIDATION_LIMITS.DATE_REGEX.test(params.joinedDate)) {
    throw new Error('Fecha de ingreso inválida.');
  }

  const path = 'members';
  try {
    const payload: Record<string, unknown> = {
      leaderUid: params.leaderUid,
      fullName,
      leadershipLevel: 'Oyente',
      sponsorMemberId,
      lineName,
      status: params.status,
      phone,
      notes,
      joinedDate: params.joinedDate,
      uplineUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (branchId) payload.branchId = branchId;
    if (generalPastorUid) payload.generalPastorUid = generalPastorUid;

    const docRef = await addDoc(collection(db, path), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNetworkMember(
  memberId: string,
  params: {
    fullName: string;
    leadershipLevel: LeadershipLevel;
    sponsorMemberId: string;
    lineName: string;
    status: MemberStatus;
    phone: string;
    notes: string;
    joinedDate: string;
    uplineUids?: string[];
  }
): Promise<void> {
  const fullName = clampString(params.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.NOTES_MAX);
  const sponsorMemberId = clampString(params.sponsorMemberId, 128) || 'ROOT';

  if (sponsorMemberId === memberId) {
    throw new Error('Un miembro no puede ser discipulador de sí mismo.');
  }

  const path = `members/${memberId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      fullName,
      leadershipLevel: params.leadershipLevel,
      sponsorMemberId,
      lineName,
      status: params.status,
      phone,
      notes,
      joinedDate: params.joinedDate,
      updatedAt: serverTimestamp(),
    };
    if (params.uplineUids !== undefined) {
      updatePayload.uplineUids = sanitizeUidList(params.uplineUids);
    }
    await updateDoc(doc(db, 'members', memberId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncDocumentUplineUids(params: {
  memberUpdates: { memberId: string; uplineUids: string[] }[];
  progressUpdates: { progressId: string; uplineUids: string[] }[];
  evidenceUpdates: { evidenceId: string; uplineUids: string[] }[];
}): Promise<void> {
  const ops: Array<{ ref: ReturnType<typeof doc>; uplineUids: string[] }> = [];
  for (const item of params.memberUpdates) {
    ops.push({
      ref: doc(db, 'members', item.memberId),
      uplineUids: sanitizeUidList(item.uplineUids),
    });
  }
  for (const item of params.progressUpdates) {
    ops.push({
      ref: doc(db, 'weeklyProgress', item.progressId),
      uplineUids: sanitizeUidList(item.uplineUids),
    });
  }
  for (const item of params.evidenceUpdates) {
    ops.push({
      ref: doc(db, 'evidences', item.evidenceId),
      uplineUids: sanitizeUidList(item.uplineUids),
    });
  }
  if (ops.length === 0) return;

  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.update(op.ref, {
        uplineUids: op.uplineUids,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export async function deleteNetworkMember(
  leaderUid: string,
  memberId: string,
  fallbackSponsorId: string,
  inviteCode?: string
): Promise<void> {
  const path = `members/${memberId}`;
  try {
    // Re-parent direct downline members so the sponsorship tree remains intact
    const downlineSnap = await getDocs(
      query(
        collection(db, 'members'),
        where('leaderUid', '==', leaderUid),
        where('sponsorMemberId', '==', memberId)
      )
    );

    const progressSnap = await getDocs(
      query(
        collection(db, 'weeklyProgress'),
        where('leaderUid', '==', leaderUid),
        where('memberId', '==', memberId)
      )
    );

    let invRefToDelete: ReturnType<typeof doc> | null = null;
    if (inviteCode && VALIDATION_LIMITS.INVITE_CODE_REGEX.test(inviteCode)) {
      const invSnap = await getDoc(doc(db, 'invitations', inviteCode));
      if (invSnap.exists() && (invSnap.data() as Invitation).issuerUid === leaderUid) {
        invRefToDelete = invSnap.ref;
      }
    }

    const batch = writeBatch(db);
    downlineSnap.forEach((childDoc) => {
      batch.update(childDoc.ref, {
        sponsorMemberId: fallbackSponsorId === memberId ? 'ROOT' : fallbackSponsorId,
        updatedAt: serverTimestamp(),
      });
    });
    progressSnap.forEach((progDoc) => {
      batch.delete(progDoc.ref);
    });
    if (invRefToDelete) {
      batch.delete(invRefToDelete);
    }
    batch.delete(doc(db, 'members', memberId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertWeeklyProgress(params: {
  leaderUid: string;
  memberId: string;
  weekKey: string;
  audioDiarioCount: number;
  devocionalesCount: number;
  resumenLecturaDone: boolean;
  resumenLecturaTema: string;
  reunionSocialDone: boolean;
  diezmoDone?: boolean;
  memberUid?: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
}): Promise<void> {
  const progressId = `${params.memberId}_${params.weekKey}`;
  const path = `weeklyProgress/${progressId}`;
  const audioCount = Math.max(0, Math.min(10, Math.round(params.audioDiarioCount)));
  const devCount = Math.max(0, Math.min(3, Math.round(params.devocionalesCount)));
  const tema = clampString(params.resumenLecturaTema, VALIDATION_LIMITS.TOPIC_MAX);
  const memberUid = clampString(params.memberUid, 128);
  const uplineUids = sanitizeUidList(params.uplineUids);
  const branchId = clampString(params.branchId, 128);
  const generalPastorUid = clampString(params.generalPastorUid, 128);

  try {
    const ref = doc(db, 'weeklyProgress', progressId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const prevData = existingSnap.data();
      const updatePayload: Record<string, unknown> = {
        audioDiarioCount: audioCount,
        devocionalesCount: devCount,
        resumenLecturaDone: params.resumenLecturaDone,
        resumenLecturaTema: tema,
        reunionSocialDone: params.reunionSocialDone,
        diezmoDone: params.diezmoDone ?? Boolean(prevData.diezmoDone),
        updatedAt: serverTimestamp(),
      };
      if (memberUid && prevData.memberUid !== memberUid) {
        updatePayload.memberUid = memberUid;
      }
      if (uplineUids.length > 0) {
        const prevUplines = Array.isArray(prevData.uplineUids) ? prevData.uplineUids : [];
        const mergedUplines = sanitizeUidList([...prevUplines, ...uplineUids]);
        if (JSON.stringify(mergedUplines) !== JSON.stringify(prevUplines)) {
          updatePayload.uplineUids = mergedUplines;
        }
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        leaderUid: params.leaderUid,
        memberId: params.memberId,
        weekKey: params.weekKey,
        audioDiarioCount: audioCount,
        devocionalesCount: devCount,
        resumenLecturaDone: params.resumenLecturaDone,
        resumenLecturaTema: tema,
        reunionSocialDone: params.reunionSocialDone,
        diezmoDone: Boolean(params.diezmoDone),
        memberUid,
        uplineUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (branchId) createPayload.branchId = branchId;
      if (generalPastorUid) createPayload.generalPastorUid = generalPastorUid;

      await setDoc(ref, createPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createWorkEvidence(params: {
  leaderUid: string;
  title: string;
  category: EvidenceCategory;
  eventDate: string;
  memberId: string;
  lineName: string;
  description: string;
  imageDataUrl: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
}): Promise<string> {
  const title = clampString(params.title, VALIDATION_LIMITS.EVIDENCE_TITLE_MAX);
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const description = clampString(params.description, VALIDATION_LIMITS.EVIDENCE_DESC_MAX);
  const memberId = clampString(params.memberId, 128) || 'GENERAL';
  const uplineUids = sanitizeUidList(params.uplineUids);
  const branchId = clampString(params.branchId, 128);
  const generalPastorUid = clampString(params.generalPastorUid, 128);

  if (title.length < VALIDATION_LIMITS.EVIDENCE_TITLE_MIN) {
    throw new Error('El título de la evidencia debe tener al menos 2 caracteres.');
  }
  if (!VALIDATION_LIMITS.DATE_REGEX.test(params.eventDate)) {
    throw new Error('La fecha de la evidencia es inválida.');
  }
  if (params.imageDataUrl.length > VALIDATION_LIMITS.IMAGE_DATA_URL_MAX) {
    throw new Error('La imagen excede el tamaño máximo permitido.');
  }

  const path = 'evidences';
  try {
    const payload: Record<string, unknown> = {
      leaderUid: params.leaderUid,
      title,
      category: params.category,
      eventDate: params.eventDate,
      memberId,
      lineName,
      description,
      imageDataUrl: params.imageDataUrl,
      uplineUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (branchId) payload.branchId = branchId;
    if (generalPastorUid) payload.generalPastorUid = generalPastorUid;

    const docRef = await addDoc(collection(db, path), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteWorkEvidence(evidenceId: string): Promise<void> {
  const path = `evidences/${evidenceId}`;
  try {
    await deleteDoc(doc(db, 'evidences', evidenceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteMonthlyEvidences(evidenceIds: string[]): Promise<number> {
  const cleanIds = Array.from(
    new Set(evidenceIds.filter((id) => Boolean(id) && VALIDATION_LIMITS.ID_REGEX.test(id)))
  );
  if (cleanIds.length === 0) return 0;

  const path = 'evidences';
  try {
    const CHUNK = 400;
    for (let i = 0; i < cleanIds.length; i += CHUNK) {
      const slice = cleanIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(doc(db, path, id));
      }
      await batch.commit();
    }
    return cleanIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchApplyMemberLevels(
  updates: { memberId: string; leadershipLevel: LeadershipLevel }[]
): Promise<void> {
  if (updates.length === 0) return;
  const path = 'members';
  try {
    const batch = writeBatch(db);
    for (const item of updates) {
      batch.update(doc(db, 'members', item.memberId), {
        leadershipLevel: item.leadershipLevel,
        levelOverrideDurationMin: 0,
        levelOverrideExpiresAtMs: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startPastoralTestLevelOverride(params: {
  memberId: string;
  nextLevel: LeadershipLevel;
  durationMinutes: PastoralTestOverrideDuration;
}): Promise<void> {
  const path = `members/${params.memberId}`;
  const expiresAtMs = Date.now() + params.durationMinutes * 60_000;
  try {
    await updateDoc(doc(db, 'members', params.memberId), {
      leadershipLevel: params.nextLevel,
      levelOverrideDurationMin: params.durationMinutes,
      levelOverrideStartedAt: serverTimestamp(),
      levelOverrideExpiresAtMs: expiresAtMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveExpiredMemberLevelTest(params: {
  memberId: string;
  nextLevel: LeadershipLevel;
}): Promise<void> {
  const path = `members/${params.memberId}`;
  try {
    await updateDoc(doc(db, 'members', params.memberId), {
      leadershipLevel: params.nextLevel,
      levelOverrideDurationMin: 0,
      levelOverrideExpiresAtMs: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applyLeaderQualifiedLevel(
  uid: string,
  leadershipLevel: LeadershipLevel
): Promise<void> {
  const path = `leaders/${uid}`;
  try {
    await updateDoc(doc(db, 'leaders', uid), {
      leadershipLevel,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToMonthClosures(
  leader: LeaderProfile,
  monthKeys: string[],
  onData: (closures: MonthClosure[]) => void,
  onError: (err: Error) => void
): () => void {
  const authorityUids = Array.from(
    new Set(
      [leader.uid, ...(leader.uplineUids ?? [])].filter((id) =>
        VALIDATION_LIMITS.ID_REGEX.test(id)
      )
    )
  );
  const cleanMonths = Array.from(
    new Set(monthKeys.filter((mk) => /^\d{4}-\d{2}$/.test(mk)))
  );

  if (authorityUids.length === 0 || cleanMonths.length === 0) {
    onData([]);
    return () => {};
  }

  const closureDocs = new Map<string, MonthClosure>();
  const emit = () => {
    onData(Array.from(closureDocs.values()));
  };

  const unsubscribers: (() => void)[] = [];

  for (const uid of authorityUids) {
    for (const mk of cleanMonths) {
      const closureId = `${uid}_${mk}`;
      const path = `monthClosures/${closureId}`;
      const unsub = onSnapshot(
        doc(db, 'monthClosures', closureId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Omit<MonthClosure, 'id'>;
            if (data.closed) {
              closureDocs.set(closureId, { id: snap.id, ...data });
            } else {
              closureDocs.delete(closureId);
            }
          } else {
            closureDocs.delete(closureId);
          }
          emit();
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch (wrapped) {
            onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      );
      unsubscribers.push(unsub);
    }
  }

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export async function setMonthClosureStatus(params: {
  pastor: LeaderProfile;
  monthKey: string;
  closed: boolean;
}): Promise<void> {
  const { pastor, monthKey, closed } = params;
  if (!isExemptLeadershipLevel(pastor.leadershipLevel)) {
    throw new Error(
      'Solo el Pastor General o Pastor de Filial pueden ejecutar o reabrir el cierre de mes.'
    );
  }
  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    throw new Error('Formato de mes inválido para cierre.');
  }

  const closureId = `${pastor.uid}_${monthKey}`;
  const path = `monthClosures/${closureId}`;
  const pastorLevel: 'Pastor' | 'Pastor de Filial' =
    pastor.leadershipLevel === 'Pastor de Filial' ? 'Pastor de Filial' : 'Pastor';
  const pastorName = clampString(pastor.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);

  try {
    const ref = doc(db, 'monthClosures', closureId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        closed,
        pastorName,
        pastorLevel,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        pastorUid: pastor.uid,
        pastorName,
        pastorLevel,
        monthKey,
        closed,
        closedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createOfferingRecord(params: {
  leader: LeaderProfile;
  lineName: string;
  amount: number;
  category: OfferingCategory;
  offeringDate: string;
  notes: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
}): Promise<string> {
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.OFFERING_NOTES_MAX);
  const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
  const uplineUids = sanitizeUidList(params.uplineUids);
  const branchId = clampString(params.branchId ?? params.leader.branchId, 128);
  const generalPastorUid = clampString(
    params.generalPastorUid ?? params.leader.generalPastorUid,
    128
  );

  if (lineName.length < VALIDATION_LIMITS.LINE_NAME_MIN) {
    throw new Error('Ingresa el nombre de la línea discipular (mínimo 2 caracteres).');
  }
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > VALIDATION_LIMITS.OFFERING_AMOUNT_MAX) {
    throw new Error('Ingresa un monto de ofrenda válido mayor a 0.');
  }
  if (!VALIDATION_LIMITS.DATE_REGEX.test(params.offeringDate)) {
    throw new Error('Selecciona una fecha válida para la ofrenda.');
  }

  const monthKey = params.offeringDate.slice(0, 7);
  const path = 'offerings';
  try {
    const payload: Record<string, unknown> = {
      leaderUid: params.leader.uid,
      leaderName: clampString(params.leader.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      leaderLevel: params.leader.leadershipLevel,
      lineName,
      branch: clampString(params.leader.branch, VALIDATION_LIMITS.BRANCH_MAX),
      amount: cleanAmount,
      category: params.category,
      offeringDate: params.offeringDate,
      monthKey,
      notes,
      uplineUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (branchId) payload.branchId = branchId;
    if (generalPastorUid) payload.generalPastorUid = generalPastorUid;

    const docRef = await addDoc(collection(db, path), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToOfferings(
  leaderUid: string,
  onData: (items: OfferingRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'offerings';
  const directMap = new Map<string, OfferingRecord>();
  const downlineMap = new Map<string, OfferingRecord>();
  let directReady = false;
  let downlineReady = false;

  const emitMerged = () => {
    if (!directReady || !downlineReady) return;
    const merged = new Map<string, OfferingRecord>();
    downlineMap.forEach((v, k) => merged.set(k, v));
    directMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values());
    list.sort((a, b) => b.offeringDate.localeCompare(a.offeringDate));
    onData(list);
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubDirect = onSnapshot(
    query(collection(db, path), where('leaderUid', '==', leaderUid)),
    (snapshot) => {
      directMap.clear();
      for (const d of snapshot.docs) {
        directMap.set(d.id, { id: d.id, ...(d.data() as Omit<OfferingRecord, 'id'>) });
      }
      directReady = true;
      emitMerged();
    },
    handleErr
  );

  const unsubDownline = onSnapshot(
    query(collection(db, path), where('uplineUids', 'array-contains', leaderUid)),
    (snapshot) => {
      downlineMap.clear();
      for (const d of snapshot.docs) {
        downlineMap.set(d.id, { id: d.id, ...(d.data() as Omit<OfferingRecord, 'id'>) });
      }
      downlineReady = true;
      emitMerged();
    },
    handleErr
  );

  return () => {
    unsubDirect();
    unsubDownline();
  };
}

export function subscribeToOwnOfferings(
  leaderUid: string,
  onData: (items: OfferingRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'offerings';
  return onSnapshot(
    query(collection(db, path), where('leaderUid', '==', leaderUid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<OfferingRecord, 'id'>),
      }));
      list.sort((a, b) => b.offeringDate.localeCompare(a.offeringDate));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function deleteOfferingRecord(offeringId: string): Promise<void> {
  const path = `offerings/${offeringId}`;
  try {
    await deleteDoc(doc(db, 'offerings', offeringId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToFundSettings(
  pastorUid: string,
  onData: (percentages: FundDistributionPercentages) => void,
  onError: (err: Error) => void
): () => void {
  const path = `fundSettings/${pastorUid}`;
  return onSnapshot(
    doc(db, 'fundSettings', pastorUid),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_FUND_DISTRIBUTION });
        return;
      }
      const d = snap.data() as FundDistributionPercentages;
      onData({
        ahorroGeneral: Number(d.ahorroGeneral) || 0,
        ayudaSocial: Number(d.ayudaSocial) || 0,
        proyectosInfraestructura: Number(d.proyectosInfraestructura) || 0,
        lideresPastorales: Number(d.lideresPastorales) || 0,
        pastorYFilial: Number(d.pastorYFilial) || 0,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveFundSettings(
  pastor: LeaderProfile,
  percentages: FundDistributionPercentages
): Promise<void> {
  if (!isExemptLeadershipLevel(pastor.leadershipLevel)) {
    throw new Error('Solo el Pastor General o Pastor de Filial pueden modificar la distribución del fondo.');
  }

  const clean = {
    ahorroGeneral: Math.round(Number(percentages.ahorroGeneral) * 10) / 10,
    ayudaSocial: Math.round(Number(percentages.ayudaSocial) * 10) / 10,
    proyectosInfraestructura: Math.round(Number(percentages.proyectosInfraestructura) * 10) / 10,
    lideresPastorales: Math.round(Number(percentages.lideresPastorales) * 10) / 10,
    pastorYFilial: Math.round(Number(percentages.pastorYFilial) * 10) / 10,
  };

  const sum =
    Math.round(
      (clean.ahorroGeneral +
        clean.ayudaSocial +
        clean.proyectosInfraestructura +
        clean.lideresPastorales +
        clean.pastorYFilial) *
        10
    ) / 10;

  if (sum !== 100) {
    throw new Error(`La suma de los porcentajes debe ser exactamente 100% (actual: ${sum}%).`);
  }
  if (
    clean.pastorYFilial <= clean.ahorroGeneral ||
    clean.pastorYFilial <= clean.ayudaSocial ||
    clean.pastorYFilial <= clean.proyectosInfraestructura ||
    clean.pastorYFilial <= clean.lideresPastorales
  ) {
    throw new Error(
      'El porcentaje para Pastor y Pastor de Filial debe ser estrictamente superior a cada uno de los demás rubros.'
    );
  }

  const path = `fundSettings/${pastor.uid}`;
  try {
    const ref = doc(db, 'fundSettings', pastor.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        pastorUid: pastor.uid,
        ...clean,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToOwnLeaderPayouts(
  memberUid: string,
  onData: (payouts: LeaderMonthlyPayout[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'leaderPayouts';
  return onSnapshot(
    query(collection(db, path), where('memberUid', '==', memberUid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<LeaderMonthlyPayout, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function syncLeaderMonthlyPayouts(params: {
  pastor: LeaderProfile;
  payouts: {
    memberId: string;
    memberUid: string;
    monthKey: string;
    leadershipLevel: LeadershipLevel;
    levelPct: number;
    shareOfLevelPct: number;
    effectiveFundPct: number;
    amount: number;
    leadersInLevelCount: number;
  }[];
}): Promise<void> {
  const { pastor, payouts } = params;
  if (!isExemptLeadershipLevel(pastor.leadershipLevel) || payouts.length === 0) {
    return;
  }

  const path = 'leaderPayouts';
  try {
    // Load existing payouts owned by this pastor so we only write changes
    const existingSnap = await getDocs(
      query(collection(db, path), where('pastorUid', '==', pastor.uid))
    );
    const existingById = new Map<string, LeaderMonthlyPayout>();
    existingSnap.forEach((d) => {
      existingById.set(d.id, { id: d.id, ...(d.data() as Omit<LeaderMonthlyPayout, 'id'>) });
    });

    const toWrite = payouts.filter((item) => {
      const id = `${pastor.uid}_${item.memberId}_${item.monthKey}`;
      const prev = existingById.get(id);
      if (!prev) return true;
      return (
        prev.memberUid !== item.memberUid ||
        prev.leadershipLevel !== item.leadershipLevel ||
        prev.levelPct !== item.levelPct ||
        prev.shareOfLevelPct !== item.shareOfLevelPct ||
        prev.effectiveFundPct !== item.effectiveFundPct ||
        prev.amount !== item.amount ||
        prev.leadersInLevelCount !== item.leadersInLevelCount
      );
    });

    if (toWrite.length === 0) return;

    const CHUNK = 450;
    for (let i = 0; i < toWrite.length; i += CHUNK) {
      const slice = toWrite.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of slice) {
        const id = `${pastor.uid}_${item.memberId}_${item.monthKey}`;
        batch.set(doc(db, path, id), {
          pastorUid: pastor.uid,
          memberId: item.memberId,
          memberUid: item.memberUid,
          monthKey: item.monthKey,
          leadershipLevel: item.leadershipLevel,
          levelPct: item.levelPct,
          shareOfLevelPct: item.shareOfLevelPct,
          effectiveFundPct: item.effectiveFundPct,
          amount: item.amount,
          leadersInLevelCount: item.leadersInLevelCount,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToMonthlyFundPools(
  authorityUids: string[],
  monthKeys: string[],
  onData: (pools: MonthlyFundPool[]) => void,
  onError: (err: Error) => void
): () => void {
  const cleanUids = Array.from(
    new Set(authorityUids.filter((id) => VALIDATION_LIMITS.ID_REGEX.test(id)))
  );
  const cleanMonths = Array.from(
    new Set(monthKeys.filter((mk) => /^\d{4}-\d{2}$/.test(mk)))
  );

  if (cleanUids.length === 0 || cleanMonths.length === 0) {
    onData([]);
    return () => {};
  }

  const poolDocs = new Map<string, MonthlyFundPool>();
  const emit = () => {
    onData(Array.from(poolDocs.values()));
  };

  const unsubscribers: (() => void)[] = [];

  for (const uid of cleanUids) {
    for (const mk of cleanMonths) {
      const poolId = `${uid}_${mk}`;
      const path = `monthlyFundPools/${poolId}`;
      const unsub = onSnapshot(
        doc(db, 'monthlyFundPools', poolId),
        (snap) => {
          if (snap.exists()) {
            poolDocs.set(poolId, {
              id: snap.id,
              ...(snap.data() as Omit<MonthlyFundPool, 'id'>),
            });
          } else {
            poolDocs.delete(poolId);
          }
          emit();
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch (wrapped) {
            onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      );
      unsubscribers.push(unsub);
    }
  }

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export async function syncMonthlyFundPools(params: {
  pastor: LeaderProfile;
  pools: {
    monthKey: string;
    lineLeaderPct: number;
    lineLeaderPool: number;
    lineLeaderCount: number;
    pastoralLeaderPct: number;
    pastoralLeaderPool: number;
    pastoralLeaderCount: number;
  }[];
}): Promise<void> {
  const { pastor, pools } = params;
  if (!isExemptLeadershipLevel(pastor.leadershipLevel) || pools.length === 0) {
    return;
  }

  const path = 'monthlyFundPools';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('pastorUid', '==', pastor.uid))
    );
    const existingById = new Map<string, MonthlyFundPool>();
    existingSnap.forEach((d) => {
      existingById.set(d.id, { id: d.id, ...(d.data() as Omit<MonthlyFundPool, 'id'>) });
    });

    const toWrite = pools.filter((item) => {
      const id = `${pastor.uid}_${item.monthKey}`;
      const prev = existingById.get(id);
      if (!prev) return true;
      return (
        prev.lineLeaderPct !== item.lineLeaderPct ||
        prev.lineLeaderPool !== item.lineLeaderPool ||
        prev.lineLeaderCount !== item.lineLeaderCount ||
        prev.pastoralLeaderPct !== item.pastoralLeaderPct ||
        prev.pastoralLeaderPool !== item.pastoralLeaderPool ||
        prev.pastoralLeaderCount !== item.pastoralLeaderCount
      );
    });

    if (toWrite.length === 0) return;

    const batch = writeBatch(db);
    for (const item of toWrite) {
      const id = `${pastor.uid}_${item.monthKey}`;
      batch.set(doc(db, path, id), {
        pastorUid: pastor.uid,
        monthKey: item.monthKey,
        lineLeaderPct: item.lineLeaderPct,
        lineLeaderPool: item.lineLeaderPool,
        lineLeaderCount: item.lineLeaderCount,
        pastoralLeaderPct: item.pastoralLeaderPct,
        pastoralLeaderPool: item.pastoralLeaderPool,
        pastoralLeaderCount: item.pastoralLeaderCount,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToWorkReports(
  pastorUid: string,
  onData: (reports: WorkReport[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'workReports';
  return onSnapshot(
    query(collection(db, path), where('pastorUid', '==', pastorUid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkReport, 'id'>),
      }));
      list.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveWorkReport(payload: WorkReportPayload): Promise<string> {
  if (!isExemptLeadershipLevel(payload.pastorLevel)) {
    throw new Error('Solo el Pastor General o Pastor de Filial pueden generar Reportes de la Obra.');
  }
  if (!/^\d{4}-\d{2}$/.test(payload.monthKey)) {
    throw new Error('Formato de mes inválido para el reporte.');
  }

  const reportId = `${payload.pastorUid}_${payload.monthKey}`;
  const path = `workReports/${reportId}`;
  try {
    const ref = doc(db, 'workReports', reportId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        pastorName: payload.pastorName,
        pastorLevel: payload.pastorLevel,
        branch: payload.branch,
        monthClosed: payload.monthClosed,
        structureSummary: payload.structureSummary,
        pillarsSummary: payload.pillarsSummary,
        fundSummary: payload.fundSummary,
        linesBreakdown: payload.linesBreakdown,
        memberDetails: payload.memberDetails,
        evidenceSummary: payload.evidenceSummary,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        generatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncOwnProfileLeadershipLevel(
  uid: string,
  nextLevel: LeadershipLevel
): Promise<void> {
  if (isExemptLeadershipLevel(nextLevel)) return;
  const path = `leaders/${uid}`;
  try {
    await updateDoc(doc(db, 'leaders', uid), {
      leadershipLevel: nextLevel,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToNotifications(
  uid: string,
  onReceived: (items: NotificationItem[]) => void,
  onSent: (items: NotificationItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'notifications';

  const sortNewestFirst = (list: NotificationItem[]) => {
    list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    return list;
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubReceived = onSnapshot(
    query(collection(db, path), where('recipientUid', '==', uid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<NotificationItem, 'id'>),
      }));
      onReceived(sortNewestFirst(list));
    },
    handleErr
  );

  const unsubSent = onSnapshot(
    query(collection(db, path), where('senderUid', '==', uid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<NotificationItem, 'id'>),
      }));
      onSent(sortNewestFirst(list));
    },
    handleErr
  );

  return () => {
    unsubReceived();
    unsubSent();
  };
}

export async function sendMonthClosureNotifications(params: {
  pastor: LeaderProfile;
  monthKey: string;
  recipients: {
    memberId: string;
    recipientUid: string;
    memberName: string;
    lineName: string;
    previousLevel: LeadershipLevel;
    achievedLevel: LeadershipLevel;
    monthlyPoints: number;
  }[];
}): Promise<number> {
  const { pastor, monthKey, recipients } = params;
  if (!isExemptLeadershipLevel(pastor.leadershipLevel)) return 0;

  const monthLabel = formatMonthLabel(monthKey);
  const senderName = clampString(pastor.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const seenUids = new Set<string>();
  const validRecipients = recipients.filter((r) => {
    if (!r.recipientUid || !VALIDATION_LIMITS.ID_REGEX.test(r.recipientUid)) return false;
    if (r.recipientUid === pastor.uid || seenUids.has(r.recipientUid)) return false;
    seenUids.add(r.recipientUid);
    return true;
  });

  if (validRecipients.length === 0) return 0;

  let sentCount = 0;
  for (const r of validRecipients) {
    const notifId = `closure_${pastor.uid}_${r.recipientUid}_${monthKey}`;
    const path = `notifications/${notifId}`;
    const levelLabel = formatLeadershipLevelLabel(r.achievedLevel);
    const pts = Math.max(0, Math.min(100, Math.round(r.monthlyPoints)));
    const prevIdx = LEADERSHIP_LEVELS.indexOf(r.previousLevel);
    const nextIdx = LEADERSHIP_LEVELS.indexOf(r.achievedLevel);
    const cleanLine = clampString(r.lineName || 'Línea Discipular', VALIDATION_LIMITS.LINE_NAME_MAX);
    const cleanMemberName = clampString(r.memberName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);

    const title = clampString(
      `¡Cierre de ${monthLabel}: Nivel ${levelLabel}!`,
      VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX
    );

    let message = '';
    if (r.achievedLevel === 'Líder Pastoral') {
      message = `¡Gloria a Dios, ${cleanMemberName}! En el cierre de ${monthLabel} alcanzaste el nivel ${levelLabel} con ${pts}/100 pts en tu línea "${cleanLine}". Te animamos a seguir esforzándote en la obra del Señor, manteniendo tu constancia y guiando a otros a alcanzar nuevos liderazgos.`;
    } else if (nextIdx > prevIdx) {
      message = `¡Felicidades, ${cleanMemberName}! En ${monthLabel} ascendiste al nivel ${levelLabel} (${pts}/100 pts) en la línea "${cleanLine}". Sigue esforzándote con fidelidad en la obra del Señor para mantener tu crecimiento y alcanzar nuevos liderazgos.`;
    } else {
      message = `¡Bendiciones, ${cleanMemberName}! En el cierre de ${monthLabel} alcanzaste el nivel ${levelLabel} (${pts}/100 pts) en la línea "${cleanLine}". Te motivamos a seguir esforzándote cada semana en la obra del Señor para mantener tu firmeza y conquistar nuevos liderazgos.`;
    }

    const clampedMessage = clampString(message, VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX);

    try {
      const ref = doc(db, 'notifications', notifId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          senderName,
          senderLevel: pastor.leadershipLevel,
          lineName: cleanLine,
          title,
          message: clampedMessage,
          achievedLevel: r.achievedLevel,
          monthlyPoints: pts,
          read: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          type: 'month_closure',
          senderUid: pastor.uid,
          senderName,
          senderLevel: pastor.leadershipLevel,
          recipientUid: r.recipientUid,
          recipientMemberId: r.memberId,
          lineName: cleanLine,
          title,
          message: clampedMessage,
          monthKey,
          achievedLevel: r.achievedLevel,
          monthlyPoints: pts,
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      sentCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  return sentCount;
}

export async function sendLeaderAnnouncement(params: {
  sender: LeaderProfile;
  recipients: NetworkMember[];
  title: string;
  message: string;
  monthKey: string;
}): Promise<number> {
  const title = clampString(params.title, VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX);
  const message = clampString(params.message, VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX);
  const senderName = clampString(params.sender.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);

  if (title.length < VALIDATION_LIMITS.NOTIFICATION_TITLE_MIN) {
    throw new Error('Ingresa un título para el aviso (mínimo 2 caracteres).');
  }
  if (message.length < VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MIN) {
    throw new Error('Ingresa el contenido del aviso (mínimo 2 caracteres).');
  }

  const seenUids = new Set<string>();
  const linkedRecipients = params.recipients.filter((m) => {
    if (!m.linkedUid || !VALIDATION_LIMITS.ID_REGEX.test(m.linkedUid)) return false;
    if (m.linkedUid === params.sender.uid || seenUids.has(m.linkedUid)) return false;
    seenUids.add(m.linkedUid);
    return true;
  });

  if (linkedRecipients.length === 0) {
    throw new Error(
      'Los miembros seleccionados aún no han reclamado su código de invitación para tener perfil activo en la plataforma.'
    );
  }

  const path = 'notifications';
  try {
    const CHUNK = 450;
    for (let i = 0; i < linkedRecipients.length; i += CHUNK) {
      const slice = linkedRecipients.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const m of slice) {
        const ref = doc(collection(db, path));
        batch.set(ref, {
          type: 'leader_announcement',
          senderUid: params.sender.uid,
          senderName,
          senderLevel: params.sender.leadershipLevel,
          recipientUid: m.linkedUid,
          recipientMemberId: m.id,
          lineName: clampString(m.lineName, VALIDATION_LIMITS.LINE_NAME_MAX),
          title,
          message,
          monthKey: params.monthKey,
          achievedLevel: '',
          monthlyPoints: 0,
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return linkedRecipients.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(
  notificationId: string,
  read: boolean = true
): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  const path = 'notifications';
  try {
    const CHUNK = 450;
    for (let i = 0; i < notificationIds.length; i += CHUNK) {
      const slice = notificationIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.update(doc(db, 'notifications', id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotificationItem(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Filiales Management & Live Observation (Pastor General only)
export function subscribeToFilialBranches(
  generalPastorUid: string,
  onData: (branches: FilialBranch[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'branches';
  return onSnapshot(
    query(collection(db, path), where('generalPastorUid', '==', generalPastorUid)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FilialBranch, 'id'>),
      }));
      list.sort((a, b) => a.branchName.localeCompare(b.branchName, 'es'));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createFilialBranch(params: {
  generalPastor: LeaderProfile;
  branchName: string;
  pastorName: string;
  cityOrZone: string;
  notes: string;
  existingPrefixes: string[];
}): Promise<{ branchId: string; inviteCode: string; branchCodePrefix: string }> {
  if (params.generalPastor.leadershipLevel !== 'Pastor') {
    throw new Error('Solo el Pastor General puede registrar y administrar filiales.');
  }

  const branchName = clampString(params.branchName, VALIDATION_LIMITS.BRANCH_MAX);
  const pastorName = clampString(params.pastorName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const cityOrZone = clampString(params.cityOrZone, VALIDATION_LIMITS.FILIAL_ZONE_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.FILIAL_NOTES_MAX);
  const generalPastorName = clampString(
    params.generalPastor.displayName,
    VALIDATION_LIMITS.DISPLAY_NAME_MAX
  );

  if (branchName.length < VALIDATION_LIMITS.BRANCH_MIN) {
    throw new Error('Ingresa el nombre de la filial (mínimo 2 caracteres).');
  }
  if (pastorName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Ingresa el nombre del Pastor de Filial asignado (mínimo 2 caracteres).');
  }

  const branchCodePrefix = pickNextBranchCodePrefix(params.existingPrefixes);

  let inviteCode = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = createFilialBranchInviteCode();
    try {
      const snap = await getDoc(doc(db, 'branchInvitations', candidate));
      if (!snap.exists()) {
        inviteCode = candidate;
        break;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `branchInvitations/${candidate}`);
    }
  }

  if (!inviteCode) {
    throw new Error('No se pudo generar un código FIL único. Intenta nuevamente.');
  }

  const branchRef = doc(collection(db, 'branches'));
  const path = `branches/${branchRef.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(branchRef, {
      generalPastorUid: params.generalPastor.uid,
      generalPastorName,
      branchName,
      pastorName,
      cityOrZone,
      notes,
      branchCodePrefix,
      branchInviteCode: inviteCode,
      filialPastorUid: '',
      status: 'Pendiente' as FilialStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'branchInvitations', inviteCode), {
      code: inviteCode,
      branchId: branchRef.id,
      branchName,
      branchCodePrefix,
      pastorName,
      generalPastorUid: params.generalPastor.uid,
      generalPastorName,
      claimedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { branchId: branchRef.id, inviteCode, branchCodePrefix };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFilialBranch(params: {
  branchId: string;
  branchName: string;
  pastorName: string;
  cityOrZone: string;
  notes: string;
  status: FilialStatus;
}): Promise<void> {
  const branchName = clampString(params.branchName, VALIDATION_LIMITS.BRANCH_MAX);
  const pastorName = clampString(params.pastorName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const cityOrZone = clampString(params.cityOrZone, VALIDATION_LIMITS.FILIAL_ZONE_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.FILIAL_NOTES_MAX);

  if (branchName.length < VALIDATION_LIMITS.BRANCH_MIN) {
    throw new Error('Ingresa el nombre de la filial (mínimo 2 caracteres).');
  }
  if (pastorName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Ingresa el nombre del Pastor de Filial (mínimo 2 caracteres).');
  }

  const path = `branches/${params.branchId}`;
  try {
    await updateDoc(doc(db, 'branches', params.branchId), {
      branchName,
      pastorName,
      cityOrZone,
      notes,
      status: params.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateFilialInviteCode(params: {
  generalPastor: LeaderProfile;
  branch: FilialBranch;
  nextPastorName?: string;
}): Promise<string> {
  if (params.generalPastor.leadershipLevel !== 'Pastor') {
    throw new Error('Solo el Pastor General puede reasignar o regenerar códigos de filial.');
  }

  const pastorName = clampString(
    params.nextPastorName ?? params.branch.pastorName,
    VALIDATION_LIMITS.DISPLAY_NAME_MAX
  );
  if (pastorName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Ingresa el nombre del Pastor de Filial (mínimo 2 caracteres).');
  }

  let newCode = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = createFilialBranchInviteCode();
    try {
      const snap = await getDoc(doc(db, 'branchInvitations', candidate));
      if (!snap.exists()) {
        newCode = candidate;
        break;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `branchInvitations/${candidate}`);
    }
  }

  if (!newCode) {
    throw new Error('No se pudo generar un nuevo código FIL. Intenta nuevamente.');
  }

  const path = `branches/${params.branch.id}`;
  try {
    const oldCode = params.branch.branchInviteCode;
    let oldRefToDelete: ReturnType<typeof doc> | null = null;
    if (oldCode && VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(oldCode)) {
      const oldSnap = await getDoc(doc(db, 'branchInvitations', oldCode));
      if (oldSnap.exists()) {
        oldRefToDelete = oldSnap.ref;
      }
    }

    const batch = writeBatch(db);
    if (oldRefToDelete) {
      batch.delete(oldRefToDelete);
    }
    batch.set(doc(db, 'branchInvitations', newCode), {
      code: newCode,
      branchId: params.branch.id,
      branchName: clampString(params.branch.branchName, VALIDATION_LIMITS.BRANCH_MAX),
      branchCodePrefix: params.branch.branchCodePrefix,
      pastorName,
      generalPastorUid: params.generalPastor.uid,
      generalPastorName: clampString(
        params.generalPastor.displayName,
        VALIDATION_LIMITS.DISPLAY_NAME_MAX
      ),
      claimedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'branches', params.branch.id), {
      pastorName,
      branchInviteCode: newCode,
      filialPastorUid: '',
      status: 'Pendiente',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFilialBranch(branch: FilialBranch): Promise<void> {
  const path = `branches/${branch.id}`;
  try {
    let invRefToDelete: ReturnType<typeof doc> | null = null;
    if (branch.branchInviteCode && VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(branch.branchInviteCode)) {
      const invSnap = await getDoc(doc(db, 'branchInvitations', branch.branchInviteCode));
      if (invSnap.exists()) {
        invRefToDelete = invSnap.ref;
      }
    }

    const batch = writeBatch(db);
    if (invRefToDelete) {
      batch.delete(invRefToDelete);
    }
    batch.delete(doc(db, 'branches', branch.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface FilialObservedNetworkData {
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  offerings: OfferingRecord[];
}

export function subscribeToFilialNetworkData(
  generalPastorUid: string,
  onData: (data: FilialObservedNetworkData) => void,
  onError: (err: Error) => void
): () => void {
  const state: FilialObservedNetworkData = {
    members: [],
    progressLogs: [],
    evidences: [],
    offerings: [],
  };
  let membersReady = false;
  let progressReady = false;
  let evidencesReady = false;
  let offeringsReady = false;

  const emitIfReady = () => {
    if (membersReady && progressReady && evidencesReady && offeringsReady) {
      onData({
        members: [...state.members],
        progressLogs: [...state.progressLogs],
        evidences: [...state.evidences],
        offerings: [...state.offerings],
      });
    }
  };

  const makeErrHandler = (colPath: string) => (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, colPath);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubMembers = onSnapshot(
    query(collection(db, 'members'), where('generalPastorUid', '==', generalPastorUid)),
    (snapshot) => {
      state.members = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<NetworkMember, 'id'>) }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
      membersReady = true;
      emitIfReady();
    },
    makeErrHandler('members')
  );

  const unsubProgress = onSnapshot(
    query(collection(db, 'weeklyProgress'), where('generalPastorUid', '==', generalPastorUid)),
    (snapshot) => {
      state.progressLogs = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WeeklyProgress, 'id'>),
      }));
      progressReady = true;
      emitIfReady();
    },
    makeErrHandler('weeklyProgress')
  );

  const unsubEvidences = onSnapshot(
    query(collection(db, 'evidences'), where('generalPastorUid', '==', generalPastorUid)),
    (snapshot) => {
      state.evidences = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WorkEvidence, 'id'>) }))
        .sort((a, b) => b.eventDate.localeCompare(a.eventDate));
      evidencesReady = true;
      emitIfReady();
    },
    makeErrHandler('evidences')
  );

  const unsubOfferings = onSnapshot(
    query(collection(db, 'offerings'), where('generalPastorUid', '==', generalPastorUid)),
    (snapshot) => {
      state.offerings = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<OfferingRecord, 'id'>) }))
        .sort((a, b) => b.offeringDate.localeCompare(a.offeringDate));
      offeringsReady = true;
      emitIfReady();
    },
    makeErrHandler('offerings')
  );

  return () => {
    unsubMembers();
    unsubProgress();
    unsubEvidences();
    unsubOfferings();
  };
}

export async function fetchFilialFundSettings(
  filialPastorUid: string
): Promise<FundDistributionPercentages> {
  if (!filialPastorUid || !VALIDATION_LIMITS.ID_REGEX.test(filialPastorUid)) {
    return { ...DEFAULT_FUND_DISTRIBUTION };
  }
  try {
    const snap = await getDoc(doc(db, 'fundSettings', filialPastorUid));
    if (!snap.exists()) {
      return { ...DEFAULT_FUND_DISTRIBUTION };
    }
    const d = snap.data() as FundDistributionPercentages;
    return {
      ahorroGeneral: Number(d.ahorroGeneral) || 0,
      ayudaSocial: Number(d.ayudaSocial) || 0,
      proyectosInfraestructura: Number(d.proyectosInfraestructura) || 0,
      lideresPastorales: Number(d.lideresPastorales) || 0,
      pastorYFilial: Number(d.pastorYFilial) || 0,
    };
  } catch {
    return { ...DEFAULT_FUND_DISTRIBUTION };
  }
}

// ==========================================
// Enseñanzas & Pizarra Interactiva Compartida
// ==========================================

export function subscribeToVisibleTeachings(params: {
  uid: string;
  authorityUids: string[];
  invitedTeachingIds: string[];
  onData: (teachings: TeachingSession[]) => void;
  onError: (err: Error) => void;
}): () => void {
  const { uid, authorityUids, invitedTeachingIds, onData, onError } = params;
  const ownMap = new Map<string, TeachingSession>();
  const uplineMap = new Map<string, TeachingSession>();
  const invitedMap = new Map<string, TeachingSession>();

  const emitMerged = () => {
    const merged = new Map<string, TeachingSession>();
    for (const [id, item] of invitedMap.entries()) merged.set(id, item);
    for (const [id, item] of uplineMap.entries()) merged.set(id, item);
    for (const [id, item] of ownMap.entries()) merged.set(id, item);

    const list = Array.from(merged.values()).sort((a, b) => {
      const aLive = a.status === 'En Vivo' ? 1 : 0;
      const bLive = b.status === 'En Vivo' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      const aTs = a.updatedAt?.seconds || a.createdAt?.seconds || Math.round((a.startedAtMs || 0) / 1000);
      const bTs = b.updatedAt?.seconds || b.createdAt?.seconds || Math.round((b.startedAtMs || 0) / 1000);
      return bTs - aTs;
    });
    onData(list);
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'teachings'), where('hostUid', '==', uid)),
      (snapshot) => {
        ownMap.clear();
        for (const d of snapshot.docs) {
          ownMap.set(d.id, { id: d.id, ...(d.data() as Omit<TeachingSession, 'id'>) });
        }
        emitMerged();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'teachings');
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const cleanAuthorities = Array.from(
    new Set(authorityUids.filter((id) => id && id !== uid && VALIDATION_LIMITS.ID_REGEX.test(id)))
  ).slice(0, 10);

  if (cleanAuthorities.length > 0) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'teachings'), where('hostUid', 'in', cleanAuthorities)),
        (snapshot) => {
          uplineMap.clear();
          for (const d of snapshot.docs) {
            uplineMap.set(d.id, { id: d.id, ...(d.data() as Omit<TeachingSession, 'id'>) });
          }
          emitMerged();
        },
        () => {
          // Graceful fallback if upline list cannot be queried yet
        }
      )
    );
  }

  const cleanInvited = Array.from(
    new Set(invitedTeachingIds.filter((id) => id && VALIDATION_LIMITS.ID_REGEX.test(id)))
  ).slice(0, 10);

  for (const tid of cleanInvited) {
    unsubs.push(
      onSnapshot(
        doc(db, 'teachings', tid),
        (snap) => {
          if (snap.exists()) {
            invitedMap.set(snap.id, {
              id: snap.id,
              ...(snap.data() as Omit<TeachingSession, 'id'>),
            });
          } else {
            invitedMap.delete(tid);
          }
          emitMerged();
        },
        () => {
          // Ignore if invited teaching was removed by host
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeToTeachingWorkspace(params: {
  teachingId: string;
  viewerUid: string;
  isHost: boolean;
  onSession: (session: TeachingSession | null) => void;
  onSlides: (slides: TeachingSlide[]) => void;
  onStrokes: (strokes: TeachingStroke[]) => void;
  onParticipants: (participants: TeachingParticipant[]) => void;
  onError: (err: Error) => void;
}): () => void {
  const {
    teachingId,
    isHost,
    onSession,
    onSlides,
    onStrokes,
    onParticipants,
    onError,
  } = params;

  const handleErr = (op: OperationType, path: string) => (error: unknown) => {
    try {
      handleFirestoreError(error, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'teachings', teachingId),
      (snap) => {
        if (!snap.exists()) {
          onSession(null);
        } else {
          onSession({ id: snap.id, ...(snap.data() as Omit<TeachingSession, 'id'>) });
        }
      },
      handleErr(OperationType.GET, `teachings/${teachingId}`)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'teachings', teachingId, 'slides'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TeachingSlide, 'id'>) }))
          .sort((a, b) => a.slideIndex - b.slideIndex);
        onSlides(list);
      },
      handleErr(OperationType.LIST, `teachings/${teachingId}/slides`)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'teachings', teachingId, 'strokes'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TeachingStroke, 'id'>) }))
          .sort((a, b) => a.createdAtMs - b.createdAtMs);
        onStrokes(list);
      },
      handleErr(OperationType.LIST, `teachings/${teachingId}/strokes`)
    )
  );

  if (isHost) {
    unsubs.push(
      onSnapshot(
        collection(db, 'teachings', teachingId, 'participants'),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TeachingParticipant, 'id'>) }))
            .sort((a, b) => a.memberName.localeCompare(b.memberName, 'es'));
          onParticipants(list);
        },
        () => {
          onParticipants([]);
        }
      )
    );
  } else {
    onParticipants([]);
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export async function saveTeachingDeck(params: {
  teachingId?: string;
  host: LeaderProfile;
  title: string;
  fileName: string;
  fileType: TeachingFileType;
  slides: ParsedTeachingSlide[];
  status?: TeachingStatus;
  allowDiscipleDraw?: boolean;
  boardZoom?: number;
}): Promise<string> {
  const {
    host,
    fileType,
    slides,
    status = 'Preparada',
    allowDiscipleDraw = false,
    boardZoom,
  } = params;
  const resolvedBoardZoom =
    typeof boardZoom === 'number' && Number.isFinite(boardZoom)
      ? Math.max(50, Math.min(250, Math.round(boardZoom)))
      : 100;

  const teachingId =
    params.teachingId && VALIDATION_LIMITS.ID_REGEX.test(params.teachingId)
      ? params.teachingId
      : doc(collection(db, 'teachings')).id;
  const teachingRef = doc(db, 'teachings', teachingId);
  const path = `teachings/${teachingId}`;

  const cleanTitle = clampString(
    params.title || 'Enseñanza del Día',
    VALIDATION_LIMITS.TEACHING_TITLE_MAX
  );
  if (cleanTitle.length < VALIDATION_LIMITS.TEACHING_TITLE_MIN) {
    throw new Error('Ingresa un título para la enseñanza (mínimo 2 caracteres).');
  }
  const cleanFileName = clampString(params.fileName, VALIDATION_LIMITS.TEACHING_FILE_NAME_MAX);
  const boundedSlides = slides.slice(0, VALIDATION_LIMITS.TEACHING_MAX_SLIDES);
  const effectiveSlides: ParsedTeachingSlide[] =
    boundedSlides.length > 0
      ? boundedSlides
      : [{ slideIndex: 0, title: cleanTitle, bodyText: '', imageDataUrl: '' }];

  try {
    const existingSnap = await getDoc(teachingRef);
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as Omit<TeachingSession, 'id'>)
      : null;

    if (existingData && existingData.hostUid !== host.uid) {
      throw new Error('Solo el discipulador anfitrión puede modificar esta enseñanza.');
    }

    // Write session doc + first slide chunk together so existsAfter(teachingRef) passes on batch 1
    const SLIDE_CHUNK = 8;
    const firstSlice = effectiveSlides.slice(0, SLIDE_CHUNK);
    const firstBatch = writeBatch(db);

    if (existingData) {
      firstBatch.update(teachingRef, {
        hostName: clampString(host.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
        hostLevel: host.leadershipLevel,
        branch: clampString(host.branch, VALIDATION_LIMITS.BRANCH_MAX),
        title: cleanTitle,
        fileName: cleanFileName,
        fileType,
        status: existingData.status === 'En Vivo' ? 'En Vivo' : status,
        currentSlideIndex: 0,
        totalSlides: effectiveSlides.length,
        allowDiscipleDraw,
        boardZoom:
          typeof boardZoom === 'number' && Number.isFinite(boardZoom)
            ? resolvedBoardZoom
            : typeof existingData.boardZoom === 'number'
              ? Math.max(50, Math.min(250, Math.round(existingData.boardZoom)))
              : 100,
        boardScrollX: 0,
        boardScrollY: 0,
        pointerVisible: false,
        pointerX: 0.5,
        pointerY: 0.5,
        updatedAt: serverTimestamp(),
      });
    } else {
      firstBatch.set(teachingRef, {
        hostUid: host.uid,
        hostName: clampString(host.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
        hostLevel: host.leadershipLevel,
        branch: clampString(host.branch, VALIDATION_LIMITS.BRANCH_MAX),
        title: cleanTitle,
        fileName: cleanFileName,
        fileType,
        status,
        currentSlideIndex: 0,
        totalSlides: effectiveSlides.length,
        allowDiscipleDraw,
        boardZoom: resolvedBoardZoom,
        boardScrollX: 0,
        boardScrollY: 0,
        pointerVisible: false,
        pointerX: 0.5,
        pointerY: 0.5,
        startedAtMs: status === 'En Vivo' ? Date.now() : 0,
        notifiedCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const s of firstSlice) {
      const slideDocId = `slide_${String(s.slideIndex).padStart(3, '0')}`;
      firstBatch.set(doc(db, 'teachings', teachingId, 'slides', slideDocId), {
        teachingId,
        hostUid: host.uid,
        slideIndex: s.slideIndex,
        title: clampString(s.title, VALIDATION_LIMITS.TEACHING_TITLE_MAX),
        bodyText: clampString(s.bodyText, VALIDATION_LIMITS.TEACHING_SLIDE_BODY_MAX),
        imageDataUrl: s.imageDataUrl,
        createdAt: serverTimestamp(),
      });
    }
    await firstBatch.commit();

    // Write remaining slides in bounded payload chunks
    for (let i = SLIDE_CHUNK; i < effectiveSlides.length; i += SLIDE_CHUNK) {
      const slice = effectiveSlides.slice(i, i + SLIDE_CHUNK);
      const batch = writeBatch(db);
      for (const s of slice) {
        const slideDocId = `slide_${String(s.slideIndex).padStart(3, '0')}`;
        batch.set(doc(db, 'teachings', teachingId, 'slides', slideDocId), {
          teachingId,
          hostUid: host.uid,
          slideIndex: s.slideIndex,
          title: clampString(s.title, VALIDATION_LIMITS.TEACHING_TITLE_MAX),
          bodyText: clampString(s.bodyText, VALIDATION_LIMITS.TEACHING_SLIDE_BODY_MAX),
          imageDataUrl: s.imageDataUrl,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    // Remove leftover slides if replacing a larger deck with a smaller one
    if (existingData) {
      const oldSlidesSnap = await getDocs(collection(db, 'teachings', teachingId, 'slides'));
      const extraDocs = oldSlidesSnap.docs.filter((d) => {
        const idx = Number((d.data() as { slideIndex?: number }).slideIndex ?? -1);
        return idx >= effectiveSlides.length;
      });
      if (extraDocs.length > 0) {
        const delBatch = writeBatch(db);
        for (const d of extraDocs) delBatch.delete(d.ref);
        await delBatch.commit();
      }
    }

    return teachingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function startTeachingAndNotifyDownline(params: {
  teachingId?: string;
  host: LeaderProfile;
  title: string;
  fileName: string;
  fileType: TeachingFileType;
  slides: ParsedTeachingSlide[];
  downlineMembers: NetworkMember[];
  monthKey: string;
  allowDiscipleDraw?: boolean;
  boardZoom?: number;
}): Promise<{ teachingId: string; notifiedCount: number }> {
  const {
    host,
    fileName,
    fileType,
    slides,
    downlineMembers,
    monthKey,
    allowDiscipleDraw = false,
    boardZoom,
  } = params;

  const cleanTitle = clampString(
    params.title || 'Enseñanza del Día',
    VALIDATION_LIMITS.TEACHING_TITLE_MAX
  );

  // Deduplicate linked downline disciples (members below the discipler's line)
  const seenUids = new Set<string>();
  const linkedRecipients = downlineMembers.filter((m) => {
    if (!m.linkedUid || !VALIDATION_LIMITS.ID_REGEX.test(m.linkedUid)) return false;
    if (m.linkedUid === host.uid || seenUids.has(m.linkedUid)) return false;
    seenUids.add(m.linkedUid);
    return true;
  });

  // Step 1: Ensure session & slides exist in Firestore
  const resolvedId = await saveTeachingDeck({
    teachingId: params.teachingId,
    host,
    title: cleanTitle,
    fileName,
    fileType,
    slides,
    status: 'En Vivo',
    allowDiscipleDraw,
    boardZoom,
  });

  const teachingRef = doc(db, 'teachings', resolvedId);
  const path = `teachings/${resolvedId}`;

  try {
    // Update session live state
    await updateDoc(teachingRef, {
      status: 'En Vivo',
      startedAtMs: Date.now(),
      notifiedCount: linkedRecipients.length,
      updatedAt: serverTimestamp(),
    });

    // Step 2: Grant participant access & send teaching_invite notification to every linked downline member
    if (linkedRecipients.length > 0) {
      const hostName = clampString(host.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
      const notifTitle = clampString(
        `Enseñanza en Vivo: ${cleanTitle}`,
        VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX
      );
      const notifMessage = clampString(
        `${hostName} (${formatLeadershipLevelLabel(host.leadershipLevel)}) inició la enseñanza "${cleanTitle}". Presiona "Unirse a la enseñanza" para seguir la presentación y la pizarra compartida en tiempo real.`,
        VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX
      );

      const CHUNK = 200; // 2 writes per recipient -> max 400 writes per batch
      for (let i = 0; i < linkedRecipients.length; i += CHUNK) {
        const slice = linkedRecipients.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const m of slice) {
          const recipientUid = m.linkedUid!;
          const participantRef = doc(db, 'teachings', resolvedId, 'participants', recipientUid);
          batch.set(participantRef, {
            teachingId: resolvedId,
            hostUid: host.uid,
            participantUid: recipientUid,
            memberId: m.id,
            memberName: clampString(m.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
            lineName: clampString(m.lineName, VALIDATION_LIMITS.LINE_NAME_MAX),
            joinedAt: serverTimestamp(),
          });

          const notifRef = doc(collection(db, 'notifications'));
          batch.set(notifRef, {
            type: 'teaching_invite',
            senderUid: host.uid,
            senderName: hostName,
            senderLevel: host.leadershipLevel,
            recipientUid,
            recipientMemberId: m.id,
            lineName: clampString(m.lineName, VALIDATION_LIMITS.LINE_NAME_MAX),
            title: notifTitle,
            message: notifMessage,
            monthKey,
            achievedLevel: '',
            monthlyPoints: 0,
            read: false,
            teachingId: resolvedId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    return {
      teachingId: resolvedId,
      notifiedCount: linkedRecipients.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateTeachingLiveState(
  teachingId: string,
  patch: Partial<{
    title: string;
    status: TeachingStatus;
    currentSlideIndex: number;
    allowDiscipleDraw: boolean;
    boardZoom: number;
    boardScrollX: number;
    boardScrollY: number;
    pointerVisible: boolean;
    pointerX: number;
    pointerY: number;
  }>
): Promise<void> {
  const path = `teachings/${teachingId}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.title !== undefined) {
    cleanPatch.title = clampString(patch.title, VALIDATION_LIMITS.TEACHING_TITLE_MAX);
  }
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if (patch.currentSlideIndex !== undefined) {
    cleanPatch.currentSlideIndex = Math.max(0, Math.round(patch.currentSlideIndex));
  }
  if (patch.allowDiscipleDraw !== undefined) {
    cleanPatch.allowDiscipleDraw = patch.allowDiscipleDraw;
  }
  if (patch.boardZoom !== undefined && Number.isFinite(patch.boardZoom)) {
    cleanPatch.boardZoom = Math.max(50, Math.min(250, Math.round(patch.boardZoom)));
  }
  if (patch.boardScrollX !== undefined && Number.isFinite(patch.boardScrollX)) {
    cleanPatch.boardScrollX = Math.round(Math.max(0, Math.min(1, patch.boardScrollX)) * 10000) / 10000;
  }
  if (patch.boardScrollY !== undefined && Number.isFinite(patch.boardScrollY)) {
    cleanPatch.boardScrollY = Math.round(Math.max(0, Math.min(1, patch.boardScrollY)) * 10000) / 10000;
  }
  if (patch.pointerVisible !== undefined) cleanPatch.pointerVisible = patch.pointerVisible;
  if (patch.pointerX !== undefined) {
    cleanPatch.pointerX = Math.max(0, Math.min(1, patch.pointerX));
  }
  if (patch.pointerY !== undefined) {
    cleanPatch.pointerY = Math.max(0, Math.min(1, patch.pointerY));
  }

  try {
    await updateDoc(doc(db, 'teachings', teachingId), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markTeachingParticipantJoined(
  teachingId: string,
  uid: string
): Promise<void> {
  try {
    const ref = doc(db, 'teachings', teachingId, 'participants', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { joinedAt: serverTimestamp() });
    }
  } catch {
    // Non-critical if upline follower joins without explicit participant record
  }
}

export async function addTeachingStroke(params: {
  teachingId: string;
  slideIndex: number;
  authorUid: string;
  authorName: string;
  tool: PersistedStrokeTool;
  color: string;
  width: number;
  pointsEncoded: string;
  text: string;
}): Promise<string> {
  const path = `teachings/${params.teachingId}/strokes`;
  try {
    const ref = await addDoc(collection(db, 'teachings', params.teachingId, 'strokes'), {
      teachingId: params.teachingId,
      slideIndex: Math.max(0, Math.round(params.slideIndex)),
      authorUid: params.authorUid,
      authorName: clampString(params.authorName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      tool: params.tool,
      color: /^#[0-9A-Fa-f]{6}$/.test(params.color) ? params.color : '#0B1136',
      width: Math.max(1, Math.min(24, Number(params.width) || 3)),
      pointsEncoded: params.pointsEncoded.slice(0, VALIDATION_LIMITS.TEACHING_STROKE_POINTS_MAX),
      text: clampString(params.text, VALIDATION_LIMITS.TEACHING_TEXT_MAX),
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTeachingStroke(
  teachingId: string,
  strokeId: string
): Promise<void> {
  const path = `teachings/${teachingId}/strokes/${strokeId}`;
  try {
    await deleteDoc(doc(db, 'teachings', teachingId, 'strokes', strokeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearTeachingSlideStrokes(
  teachingId: string,
  strokeIds: string[]
): Promise<void> {
  if (strokeIds.length === 0) return;
  const path = `teachings/${teachingId}/strokes`;
  try {
    const CHUNK = 400;
    for (let i = 0; i < strokeIds.length; i += CHUNK) {
      const slice = strokeIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const sid of slice) {
        batch.delete(doc(db, 'teachings', teachingId, 'strokes', sid));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// Devocional Virtual (Seminario Web / Foro y Espectadores)
// ==========================================

export interface DevotionalCandidateParticipant {
  uid: string;
  memberId: string; // network member id, branch id, or pastoral leader uid
  name: string;
  level: LeadershipLevel;
  lineName: string;
  isFilialPastor?: boolean;
  isPastoralAuthority?: boolean;
}

export function subscribeToPastoralLeaders(
  onData: (leaders: LeaderProfile[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'leaders';
  return onSnapshot(
    query(
      collection(db, path),
      where('leadershipLevel', 'in', ['Pastor', 'Pastor de Filial']),
      limit(50)
    ),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<LeaderProfile, 'uid'>),
        }))
        .sort((a, b) => {
          if (a.leadershipLevel !== b.leadershipLevel) {
            return a.leadershipLevel === 'Pastor' ? -1 : 1;
          }
          return a.displayName.localeCompare(b.displayName, 'es');
        });
      onData(list);
    },
    (error) => {
      onData([]);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export function subscribeToPublicLiveDevotionals(
  onData: (devotionals: VirtualDevotional[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'devotionals';
  return onSnapshot(
    query(collection(db, path), where('status', '==', 'En Vivo'), limit(3)),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VirtualDevotional, 'id'>),
        }))
        .sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0));
      onData(list);
    },
    (error) => {
      onData([]);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export function subscribeToVisibleDevotionals(params: {
  uid: string;
  onData: (devotionals: VirtualDevotional[]) => void;
  onError: (err: Error) => void;
}): () => void {
  const { uid, onData, onError } = params;
  const liveMap = new Map<string, VirtualDevotional>();
  const ownMap = new Map<string, VirtualDevotional>();
  const panelMap = new Map<string, VirtualDevotional>();

  const emitMerged = () => {
    const merged = new Map<string, VirtualDevotional>();
    for (const [id, item] of panelMap.entries()) merged.set(id, item);
    for (const [id, item] of ownMap.entries()) merged.set(id, item);
    for (const [id, item] of liveMap.entries()) merged.set(id, item);

    const list = Array.from(merged.values()).sort((a, b) => {
      const aLive = a.status === 'En Vivo' ? 1 : 0;
      const bLive = b.status === 'En Vivo' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      const aTs = a.startedAtMs || a.updatedAt?.seconds * 1000 || 0;
      const bTs = b.startedAtMs || b.updatedAt?.seconds * 1000 || 0;
      return bTs - aTs;
    });
    onData(list);
  };

  const handleErr = (error: unknown) => {
    try {
      handleFirestoreError(error, OperationType.LIST, 'devotionals');
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'devotionals'), where('status', '==', 'En Vivo'), limit(5)),
      (snapshot) => {
        const prev = new Map(liveMap);
        liveMap.clear();
        for (const d of snapshot.docs) {
          const data = d.data() as Omit<VirtualDevotional, 'id'>;
          if (d.metadata.hasPendingWrites && !data.createdAt && !prev.has(d.id)) continue;
          liveMap.set(d.id, { id: d.id, ...data });
        }
        emitMerged();
      },
      handleErr
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'devotionals'), where('hostUid', '==', uid), limit(10)),
      (snapshot) => {
        const prev = new Map(ownMap);
        ownMap.clear();
        for (const d of snapshot.docs) {
          const data = d.data() as Omit<VirtualDevotional, 'id'>;
          if (d.metadata.hasPendingWrites && !data.createdAt && !prev.has(d.id)) continue;
          ownMap.set(d.id, { id: d.id, ...data });
        }
        emitMerged();
      },
      handleErr
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'devotionals'), where('panelistUids', 'array-contains', uid), limit(10)),
      (snapshot) => {
        const prev = new Map(panelMap);
        panelMap.clear();
        for (const d of snapshot.docs) {
          const data = d.data() as Omit<VirtualDevotional, 'id'>;
          if (d.metadata.hasPendingWrites && !data.createdAt && !prev.has(d.id)) continue;
          panelMap.set(d.id, { id: d.id, ...data });
        }
        emitMerged();
      },
      handleErr
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeToDevotionalRoom(params: {
  devotionalId: string;
  onDevotional: (devotional: VirtualDevotional | null) => void;
  onPanelists: (panelists: DevotionalPanelist[]) => void;
  onPresence: (presence: DevotionalPresence[]) => void;
  onMessages: (messages: DevotionalMessage[]) => void;
  onServerConfirmed?: (confirmed: boolean) => void;
  onError?: (err: Error) => void;
}): () => void {
  const {
    devotionalId,
    onDevotional,
    onPanelists,
    onPresence,
    onMessages,
    onServerConfirmed,
    onError,
  } = params;

  const notifyErr = (err: unknown, prefix?: string) => {
    if (!onError) return;
    const baseMsg = err instanceof Error ? err.message : String(err);
    onError(new Error(prefix ? `${prefix} ${baseMsg}` : baseMsg));
  };

  let disposed = false;
  let latestStatus: string = 'En Vivo';
  let subListenersAttached = false;
  let subUnsubs: Array<() => void> = [];
  const retryTimers: Array<ReturnType<typeof setTimeout>> = [];

  const clearSubListeners = () => {
    for (const t of retryTimers) clearTimeout(t);
    retryTimers.length = 0;
    for (const u of subUnsubs) u();
    subUnsubs = [];
    subListenersAttached = false;
  };

  const subscribeWithRetry = (
    label: string,
    attachFn: (onSubErr: (err: unknown) => void) => () => void
  ) => {
    let attempts = 0;
    let currentUnsub: (() => void) | null = null;
    let active = true;

    const start = () => {
      if (disposed || !active || latestStatus === 'Finalizado') return;
      currentUnsub = attachFn((err) => {
        if (disposed || !active) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (latestStatus === 'Finalizado' && msg.toLowerCase().includes('permission')) {
          return;
        }
        if (msg.toLowerCase().includes('permission') && attempts < 2) {
          attempts += 1;
          currentUnsub?.();
          currentUnsub = null;
          const t = setTimeout(start, 600 * attempts);
          retryTimers.push(t);
          return;
        }
        notifyErr(err, label);
      });
    };

    start();
    return () => {
      active = false;
      currentUnsub?.();
      currentUnsub = null;
    };
  };

  const attachSubcollectionListeners = () => {
    if (disposed || subListenersAttached || latestStatus === 'Finalizado') return;
    subListenersAttached = true;

    subUnsubs.push(
      subscribeWithRetry('[Panelistas]', (onSubErr) =>
        onSnapshot(
          query(collection(db, 'devotionals', devotionalId, 'panelists'), limit(30)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<DevotionalPanelist, 'id'>),
              }))
              .sort((a, b) => {
                if (a.role !== b.role) return a.role === 'host' ? -1 : 1;
                return a.name.localeCompare(b.name, 'es');
              });
            onPanelists(list);
          },
          onSubErr
        )
      )
    );

    subUnsubs.push(
      subscribeWithRetry('[Presencia]', (onSubErr) =>
        onSnapshot(
          query(collection(db, 'devotionals', devotionalId, 'presence'), limit(250)),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<DevotionalPresence, 'id'>),
            }));
            onPresence(list);
          },
          onSubErr
        )
      )
    );

    subUnsubs.push(
      subscribeWithRetry('[Mensajes]', (onSubErr) =>
        onSnapshot(
          query(collection(db, 'devotionals', devotionalId, 'messages'), limit(300)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<DevotionalMessage, 'id'>),
              }))
              .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0) || a.id.localeCompare(b.id))
              .slice(-80);
            onMessages(list);
          },
          onSubErr
        )
      )
    );
  };

  const docUnsub = onSnapshot(
    doc(db, 'devotionals', devotionalId),
    (snap) => {
      if (!snap.exists()) {
        latestStatus = 'Finalizado';
        clearSubListeners();
        onServerConfirmed?.(false);
        onDevotional(null);
        return;
      }

      const data = snap.data() as Omit<VirtualDevotional, 'id'>;
      latestStatus = data.status;
      onDevotional({
        id: snap.id,
        ...data,
      });

      if (data.status === 'Finalizado') {
        clearSubListeners();
        onServerConfirmed?.(false);
      } else if (!snap.metadata.hasPendingWrites && data.status === 'En Vivo') {
        attachSubcollectionListeners();
        onServerConfirmed?.(true);
      }
    },
    (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      clearSubListeners();
      onServerConfirmed?.(false);
      if (msg.toLowerCase().includes('permission')) {
        notifyErr(new Error('Esta transmisión concluyó o ya no está disponible.'));
      } else {
        notifyErr(err, '[Sala]');
      }
    }
  );

  return () => {
    disposed = true;
    docUnsub();
    clearSubListeners();
  };
}

export async function createAndStartVirtualDevotional(params: {
  host: LeaderProfile;
  title: string;
  topic: string;
  participants: DevotionalCandidateParticipant[];
  qualificationRefType: DevotionalQualificationRefType;
  qualificationRefId: string;
  allowPanelistSwap?: boolean;
  allowViewerChat?: boolean;
  stageMode?: DevotionalStageMode;
  meetUrl?: string;
  monthKey: string;
}): Promise<string> {
  const {
    host,
    participants,
    qualificationRefType,
    qualificationRefId,
    allowPanelistSwap = true,
    allowViewerChat = true,
    stageMode = 'spotlight',
    meetUrl = '',
    monthKey,
  } = params;

  const trimmedRawMeetUrl = meetUrl.trim();
  const normalizedMeetUrl = trimmedRawMeetUrl ? normalizeGoogleMeetUrl(trimmedRawMeetUrl) : '';
  if (trimmedRawMeetUrl && !normalizedMeetUrl) {
    throw new Error(
      'El enlace de Google Meet no es válido. Debe comenzar con https://meet.google.com/...'
    );
  }

  const cleanTitle = clampString(
    params.title || 'Devocional Virtual DDL',
    VALIDATION_LIMITS.DEVOTIONAL_TITLE_MAX
  );
  if (cleanTitle.length < VALIDATION_LIMITS.DEVOTIONAL_TITLE_MIN) {
    throw new Error('Ingresa un título para el Devocional Virtual.');
  }
  const cleanTopic = clampString(params.topic, VALIDATION_LIMITS.DEVOTIONAL_TOPIC_MAX);
  const hostName = clampString(host.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const hostBranch = clampString(host.branch, VALIDATION_LIMITS.BRANCH_MAX);

  const seenUids = new Set<string>();
  const uniquePanelists = participants
    .filter((p) => {
      if (!p.uid || !VALIDATION_LIMITS.ID_REGEX.test(p.uid)) return false;
      if (p.uid === host.uid || seenUids.has(p.uid)) return false;
      seenUids.add(p.uid);
      return true;
    })
    .slice(0, VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS);

  const devotionalRef = doc(collection(db, 'devotionals'));
  const devotionalId = devotionalRef.id;
  const path = `devotionals/${devotionalId}`;

  const hostLevelNormalized: VirtualDevotional['hostLevel'] =
    host.leadershipLevel === 'Pastor' || host.leadershipLevel === 'Pastor de Filial'
      ? host.leadershipLevel
      : 'Líder Pastoral';

  try {
    const batch = writeBatch(db);
    batch.set(devotionalRef, {
      hostUid: host.uid,
      hostName,
      hostLevel: hostLevelNormalized,
      branch: hostBranch,
      title: cleanTitle,
      topic: cleanTopic,
      status: 'En Vivo',
      stageMode,
      activeStageUid: host.uid,
      panelistUids: uniquePanelists.map((p) => p.uid),
      allowPanelistSwap,
      allowViewerChat,
      qualificationRefType,
      qualificationRefId: clampString(qualificationRefId, 140),
      ...(normalizedMeetUrl ? { meetUrl: normalizedMeetUrl } : {}),
      startedAtMs: Date.now(),
      endedAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Host panelist entry
    batch.set(doc(db, 'devotionals', devotionalId, 'panelists', host.uid), {
      devotionalId,
      hostUid: host.uid,
      uid: host.uid,
      name: hostName,
      level: host.leadershipLevel,
      role: 'host',
      sessionId: '',
      cameraOn: false,
      micOn: false,
      screenSharing: false,
      updatedAt: serverTimestamp(),
    });

    // Record host's permanent attendance automatically
    const hostAttendanceName = clampString(hostName, VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX);
    batch.set(doc(collection(db, 'devotionals', devotionalId, 'attendance')), {
      devotionalId,
      displayName:
        hostAttendanceName.length >= VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MIN
          ? hostAttendanceName
          : 'Anfitrión',
      role: 'host',
      uid: host.uid,
      source: 'plataforma',
      joinedAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });

    const notifTitle = clampString(
      `Devocional Virtual en Vivo: ${cleanTitle}`,
      VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX
    );
    const notifMessage = clampString(
      `${hostName} (${formatLeadershipLevelLabel(host.leadershipLevel)}) te seleccionó como panelista del Devocional Virtual "${cleanTitle}". Ingresa desde "Devocional Virtual" para participar en el foro e intercambiar pantalla.`,
      VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX
    );

    for (const p of uniquePanelists) {
      batch.set(doc(db, 'devotionals', devotionalId, 'panelists', p.uid), {
        devotionalId,
        hostUid: host.uid,
        uid: p.uid,
        name: clampString(p.name, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
        level: p.level,
        role: 'panelist',
        sessionId: '',
        cameraOn: false,
        micOn: false,
        screenSharing: false,
        updatedAt: serverTimestamp(),
      });

      if (p.memberId && VALIDATION_LIMITS.ID_REGEX.test(p.memberId)) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          type: 'devotional_invite',
          senderUid: host.uid,
          senderName: hostName,
          senderLevel: host.leadershipLevel,
          recipientUid: p.uid,
          recipientMemberId: p.memberId,
          lineName: clampString(p.lineName || 'Panelistas', VALIDATION_LIMITS.LINE_NAME_MAX),
          title: notifTitle,
          message: notifMessage,
          monthKey,
          achievedLevel: '',
          monthlyPoints: 0,
          read: false,
          devotionalId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return devotionalId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDevotionalPanelists(params: {
  devotional: VirtualDevotional;
  host: LeaderProfile;
  nextParticipants: DevotionalCandidateParticipant[];
  monthKey: string;
}): Promise<void> {
  const { devotional, host, nextParticipants, monthKey } = params;
  const path = `devotionals/${devotional.id}`;
  const seen = new Set<string>();
  const cleanNext = nextParticipants
    .filter((p) => {
      if (!p.uid || !VALIDATION_LIMITS.ID_REGEX.test(p.uid)) return false;
      if (p.uid === host.uid || seen.has(p.uid)) return false;
      seen.add(p.uid);
      return true;
    })
    .slice(0, VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS);

  const prevSet = new Set(devotional.panelistUids);
  const nextSet = new Set(cleanNext.map((p) => p.uid));
  const added = cleanNext.filter((p) => !prevSet.has(p.uid));
  const removedUids = devotional.panelistUids.filter((u) => !nextSet.has(u));

  const nextActiveStage =
    devotional.activeStageUid === host.uid || nextSet.has(devotional.activeStageUid)
      ? devotional.activeStageUid
      : host.uid;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'devotionals', devotional.id), {
      panelistUids: cleanNext.map((p) => p.uid),
      activeStageUid: nextActiveStage,
      updatedAt: serverTimestamp(),
    });

    const hostName = clampString(host.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
    const notifTitle = clampString(
      `Devocional Virtual en Vivo: ${devotional.title}`,
      VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX
    );
    const notifMessage = clampString(
      `${hostName} te agregó como panelista al Devocional Virtual "${devotional.title}".`,
      VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX
    );

    for (const p of added) {
      batch.set(doc(db, 'devotionals', devotional.id, 'panelists', p.uid), {
        devotionalId: devotional.id,
        hostUid: host.uid,
        uid: p.uid,
        name: clampString(p.name, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
        level: p.level,
        role: 'panelist',
        sessionId: '',
        cameraOn: false,
        micOn: false,
        screenSharing: false,
        updatedAt: serverTimestamp(),
      });
      if (p.memberId && VALIDATION_LIMITS.ID_REGEX.test(p.memberId)) {
        batch.set(doc(collection(db, 'notifications')), {
          type: 'devotional_invite',
          senderUid: host.uid,
          senderName: hostName,
          senderLevel: host.leadershipLevel,
          recipientUid: p.uid,
          recipientMemberId: p.memberId,
          lineName: clampString(p.lineName || 'Panelistas', VALIDATION_LIMITS.LINE_NAME_MAX),
          title: notifTitle,
          message: notifMessage,
          monthKey,
          achievedLevel: '',
          monthlyPoints: 0,
          read: false,
          devotionalId: devotional.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const rUid of removedUids) {
      batch.delete(doc(db, 'devotionals', devotional.id, 'panelists', rUid));
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function swapDevotionalStage(params: {
  devotionalId: string;
  activeStageUid: string;
  stageMode?: DevotionalStageMode;
}): Promise<void> {
  const path = `devotionals/${params.devotionalId}`;
  const patch: Record<string, unknown> = {
    activeStageUid: params.activeStageUid,
    updatedAt: serverTimestamp(),
  };
  if (params.stageMode) {
    patch.stageMode = params.stageMode;
  }
  try {
    await updateDoc(doc(db, 'devotionals', params.devotionalId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDevotionalRoomSettings(params: {
  devotionalId: string;
  stageMode?: DevotionalStageMode;
  allowPanelistSwap?: boolean;
  allowViewerChat?: boolean;
  meetUrl?: string;
}): Promise<void> {
  const path = `devotionals/${params.devotionalId}`;
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (params.stageMode !== undefined) patch.stageMode = params.stageMode;
  if (params.allowPanelistSwap !== undefined) patch.allowPanelistSwap = params.allowPanelistSwap;
  if (params.allowViewerChat !== undefined) patch.allowViewerChat = params.allowViewerChat;
  if (params.meetUrl !== undefined) {
    const raw = params.meetUrl.trim();
    if (!raw) {
      patch.meetUrl = '';
    } else {
      const normalized = normalizeGoogleMeetUrl(raw);
      if (!normalized) {
        throw new Error(
          'El enlace de Google Meet no es válido. Debe comenzar con https://meet.google.com/...'
        );
      }
      patch.meetUrl = normalized;
    }
  }
  try {
    await updateDoc(doc(db, 'devotionals', params.devotionalId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDevotionalPanelistMedia(params: {
  devotionalId: string;
  uid: string;
  sessionId: string;
  cameraOn: boolean;
  micOn: boolean;
  screenSharing: boolean;
}): Promise<void> {
  const path = `devotionals/${params.devotionalId}/panelists/${params.uid}`;
  try {
    await updateDoc(doc(db, 'devotionals', params.devotionalId, 'panelists', params.uid), {
      sessionId: params.sessionId.slice(0, 64),
      cameraOn: Boolean(params.cameraOn),
      micOn: Boolean(params.micOn),
      screenSharing: Boolean(params.screenSharing),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical if devotional ended concurrently
  }
}

export async function endVirtualDevotional(devotionalId: string): Promise<void> {
  const path = `devotionals/${devotionalId}`;
  try {
    await updateDoc(doc(db, 'devotionals', devotionalId), {
      status: 'Finalizado',
      endedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordDevotionalAttendance(params: {
  devotionalId: string;
  displayName: string;
  role: 'host' | 'panelist' | 'viewer';
  uid: string;
  source: 'web_publica' | 'plataforma';
}): Promise<void> {
  const cleanName = clampString(
    params.displayName || 'Invitado',
    VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX
  );
  const safeName =
    cleanName.length >= VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MIN ? cleanName : 'Invitado';
  try {
    await addDoc(collection(db, 'devotionals', params.devotionalId, 'attendance'), {
      devotionalId: params.devotionalId,
      displayName: safeName,
      role: params.role,
      uid: params.uid || '',
      source: params.source,
      joinedAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking so guests are never prevented from joining the live Meet call
  }
}

export async function fetchDevotionalReportHistory(uid: string): Promise<VirtualDevotional[]> {
  const merged = new Map<string, VirtualDevotional>();
  try {
    const [hostedSnap, panelSnap] = await Promise.all([
      getDocs(query(collection(db, 'devotionals'), where('hostUid', '==', uid), limit(50))),
      getDocs(
        query(collection(db, 'devotionals'), where('panelistUids', 'array-contains', uid), limit(50))
      ),
    ]);
    for (const d of hostedSnap.docs) {
      merged.set(d.id, { id: d.id, ...(d.data() as Omit<VirtualDevotional, 'id'>) });
    }
    for (const d of panelSnap.docs) {
      merged.set(d.id, { id: d.id, ...(d.data() as Omit<VirtualDevotional, 'id'>) });
    }
    return Array.from(merged.values()).sort((a, b) => {
      const aLive = a.status === 'En Vivo' ? 1 : 0;
      const bLive = b.status === 'En Vivo' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      const aTs = a.startedAtMs || (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
      const bTs = b.startedAtMs || (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
      return bTs - aTs;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'devotionals');
  }
}

export interface DevotionalReportAttendeeRow {
  key: string;
  displayName: string;
  role: 'host' | 'panelist' | 'viewer';
  source: 'web_publica' | 'plataforma';
  firstJoinedAtMs: number;
  entriesCount: number;
}

export async function fetchDevotionalAttendanceReport(
  devotionalId: string
): Promise<DevotionalReportAttendeeRow[]> {
  const byKey = new Map<string, DevotionalReportAttendeeRow>();
  const rankRole = (r: 'host' | 'panelist' | 'viewer') =>
    r === 'host' ? 0 : r === 'panelist' ? 1 : 2;

  const mergeEntry = (entry: {
    displayName: string;
    role: 'host' | 'panelist' | 'viewer';
    uid: string;
    source: 'web_publica' | 'plataforma';
    joinedAtMs: number;
  }) => {
    const cleanName = (entry.displayName || 'Invitado').trim();
    const key = entry.uid
      ? `uid:${entry.uid}`
      : `name:${normalizeAttendeeKey(cleanName) || 'invitado'}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        key,
        displayName: cleanName,
        role: entry.role,
        source: entry.source,
        firstJoinedAtMs: entry.joinedAtMs || 0,
        entriesCount: 1,
      });
    } else {
      existing.entriesCount += 1;
      if (rankRole(entry.role) < rankRole(existing.role)) {
        existing.role = entry.role;
      }
      if (
        entry.joinedAtMs > 0 &&
        (existing.firstJoinedAtMs === 0 || entry.joinedAtMs < existing.firstJoinedAtMs)
      ) {
        existing.firstJoinedAtMs = entry.joinedAtMs;
      }
      if (entry.displayName.length > existing.displayName.length) {
        existing.displayName = cleanName;
      }
    }
  };

  try {
    const attSnap = await getDocs(
      query(collection(db, 'devotionals', devotionalId, 'attendance'), limit(500))
    );
    if (!attSnap.empty) {
      for (const d of attSnap.docs) {
        const data = d.data() as Omit<DevotionalAttendance, 'id'>;
        mergeEntry({
          displayName: data.displayName,
          role: data.role,
          uid: data.uid || '',
          source: data.source || 'web_publica',
          joinedAtMs: data.joinedAtMs || (data.createdAt?.seconds ? data.createdAt.seconds * 1000 : 0),
        });
      }
    } else {
      // Fallback to presence collection for devotionals created before permanent attendance tracking
      const presSnap = await getDocs(
        query(collection(db, 'devotionals', devotionalId, 'presence'), limit(250))
      );
      for (const d of presSnap.docs) {
        const data = d.data() as Omit<DevotionalPresence, 'id'>;
        mergeEntry({
          displayName: data.displayName,
          role: data.role,
          uid: data.uid || '',
          source: data.uid ? 'plataforma' : 'web_publica',
          joinedAtMs: data.lastSeenMs || (data.updatedAt?.seconds ? data.updatedAt.seconds * 1000 : 0),
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      const roleDiff = rankRole(a.role) - rankRole(b.role);
      if (roleDiff !== 0) return roleDiff;
      if (a.firstJoinedAtMs !== b.firstJoinedAtMs) return a.firstJoinedAtMs - b.firstJoinedAtMs;
      return a.displayName.localeCompare(b.displayName, 'es');
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `devotionals/${devotionalId}/attendance`);
  }
}

export async function upsertDevotionalPresence(params: {
  devotionalId: string;
  sessionId: string;
  uid: string;
  role: 'host' | 'panelist' | 'viewer';
  displayName: string;
  active: boolean;
  onError?: (err: Error) => void;
}): Promise<void> {
  const ref = doc(db, 'devotionals', params.devotionalId, 'presence', params.sessionId);
  const cleanName = clampString(
    params.displayName || 'Invitado',
    VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX
  );
  const safeName =
    cleanName.length >= VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MIN ? cleanName : 'Invitado';

  try {
    if (!params.active) {
      if (params.uid) {
        await deleteDoc(ref);
      } else {
        await setDoc(
          ref,
          {
            devotionalId: params.devotionalId,
            sessionId: params.sessionId,
            uid: '',
            role: 'viewer',
            displayName: safeName,
            lastSeenMs: 0,
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
      }
      return;
    }

    await setDoc(ref, {
      devotionalId: params.devotionalId,
      sessionId: params.sessionId,
      uid: params.role === 'viewer' && !params.uid ? '' : params.uid,
      role: params.role,
      displayName: safeName,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (params.active && params.onError) {
      const msg = err instanceof Error ? err.message : String(err);
      params.onError(new Error(`[Registro de presencia] ${msg}`));
    }
  }
}

export async function sendDevotionalMessageOrEmoji(params: {
  devotionalId: string;
  kind: 'chat' | 'emoji';
  emoji?: string;
  text?: string;
  senderRole: 'host' | 'panelist' | 'viewer';
  senderName: string;
  senderSessionId: string;
}): Promise<void> {
  const path = `devotionals/${params.devotionalId}/messages`;
  const rawEmoji = params.emoji || '';
  const validEmoji = (RELIGIOUS_EMOJIS as readonly string[]).includes(rawEmoji) ? rawEmoji : '';
  const cleanText = clampString(params.text, VALIDATION_LIMITS.DEVOTIONAL_MESSAGE_MAX);
  const rawName = clampString(params.senderName, VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX);
  const safeName =
    rawName.length >= VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MIN ? rawName : 'Invitado';

  if (params.kind === 'emoji' && !validEmoji) {
    throw new Error('Selecciona un emoji religioso válido.');
  }
  if (params.kind === 'chat' && cleanText.length === 0) {
    throw new Error('Escribe un mensaje corto antes de enviar.');
  }

  try {
    await addDoc(collection(db, 'devotionals', params.devotionalId, 'messages'), {
      devotionalId: params.devotionalId,
      kind: params.kind,
      emoji: validEmoji,
      text: params.kind === 'chat' ? cleanText : '',
      senderRole: params.senderRole,
      senderName: safeName,
      senderSessionId: params.senderSessionId,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendDevotionalSignal(params: {
  devotionalId: string;
  fromSessionId: string;
  toSessionId: string;
  fromUid: string;
  fromRole: 'host' | 'panelist' | 'viewer';
  kind: 'offer' | 'answer' | 'ice';
  payload: string;
  onError?: (err: Error) => void;
}): Promise<void> {
  if (params.payload.length > 16000) return;
  try {
    await addDoc(collection(db, 'devotionals', params.devotionalId, 'signals'), {
      devotionalId: params.devotionalId,
      fromSessionId: params.fromSessionId,
      toSessionId: params.toSessionId,
      fromUid: params.fromRole === 'viewer' && !params.fromUid ? '' : params.fromUid,
      fromRole: params.fromRole,
      kind: params.kind,
      payload: params.payload,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (params.onError) {
      params.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

export function subscribeToIncomingDevotionalSignals(params: {
  devotionalId: string;
  mySessionId: string;
  onSignal: (signal: DevotionalSignal) => void;
  onError?: (err: Error) => void;
}): () => void {
  const q = query(
    collection(db, 'devotionals', params.devotionalId, 'signals'),
    where('toSessionId', '==', params.mySessionId),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      for (const change of snapshot.docChanges()) {
        if (change.type === 'added') {
          params.onSignal({
            id: change.doc.id,
            ...(change.doc.data() as Omit<DevotionalSignal, 'id'>),
          });
        }
      }
    },
    (err) => {
      if (params.onError) {
        params.onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function deleteDevotionalSignal(
  devotionalId: string,
  signalId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'devotionals', devotionalId, 'signals', signalId));
  } catch {
    // Viewers cannot delete signals; host/panelists clean up consumed signals
  }
}



