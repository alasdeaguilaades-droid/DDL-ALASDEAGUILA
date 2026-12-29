import React, { useEffect, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import {
  ArrowRight,
  Check,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  Radio,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase/config';
import {
  claimBranchInvitationAndRegisterPastor,
  claimInvitationAndRegisterLeader,
  lookupBranchInvitationByCode,
  lookupInvitationByCode,
  recordDevotionalAttendance,
  subscribeToPublicLiveDevotionals,
} from '../firebase/ddlService';
import {
  BranchInvitation,
  Invitation,
  LeaderProfile,
  LeadershipLevel,
  normalizeGoogleMeetUrl,
  VALIDATION_LIMITS,
  VirtualDevotional,
} from '../types/ddl';
import { AccessibilityControls } from './AccessibilityControls';
import { VirtualDevotionalStage } from './views/VirtualDevotionalStage';

interface AuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  needsProfile: boolean;
  onProfileCreated: (profile: LeaderProfile) => void;
}

type AuthTab = 'login' | 'register';

function isAnyValidInviteFormat(code: string): boolean {
  return (
    VALIDATION_LIMITS.INVITE_CODE_REGEX.test(code) ||
    VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(code)
  );
}

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  authLoading,
  needsProfile,
  onProfileCreated,
}) => {
  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Registration form state (invitation-only)
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [branch, setBranch] = useState('');
  const [phone, setPhone] = useState('');
  const [ministryGoal, setMinistryGoal] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [verifiedInvite, setVerifiedInvite] = useState<Invitation | null>(null);
  const [verifiedBranchInvite, setVerifiedBranchInvite] = useState<BranchInvitation | null>(null);
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [publicLiveDevotionals, setPublicLiveDevotionals] = useState<VirtualDevotional[]>([]);
  const [watchingDevotionalId, setWatchingDevotionalId] = useState<string | null>(null);
  const [guestNameModalOpen, setGuestNameModalOpen] = useState(false);
  const [guestViewerName, setGuestViewerName] = useState<string>(() => {
    try {
      const saved = window.sessionStorage.getItem('ddl_guest_viewer_name')?.trim() || '';
      return saved.toLowerCase() === 'invitado' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [guestNameDraft, setGuestNameDraft] = useState<string>('');
  const [guestNameError, setGuestNameError] = useState<string | null>(null);
  const [guestAttendanceLoggedId, setGuestAttendanceLoggedId] = useState<string | null>(null);

  const hasVerifiedCode = Boolean(verifiedInvite || verifiedBranchInvite);
  const activePublicDevotional = publicLiveDevotionals[0] || null;
  const safePublicMeetUrl = activePublicDevotional?.meetUrl
    ? normalizeGoogleMeetUrl(activePublicDevotional.meetUrl)
    : '';
  const cleanGuestDraft = guestNameDraft
    .trim()
    .slice(0, VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX);
  const isGuestDraftValid =
    cleanGuestDraft.length >= VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MIN &&
    cleanGuestDraft.toLowerCase() !== 'invitado';

  const commitGuestEntryAndLog = (cleanName: string, devId: string) => {
    setGuestViewerName(cleanName);
    setGuestNameError(null);
    setGuestAttendanceLoggedId(devId);
    try {
      window.sessionStorage.setItem('ddl_guest_viewer_name', cleanName);
    } catch {
      // Ignore storage errors
    }
    void recordDevotionalAttendance({
      devotionalId: devId,
      displayName: cleanName,
      role: 'viewer',
      uid: '',
      source: 'web_publica',
    });
    setGuestNameModalOpen(false);
    setWatchingDevotionalId(devId);
  };

  const handleOpenPublicDevotionalPrompt = () => {
    if (!activePublicDevotional) return;
    let initialDraft = guestViewerName.trim();
    if (!initialDraft) {
      try {
        const saved = window.sessionStorage.getItem('ddl_guest_viewer_name')?.trim() || '';
        if (saved.toLowerCase() !== 'invitado') initialDraft = saved;
      } catch {
        // Ignore storage errors
      }
    }
    setGuestNameDraft(initialDraft);
    setGuestNameError(null);
    setGuestNameModalOpen(true);
  };

  const handleConfirmGuestJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePublicDevotional) {
      setGuestNameModalOpen(false);
      return;
    }
    if (!isGuestDraftValid) {
      setGuestNameError(
        'Por favor escribe tu nombre (mínimo 2 caracteres) para entrar al devocional.'
      );
      return;
    }
    commitGuestEntryAndLog(cleanGuestDraft, activePublicDevotional.id);
  };

  useEffect(() => {
    if (authLoading || firebaseUser) {
      setWatchingDevotionalId(null);
      setGuestNameModalOpen(false);
      return;
    }
    const unsub = subscribeToPublicLiveDevotionals(setPublicLiveDevotionals);
    return () => unsub();
  }, [authLoading, firebaseUser]);

  const verifyInviteCode = async (rawCode: string) => {
    const normalized = rawCode.trim().toUpperCase();
    setInviteError(null);
    if (!isAnyValidInviteFormat(normalized)) {
      setInviteError(
        'Formato inválido. Usa DDL-XXXXXX, el código de tu filial (ej. F01-XXXXXX) o FIL-XXXXXX para Pastor de Filial.'
      );
      return;
    }

    setCheckingInvite(true);
    try {
      if (VALIDATION_LIMITS.BRANCH_INVITE_CODE_REGEX.test(normalized)) {
        const bInv = await lookupBranchInvitationByCode(normalized);
        if (!bInv) {
          setInviteError('No se encontró ninguna filial asociada a ese código FIL.');
          return;
        }
        if (bInv.claimedByUid) {
          setInviteError('Este código de Pastor de Filial ya fue utilizado para vincular otra cuenta.');
          return;
        }
        if (firebaseUser && bInv.generalPastorUid === firebaseUser.uid) {
          setInviteError(
            'Este código pertenece a una filial administrada desde tu propia cuenta de Pastor General.'
          );
          return;
        }

        setVerifiedBranchInvite(bInv);
        setVerifiedInvite(null);
        setInviteCodeInput(bInv.code);
        if (!displayName.trim() || displayName.trim() === (firebaseUser?.displayName || '').trim()) {
          setDisplayName(bInv.pastorName);
        }
        setBranch(bInv.branchName);
        return;
      }

      const inv = await lookupInvitationByCode(normalized);
      if (!inv) {
        setInviteError('No se encontró ningún registro con ese código de invitación.');
        return;
      }
      if (inv.claimedByUid) {
        setInviteError('Este código ya fue utilizado para vincular otra cuenta.');
        return;
      }
      if (firebaseUser && inv.issuerUid === firebaseUser.uid) {
        setInviteError('Este código fue generado desde tu propia cuenta.');
        return;
      }

      setVerifiedInvite(inv);
      setVerifiedBranchInvite(null);
      setInviteCodeInput(inv.code);
      if (!displayName.trim() || displayName.trim() === (firebaseUser?.displayName || '').trim()) {
        setDisplayName(inv.memberName);
      }
      if (inv.branchId || !branch.trim()) {
        setBranch(inv.branch);
      }
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'No se pudo validar el código de invitación.'
      );
    } finally {
      setCheckingInvite(false);
    }
  };

  // Auto-validate pre-entered invitation code after signing in with Google
  useEffect(() => {
    if (
      firebaseUser &&
      needsProfile &&
      !hasVerifiedCode &&
      !checkingInvite &&
      !inviteError &&
      isAnyValidInviteFormat(inviteCodeInput.trim().toUpperCase())
    ) {
      void verifyInviteCode(inviteCodeInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser, needsProfile]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    if (activeTab === 'register') {
      const normalized = inviteCodeInput.trim().toUpperCase();
      if (!isAnyValidInviteFormat(normalized)) {
        setAuthError(
          'Para registrarte debes ingresar primero un código válido (DDL-XXXXXX, F01-XXXXXX o FIL-XXXXXX).'
        );
        return;
      }
      setInviteCodeInput(normalized);
    }

    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar el inicio de sesión.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Se cerró la ventana de acceso antes de completar el inicio de sesión.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Inténtalo nuevamente.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleClearInvite = () => {
    setVerifiedInvite(null);
    setVerifiedBranchInvite(null);
    setInviteCodeInput('');
    setInviteError(null);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFormError(null);

    if (!verifiedInvite && !verifiedBranchInvite) {
      setFormError(
        'El código de invitación es obligatorio. Solicita un código a tu discipulador o pastor.'
      );
      return;
    }

    const trimmedName = displayName.trim();
    const trimmedBranch = branch.trim();
    if (trimmedName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
      setFormError('Ingresa tu nombre completo (mínimo 2 caracteres).');
      return;
    }
    if (trimmedBranch.length < VALIDATION_LIMITS.BRANCH_MIN) {
      setFormError('Ingresa el nombre de tu filial o iglesia local.');
      return;
    }

    setSubmitting(true);
    try {
      const nowPlaceholder = {
        seconds: Math.floor(Date.now() / 1000),
        nanoseconds: 0,
      } as LeaderProfile['createdAt'];

      if (verifiedBranchInvite) {
        const linked = await claimBranchInvitationAndRegisterPastor({
          uid: firebaseUser.uid,
          displayName: trimmedName,
          branch: trimmedBranch,
          ministryGoal: ministryGoal.trim(),
          photoURL: firebaseUser.photoURL || '',
          email: firebaseUser.email || '',
          phone: phone.trim(),
          invitationCode: verifiedBranchInvite.code,
        });

        onProfileCreated({
          uid: firebaseUser.uid,
          displayName: trimmedName,
          leadershipLevel: 'Pastor de Filial',
          branch: linked.branch,
          ministryGoal: ministryGoal.trim(),
          photoURL: firebaseUser.photoURL || '',
          uplineUids: [],
          branchId: linked.branchId,
          branchCodePrefix: linked.branchCodePrefix,
          generalPastorUid: linked.generalPastorUid,
          branchInviteCode: linked.branchInviteCode,
          createdAt: nowPlaceholder,
          updatedAt: nowPlaceholder,
        });
        return;
      }

      if (!verifiedInvite) return;
      const initialLevel: LeadershipLevel = 'Oyente';
      const linked = await claimInvitationAndRegisterLeader({
        uid: firebaseUser.uid,
        displayName: trimmedName,
        branch: trimmedBranch,
        ministryGoal: ministryGoal.trim(),
        photoURL: firebaseUser.photoURL || '',
        email: firebaseUser.email || '',
        phone: phone.trim(),
        invitationCode: verifiedInvite.code,
      });

      onProfileCreated({
        uid: firebaseUser.uid,
        displayName: trimmedName,
        leadershipLevel: initialLevel,
        branch: linked.branch,
        ministryGoal: ministryGoal.trim(),
        photoURL: firebaseUser.photoURL || '',
        sponsorLeaderUid: linked.sponsorLeaderUid,
        linkedMemberId: linked.linkedMemberId,
        uplineUids: linked.uplineUids,
        ...(linked.branchId ? { branchId: linked.branchId } : {}),
        ...(linked.branchCodePrefix ? { branchCodePrefix: linked.branchCodePrefix } : {}),
        ...(linked.generalPastorUid ? { generalPastorUid: linked.generalPastorUid } : {}),
        createdAt: nowPlaceholder,
        updatedAt: nowPlaceholder,
      });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo completar el registro. Intenta nuevamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="h-5 w-44 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-72 bg-slate-100 rounded animate-pulse" />
          <div className="h-11 w-full bg-slate-200 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  // Step 2: Mandatory Invitation-Only Registration for New Accounts
  if (firebaseUser && needsProfile) {
    const isLockedBranchField = Boolean(verifiedBranchInvite || verifiedInvite?.branchId);

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
        <aside className="lg:w-[400px] xl:w-[440px] bg-[#0B1136] text-white p-8 lg:p-10 flex flex-col justify-between shrink-0">
          <div className="space-y-6">
            <div className="w-24 h-24 rounded-xl overflow-hidden border border-white/15 bg-[#0B1136]">
              <img
                src="/ddl-logo-sm.jpg"
                alt="DDL Alas de Águila AD"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-mono tracking-wider text-blue-200">
                DDL ALAS DE ÁGUILA AD
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Registro exclusivo con invitación
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                Para ingresar por primera vez debes validar el código entregado por tu discipulador
                o pastor (o tu código <strong className="font-mono text-white">FIL-XXXXXX</strong>{' '}
                si fuiste asignado como Pastor de Filial).
              </p>
            </div>
          </div>

          <div className="pt-8 border-t border-white/10 space-y-3">
            <div className="text-xs text-slate-300">
              Sesión iniciada como{' '}
              <span className="text-white font-medium">{firebaseUser.email}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setVerifiedInvite(null);
                setVerifiedBranchInvite(null);
                setInviteError(null);
                void signOut(auth);
              }}
              className="inline-flex items-center gap-2 text-xs text-blue-200 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Cerrar sesión / Cambiar de cuenta
            </button>
          </div>
        </aside>

        <main className="flex-1 flex items-center justify-center p-6 lg:p-12 overflow-y-auto">
          <form
            onSubmit={handleRegisterSubmit}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-6 lg:p-8 space-y-6"
          >
            <div className="border-b border-slate-200 pb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  Registro Obligatorio por Código de Invitación
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Nadie puede registrarse sin un código válido emitido desde la Sede Central o una
                  Filial autorizada.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline shrink-0 cursor-pointer"
              >
                Salir
              </button>
            </div>

            <AccessibilityControls
              variant="card"
              contextLabel="Registro por invitación"
            />

            {formError && (
              <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
                {formError}
              </div>
            )}

            {/* Mandatory Invitation Code Section */}
            <div className="pb-5 border-b border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="w-4 h-4 text-[#0B1136] shrink-0" />
                <span>1. Código de Invitación (Obligatorio)</span>
              </div>

              {verifiedBranchInvite ? (
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      Código {verifiedBranchInvite.code} verificado · Pastor de Filial
                    </div>
                    <div className="text-emerald-800">
                      Filial asignada: <strong>{verifiedBranchInvite.branchName}</strong> · Prefijo
                      exclusivo para tu filial:{' '}
                      <span className="font-mono font-semibold">
                        {verifiedBranchInvite.branchCodePrefix}-XXXXXX
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearInvite}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-900 border border-emerald-300 rounded-md hover:bg-emerald-100 self-start sm:self-auto shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cambiar código
                  </button>
                </div>
              ) : verifiedInvite ? (
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      Código {verifiedInvite.code} verificado · Vinculación lista
                    </div>
                    <div className="text-emerald-800">
                      Discipulador: {verifiedInvite.issuerName} · Línea: {verifiedInvite.lineName} ·{' '}
                      Iglesia/Filial: {verifiedInvite.branch}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearInvite}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-900 border border-emerald-300 rounded-md hover:bg-emerald-100 self-start sm:self-auto shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cambiar código
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      Ingresa y valida tu código <strong className="font-mono">DDL-XXXXXX</strong>{' '}
                      (Sede Central), <strong className="font-mono">F01-XXXXXX</strong> (miembro de
                      filial) o <strong className="font-mono">FIL-XXXXXX</strong> (Pastor de Filial).
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={12}
                      value={inviteCodeInput}
                      onChange={(e) => {
                        setInviteCodeInput(e.target.value.toUpperCase());
                        if (inviteError) setInviteError(null);
                      }}
                      placeholder="Ej. DDL-7X4M92 o FIL-8K2P9Q"
                      className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                    <button
                      type="button"
                      disabled={checkingInvite || !inviteCodeInput.trim()}
                      onClick={() => void verifyInviteCode(inviteCodeInput)}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {checkingInvite ? 'Validando...' : 'Validar código'}
                    </button>
                  </div>
                  {inviteError && <p className="text-xs text-red-700 font-medium">{inviteError}</p>}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700" htmlFor="reg-name">
                  Nombre completo
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  disabled={!hasVerifiedCode}
                  maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ej. Carlos Mendoza"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700" htmlFor="reg-branch">
                  Iglesia local o filial
                </label>
                <input
                  id="reg-branch"
                  type="text"
                  required
                  disabled={!hasVerifiedCode || isLockedBranchField}
                  maxLength={VALIDATION_LIMITS.BRANCH_MAX}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Ej. Sede Central AD"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            {/* Assigned Level Notice */}
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-slate-700">
                  {verifiedBranchInvite ? 'Cargo asignado en filial' : 'Nivel inicial de registro'}
                </span>
                <span className="font-semibold text-[#0B1136]">
                  {verifiedBranchInvite ? 'Pastor de Filial' : 'Oyente'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {verifiedBranchInvite ? (
                  <>
                    Tendrás tu propio espacio independiente para administrar tu filial, emitir
                    códigos exclusivos{' '}
                    <span className="font-mono font-semibold">
                      {verifiedBranchInvite.branchCodePrefix}-XXXXXX
                    </span>{' '}
                    y gestionar tu Fondo General DDL propio.
                  </>
                ) : (
                  <>
                    Todo nuevo miembro que se registra en la plataforma inicia con el nivel{' '}
                    <strong>Oyente</strong> y avanza mediante su calificación mensual o ajuste
                    pastoral.
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700" htmlFor="reg-phone">
                  Teléfono / WhatsApp (opcional)
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  disabled={!hasVerifiedCode}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+52 55 0000 0000"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700" htmlFor="reg-goal">
                  Meta ministerial del ciclo (opcional)
                </label>
                <input
                  id="reg-goal"
                  type="text"
                  disabled={!hasVerifiedCode}
                  maxLength={VALIDATION_LIMITS.MINISTRY_GOAL_MAX}
                  value={ministryGoal}
                  onChange={(e) => setMinistryGoal(e.target.value)}
                  placeholder="Ej. Completar mis audios y devocionales del mes"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-200">
              <button
                type="submit"
                disabled={submitting || !hasVerifiedCode}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {submitting
                  ? 'Registrando...'
                  : verifiedBranchInvite
                    ? 'Registrarme como Pastor de Filial'
                    : 'Completar Registro como Oyente'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </main>
      </div>
    );
  }

  // Public Guest Spectator Mode (strictly isolated from authenticated dashboard data)
  if (!firebaseUser && watchingDevotionalId) {
    const watchedDevotional =
      publicLiveDevotionals.find((d) => d.id === watchingDevotionalId) || activePublicDevotional;

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#0B1136] text-white border-b border-white/10 px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-[#0B1136]">
              <img
                src="/ddl-logo-sm.jpg"
                alt="DDL Alas de Águila AD"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">DDL Alas de Águila AD</div>
              <div className="text-[11px] text-blue-200 truncate">
                {guestViewerName ? `Espectador: ${guestViewerName}` : 'Invitado Espectador'} ·
                Devocional Virtual
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <AccessibilityControls
              variant="dark"
              contextLabel="Devocional Virtual en Vivo"
            />
            <button
              type="button"
              onClick={() => setWatchingDevotionalId(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Volver al portal
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <VirtualDevotionalStage
            devotionalId={watchedDevotional?.id || watchingDevotionalId}
            initialDevotional={watchedDevotional}
            mode="viewer"
            viewerUid=""
            initialDisplayName={guestViewerName || 'Invitado'}
            skipInitialAttendanceLog={
              guestAttendanceLoggedId === (watchedDevotional?.id || watchingDevotionalId)
            }
            onExit={() => setWatchingDevotionalId(null)}
          />
        </main>
      </div>
    );
  }

  // Step 1: Unauthenticated Sign-In / Invitation Registration Portal
  return (
    <div className="min-h-screen bg-slate-50 grid grid-cols-1 lg:grid-cols-12">
      <div className="lg:col-span-6 bg-[#0B1136] text-white flex flex-col justify-between p-8 lg:p-14">
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-semibold tracking-wide text-blue-200">
            ASAMBLEAS DE DIOS
          </span>
          <span className="text-xs font-mono text-slate-300">
            CENTRO DE LIDERAZGO DDL
          </span>
        </div>

        <div className="my-8 flex flex-col items-center text-center space-y-6">
          <div className="w-full max-w-sm aspect-square rounded-2xl overflow-hidden border border-white/10 shadow-2xl">
            <img
              src="/ddl-logo-md.jpg"
              alt="Emblema oficial DDL Alas de Águila Asambleas de Dios"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <p className="max-w-md text-sm text-slate-300 leading-relaxed">
            Plataforma estratégica para el seguimiento estadístico de discípulos, estructura de
            líneas discipulares, cumplimiento del modelo educativo y archivo de evidencias.
          </p>
        </div>

        <div className="border-t border-white/10 pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <span>Desarrollo de Discípulos y Líderes</span>
          <span>Audio Diario · Devocionales · Lectura · Reunión Social</span>
        </div>
      </div>

      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <AccessibilityControls
            variant="card"
            contextLabel="Acceso al Centro de Líderes"
          />

          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Acceso al Centro de Líderes
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Inicia sesión con tu cuenta registrada o regístrate usando un código de invitación
              emitido por tu discipulador o pastor.
            </p>
          </div>

          {/* Segmented Switcher: Iniciar Sesión vs Registro con Invitación */}
          <div
            className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Modo de acceso"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'login'}
              onClick={() => {
                setActiveTab('login');
                setAuthError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeTab === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Iniciar Sesión
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'register'}
              onClick={() => {
                setActiveTab('register');
                setAuthError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeTab === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Registrarme (Invitación)
            </button>
          </div>

          {authError && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {authError}
            </div>
          )}

          {activeTab === 'login' ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="w-full flex items-center justify-center gap-3 px-5 py-3 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                {signingIn ? 'Conectando...' : 'Iniciar sesión con Google'}
              </button>

              <div className="border-t border-slate-200 pt-4 space-y-2 text-xs text-slate-500">
                <p className="font-medium text-slate-700">Acceso exclusivo por invitación</p>
                <p className="leading-relaxed">
                  Si aún no tienes cuenta, selecciona la pestaña{' '}
                  <strong>Registrarme (Invitación)</strong> e ingresa tu código{' '}
                  <span className="font-mono">DDL-XXXXXX</span>, de filial (
                  <span className="font-mono">F01-XXXXXX</span>) o{' '}
                  <span className="font-mono">FIL-XXXXXX</span>.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-invite-code"
                  className="block text-xs font-medium text-slate-700"
                >
                  Código de invitación (obligatorio)
                </label>
                <input
                  id="login-invite-code"
                  type="text"
                  maxLength={12}
                  value={inviteCodeInput}
                  onChange={(e) => {
                    setInviteCodeInput(e.target.value.toUpperCase());
                    if (authError) setAuthError(null);
                  }}
                  placeholder="Ej. DDL-7X4M92 o FIL-8K2P9Q"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="w-full flex items-center justify-center gap-3 px-5 py-3 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                {signingIn ? 'Conectando...' : 'Continuar con Google para Registrarme'}
              </button>

              <div className="border-t border-slate-200 pt-4 space-y-1.5 text-xs text-slate-500">
                <p className="font-medium text-slate-700">Registro por invitación o Filial</p>
                <p className="leading-relaxed">
                  Los nuevos miembros ingresan como <strong>Oyente</strong> con el código de su
                  líder; los pastores asignados de filial ingresan con su código{' '}
                  <span className="font-mono">FIL-XXXXXX</span>.
                </p>
              </div>
            </div>
          )}

          {/* Public Guest Virtual Devotional Button */}
          <div className="border-t border-slate-200 pt-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Radio
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activePublicDevotional ? 'text-red-600 animate-pulse' : 'text-slate-400'
                  }`}
                />
                {activePublicDevotional ? 'Transmisión en vivo disponible' : 'Devocional Virtual'}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {activePublicDevotional ? 'En Vivo ahora' : 'Sin transmisión activa'}
              </span>
            </div>

            <button
              type="button"
              disabled={!activePublicDevotional}
              onClick={handleOpenPublicDevotionalPrompt}
              className={`w-full flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                activePublicDevotional
                  ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800 cursor-pointer'
                  : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
            >
              <Video className="w-4 h-4 shrink-0" />
              <span>VER Devocional Virtual</span>
            </button>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {activePublicDevotional
                ? activePublicDevotional.meetUrl
                  ? `"${activePublicDevotional.title}" con ${activePublicDevotional.hostName}. Al entrar se te pedirá tu nombre para registrar tu asistencia y abrir Google Meet con un toque.`
                  : `"${activePublicDevotional.title}" con ${activePublicDevotional.hostName}. Al entrar se te pedirá tu nombre para identificarte en el chat y reacciones.`
                : 'Este botón se habilitará automáticamente cuando comience la transmisión en vivo del Devocional Virtual.'}
            </p>
          </div>
        </div>
      </div>

      {/* Modal: Guest Name Prompt before entering Public Live Devotional */}
      {guestNameModalOpen && activePublicDevotional && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-name-modal-title"
          onClick={() => setGuestNameModalOpen(false)}
        >
          <form
            onSubmit={handleConfirmGuestJoin}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#0B1136] text-white flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  <Radio className="w-3.5 h-3.5 text-red-400 animate-pulse shrink-0" />
                  En Vivo ahora
                </div>
                <h2 id="guest-name-modal-title" className="text-base font-bold leading-tight">
                  Ingresa tu nombre para unirte
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setGuestNameModalOpen(false)}
                className="p-1 text-blue-200 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Para entrar a{' '}
                <strong className="text-slate-900">&ldquo;{activePublicDevotional.title}&rdquo;</strong>{' '}
                escribe tu nombre.{' '}
                {activePublicDevotional.meetUrl
                  ? 'Así quedará registrada tu asistencia antes de abrir Google Meet, y sabremos quién está conectado en el chat y reacciones.'
                  : 'Así el anfitrión y los panelistas sabrán quién está conectado cuando envíes un saludo o una reacción.'}
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="public-devotional-guest-name"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Tu nombre y apellido <span className="text-red-600">*</span>
                </label>
                <input
                  id="public-devotional-guest-name"
                  type="text"
                  autoFocus
                  autoComplete="name"
                  maxLength={VALIDATION_LIMITS.DEVOTIONAL_DISPLAY_NAME_MAX}
                  value={guestNameDraft}
                  onChange={(e) => {
                    setGuestNameDraft(e.target.value);
                    if (guestNameError) setGuestNameError(null);
                  }}
                  placeholder="Ej. María López"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
                {guestNameError && (
                  <p className="text-xs font-medium text-red-700">{guestNameError}</p>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setGuestNameModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              {safePublicMeetUrl && isGuestDraftValid ? (
                <a
                  href={safePublicMeetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    commitGuestEntryAndLog(cleanGuestDraft, activePublicDevotional.id)
                  }
                  className="touch-manipulation inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  <Video className="w-4 h-4 shrink-0" />
                  Entrar a Google Meet
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              ) : (
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  <Video className="w-4 h-4 shrink-0" />
                  {safePublicMeetUrl ? 'Entrar a Google Meet' : 'Entrar al Devocional'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
