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
  DEFAULT_FUND_DISTRIBUTION,
  EvidenceCategory,
  FundDistributionPercentages,
  Invitation,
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

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createRandomInviteCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  }
  return `DDL-${suffix}`;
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

export async function generateMemberInvitationCode(params: {
  leader: LeaderProfile;
  member: NetworkMember;
}): Promise<string> {
  const { leader, member } = params;
  if (member.linkedUid) {
    throw new Error('Este miembro ya tiene una cuenta vinculada en la plataforma.');
  }

  // Reuse existing unclaimed code if valid
  if (member.inviteCode && VALIDATION_LIMITS.INVITE_CODE_REGEX.test(member.inviteCode)) {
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
    const code = createRandomInviteCode();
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

  const invPath = `invitations/${candidate}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'invitations', candidate), {
      code: candidate,
      issuerUid: leader.uid,
      issuerName: clampString(leader.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      issuerUplineUids: sanitizeUidList(leader.uplineUids),
      memberId: member.id,
      memberName: clampString(member.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      lineName: clampString(member.lineName, VALIDATION_LIMITS.LINE_NAME_MAX),
      leadershipLevel: member.leadershipLevel,
      branch: clampString(leader.branch, VALIDATION_LIMITS.BRANCH_MAX),
      claimedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
    throw new Error('El código de invitación debe tener formato DDL-XXXXXX.');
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
    batch.set(doc(db, 'leaders', params.uid), {
      uid: params.uid,
      displayName,
      leadershipLevel: initialLevel,
      branch,
      ministryGoal,
      photoURL,
      sponsorLeaderUid: invitation.issuerUid,
      linkedMemberId: invitation.memberId,
      uplineUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
  let directReady = false;
  let downlineReady = false;

  const emitMerged = () => {
    if (!directReady || !downlineReady) return;
    const merged = new Map<string, NetworkMember>();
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

  return () => {
    unsubDirect();
    unsubDownline();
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

  let cancelled = false;

  // Fetch pre-claim weekly logs by deterministic ID (allowed by weeklyProgress allow get)
  void Promise.all(
    recentWeeks.map(async (wk) => {
      const logId = `${linkedMemberId}_${wk}`;
      try {
        const snap = await getDoc(doc(db, 'weeklyProgress', logId));
        if (snap.exists() && !cancelled) {
          preClaimMap.set(snap.id, {
            id: snap.id,
            ...(snap.data() as Omit<WeeklyProgress, 'id'>),
          });
        }
      } catch {
        // Non-existent doc or transient read ignored
      }
    })
  ).then(() => {
    if (!cancelled) emitLogs();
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
    cancelled = true;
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
}): Promise<string> {
  const fullName = clampString(params.fullName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const phone = clampString(params.phone, VALIDATION_LIMITS.PHONE_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.NOTES_MAX);
  const sponsorMemberId = clampString(params.sponsorMemberId, 128) || 'ROOT';
  const uplineUids = sanitizeUidList(params.uplineUids);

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
    const docRef = await addDoc(collection(db, path), {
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
    });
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
    await updateDoc(doc(db, 'members', memberId), {
      fullName,
      leadershipLevel: params.leadershipLevel,
      sponsorMemberId,
      lineName,
      status: params.status,
      phone,
      notes,
      joinedDate: params.joinedDate,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  memberUid?: string;
  uplineUids?: string[];
}): Promise<void> {
  const progressId = `${params.memberId}_${params.weekKey}`;
  const path = `weeklyProgress/${progressId}`;
  const audioCount = Math.max(0, Math.min(10, Math.round(params.audioDiarioCount)));
  const devCount = Math.max(0, Math.min(3, Math.round(params.devocionalesCount)));
  const tema = clampString(params.resumenLecturaTema, VALIDATION_LIMITS.TOPIC_MAX);
  const memberUid = clampString(params.memberUid, 128);
  const uplineUids = sanitizeUidList(params.uplineUids);

  try {
    const ref = doc(db, 'weeklyProgress', progressId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        audioDiarioCount: audioCount,
        devocionalesCount: devCount,
        resumenLecturaDone: params.resumenLecturaDone,
        resumenLecturaTema: tema,
        reunionSocialDone: params.reunionSocialDone,
        updatedAt: serverTimestamp(),
      };
      if (memberUid && existingSnap.data().memberUid !== memberUid) {
        updatePayload.memberUid = memberUid;
      }
      await updateDoc(ref, updatePayload);
    } else {
      await setDoc(ref, {
        leaderUid: params.leaderUid,
        memberId: params.memberId,
        weekKey: params.weekKey,
        audioDiarioCount: audioCount,
        devocionalesCount: devCount,
        resumenLecturaDone: params.resumenLecturaDone,
        resumenLecturaTema: tema,
        reunionSocialDone: params.reunionSocialDone,
        memberUid,
        uplineUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
}): Promise<string> {
  const title = clampString(params.title, VALIDATION_LIMITS.EVIDENCE_TITLE_MAX);
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const description = clampString(params.description, VALIDATION_LIMITS.EVIDENCE_DESC_MAX);
  const memberId = clampString(params.memberId, 128) || 'GENERAL';
  const uplineUids = sanitizeUidList(params.uplineUids);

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
    const docRef = await addDoc(collection(db, path), {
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
    });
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
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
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
}): Promise<string> {
  const lineName = clampString(params.lineName, VALIDATION_LIMITS.LINE_NAME_MAX);
  const notes = clampString(params.notes, VALIDATION_LIMITS.OFFERING_NOTES_MAX);
  const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
  const uplineUids = sanitizeUidList(params.uplineUids);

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
    const docRef = await addDoc(collection(db, path), {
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
    });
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

