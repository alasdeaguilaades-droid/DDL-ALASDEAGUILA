import React, { useEffect, useState } from 'react';
import { Clock, FlaskConical, X } from 'lucide-react';
import {
  formatLeadershipLevelLabel,
  formatMonthLabel,
  getCurrentMonthKey,
  LeadershipLevel,
  MEMBER_ASSIGNABLE_LEVELS,
  NetworkMember,
  PASTORAL_TEST_OVERRIDE_DURATIONS,
  PastoralTestOverrideDuration,
} from '../../types/ddl';

interface PastoralTestLevelModalProps {
  isOpen: boolean;
  member: NetworkMember | null;
  initialLevel: LeadershipLevel;
  monthlyQualifiedLevel: LeadershipLevel;
  monthlyPoints: number;
  onClose: () => void;
  onConfirm: (data: {
    member: NetworkMember;
    nextLevel: LeadershipLevel;
    durationMinutes: PastoralTestOverrideDuration;
  }) => Promise<void>;
}

export const PastoralTestLevelModal: React.FC<PastoralTestLevelModalProps> = ({
  isOpen,
  member,
  initialLevel,
  monthlyQualifiedLevel,
  monthlyPoints,
  onClose,
  onConfirm,
}) => {
  const [selectedLevel, setSelectedLevel] = useState<LeadershipLevel>(initialLevel);
  const [durationMinutes, setDurationMinutes] = useState<PastoralTestOverrideDuration>(3);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedLevel(initialLevel);
    setDurationMinutes(3);
    setError(null);
  }, [isOpen, initialLevel]);

  if (!isOpen || !member) return null;

  const currentMonthLabel = formatMonthLabel(getCurrentMonthKey());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onConfirm({
        member,
        nextLevel: selectedLevel,
        durationMinutes,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la prueba temporal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pastoral-test-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-[#0B1136] shrink-0" />
            <h2 id="pastoral-test-modal-title" className="text-base font-semibold text-slate-900">
              Ajuste Pastoral de Nivel DDL (Pruebas)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1 text-xs">
            <div className="font-semibold text-slate-900">{member.fullName}</div>
            <div className="text-slate-600">
              Línea: {member.lineName} · Nivel actual:{' '}
              <strong className="text-slate-800">
                {formatLeadershipLevelLabel(member.leadershipLevel)}
              </strong>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Este ajuste se utiliza únicamente para realizar pruebas en la plataforma durante un
            tiempo limitado. Al terminar el tiempo elegido, su nivel oficial volverá automáticamente al
            que le corresponde según su progreso del mes.
          </p>

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="pastoral-test-level-select"
              className="block text-xs font-medium text-slate-700"
            >
              Nivel temporal de prueba
            </label>
            <select
              id="pastoral-test-level-select"
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value as LeadershipLevel)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {MEMBER_ASSIGNABLE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {formatLeadershipLevelLabel(lvl)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Clock className="w-3.5 h-3.5 text-[#0B1136]" />
              Duración de la prueba
            </span>
            <div className="grid grid-cols-3 gap-2">
              {PASTORAL_TEST_OVERRIDE_DURATIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDurationMinutes(mins)}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    durationMinutes === mins
                      ? 'bg-[#0B1136] text-white border-[#0B1136]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {mins} {mins === 1 ? 'minuto' : 'minutos'}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/75 p-3.5 text-xs text-blue-950 space-y-1">
            <div className="font-semibold">Nivel oficial al finalizar la prueba:</div>
            <div>
              Después de{' '}
              <strong>
                {durationMinutes} {durationMinutes === 1 ? 'minuto' : 'minutos'}
              </strong>
              , pasará automáticamente a{' '}
              <strong className="text-[#0B1136]">
                {formatLeadershipLevelLabel(monthlyQualifiedLevel)}
              </strong>{' '}
              ({monthlyPoints}/100 pts en {currentMonthLabel}).
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Aplicando prueba...' : `Aplicar prueba (${durationMinutes} min)`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
