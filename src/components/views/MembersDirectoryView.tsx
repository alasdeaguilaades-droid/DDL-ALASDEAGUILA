import React, { useMemo, useState } from 'react';
import { Check, Copy, Edit3, KeyRound, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import {
  calculateProgressPct,
  formatLeadershipLevelLabel,
  getComplianceStatus,
  isExemptLeadershipLevel,
  LEADERSHIP_LEVELS,
  LeaderProfile,
  LeadershipLevel,
  NetworkMember,
  WeeklyProgress,
} from '../../types/ddl';

interface MembersDirectoryViewProps {
  leader: LeaderProfile;
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  selectedWeek: string;
  onAddNewMember: (sponsorMemberId?: string) => void;
  onEditMember: (member: NetworkMember) => void;
  onDeleteMember: (member: NetworkMember) => Promise<void>;
  onGenerateInvite: (member: NetworkMember) => Promise<string>;
  onOverrideMemberLevel?: (memberId: string, nextLevel: LeadershipLevel) => Promise<void>;
}

export const MembersDirectoryView: React.FC<MembersDirectoryViewProps> = ({
  leader,
  members,
  progressLogs,
  selectedWeek,
  onAddNewMember,
  onEditMember,
  onDeleteMember,
  onGenerateInvite,
  onOverrideMemberLevel,
}) => {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [lineFilter, setLineFilter] = useState('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [generatingInviteId, setGeneratingInviteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [overridingLevelId, setOverridingLevelId] = useState<string | null>(null);

  const canPastoralOverride = isExemptLeadershipLevel(leader.leadershipLevel);

  const memberById = useMemo(() => {
    const map = new Map<string, NetworkMember>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const memberByLinkedUid = useMemo(() => {
    const map = new Map<string, NetworkMember>();
    for (const m of members) {
      if (m.linkedUid) map.set(m.linkedUid, m);
    }
    return map;
  }, [members]);

  const progressMap = useMemo(() => {
    const map = new Map<string, WeeklyProgress>();
    for (const log of progressLogs) {
      if (log.weekKey === selectedWeek) {
        map.set(log.memberId, log);
      }
    }
    return map;
  }, [progressLogs, selectedWeek]);

  const lines = useMemo(() => {
    const s = new Set<string>();
    for (const m of members) if (m.lineName) s.add(m.lineName);
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'es'));
  }, [members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (levelFilter !== 'ALL' && m.leadershipLevel !== levelFilter) return false;
      if (lineFilter !== 'ALL' && m.lineName !== lineFilter) return false;
      if (q) {
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.lineName.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q) ||
          (m.inviteCode || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, levelFilter, lineFilter, search]);

  const handleConfirmDelete = async (member: NetworkMember) => {
    setDeletingId(member.id);
    try {
      await onDeleteMember(member);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleGenerateAndCopy = async (member: NetworkMember) => {
    setGeneratingInviteId(member.id);
    try {
      const code = await onGenerateInvite(member);
      try {
        await navigator.clipboard.writeText(code);
        setCopiedId(member.id);
        setTimeout(() => setCopiedId((prev) => (prev === member.id ? null : prev)), 2000);
      } catch {
        // Ignore clipboard errors in restricted frames
      }
    } finally {
      setGeneratingInviteId(null);
    }
  };

  const handleCopyCode = async (memberId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(memberId);
      setTimeout(() => setCopiedId((prev) => (prev === memberId ? null : prev)), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handlePastoralLevelChange = async (member: NetworkMember, nextLevel: LeadershipLevel) => {
    if (!onOverrideMemberLevel || nextLevel === member.leadershipLevel) return;
    setOverridingLevelId(member.id);
    try {
      await onOverrideMemberLevel(member.id, nextLevel);
    } finally {
      setOverridingLevelId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, línea o código..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <select
            aria-label="Filtrar por nivel"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="ALL">Todos los niveles</option>
            {LEADERSHIP_LEVELS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {formatLeadershipLevelLabel(lvl)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por línea"
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="ALL">Todas las líneas</option>
            {lines.map((line) => (
              <option key={line} value={line}>
                {line}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => onAddNewMember('ROOT')}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Agregar Miembro
        </button>
      </section>

      {filtered.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            {members.length === 0
              ? 'Tu directorio de miembros está vacío'
              : 'No hay coincidencias con los filtros actuales'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {members.length === 0
              ? 'Registra a tus primeros miembros asignados para organizar tu estructura de liderazgo.'
              : 'Prueba limpiando la búsqueda o cambiando el nivel/línea seleccionado.'}
          </p>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[960px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Nombre y Contacto</th>
                  <th className="py-3 px-4">
                    Nivel DDL {canPastoralOverride ? '(Ajuste Pastoral)' : ''}
                  </th>
                  <th className="py-3 px-4">Discipulador / Línea</th>
                  <th className="py-3 px-4">Vinculación de Cuenta</th>
                  <th className="py-3 px-4 text-right">Cumplimiento</th>
                  <th className="py-3 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((m) => {
                  const isOwned = m.leaderUid === leader.uid;
                  const indirectSponsor =
                    !isOwned && m.sponsorMemberId === 'ROOT'
                      ? memberByLinkedUid.get(m.leaderUid)?.fullName || 'Líder de sub-red'
                      : null;
                  const sponsor =
                    indirectSponsor ||
                    (m.sponsorMemberId === 'ROOT'
                      ? leader.displayName
                      : memberById.get(m.sponsorMemberId)?.fullName || leader.displayName);
                  const pct = calculateProgressPct(progressMap.get(m.id));
                  const st = getComplianceStatus(pct);
                  const isConfirming = confirmDeleteId === m.id;

                  return (
                    <tr key={m.id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-semibold text-slate-900">{m.fullName}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {m.status} · Ingreso: {m.joinedDate}
                          {m.phone ? ` · ${m.phone}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-slate-800 font-medium">
                        {canPastoralOverride && onOverrideMemberLevel ? (
                          <select
                            aria-label={`Nivel DDL de ${m.fullName}`}
                            disabled={overridingLevelId === m.id}
                            value={m.leadershipLevel}
                            onChange={(e) =>
                              void handlePastoralLevelChange(m, e.target.value as LeadershipLevel)
                            }
                            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:opacity-60"
                          >
                            {LEADERSHIP_LEVELS.map((lvl) => (
                              <option key={lvl} value={lvl}>
                                {formatLeadershipLevelLabel(lvl)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          formatLeadershipLevelLabel(m.leadershipLevel)
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-slate-800">{m.lineName}</div>
                        <div className="text-xs text-slate-500">Bajo: {sponsor}</div>
                      </td>

                      <td className="py-3 px-4 text-xs">
                        {m.linkedUid ? (
                          <span className="font-medium text-emerald-700">
                            Cuenta vinculada
                          </span>
                        ) : !isOwned ? (
                          <span className="text-slate-500">Sub-red (Sin vincular)</span>
                        ) : m.inviteCode ? (
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#0B1136] select-all">
                              {m.inviteCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(m.id, m.inviteCode!)}
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium cursor-pointer"
                            >
                              {copiedId === m.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-700" />
                                  Copiado
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Copiar
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={generatingInviteId === m.id}
                            onClick={() => void handleGenerateAndCopy(m)}
                            className="inline-flex items-center gap-1 font-medium text-[#0B1136] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {generatingInviteId === m.id ? 'Generando...' : 'Generar código'}
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <span className={`font-mono font-semibold tabular-nums text-xs ${st.textClass}`}>
                          {pct}% · {st.label}
                        </span>
                      </td>

                      <td className="py-3 px-5 text-right">
                        {!isOwned ? (
                          <span className="text-xs text-slate-400">Gestionado en sub-red</span>
                        ) : isConfirming ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deletingId === m.id}
                              onClick={() => void handleConfirmDelete(m)}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                            >
                              {deletingId === m.id ? 'Eliminando...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onAddNewMember(m.id)}
                              title="Discipular nuevo miembro bajo este integrante"
                              className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                            >
                              <UserPlus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditMember(m)}
                              title="Editar miembro"
                              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(m.id)}
                              title="Eliminar miembro"
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
