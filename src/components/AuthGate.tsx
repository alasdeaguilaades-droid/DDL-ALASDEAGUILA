import React, { useEffect, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, Check, KeyRound, Lock, LogOut, ShieldCheck, X } from 'lucide-react';
import { auth, googleProvider } from '../firebase/config';
import {
  claimInvitationAndRegisterLeader,
  lookupInvitationByCode,
} from '../firebase/ddlService';
import {
  Invitation,
  LeaderProfile,
  LeadershipLevel,
  VALIDATION_LIMITS,
} from '../types/ddl';

interface AuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  needsProfile: boolean;
  onProfileCreated: (profile: LeaderProfile) => void;
}

type AuthTab = 'login' | 'register';

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  authLoading,
  needsProfile,
  onProfileCreated,
}) => {
  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Registration form state (invitation-only, always starts as Oyente)
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [branch, setBranch] = useState('');
  const [phone, setPhone] = useState('');
  const [ministryGoal, setMinistryGoal] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [verifiedInvite, setVerifiedInvite] = useState<Invitation | null>(null);
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const verifyInviteCode = async (rawCode: string) => {
    const normalized = rawCode.trim().toUpperCase();
    setInviteError(null);
    if (!VALIDATION_LIMITS.INVITE_CODE_REGEX.test(normalized)) {
      setInviteError('Formato inválido. El código debe tener la forma DDL-XXXXXX.');
      return;
    }

    setCheckingInvite(true);
    try {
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
      setInviteCodeInput(inv.code);
      if (!displayName.trim() || displayName.trim() === (firebaseUser?.displayName || '').trim()) {
        setDisplayName(inv.memberName);
      }
      if (!branch.trim()) {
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
      !verifiedInvite &&
      !checkingInvite &&
      !inviteError &&
      VALIDATION_LIMITS.INVITE_CODE_REGEX.test(inviteCodeInput.trim().toUpperCase())
    ) {
      void verifyInviteCode(inviteCodeInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser, needsProfile]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    if (activeTab === 'register') {
      const normalized = inviteCodeInput.trim().toUpperCase();
      if (!VALIDATION_LIMITS.INVITE_CODE_REGEX.test(normalized)) {
        setAuthError(
          'Para registrarte debes ingresar primero un código de invitación válido (formato DDL-XXXXXX).'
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
    setInviteCodeInput('');
    setInviteError(null);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFormError(null);

    if (!verifiedInvite) {
      setFormError(
        'El código de invitación es obligatorio. Solicita un código DDL-XXXXXX a tu discipulador o pastor.'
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

    const initialLevel: LeadershipLevel = 'Oyente';
    setSubmitting(true);
    try {
      const nowPlaceholder = {
        seconds: Math.floor(Date.now() / 1000),
        nanoseconds: 0,
      } as LeaderProfile['createdAt'];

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
        branch: trimmedBranch,
        ministryGoal: ministryGoal.trim(),
        photoURL: firebaseUser.photoURL || '',
        sponsorLeaderUid: linked.sponsorLeaderUid,
        linkedMemberId: linked.linkedMemberId,
        uplineUids: linked.uplineUids,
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
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
        <aside className="lg:w-[400px] xl:w-[440px] bg-[#0B1136] text-white p-8 lg:p-10 flex flex-col justify-between shrink-0">
          <div className="space-y-6">
            <div className="w-24 h-24 rounded-xl overflow-hidden border border-white/15 bg-[#0B1136]">
              <img
                src="/assets/aistudio/DDL_FONDO_GRUPO_Mesa_de_trabajo_1_5c6e9b1e.jpg"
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
                Para ingresar por primera vez debes validar el código de invitación entregado por tu
                discipulador o pastor. Todo nuevo miembro inicia en nivel{' '}
                <strong className="text-white">Oyente</strong>.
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
                  Nadie puede registrarse sin un código de invitación válido emitido por un líder o
                  pastor de la red.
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

              {verifiedInvite ? (
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      Código {verifiedInvite.code} verificado · Vinculación lista
                    </div>
                    <div className="text-emerald-800">
                      Discipulador: {verifiedInvite.issuerName} · Línea: {verifiedInvite.lineName} ·{' '}
                      Filial: {verifiedInvite.branch}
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
                      Esta cuenta aún no está registrada en DDL Alas de Águila AD. Ingresa y valida
                      tu código <strong className="font-mono">DDL-XXXXXX</strong> para habilitar tu
                      registro como <strong>Oyente</strong>.
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={10}
                      value={inviteCodeInput}
                      onChange={(e) => {
                        setInviteCodeInput(e.target.value.toUpperCase());
                        if (inviteError) setInviteError(null);
                      }}
                      placeholder="Ej. DDL-7X4M92"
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
                  disabled={!verifiedInvite}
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
                  disabled={!verifiedInvite}
                  maxLength={VALIDATION_LIMITS.BRANCH_MAX}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Ej. Sede Central AD"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            {/* Fixed Initial Level: Oyente */}
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-slate-700">Nivel inicial de registro</span>
                <span className="font-semibold text-[#0B1136]">Oyente</span>
              </div>
              <p className="text-xs text-slate-500">
                Todo nuevo miembro que se registra en la plataforma inicia con el nivel{' '}
                <strong>Oyente</strong> y avanza mediante su calificación mensual o ajuste
                pastoral.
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
                  disabled={!verifiedInvite}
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
                  disabled={!verifiedInvite}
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
                disabled={submitting || !verifiedInvite}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {submitting ? 'Registrando...' : 'Completar Registro como Oyente'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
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
              src="/assets/aistudio/DDL_FONDO_GRUPO_Mesa_de_trabajo_1_5c6e9b1e.jpg"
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
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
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
                  <strong>Registrarme (Invitación)</strong> e ingresa el código{' '}
                  <span className="font-mono">DDL-XXXXXX</span> de tu discipulador.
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
                  maxLength={10}
                  value={inviteCodeInput}
                  onChange={(e) => {
                    setInviteCodeInput(e.target.value.toUpperCase());
                    if (authError) setAuthError(null);
                  }}
                  placeholder="Ej. DDL-7X4M92"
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
                <p className="font-medium text-slate-700">Ingreso como Oyente</p>
                <p className="leading-relaxed">
                  Nadie puede registrarse sin código de invitación. Todo nuevo miembro ingresa con
                  el nivel <strong>Oyente</strong>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
