import { Timestamp } from 'firebase/firestore';

export const LEADERSHIP_LEVELS = [
  'Oyente',
  'Miembro',
  'Discípulo',
  'Líder de Línea',
  'Líder Pastoral',
  'Pastor de Filial',
  'Pastor',
] as const;

export type LeadershipLevel = (typeof LEADERSHIP_LEVELS)[number];

export const MEMBER_ASSIGNABLE_LEVELS: readonly LeadershipLevel[] = [
  'Oyente',
  'Miembro',
  'Discípulo',
  'Líder de Línea',
  'Líder Pastoral',
];

export const MEMBER_STATUSES = ['Activo', 'En Seguimiento', 'Inactivo'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const EVIDENCE_CATEGORIES = [
  'Reunión Social Semanal',
  'Devocional Virtual',
  'Resumen de Lectura',
  'Audio Diario / Discipulado',
  'Visita / Evangelismo',
] as const;
export type EvidenceCategory = (typeof EVIDENCE_CATEGORIES)[number];

export const OFFERING_CATEGORIES = [
  'Ofrenda de Línea Discipular',
  'Ofrenda de Reunión Social',
  'Diezmo / Primicia',
  'Aporte para Proyecto / Infraestructura',
  'Ofrenda Misionera / Ayuda Social',
] as const;
export type OfferingCategory = (typeof OFFERING_CATEGORIES)[number];

// Blueprint-synchronized validation constants
export const VALIDATION_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  INVITE_CODE_REGEX: /^(DDL|F[0-9][A-Z0-9])-[A-Z0-9]{6}$/,
  BRANCH_INVITE_CODE_REGEX: /^FIL-[A-Z0-9]{6}$/,
  BRANCH_CODE_PREFIX_REGEX: /^F[0-9][A-Z0-9]$/,
  DATE_REGEX: /^\d{4}-\d{2}-\d{2}$/,
  WEEK_REGEX: /^\d{4}-W\d{2}$/,
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 100,
  BRANCH_MIN: 2,
  BRANCH_MAX: 100,
  MINISTRY_GOAL_MAX: 240,
  PHOTO_URL_MAX: 500,
  EMAIL_MAX: 150,
  PHONE_MAX: 40,
  LINE_NAME_MIN: 2,
  LINE_NAME_MAX: 80,
  NOTES_MAX: 500,
  FILIAL_ZONE_MAX: 120,
  FILIAL_NOTES_MAX: 400,
  OFFERING_NOTES_MAX: 300,
  OFFERING_AMOUNT_MAX: 10000000,
  TOPIC_MAX: 160,
  EVIDENCE_TITLE_MIN: 2,
  EVIDENCE_TITLE_MAX: 120,
  EVIDENCE_DESC_MAX: 500,
  IMAGE_DATA_URL_MAX: 450000,
  NOTIFICATION_TITLE_MIN: 2,
  NOTIFICATION_TITLE_MAX: 120,
  NOTIFICATION_MESSAGE_MIN: 2,
  NOTIFICATION_MESSAGE_MAX: 800,
  TEACHING_TITLE_MIN: 2,
  TEACHING_TITLE_MAX: 140,
  TEACHING_FILE_NAME_MAX: 140,
  TEACHING_MAX_SLIDES: 60,
  TEACHING_SLIDE_BODY_MAX: 2000,
  TEACHING_STROKE_POINTS_MAX: 24000,
  TEACHING_TEXT_MAX: 240,
  DEVOTIONAL_TITLE_MIN: 2,
  DEVOTIONAL_TITLE_MAX: 140,
  DEVOTIONAL_TOPIC_MAX: 240,
  DEVOTIONAL_MAX_PANELISTS: 15,
  DEVOTIONAL_DISPLAY_NAME_MIN: 2,
  DEVOTIONAL_DISPLAY_NAME_MAX: 50,
  DEVOTIONAL_MESSAGE_MAX: 180,
  DEVOTIONAL_MEET_URL_MAX: 240,
  DEVOTIONAL_MEET_URL_REGEX: /^https:\/\/meet\.google\.com\/[a-zA-Z0-9_/-]+(\?[a-zA-Z0-9_=&.%+-]*)?$/,
} as const;

export function normalizeGoogleMeetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^meet\.google\.com\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(withScheme);
    if (parsed.hostname.toLowerCase() !== 'meet.google.com') {
      return '';
    }
    const normalized = `https://meet.google.com${parsed.pathname}${parsed.search}`;
    if (
      normalized.length > VALIDATION_LIMITS.DEVOTIONAL_MEET_URL_MAX ||
      !VALIDATION_LIMITS.DEVOTIONAL_MEET_URL_REGEX.test(normalized)
    ) {
      return '';
    }
    return normalized;
  } catch {
    return '';
  }
}

export function isValidGoogleMeetUrl(raw?: string | null): boolean {
  if (!raw) return false;
  return Boolean(normalizeGoogleMeetUrl(raw));
}

export interface LeaderProfile {
  uid: string;
  displayName: string;
  leadershipLevel: LeadershipLevel;
  branch: string;
  ministryGoal: string;
  photoURL: string;
  sponsorLeaderUid?: string;
  linkedMemberId?: string;
  uplineUids?: string[];
  branchId?: string;
  branchCodePrefix?: string;
  generalPastorUid?: string;
  branchInviteCode?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LeaderPrivateContact {
  uid: string;
  email: string;
  phone: string;
  updatedAt: Timestamp;
}

export const PASTORAL_TEST_OVERRIDE_DURATIONS = [1, 3, 5] as const;
export type PastoralTestOverrideDuration = (typeof PASTORAL_TEST_OVERRIDE_DURATIONS)[number];

export interface NetworkMember {
  id: string;
  leaderUid: string;
  fullName: string;
  leadershipLevel: LeadershipLevel;
  sponsorMemberId: string; // 'ROOT' if directly sponsored by the signed-in leader
  lineName: string;
  status: MemberStatus;
  phone: string;
  notes: string;
  joinedDate: string; // YYYY-MM-DD
  linkedUid?: string;
  inviteCode?: string;
  uplineUids?: string[];
  levelOverrideDurationMin?: 0 | PastoralTestOverrideDuration;
  levelOverrideStartedAt?: Timestamp;
  levelOverrideExpiresAtMs?: number;
  branchId?: string;
  generalPastorUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface WeeklyProgress {
  id: string; // `${memberId}_${weekKey}`
  leaderUid: string;
  memberId: string;
  weekKey: string; // e.g., '2026-W47'
  audioDiarioCount: number; // 0..10
  devocionalesCount: number; // 0..3 (3 por semana = 12 mensuales)
  resumenLecturaDone: boolean;
  resumenLecturaTema: string;
  reunionSocialDone: boolean;
  diezmoDone?: boolean;
  memberUid?: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface WorkEvidence {
  id: string;
  leaderUid: string;
  title: string;
  category: EvidenceCategory;
  eventDate: string; // YYYY-MM-DD
  memberId: string; // 'GENERAL' or specific memberId
  lineName: string;
  description: string;
  imageDataUrl: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Invitation {
  code: string;
  issuerUid: string;
  issuerName: string;
  issuerUplineUids: string[];
  memberId: string;
  memberName: string;
  lineName: string;
  leadershipLevel: LeadershipLevel;
  branch: string;
  claimedByUid: string;
  branchId?: string;
  branchCodePrefix?: string;
  generalPastorUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type FilialStatus = 'Pendiente' | 'Activa' | 'Inactiva';

export interface FilialBranch {
  id: string;
  generalPastorUid: string;
  generalPastorName: string;
  branchName: string;
  pastorName: string;
  cityOrZone: string;
  notes: string;
  branchCodePrefix: string; // e.g. 'F01'
  branchInviteCode: string; // e.g. 'FIL-8K2P9Q'
  filialPastorUid: string;
  status: FilialStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface BranchInvitation {
  code: string; // FIL-XXXXXX
  branchId: string;
  branchName: string;
  branchCodePrefix: string; // e.g. 'F01'
  pastorName: string;
  generalPastorUid: string;
  generalPastorName: string;
  claimedByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MonthClosure {
  id: string;
  pastorUid: string;
  pastorName: string;
  pastorLevel: 'Pastor de Filial' | 'Pastor';
  monthKey: string; // YYYY-MM
  closed: boolean;
  closedAt: Timestamp;
  updatedAt: Timestamp;
}

export interface OfferingRecord {
  id: string;
  leaderUid: string;
  leaderName: string;
  leaderLevel: LeadershipLevel;
  lineName: string;
  branch: string;
  amount: number;
  category: OfferingCategory;
  offeringDate: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  notes: string;
  uplineUids?: string[];
  branchId?: string;
  generalPastorUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FundDistributionPercentages {
  ahorroGeneral: number;
  ayudaSocial: number;
  proyectosInfraestructura: number;
  lideresPastorales: number;
  pastorYFilial: number;
}

export interface FundDistributionSettings extends FundDistributionPercentages {
  pastorUid: string;
  updatedAt?: Timestamp;
}

export interface LeaderMonthlyPayout {
  id: string;
  pastorUid: string;
  memberId: string;
  memberUid: string;
  monthKey: string; // YYYY-MM
  leadershipLevel: LeadershipLevel;
  levelPct: number;
  shareOfLevelPct: number;
  effectiveFundPct: number;
  amount: number;
  leadersInLevelCount: number;
  updatedAt: Timestamp;
}

export interface MonthlyFundPool {
  id: string; // `${pastorUid}_${monthKey}`
  pastorUid: string;
  monthKey: string; // YYYY-MM
  lineLeaderPct: number;
  lineLeaderPool: number;
  lineLeaderCount: number;
  pastoralLeaderPct: number;
  pastoralLeaderPool: number;
  pastoralLeaderCount: number;
  updatedAt: Timestamp;
}

export const DEFAULT_FUND_DISTRIBUTION: FundDistributionPercentages = {
  pastorYFilial: 35,
  lideresPastorales: 20,
  proyectosInfraestructura: 20,
  ahorroGeneral: 15,
  ayudaSocial: 10,
};

export interface SponsorshipNode {
  member: NetworkMember;
  depth: number;
  children: SponsorshipNode[];
  totalDownline: number;
  completionPct: number;
}

export interface WorkReportLevelCount {
  level: LeadershipLevel;
  count: number;
}

export interface WorkReportLineSummary {
  lineName: string;
  totalMembers: number;
  activeMembers: number;
  avgPoints: number;
  audios: number;
  devocionales: number;
  resumenes: number;
  sociales: number;
  evidencias: number;
  diezmos?: number;
  offeringsTotal: number;
}

export interface WorkReportMemberDetail {
  memberId: string;
  fullName: string;
  lineName: string;
  sponsorName: string;
  status: MemberStatus;
  previousLevel: LeadershipLevel;
  finalLevel: LeadershipLevel;
  weeksLogged: number;
  audios: number;
  devocionales: number;
  resumenes: number;
  sociales: number;
  evidencias: number;
  diezmos?: number;
  totalPoints: number;
  monthlyOfferingAmount: number;
}

export interface WorkReportFundBucket {
  label: string;
  pct: number;
  amount: number;
}

export interface WorkReportFundLineTotal {
  lineName: string;
  total: number;
  count: number;
}

export interface WorkReportEvidenceCategoryCount {
  category: EvidenceCategory;
  count: number;
}

export interface WorkReportEvidenceItem {
  id: string;
  title: string;
  category: EvidenceCategory;
  eventDate: string;
  lineName: string;
  memberName: string;
}

export interface WorkReport {
  id: string;
  pastorUid: string;
  pastorName: string;
  pastorLevel: 'Pastor' | 'Pastor de Filial';
  branch: string;
  monthKey: string; // YYYY-MM
  monthClosed: boolean;
  structureSummary: {
    totalMembers: number;
    activeMembers: number;
    trackingMembers: number;
    inactiveMembers: number;
    frontlineCount: number;
    totalLines: number;
    levelCounts: WorkReportLevelCount[];
  };
  pillarsSummary: {
    avgQualificationPoints: number;
    avgWeeklyCompliancePct: number;
    totalAudios: number;
    totalDevocionales: number;
    totalResumenes: number;
    totalSociales: number;
    totalEvidencias: number;
    totalDiezmos?: number;
  };
  fundSummary: {
    totalOfferings: number;
    offeringsCount: number;
    distribution: FundDistributionPercentages;
    buckets: WorkReportFundBucket[];
    lineTotals: WorkReportFundLineTotal[];
  };
  linesBreakdown: WorkReportLineSummary[];
  memberDetails: WorkReportMemberDetail[];
  evidenceSummary: {
    totalCount: number;
    byCategory: WorkReportEvidenceCategoryCount[];
    items: WorkReportEvidenceItem[];
  };
  generatedAt: Timestamp;
  updatedAt: Timestamp;
}

export type NotificationType =
  | 'month_closure'
  | 'leader_announcement'
  | 'teaching_invite'
  | 'devotional_invite';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  senderUid: string;
  senderName: string;
  senderLevel: LeadershipLevel;
  recipientUid: string;
  recipientMemberId: string;
  lineName: string;
  title: string;
  message: string;
  monthKey: string; // YYYY-MM
  achievedLevel: string;
  monthlyPoints: number;
  read: boolean;
  teachingId?: string;
  devotionalId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type TeachingFileType = 'pdf' | 'pptx' | 'image' | 'blank';
export type TeachingStatus = 'Preparada' | 'En Vivo' | 'Finalizada';
export type WhiteboardTool = 'pointer' | 'pan' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'text';
export type PersistedStrokeTool = Exclude<WhiteboardTool, 'pointer' | 'pan'>;

export interface TeachingSession {
  id: string;
  hostUid: string;
  hostName: string;
  hostLevel: LeadershipLevel;
  branch: string;
  title: string;
  fileName: string;
  fileType: TeachingFileType;
  status: TeachingStatus;
  currentSlideIndex: number;
  totalSlides: number;
  allowDiscipleDraw: boolean;
  boardZoom?: number;
  boardScrollX?: number;
  boardScrollY?: number;
  pointerVisible: boolean;
  pointerX: number;
  pointerY: number;
  startedAtMs: number;
  notifiedCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface TeachingParticipant {
  id: string;
  teachingId: string;
  hostUid: string;
  participantUid: string;
  memberId: string;
  memberName: string;
  lineName: string;
  joinedAt: Timestamp;
}

export interface TeachingSlide {
  id: string;
  teachingId: string;
  hostUid: string;
  slideIndex: number;
  title: string;
  bodyText: string;
  imageDataUrl: string;
  createdAt: Timestamp;
}

export interface ParsedTeachingSlide {
  slideIndex: number;
  title: string;
  bodyText: string;
  imageDataUrl: string;
}

export interface TeachingStroke {
  id: string;
  teachingId: string;
  slideIndex: number;
  authorUid: string;
  authorName: string;
  tool: PersistedStrokeTool;
  color: string;
  width: number;
  pointsEncoded: string;
  text: string;
  createdAtMs: number;
  createdAt: Timestamp;
}

export const RELIGIOUS_EMOJIS = ['🙏', '✝️', '🕊️', '📖', '❤️', '🙌', '🔥', '✨'] as const;
export type ReligiousEmoji = (typeof RELIGIOUS_EMOJIS)[number];

export type VirtualDevotionalStatus = 'Preparado' | 'En Vivo' | 'Finalizado';
export type DevotionalStageMode = 'forum' | 'spotlight';
export type DevotionalQualificationRefType = 'role' | 'payout' | 'closure_notification';

export interface VirtualDevotional {
  id: string;
  hostUid: string;
  hostName: string;
  hostLevel: 'Líder Pastoral' | 'Pastor de Filial' | 'Pastor';
  branch: string;
  title: string;
  topic: string;
  status: VirtualDevotionalStatus;
  stageMode: DevotionalStageMode;
  activeStageUid: string;
  panelistUids: string[];
  allowPanelistSwap: boolean;
  allowViewerChat: boolean;
  qualificationRefType: DevotionalQualificationRefType;
  qualificationRefId: string;
  meetUrl?: string;
  startedAtMs: number;
  endedAtMs: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DevotionalPanelist {
  id: string; // uid
  devotionalId: string;
  hostUid: string;
  uid: string;
  name: string;
  level: LeadershipLevel;
  role: 'host' | 'panelist';
  sessionId: string;
  cameraOn: boolean;
  micOn: boolean;
  screenSharing: boolean;
  updatedAt: Timestamp;
}

export interface DevotionalPresence {
  id: string; // sessionId
  devotionalId: string;
  sessionId: string;
  uid: string;
  role: 'host' | 'panelist' | 'viewer';
  displayName: string;
  lastSeenMs: number;
  updatedAt: Timestamp;
}

export interface DevotionalAttendance {
  id: string;
  devotionalId: string;
  displayName: string;
  role: 'host' | 'panelist' | 'viewer';
  uid: string;
  source: 'web_publica' | 'plataforma';
  joinedAtMs: number;
  createdAt: Timestamp;
}

export function normalizeAttendeeKey(displayName: string): string {
  return displayName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export interface DevotionalMessage {
  id: string;
  devotionalId: string;
  kind: 'chat' | 'emoji';
  emoji: string;
  text: string;
  senderRole: 'host' | 'panelist' | 'viewer';
  senderName: string;
  senderSessionId: string;
  createdAtMs: number;
  createdAt: Timestamp;
}

export interface DevotionalSignal {
  id: string;
  devotionalId: string;
  fromSessionId: string;
  toSessionId: string;
  fromUid: string;
  fromRole: 'host' | 'panelist' | 'viewer';
  kind: 'offer' | 'answer' | 'ice';
  payload: string;
  createdAtMs: number;
  createdAt: Timestamp;
}

export type AppSection =
  | 'overview'
  | 'tree'
  | 'education'
  | 'members'
  | 'evidences'
  | 'teachings'
  | 'devotional'
  | 'branches'
  | 'fund'
  | 'reports'
  | 'profile';

/**
 * Computes ISO week string (YYYY-Www) for a given Date.
 */
export function getIsoWeekKey(date: Date = new Date()): string {
  const temp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((temp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Returns the exact number of ISO 8601 weeks in a given year (52 or 53), using pure UTC math.
 * In ISO 8601, December 28 always falls in the last week of its year.
 */
export function getIsoWeeksInYear(year: number): number {
  const temp = new Date(Date.UTC(year, 11, 28));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  return Math.ceil(((temp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function getRecentWeekKeys(count: number = 6, baseDate: Date = new Date()): string[] {
  const weeks: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - i * 7);
    const key = getIsoWeekKey(d);
    if (!weeks.includes(key)) {
      weeks.push(key);
    }
  }
  return weeks;
}

/**
 * Returns all ISO weeks of the current ISO year (e.g. 2026-W53 down to 2026-W01)
 * plus any trailing prior-year weeks from the last 6 weeks for smooth year transitions.
 */
export function getAvailableWeekKeys(date: Date = new Date()): string[] {
  const currentKey = getIsoWeekKey(date);
  const currentYear = Number(currentKey.split('-W')[0]) || date.getFullYear();
  const totalWeeks = getIsoWeeksInYear(currentYear);
  const weekSet = new Set<string>();

  for (let w = totalWeeks; w >= 1; w--) {
    weekSet.add(`${currentYear}-W${String(w).padStart(2, '0')}`);
  }
  for (const rk of getRecentWeekKeys(6, date)) {
    weekSet.add(rk);
  }
  return Array.from(weekSet).sort((a, b) => b.localeCompare(a));
}

export function formatWeekLabel(weekKey: string): string {
  const parts = weekKey.split('-W');
  if (parts.length !== 2) return weekKey;
  return `Semana ${parts[1]} · ${parts[0]}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes weighted Educational Model compliance (0-100) for a WeeklyProgress record.
 * Each of the 4 pillars contributes 25%:
 * - Audio Diario: (audioDiarioCount / 7) * 25
 * - Devocionales Virtuales: (devocionalesCount / 3) * 25 (3 por semana)
 * - Resumen de Lectura Semanal: resumenLecturaDone ? 25 : 0
 * - Reunión Social Semanal: reunionSocialDone ? 25 : 0
 */
export function calculateProgressPct(progress?: WeeklyProgress | null): number {
  if (!progress) return 0;
  const audioScore = Math.min(progress.audioDiarioCount, 7) / 7;
  const devScore = Math.min(progress.devocionalesCount, 3) / 3;
  const readingScore = progress.resumenLecturaDone ? 1 : 0;
  const socialScore = progress.reunionSocialDone ? 1 : 0;
  return Math.round(((audioScore + devScore + readingScore + socialScore) / 4) * 100);
}

/**
 * Computes monthly Educational Model compliance (0-100) across the 4 educational pillars
 * against MONTHLY_TARGETS (30 audios, 12 devocionales, 4 resúmenes, 4 reuniones sociales).
 * Each pillar contributes 25%.
 */
export function calculateMonthlyEducationalPct(counts: {
  audios: number;
  devocionales: number;
  resumenes: number;
  sociales: number;
}): number {
  const audioScore = Math.min(1, Math.max(0, counts.audios) / MONTHLY_TARGETS.AUDIOS);
  const devScore = Math.min(1, Math.max(0, counts.devocionales) / MONTHLY_TARGETS.DEVOCIONALES);
  const readingScore = Math.min(1, Math.max(0, counts.resumenes) / MONTHLY_TARGETS.RESUMENES);
  const socialScore = Math.min(
    1,
    Math.max(0, counts.sociales) / MONTHLY_TARGETS.REUNIONES_SOCIALES
  );
  return Math.round(((audioScore + devScore + readingScore + socialScore) / 4) * 100);
}

export function getComplianceStatus(pct: number): {
  label: string;
  textClass: string;
  barClass: string;
} {
  if (pct >= 80) {
    return {
      label: 'En Meta',
      textClass: 'text-emerald-700',
      barClass: 'bg-emerald-600',
    };
  }
  if (pct >= 50) {
    return {
      label: 'En Progreso',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-600',
    };
  }
  return {
    label: 'Requiere Atención',
    textClass: 'text-red-700',
    barClass: 'bg-red-600',
  };
}

// Niveles pastorales exentos de calificación mensual por puntos
export const EXEMPT_LEADERSHIP_LEVELS: readonly LeadershipLevel[] = [
  'Pastor de Filial',
  'Pastor',
];

export function isExemptLeadershipLevel(level: LeadershipLevel): boolean {
  return level === 'Pastor de Filial' || level === 'Pastor';
}

export function formatLeadershipLevelLabel(level: LeadershipLevel): string {
  return level === 'Pastor' ? 'Pastor General' : level;
}

export const WEEKLY_TARGETS = {
  AUDIOS: 7,
  DEVOCIONALES: 3,
  RESUMENES: 1,
  REUNIONES_SOCIALES: 1,
} as const;

export const MONTHLY_TARGETS = {
  AUDIOS: 30,
  DEVOCIONALES: 12,
  RESUMENES: 4,
  REUNIONES_SOCIALES: 4,
  EVIDENCIAS: 4,
  DIEZMOS: 1,
  MAX_POINTS: 100,
} as const;

export interface QualificationTier {
  level: LeadershipLevel;
  minPoints: number;
  maxPoints: number;
  pctRange: string;
  summary: string;
}

// Escalafón mensual de calificación (80% modelo educativo + 10% evidencias fotográficas + 10% Diezmo = 100 pts)
export const QUALIFICATION_TIERS: QualificationTier[] = [
  {
    level: 'Oyente',
    minPoints: 0,
    maxPoints: 29,
    pctRange: '0% – 29%',
    summary: 'Etapa inicial de acercamiento e inicio de hábitos.',
  },
  {
    level: 'Miembro',
    minPoints: 30,
    maxPoints: 54,
    pctRange: '30% – 54%',
    summary: 'Participación inicial en audios, devocionales virtuales y diezmo mensual.',
  },
  {
    level: 'Discípulo',
    minPoints: 55,
    maxPoints: 74,
    pctRange: '55% – 74%',
    summary: 'Constancia en pilares educativos del mes, registro inicial de fotos y diezmo.',
  },
  {
    level: 'Líder de Línea',
    minPoints: 75,
    maxPoints: 89,
    pctRange: '75% – 89%',
    summary: 'Alto cumplimiento hacia 30 audios, 12 devocionales, 4 resúmenes, 4 sociales, 4 fotos y diezmo mensual.',
  },
  {
    level: 'Líder Pastoral',
    minPoints: 90,
    maxPoints: 100,
    pctRange: '90% – 100%',
    summary: 'Excelencia mensual completa (80% pilares educativos + 10% 4 fotos + 10% Diezmo del mes).',
  },
];

export function calculateMonthlyQualificationPoints(counts: {
  audios: number;
  devocionales: number;
  resumenes: number;
  sociales: number;
  evidencias: number;
  diezmos?: number;
}): {
  totalPoints: number;
  audioPts: number;
  devPts: number;
  readingPts: number;
  socialPts: number;
  evidencePts: number;
  diezmoPts: number;
} {
  const audioRaw = Math.min(1, Math.max(0, counts.audios) / MONTHLY_TARGETS.AUDIOS) * 20;
  const devRaw = Math.min(1, Math.max(0, counts.devocionales) / MONTHLY_TARGETS.DEVOCIONALES) * 20;
  const readingRaw = Math.min(1, Math.max(0, counts.resumenes) / MONTHLY_TARGETS.RESUMENES) * 20;
  const socialRaw =
    Math.min(1, Math.max(0, counts.sociales) / MONTHLY_TARGETS.REUNIONES_SOCIALES) * 20;
  const evidenceRaw =
    Math.min(1, Math.max(0, counts.evidencias) / MONTHLY_TARGETS.EVIDENCIAS) * 10;
  const diezmoRaw =
    Math.max(0, counts.diezmos ?? 0) >= MONTHLY_TARGETS.DIEZMOS ? 10 : 0;

  return {
    totalPoints: Math.round(audioRaw + devRaw + readingRaw + socialRaw + evidenceRaw + diezmoRaw),
    audioPts: Math.round(audioRaw * 10) / 10,
    devPts: Math.round(devRaw * 10) / 10,
    readingPts: Math.round(readingRaw * 10) / 10,
    socialPts: Math.round(socialRaw * 10) / 10,
    evidencePts: Math.round(evidenceRaw * 10) / 10,
    diezmoPts: diezmoRaw,
  };
}

export function getQualifiedLevelFromMonthlyPoints(monthlyPoints: number): LeadershipLevel {
  if (monthlyPoints >= 90) return 'Líder Pastoral';
  if (monthlyPoints >= 75) return 'Líder de Línea';
  if (monthlyPoints >= 55) return 'Discípulo';
  if (monthlyPoints >= 30) return 'Miembro';
  return 'Oyente';
}

export function getNextTierTarget(monthlyPoints: number): {
  nextLevel: LeadershipLevel | null;
  pointsRemaining: number;
  targetPoints: number;
} {
  if (monthlyPoints >= 90) {
    return { nextLevel: null, pointsRemaining: 0, targetPoints: 100 };
  }
  if (monthlyPoints >= 75) {
    return {
      nextLevel: 'Líder Pastoral',
      pointsRemaining: 90 - monthlyPoints,
      targetPoints: 90,
    };
  }
  if (monthlyPoints >= 55) {
    return {
      nextLevel: 'Líder de Línea',
      pointsRemaining: 75 - monthlyPoints,
      targetPoints: 75,
    };
  }
  if (monthlyPoints >= 30) {
    return {
      nextLevel: 'Discípulo',
      pointsRemaining: 55 - monthlyPoints,
      targetPoints: 55,
    };
  }
  return {
    nextLevel: 'Miembro',
    pointsRemaining: 30 - monthlyPoints,
    targetPoints: 30,
  };
}

/**
 * Converts an ISO week string (YYYY-Www) into its representative YYYY-MM month key (using Thursday of that ISO week).
 */
export function getMonthKeyFromWeekKey(weekKey: string): string {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) return getCurrentMonthKey();
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const thursday = new Date(jan4);
  thursday.setUTCDate(jan4.getUTCDate() - jan4Day + 4 + (week - 1) * 7);
  const y = thursday.getUTCFullYear();
  const m = String(thursday.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getPreviousMonthKey(monthKey: string = getCurrentMonthKey()): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const now = new Date();
    return getCurrentMonthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  return getCurrentMonthKey(new Date(year, month - 2, 1));
}

export function getRecentMonthKeys(count: number = 4): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = getCurrentMonthKey(d);
    if (!months.includes(key)) months.push(key);
  }
  return months;
}

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const name = SPANISH_MONTHS[monthIdx] || parts[1];
  return `${name} ${year}`;
}

const CURRENCY_FORMATTER = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return CURRENCY_FORMATTER.format(safe);
}

export interface LeaderOfferingTier {
  level: LeadershipLevel;
  defaultPct: number;
  description: string;
}

export const LEADERSHIP_POOL_WEIGHTS: Record<LeadershipLevel, number> = {
  Oyente: 0,
  Miembro: 0,
  Discípulo: 0,
  'Líder de Línea': 0.4, // 40% del 20% = 8% del Fondo General
  'Líder Pastoral': 0.6, // 60% del 20% = 12% del Fondo General
  'Pastor de Filial': 1, // Comparte el fondo superior pastorYFilial (35%)
  Pastor: 1, // Comparte el fondo superior pastorYFilial (35%)
};

export const LEADER_OFFERING_TIERS: LeaderOfferingTier[] = [
  {
    level: 'Oyente',
    defaultPct: 0,
    description: 'Etapa inicial de aprendizaje; sus aportes fortalecen el Fondo General DDL.',
  },
  {
    level: 'Miembro',
    defaultPct: 0,
    description: 'Etapa de formación básica; aún no percibe porcentaje de ofrenda.',
  },
  {
    level: 'Discípulo',
    defaultPct: 0,
    description: 'Etapa de consolidación educativa; aún no percibe porcentaje de ofrenda.',
  },
  {
    level: 'Líder de Línea',
    defaultPct: 8,
    description: '40% del fondo de liderazgo (8% del Fondo General DDL).',
  },
  {
    level: 'Líder Pastoral',
    defaultPct: 12,
    description: '60% del fondo de liderazgo (12% del Fondo General DDL).',
  },
  {
    level: 'Pastor de Filial',
    defaultPct: DEFAULT_FUND_DISTRIBUTION.pastorYFilial,
    description: 'Porcentaje superior asignado exclusivamente al Pastor de Filial en el fondo propio de su filial (35%).',
  },
  {
    level: 'Pastor',
    defaultPct: DEFAULT_FUND_DISTRIBUTION.pastorYFilial,
    description: 'Porcentaje superior asignado exclusivamente al Pastor General en el fondo de la Sede Central (35%).',
  },
];

export function getLeaderOfferingPercentage(
  level: LeadershipLevel,
  distributionOrPastorPct?: FundDistributionPercentages | number
): number {
  const pastorPct =
    typeof distributionOrPastorPct === 'number'
      ? distributionOrPastorPct
      : distributionOrPastorPct?.pastorYFilial;
  const leadershipPoolPct =
    typeof distributionOrPastorPct === 'object' && distributionOrPastorPct !== null
      ? distributionOrPastorPct.lideresPastorales
      : DEFAULT_FUND_DISTRIBUTION.lideresPastorales;

  if (level === 'Pastor' || level === 'Pastor de Filial') {
    return typeof pastorPct === 'number' && Number.isFinite(pastorPct)
      ? pastorPct
      : DEFAULT_FUND_DISTRIBUTION.pastorYFilial;
  }

  const safePool =
    typeof leadershipPoolPct === 'number' && Number.isFinite(leadershipPoolPct)
      ? Math.max(0, leadershipPoolPct)
      : DEFAULT_FUND_DISTRIBUTION.lideresPastorales;
  const weight = LEADERSHIP_POOL_WEIGHTS[level] ?? 0;
  return Math.round(safePool * weight * 100) / 100;
}

/**
 * Pastor General (Sede Central) y Pastor de Filial (su propia filial independiente)
 * administran cada uno su propio Fondo General DDL por separado, sin dividir entre sí.
 */
export function getLeadersSharingLevelCount(
  level: LeadershipLevel,
  countsByLevel: Map<LeadershipLevel, number>
): number {
  if (level === 'Pastor') {
    return countsByLevel.get('Pastor') || 0;
  }
  if (level === 'Pastor de Filial') {
    return countsByLevel.get('Pastor de Filial') || 0;
  }
  return countsByLevel.get(level) || 0;
}

/**
 * Computes the pooled offering and per-leader split for a given leadership level.
 * E.g. if totalGeneral = $500, levelPct = 8% (Líder Pastoral = 40% of 20%), and leadersInLevel = 2:
 * - poolAmount = $40.00
 * - perLeaderAmount = $20.00
 * - shareOfLevelPct = 50% (50% of that 8%)
 * - effectiveFundPct = 4% (of totalGeneral)
 */
export function calculateLevelOfferingAllocation(params: {
  totalGeneral: number;
  levelPct: number;
  leadersInLevelCount: number;
}): {
  poolAmount: number;
  perLeaderAmount: number;
  shareOfLevelPct: number;
  effectiveFundPct: number;
} {
  const totalGeneral = Math.max(0, Number(params.totalGeneral) || 0);
  const levelPct = Math.max(0, Number(params.levelPct) || 0);
  const count = Math.max(0, Math.floor(Number(params.leadersInLevelCount) || 0));

  const poolAmount = Math.round(((totalGeneral * levelPct) / 100) * 100) / 100;
  if (count <= 0 || levelPct <= 0) {
    return {
      poolAmount,
      perLeaderAmount: 0,
      shareOfLevelPct: 0,
      effectiveFundPct: 0,
    };
  }

  const perLeaderAmount = Math.round((poolAmount / count) * 100) / 100;
  const shareOfLevelPct = Math.round((100 / count) * 10) / 10;
  const effectiveFundPct = Math.round((levelPct / count) * 10) / 10;

  return {
    poolAmount,
    perLeaderAmount,
    shareOfLevelPct,
    effectiveFundPct,
  };
}

export function getMemberTestOverrideExpiryMs(member: NetworkMember): number {
  const dur = Number(member.levelOverrideDurationMin || 0);
  if (dur !== 1 && dur !== 3 && dur !== 5) return 0;
  if (member.levelOverrideStartedAt && typeof member.levelOverrideStartedAt.toMillis === 'function') {
    return member.levelOverrideStartedAt.toMillis() + dur * 60_000;
  }
  return Number(member.levelOverrideExpiresAtMs || 0);
}

export function isMemberTestOverrideConfigured(member: NetworkMember): boolean {
  const dur = Number(member.levelOverrideDurationMin || 0);
  return (dur === 1 || dur === 3 || dur === 5) && getMemberTestOverrideExpiryMs(member) > 0;
}

export function getMemberTestOverrideRemainingMs(
  member: NetworkMember,
  nowMs: number = Date.now()
): number {
  const expiryMs = getMemberTestOverrideExpiryMs(member);
  if (expiryMs <= 0) return 0;
  return Math.max(0, expiryMs - nowMs);
}

export function formatRemainingCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeMemberMonthlyQualifiedLevel(params: {
  member: NetworkMember;
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  monthKey?: string;
  archivedEvidenceCount?: number;
}): { level: LeadershipLevel; totalPoints: number } {
  const monthKey = params.monthKey ?? getCurrentMonthKey();
  const seenWeekKeys = new Set<string>();
  let audios = 0;
  let devocionales = 0;
  let resumenes = 0;
  let sociales = 0;
  let diezmos = 0;

  for (const l of params.progressLogs) {
    if (l.memberId !== params.member.id) continue;
    if (getMonthKeyFromWeekKey(l.weekKey) !== monthKey) continue;
    if (seenWeekKeys.has(l.weekKey)) continue;
    seenWeekKeys.add(l.weekKey);
    audios += l.audioDiarioCount;
    devocionales += l.devocionalesCount;
    if (l.resumenLecturaDone) resumenes += 1;
    if (l.reunionSocialDone) sociales += 1;
    if (l.diezmoDone) diezmos += 1;
  }

  const seenEvIds = new Set<string>();
  for (const ev of params.evidences) {
    if (ev.eventDate.slice(0, 7) !== monthKey) continue;
    const matches =
      ev.memberId === params.member.id ||
      (!params.member.linkedUid &&
        ev.memberId === 'GENERAL' &&
        ev.leaderUid === params.member.leaderUid) ||
      (Boolean(params.member.linkedUid) &&
        ev.memberId === 'GENERAL' &&
        ev.leaderUid === params.member.linkedUid);
    if (matches) seenEvIds.add(ev.id);
  }

  const effectiveEvidencias =
    seenEvIds.size > 0 ? seenEvIds.size : Math.max(0, Number(params.archivedEvidenceCount) || 0);

  const pts = calculateMonthlyQualificationPoints({
    audios,
    devocionales,
    resumenes,
    sociales,
    evidencias: effectiveEvidencias,
    diezmos,
  });

  return {
    level: getQualifiedLevelFromMonthlyPoints(pts.totalPoints),
    totalPoints: pts.totalPoints,
  };
}

export function resolveMemberEffectiveLevelForMonth(params: {
  member: NetworkMember;
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  monthKey?: string;
  archivedEvidenceCount?: number;
}): {
  level: LeadershipLevel;
  monthlyLevel: LeadershipLevel;
  totalPoints: number;
  isTestActive: boolean;
  isExempt: boolean;
} {
  const monthKey = params.monthKey ?? getCurrentMonthKey();
  const isExempt = isExemptLeadershipLevel(params.member.leadershipLevel);
  const isTestActive =
    isMemberTestOverrideConfigured(params.member) && monthKey === getCurrentMonthKey();
  const monthly = computeMemberMonthlyQualifiedLevel({
    member: params.member,
    progressLogs: params.progressLogs,
    evidences: params.evidences,
    monthKey,
    archivedEvidenceCount: params.archivedEvidenceCount,
  });
  const level: LeadershipLevel =
    isExempt || isTestActive ? params.member.leadershipLevel : monthly.level;
  return {
    level,
    monthlyLevel: monthly.level,
    totalPoints: monthly.totalPoints,
    isTestActive,
    isExempt,
  };
}

export interface VirtualDevotionalHostQualification {
  eligible: boolean;
  refType: DevotionalQualificationRefType;
  refId: string;
  prevMonthKey: string;
  reason: string;
}

export function resolveVirtualDevotionalHostQualification(params: {
  leader: LeaderProfile;
  ownMemberRecord?: NetworkMember | null;
  ownProgressLogs?: WeeklyProgress[];
  progressLogs?: WeeklyProgress[];
  evidences?: WorkEvidence[];
  receivedNotifications?: NotificationItem[];
  ownPayouts?: LeaderMonthlyPayout[];
  currentMonthKey?: string;
}): VirtualDevotionalHostQualification {
  const {
    leader,
    ownMemberRecord,
    ownProgressLogs = [],
    progressLogs = [],
    evidences = [],
    receivedNotifications = [],
    ownPayouts = [],
    currentMonthKey = getCurrentMonthKey(),
  } = params;

  const prevMonthKey = getPreviousMonthKey(currentMonthKey);

  if (isExemptLeadershipLevel(leader.leadershipLevel)) {
    return {
      eligible: true,
      refType: 'role',
      refId: leader.leadershipLevel,
      prevMonthKey,
      reason: `Habilitado por cargo pastoral (${formatLeadershipLevelLabel(leader.leadershipLevel)}).`,
    };
  }

  const prevClosureNotif = receivedNotifications.find(
    (n) =>
      n.type === 'month_closure' &&
      n.monthKey === prevMonthKey &&
      n.achievedLevel === 'Líder Pastoral'
  );
  if (prevClosureNotif) {
    return {
      eligible: true,
      refType: 'closure_notification',
      refId: prevClosureNotif.id,
      prevMonthKey,
      reason: `Habilitado por alcanzar Líder Pastoral en ${formatMonthLabel(prevMonthKey)}.`,
    };
  }

  const prevPayout = ownPayouts.find(
    (p) => p.monthKey === prevMonthKey && p.leadershipLevel === 'Líder Pastoral'
  );
  if (prevPayout) {
    return {
      eligible: true,
      refType: 'payout',
      refId: prevPayout.id,
      prevMonthKey,
      reason: `Habilitado por calificación Líder Pastoral en ${formatMonthLabel(prevMonthKey)}.`,
    };
  }

  if (ownMemberRecord) {
    const mergedLogsMap = new Map<string, WeeklyProgress>();
    for (const l of ownProgressLogs) mergedLogsMap.set(l.id, l);
    for (const l of progressLogs) mergedLogsMap.set(l.id, l);
    const prevCalc = computeMemberMonthlyQualifiedLevel({
      member: ownMemberRecord,
      progressLogs: Array.from(mergedLogsMap.values()),
      evidences,
      monthKey: prevMonthKey,
    });
    if (prevCalc.level === 'Líder Pastoral') {
      return {
        eligible: true,
        refType: 'role',
        refId: leader.leadershipLevel === 'Líder Pastoral' ? 'Líder Pastoral' : '',
        prevMonthKey,
        reason: `Habilitado por alcanzar Líder Pastoral (${prevCalc.totalPoints} pts) en ${formatMonthLabel(prevMonthKey)}.`,
      };
    }
  }

  const isOwnTestActive = Boolean(
    ownMemberRecord && isMemberTestOverrideConfigured(ownMemberRecord)
  );
  if (
    !isOwnTestActive &&
    (leader.leadershipLevel === 'Líder Pastoral' ||
      ownMemberRecord?.leadershipLevel === 'Líder Pastoral')
  ) {
    return {
      eligible: true,
      refType: 'role',
      refId: 'Líder Pastoral',
      prevMonthKey,
      reason: 'Habilitado por nivel oficial Líder Pastoral.',
    };
  }

  return {
    eligible: false,
    refType: 'role',
    refId: '',
    prevMonthKey,
    reason: `Solo Pastor General, Pastor de Filial o miembros que alcanzaron Líder Pastoral en ${formatMonthLabel(prevMonthKey)} pueden iniciar el Devocional Virtual.`,
  };
}
