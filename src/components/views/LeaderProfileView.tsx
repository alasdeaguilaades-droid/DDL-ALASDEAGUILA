import React, { useEffect, useState } from 'react';
import { Check, FileText, LogOut, Save } from 'lucide-react';
import {
  formatLeadershipLevelLabel,
  isExemptLeadershipLevel,
  LeaderPrivateContact,
  LeaderProfile,
  LeadershipLevel,
  VALIDATION_LIMITS,
} from '../../types/ddl';

interface LeaderProfileViewProps {
  leader: LeaderProfile;
  privateContact: LeaderPrivateContact | null;
  emailFallback: string;
  onUpdateProfile: (data: {
    displayName: string;
    leadershipLevel: LeadershipLevel;
    branch: string;
    ministryGoal: string;
    phone: string;
    email: string;
  }) => Promise<void>;
  onOpenWorkReports?: () => void;
  onSignOut: () => void;
}

export const LeaderProfileView: React.FC<LeaderProfileViewProps> = ({
  leader,
  privateContact,
  emailFallback,
  onUpdateProfile,
  onOpenWorkReports,
  onSignOut,
}) => {
  const isPastoralRole = isExemptLeadershipLevel(leader.leadershipLevel);
  const [displayName, setDisplayName] = useState(leader.displayName);
  const [leadershipLevel, setLeadershipLevel] = useState<LeadershipLevel>(leader.leadershipLevel);
  const [branch, setBranch] = useState(leader.branch);
  const [ministryGoal, setMinistryGoal] = useState(leader.ministryGoal);
  const [phone, setPhone] = useState(privateContact?.phone || '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(leader.displayName);
    setLeadershipLevel(leader.leadershipLevel);
    setBranch(leader.branch);
    setMinistryGoal(leader.ministryGoal);
    setPhone(privateContact?.phone || '');
  }, [leader, privateContact]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);

    if (displayName.trim().length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
      setError('El nombre completo debe tener al menos 2 caracteres.');
      return;
    }
    if (branch.trim().length < VALIDATION_LIMITS.BRANCH_MIN) {
      setError('Ingresa tu iglesia local o filial.');
      return;
    }

    setSaving(true);
    try {
      await onUpdateProfile({
        displayName: displayName.trim(),
        leadershipLevel,
        branch: branch.trim(),
        ministryGoal: ministryGoal.trim(),
        phone: phone.trim(),
        email: privateContact?.email || emailFallback,
      });
      setSavedNotice(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-mono text-slate-500">
            PERFIL MINISTERIAL VERIFICADO
          </div>
          <h2 className="text-xl font-bold text-slate-900">{leader.displayName}</h2>
          <p className="text-sm text-slate-600">
            {formatLeadershipLevelLabel(leader.leadershipLevel)} · {leader.branch}
          </p>
          {leader.branchCodePrefix && (
            <p className="text-xs font-mono text-[#0B1136]">
              Código exclusivo de invitación para esta filial: {leader.branchCodePrefix}-XXXXXX
              {leader.branchInviteCode ? ` · Registro filial: ${leader.branchInviteCode}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {isPastoralRole && onOpenWorkReports && (
            <button
              type="button"
              onClick={onOpenWorkReports}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] border border-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-4 h-4 shrink-0" />
              REPORTES DE LA OBRA
            </button>
          )}

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </section>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="border-b border-slate-200 pb-4">
          <h3 className="text-base font-semibold text-slate-900">
            Actualizar Datos y Nivel de Liderazgo
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Mantén actualizado tu rango dentro de DDL Alas de Águila AD y tus datos de contacto privados.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
            {error}
          </div>
        )}

        {savedNotice && (
          <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            Perfil actualizado correctamente.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="p-name" className="block text-xs font-medium text-slate-700">
              Nombre completo
            </label>
            <input
              id="p-name"
              type="text"
              required
              maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Nivel de liderazgo actual
            </span>
            <div className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium flex items-center justify-between gap-2">
              <span>{formatLeadershipLevelLabel(leader.leadershipLevel)}</span>
              <span className="text-[11px] font-normal text-slate-500">
                Calificación / Pastoral
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="p-branch" className="block text-xs font-medium text-slate-700">
              Iglesia local o filial
            </label>
            <input
              id="p-branch"
              type="text"
              required
              disabled={Boolean(leader.branchId)}
              maxLength={VALIDATION_LIMITS.BRANCH_MAX}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:bg-slate-50 disabled:text-slate-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="p-phone" className="block text-xs font-medium text-slate-700">
              Teléfono / WhatsApp (privado)
            </label>
            <input
              id="p-phone"
              type="tel"
              maxLength={VALIDATION_LIMITS.PHONE_MAX}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+52 55 0000 0000"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="p-email" className="block text-xs font-medium text-slate-700">
            Correo de acceso (Google)
          </label>
          <input
            id="p-email"
            type="email"
            disabled
            value={privateContact?.email || emailFallback}
            className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-500"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="p-goal" className="block text-xs font-medium text-slate-700">
            Meta ministerial del ciclo
          </label>
          <textarea
            id="p-goal"
            rows={2}
            maxLength={VALIDATION_LIMITS.MINISTRY_GOAL_MAX}
            value={ministryGoal}
            onChange={(e) => setMinistryGoal(e.target.value)}
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>

        <div className="pt-3 border-t border-slate-200 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B1136] text-white text-sm font-semibold rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </div>
  );
};
