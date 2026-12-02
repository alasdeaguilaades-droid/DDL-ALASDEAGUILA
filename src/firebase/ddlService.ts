import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  NotificationItem,
  OfferingCategory,
  OfferingRecord,
  PastoralTestOverrideDuration,
  VALIDATION_LIMITS,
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

