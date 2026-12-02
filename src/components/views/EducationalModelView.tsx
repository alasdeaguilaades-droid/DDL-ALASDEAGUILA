import React, { useMemo, useState } from 'react';
import { Lock, Minus, Plus, Search, ShieldCheck } from 'lucide-react';
import {
  calculateProgressPct,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  formatWeekLabel,
  getComplianceStatus,
  getMonthKeyFromWeekKey,
  MonthClosure,
  NetworkMember,
  VALIDATION_LIMITS,
  WEEKLY_TARGETS,
  WeeklyProgress,
} from '../../types/ddl';

interface EducationalModelViewProps {
  currentLeaderUid: string;
  isPastoralRole?: boolean;
  closedMonths?: Map<string, MonthClosure>;
  members: NetworkMember[];
  progressLogs: WeeklyProgress[];
  ownMemberRecord?: NetworkMember | null;
  ownProgressLogs?: WeeklyProgress[];
  selectedWeek: string;
  availableWeeks: string[];
  onChangeWeek: (weekKey: string) => void;
  onSaveProgress: (params: {
    memberId: string;
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
    diezmoDone?: boolean;
  }) => Promise<void>;
  onSaveOwnProgress?: (params: {
    audioDiarioCount: number;
    devocionalesCount: number;
    resumenLecturaDone: boolean;
    resumenLecturaTema: string;
    reunionSocialDone: boolean;
    diezmoDone?: boolean;
  }) => Promise<void>;
  onOpenNewMember: () => void;
}

export const EducationalModelView: React.FC<EducationalModelViewProps> = ({
  currentLeaderUid,
  isPastoralRole = false,
  closedMonths,
  members,
  progressLogs,
  ownMemberRecord,
  ownProgressLogs = [],
  selectedWeek,
  availableWeeks,
  onChangeWeek,
  onSaveProgress,
  onSaveOwnProgress,
  onOpenNewMember,
}) => {
  const [search, setSearch] = useState('');
  const [lineFilter, setLineFilter] = useState('ALL');
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [savingOwn, setSavingOwn] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [topicDrafts, setTopicDrafts] = useState<Record<string, string>>({});

  const selectedWeekMonth = getMonthKeyFromWeekKey(selectedWeek);
  const activeClosure = closedMonths?.get(selectedWeekMonth);
  const lockedByClosure = Boolean(activeClosure && !isPastoralRole);

  const progressMap = useMemo(() => {
    const map = new Map<string, WeeklyProgress>();
    for (const log of progressLogs) {
      if (log.weekKey === selectedWeek) {
        map.set(log.memberId, log);
      }
    }
    return map;
  }, [progressLogs, selectedWeek]);

  const monthDiezmoMemberIds = useMemo(() => {
    const set = new Set<string>();
    for (const log of progressLogs) {
      if (log.diezmoDone && getMonthKeyFromWeekKey(log.weekKey) === selectedWeekMonth) {
        set.add(log.memberId);
      }
    }
    return set;
  }, [progressLogs, selectedWeekMonth]);

  const ownMonthDiezmoAchieved = useMemo(() => {
    for (const log of ownProgressLogs) {
      if (log.diezmoDone && getMonthKeyFromWeekKey(log.weekKey) === selectedWeekMonth) {
        return true;
      }
    }
    if (ownMemberRecord && monthDiezmoMemberIds.has(ownMemberRecord.id)) {
      return true;
    }
    return false;
  }, [ownProgressLogs, selectedWeekMonth, ownMemberRecord, monthDiezmoMemberIds]);

  const lines = useMemo(() => {
    const s = new Set<string>();
    for (const m of members) {
      if (m.lineName) s.add(m.lineName);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'es'));
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (lineFilter !== 'ALL' && m.lineName !== lineFilter) return false;
      if (q) {
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.leadershipLevel.toLowerCase().includes(q) ||
          m.lineName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, lineFilter, search]);

  const updateRow = async (
    member: NetworkMember,
    patch: Partial<{
      audioDiarioCount: number;
      devocionalesCount: number;
      resumenLecturaDone: boolean;
      resumenLecturaTema: string;
      reunionSocialDone: boolean;
      diezmoDone: boolean;
    }>
  ) => {
    const current = progressMap.get(member.id);
    setSavingMemberId(member.id);
    setSaveError(null);
    try {
      await onSaveProgress({
        memberId: member.id,
        audioDiarioCount: patch.audioDiarioCount ?? current?.audioDiarioCount ?? 0,
        devocionalesCount: patch.devocionalesCount ?? current?.devocionalesCount ?? 0,
        resumenLecturaDone: patch.resumenLecturaDone ?? current?.resumenLecturaDone ?? false,
        resumenLecturaTema:
          patch.resumenLecturaTema ??
          topicDrafts[`${member.id}_${selectedWeek}`] ??
          current?.resumenLecturaTema ??
          '',
        reunionSocialDone: patch.reunionSocialDone ?? current?.reunionSocialDone ?? false,
        diezmoDone: patch.diezmoDone ?? current?.diezmoDone ?? false,
      });
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el avance semanal. Verifica tu conexión.'
      );
    } finally {
      setSavingMemberId(null);
    }
  };

  const summary = useMemo(() => {
    if (filteredMembers.length === 0) {
      return {
        avgPct: 0,
        audioAvg: '0.0',
        devAvg: '0.0',
        readingCount: 0,
        socialCount: 0,
        diezmoMonthCount: 0,
      };
    }
    let pctSum = 0;
    let audioSum = 0;
    let devSum = 0;
    let readingCount = 0;
    let socialCount = 0;
    let diezmoMonthCount = 0;

    for (const m of filteredMembers) {
      const log = progressMap.get(m.id);
      pctSum += calculateProgressPct(log);
      if (monthDiezmoMemberIds.has(m.id)) diezmoMonthCount += 1;
      if (log) {
        audioSum += log.audioDiarioCount;
        devSum += log.devocionalesCount;
        if (log.resumenLecturaDone) readingCount += 1;
        if (log.reunionSocialDone) socialCount += 1;
      }
    }

    return {
      avgPct: Math.round(pctSum / filteredMembers.length),
      audioAvg: (audioSum / filteredMembers.length).toFixed(1),
      devAvg: (devSum / filteredMembers.length).toFixed(1),
      readingCount,
      socialCount,
      diezmoMonthCount,
    };
  }, [filteredMembers, progressMap, monthDiezmoMemberIds]);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar miembro..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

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

          <select
            aria-label="Semana evaluada"
            value={selectedWeek}
            onChange={(e) => onChangeWeek(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            {availableWeeks.map((wk) => (
              <option key={wk} value={wk}>
                {formatWeekLabel(wk)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 shrink-0 font-mono tabular-nums">
          <span>Audios: {summary.audioAvg}/7 sem (30/mes)</span>
          <span>Devocionales: {summary.devAvg}/{WEEKLY_TARGETS.DEVOCIONALES} sem (12/mes)</span>
          <span>Lecturas: {summary.readingCount}/{filteredMembers.length} (1/sem · 4/mes)</span>
          <span>Social: {summary.socialCount}/{filteredMembers.length} (1/sem · 4/mes)</span>
          <span>Diezmo mes: {summary.diezmoMonthCount}/{filteredMembers.length} (10% · 1+/mes)</span>
          <span className="font-semibold text-slate-900">Global: {summary.avgPct}%</span>
        </div>
      </section>

      {activeClosure && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            lockedByClosure
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-blue-200 bg-blue-50/70 text-blue-950'
          }`}
        >
          {lockedByClosure ? (
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#0B1136] shrink-0" />
          )}
          <span>
            {lockedByClosure ? (
              <>
                <strong>Mes cerrado ({formatMonthLabel(selectedWeekMonth)}):</strong> Cerrado por{' '}
                {activeClosure.pastorName} ({formatLeadershipLevelLabel(activeClosure.pastorLevel)}).
                Solo el Pastor General o Pastor de Filial pueden modificar registros tras el cierre.
              </>
            ) : (
              <>
                <strong>Cierre de mes aplicado ({formatMonthLabel(selectedWeekMonth)}):</strong>{' '}
                Los registros quedaron bloqueados para la red, pero conservas permiso pastoral para
                realizar ajustes o cargar evidencias.
              </>
            )}
          </span>
        </div>
      )}

      {saveError && (
        <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-xs font-medium text-red-800">
          No se pudo registrar el cambio: {saveError}
        </div>
      )}

      {/* Personal Linked Record Weekly Sheet (if invited by an upline leader) */}
      {ownMemberRecord && onSaveOwnProgress && (() => {
        const ownLog = ownProgressLogs.find((l) => l.weekKey === selectedWeek);
        const ownAudio = ownLog?.audioDiarioCount ?? 0;
        const ownDev = ownLog?.devocionalesCount ?? 0;
        const ownReading = ownLog?.resumenLecturaDone ?? false;
        const ownSocial = ownLog?.reunionSocialDone ?? false;
        const ownDiezmo = ownLog?.diezmoDone ?? false;
        const ownDraftKey = `own_${ownMemberRecord.id}_${selectedWeek}`;
        const ownTopic =
          topicDrafts[ownDraftKey] !== undefined
            ? topicDrafts[ownDraftKey]
            : ownLog?.resumenLecturaTema ?? '';
        const ownPct = calculateProgressPct(ownLog);
        const ownSt = getComplianceStatus(ownPct);

        const saveOwnPatch = async (
          patch: Partial<{
            audioDiarioCount: number;
            devocionalesCount: number;
            resumenLecturaDone: boolean;
            resumenLecturaTema: string;
            reunionSocialDone: boolean;
            diezmoDone: boolean;
          }>
        ) => {
          setSavingOwn(true);
          setSaveError(null);
          try {
            await onSaveOwnProgress({
              audioDiarioCount: patch.audioDiarioCount ?? ownAudio,
              devocionalesCount: patch.devocionalesCount ?? ownDev,
              resumenLecturaDone: patch.resumenLecturaDone ?? ownReading,
              resumenLecturaTema: patch.resumenLecturaTema ?? ownTopic,
              reunionSocialDone: patch.reunionSocialDone ?? ownSocial,
              diezmoDone: patch.diezmoDone ?? ownDiezmo,
            });
          } catch (err) {
            setSaveError(
              err instanceof Error
                ? err.message
                : 'No se pudo guardar tu avance personal. Inténtalo nuevamente.'
            );
          } finally {
            setSavingOwn(false);
          }
        };

        return (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-blue-50/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Mi Avance Personal ({ownMemberRecord.lineName})
                </h3>
                <p className="text-xs text-slate-600">
                  Sincronizado directamente con tu discipulador · {formatWeekLabel(selectedWeek)}
                </p>
              </div>
              <span className={`font-mono font-semibold tabular-nums text-xs ${ownSt.textClass}`}>
                {ownPct}% · {ownSt.label}
              </span>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-5 gap-4 items-center text-sm">
              <div className="space-y-1">
                <div className="text-xs text-slate-500">Audio Diario</div>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingOwn || lockedByClosure || ownAudio <= 0}
                    onClick={() => void saveOwnPatch({ audioDiarioCount: ownAudio - 1 })}
                    className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-8 text-center font-mono tabular-nums font-semibold">
                    {ownAudio}
                  </span>
                  <button
                    type="button"
                    disabled={savingOwn || lockedByClosure || ownAudio >= 10}
                    onClick={() => void saveOwnPatch({ audioDiarioCount: ownAudio + 1 })}
                    className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Devocionales Virtuales ({WEEKLY_TARGETS.DEVOCIONALES}/sem)
                </div>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingOwn || lockedByClosure || ownDev <= 0}
                    onClick={() =>
                      void saveOwnPatch({
                        devocionalesCount: Math.min(WEEKLY_TARGETS.DEVOCIONALES, ownDev - 1),
                      })
                    }
                    className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-10 text-center font-mono tabular-nums font-semibold">
                    {ownDev}/{WEEKLY_TARGETS.DEVOCIONALES}
                  </span>
                  <button
                    type="button"
                    disabled={
                      savingOwn || lockedByClosure || ownDev >= WEEKLY_TARGETS.DEVOCIONALES
                    }
                    onClick={() => void saveOwnPatch({ devocionalesCount: ownDev + 1 })}
                    className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Resumen de Lectura ({WEEKLY_TARGETS.RESUMENES}/sem)
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingOwn || lockedByClosure}
                    onClick={() => void saveOwnPatch({ resumenLecturaDone: !ownReading })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                      ownReading
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {ownReading ? '1/1 · Entregado' : '0/1 · Pendiente'}
                  </button>
                  <input
                    type="text"
                    disabled={savingOwn || lockedByClosure}
                    maxLength={VALIDATION_LIMITS.TOPIC_MAX}
                    value={ownTopic}
                    onChange={(e) =>
                      setTopicDrafts((prev) => ({
                        ...prev,
                        [ownDraftKey]: e.target.value,
                      }))
                    }
                    onBlur={() => {
                      if (!lockedByClosure && ownTopic !== (ownLog?.resumenLecturaTema ?? '')) {
                        void saveOwnPatch({ resumenLecturaTema: ownTopic });
                      }
                    }}
                    placeholder="Libro o capítulo..."
                    className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Reunión Social ({WEEKLY_TARGETS.REUNIONES_SOCIALES}/sem)
                </div>
                <button
                  type="button"
                  disabled={savingOwn || lockedByClosure}
                  onClick={() => void saveOwnPatch({ reunionSocialDone: !ownSocial })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                    ownSocial
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {ownSocial ? '1/1 · Asistió' : '0/1 · Pendiente'}
                </button>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Diezmo (10% · 1+/mes)
                </div>
                <div className="flex flex-col items-start gap-1">
                  <button
                    type="button"
                    disabled={savingOwn || lockedByClosure}
                    onClick={() => void saveOwnPatch({ diezmoDone: !ownDiezmo })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                      ownDiezmo
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {ownDiezmo ? '1/1 · Diezmado' : '0/1 · Registrar'}
                  </button>
                  {ownMonthDiezmoAchieved && (
                    <span className="text-[11px] font-medium text-emerald-700">
                      10% del mes alcanzado
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {members.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            Sin miembros para evaluar
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Agrega miembros a tu red para registrar su asistencia semanal a Audio Diario,
            Devocionales Virtuales, Resúmenes de Lectura y Reunión Social.
          </p>
          <button
            type="button"
            onClick={onOpenNewMember}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Agregar Miembro
          </button>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Miembro / Línea</th>
                  <th className="py-3 px-3 text-center">Audio Diario (7/sem · 30/mes)</th>
                  <th className="py-3 px-3 text-center">Devocionales Virtuales (3/sem · 12/mes)</th>
                  <th className="py-3 px-3 text-center">Resumen Lectura (1/sem · 4/mes)</th>
                  <th className="py-3 px-3">Tema / Libro de Lectura</th>
                  <th className="py-3 px-3 text-center">Reunión Social (1/sem · 4/mes)</th>
                  <th className="py-3 px-3 text-center">Diezmo (10% · 1+/mes)</th>
                  <th className="py-3 px-4 text-right">Avance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredMembers.map((member) => {
                  const isOwned = member.leaderUid === currentLeaderUid;
                  const isDirectSponsored = Boolean(
                    ownMemberRecord?.id && member.sponsorMemberId === ownMemberRecord.id
                  );
                  const canEditRow =
                    !lockedByClosure && (isOwned || isPastoralRole || isDirectSponsored);
                  const log = progressMap.get(member.id);
                  const audioCount = log?.audioDiarioCount ?? 0;
                  const devCount = log?.devocionalesCount ?? 0;
                  const readingDone = log?.resumenLecturaDone ?? false;
                  const socialDone = log?.reunionSocialDone ?? false;
                  const diezmoDone = log?.diezmoDone ?? false;
                  const monthDiezmoOk = monthDiezmoMemberIds.has(member.id);
                  const draftKey = `${member.id}_${selectedWeek}`;
                  const topicVal =
                    topicDrafts[draftKey] !== undefined
                      ? topicDrafts[draftKey]
                      : log?.resumenLecturaTema ?? '';
                  const pct = calculateProgressPct(log);
                  const st = getComplianceStatus(pct);
                  const busy = savingMemberId === member.id || !canEditRow;

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{member.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {formatLeadershipLevelLabel(member.leadershipLevel)} · {member.lineName}
                          {!isOwned
                            ? isDirectSponsored
                              ? ' · Discípulo directo'
                              : isPastoralRole
                                ? ' · Sub-red (Permiso Pastoral)'
                                : ' · Sub-red (solo lectura)'
                            : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="inline-flex items-center justify-center gap-1.5 w-full">
                          <button
                            type="button"
                            disabled={busy || audioCount <= 0}
                            aria-label={`Disminuir audio diario de ${member.fullName}`}
                            onClick={() =>
                              void updateRow(member, { audioDiarioCount: audioCount - 1 })
                            }
                            className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-9 text-center font-mono tabular-nums font-semibold text-slate-900">
                            {audioCount}
                          </span>
                          <button
                            type="button"
                            disabled={busy || audioCount >= 10}
                            aria-label={`Aumentar audio diario de ${member.fullName}`}
                            onClick={() =>
                              void updateRow(member, { audioDiarioCount: audioCount + 1 })
                            }
                            className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="inline-flex items-center justify-center gap-1.5 w-full">
                          <button
                            type="button"
                            disabled={busy || devCount <= 0}
                            aria-label={`Disminuir devocionales de ${member.fullName}`}
                            onClick={() =>
                              void updateRow(member, {
                                devocionalesCount: Math.min(
                                  WEEKLY_TARGETS.DEVOCIONALES,
                                  devCount - 1
                                ),
                              })
                            }
                            className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-9 text-center font-mono tabular-nums font-semibold text-slate-900">
                            {devCount}/{WEEKLY_TARGETS.DEVOCIONALES}
                          </span>
                          <button
                            type="button"
                            disabled={busy || devCount >= WEEKLY_TARGETS.DEVOCIONALES}
                            aria-label={`Aumentar devocionales de ${member.fullName}`}
                            onClick={() =>
                              void updateRow(member, { devocionalesCount: devCount + 1 })
                            }
                            className="p-1.5 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void updateRow(member, { resumenLecturaDone: !readingDone })
                          }
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                            readingDone
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {readingDone ? '1/1 · Entregado' : '0/1 · Pendiente'}
                        </button>
                      </td>

                      <td className="py-3 px-3">
                        <input
                          type="text"
                          disabled={busy}
                          maxLength={VALIDATION_LIMITS.TOPIC_MAX}
                          value={topicVal}
                          onChange={(e) =>
                            setTopicDrafts((prev) => ({
                              ...prev,
                              [draftKey]: e.target.value,
                            }))
                          }
                          onBlur={() => {
                            if (canEditRow && topicVal !== (log?.resumenLecturaTema ?? '')) {
                              void updateRow(member, { resumenLecturaTema: topicVal });
                            }
                          }}
                          placeholder="Libro o capítulo..."
                          className="w-full min-w-[160px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                        />
                      </td>

                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void updateRow(member, { reunionSocialDone: !socialDone })
                          }
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                            socialDone
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {socialDone ? '1/1 · Asistió' : '0/1 · Ausente'}
                        </button>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void updateRow(member, { diezmoDone: !diezmoDone })
                            }
                            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-60 cursor-pointer ${
                              diezmoDone
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {diezmoDone ? '1/1 · Diezmado' : '0/1 · Pendiente'}
                          </button>
                          {monthDiezmoOk && !diezmoDone && (
                            <span className="text-[10px] font-medium text-emerald-700">
                              10% mes listo
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <span className={`font-mono font-semibold tabular-nums text-xs ${st.textClass}`}>
                          {pct}% · {st.label}
                        </span>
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
