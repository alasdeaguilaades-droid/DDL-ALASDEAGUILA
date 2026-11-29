import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileDown,
  FileText,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  formatCurrency,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  getCurrentMonthKey,
  getMonthKeyFromWeekKey,
  getRecentMonthKeys,
  isExemptLeadershipLevel,
  LeaderProfile,
  MonthClosure,
  MONTHLY_TARGETS,
  WeeklyProgress,
  WorkEvidence,
  WorkReport,
  OfferingRecord,
} from '../../types/ddl';
import { exportWorkReportToPdf } from '../../utils/workReportPdf';

interface WorkReportsViewProps {
  leader: LeaderProfile;
  reports: WorkReport[];
  closedMonths: Map<string, MonthClosure>;
  progressLogs: WeeklyProgress[];
  evidences: WorkEvidence[];
  offerings: OfferingRecord[];
  loading: boolean;
  onGenerateReport: (monthKey: string) => Promise<void>;
  onBackToProfile: () => void;
}

export const WorkReportsView: React.FC<WorkReportsViewProps> = ({
  leader,
  reports,
  closedMonths,
  progressLogs,
  evidences,
  offerings,
  loading,
  onGenerateReport,
  onBackToProfile,
}) => {
  const canViewReports = isExemptLeadershipLevel(leader.leadershipLevel);

  const availableMonths = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(12));
    set.add(getCurrentMonthKey());
    for (const r of reports) set.add(r.monthKey);
    for (const l of progressLogs) set.add(getMonthKeyFromWeekKey(l.weekKey));
    for (const ev of evidences) set.add(ev.eventDate.slice(0, 7));
    for (const off of offerings) if (off.monthKey) set.add(off.monthKey);
    closedMonths.forEach((_v, k) => set.add(k));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [reports, progressLogs, evidences, offerings, closedMonths]);

  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => reports[0]?.monthKey || getCurrentMonthKey()
  );
  const [memberSearch, setMemberSearch] = useState('');
  const [lineFilter, setLineFilter] = useState('ALL');
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (reports.length > 0 && !reports.some((r) => r.monthKey === selectedMonth)) {
      setSelectedMonth(reports[0].monthKey);
    }
  }, [reports, selectedMonth]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.monthKey === selectedMonth) || null,
    [reports, selectedMonth]
  );

  const reportLineOptions = useMemo(() => {
    if (!selectedReport) return [];
    const set = new Set<string>();
    for (const m of selectedReport.memberDetails) set.add(m.lineName);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [selectedReport]);

  const filteredMembers = useMemo(() => {
    if (!selectedReport) return [];
    const q = memberSearch.trim().toLowerCase();
    return selectedReport.memberDetails.filter((m) => {
      const matchesLine = lineFilter === 'ALL' || m.lineName === lineFilter;
      const matchesQuery =
        !q ||
        m.fullName.toLowerCase().includes(q) ||
        m.lineName.toLowerCase().includes(q) ||
        m.sponsorName.toLowerCase().includes(q);
      return matchesLine && matchesQuery;
    });
  }, [selectedReport, memberSearch, lineFilter]);

  const handleGenerate = async (monthKey: string) => {
    setGenerating(true);
    setNotice(null);
    setError(null);
    try {
      await onGenerateReport(monthKey);
      setSelectedMonth(monthKey);
      setNotice(
        `Reporte completo de ${formatMonthLabel(monthKey)} generado y almacenado correctamente.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo generar el reporte del mes.'
      );
    } finally {
      setGenerating(false);
    }
  };

  if (!canViewReports) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Acceso restringido a nivel pastoral
        </h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Los Reportes de la Obra están habilitados únicamente para Pastor General y
          Pastor de Filial.
        </p>
        <button
          type="button"
          onClick={onBackToProfile}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a Mi Perfil
        </button>
      </section>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 h-28 animate-pulse" />
        <div className="bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
      </div>
    );
  }

  const selectedMonthClosure = closedMonths.get(selectedMonth);

  return (
    <div className="space-y-6">
      {/* Top Toolbar (Hidden on Print) */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <button
              type="button"
              onClick={onBackToProfile}
              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a Mi Perfil
            </button>
            <span aria-hidden="true">·</span>
            <span>
              {formatLeadershipLevelLabel(leader.leadershipLevel)} · {leader.branch}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Reportes de la Obra
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Archivo histórico mensual del progreso de toda la estructura, los 4 pilares
            educativos, evidencias y Fondo General DDL, listo para exportar en PDF e imprimir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Seleccionar mes de reporte"
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setLineFilter('ALL');
              setNotice(null);
            }}
            className="px-3 py-2 text-xs font-mono font-medium border border-slate-300 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthLabel(mk)}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate(selectedMonth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
            {selectedReport
              ? 'Actualizar Reporte'
              : `Generar Reporte (${formatMonthLabel(selectedMonth)})`}
          </button>

          {selectedReport && (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={() => exportWorkReportToPdf(selectedReport)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                Exportar PDF
              </button>
            </>
          )}
        </div>
      </section>

      {error && (
        <div className="no-print p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="no-print p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Stored Monthly Reports Archive (Hidden on Print) */}
      <section className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Historial Almacenado por Mes
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cada cierre de mes genera y almacena automáticamente el reporte completo para
              consulta o exportación a PDF.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {reports.length} {reports.length === 1 ? 'reporte guardado' : 'reportes guardados'}
          </span>
        </div>

        {reports.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Aún no hay reportes mensuales almacenados. Al cerrar un mes en el Resumen
              Ejecutivo se creará automáticamente, o puedes generarlo ahora para{' '}
              <strong>{formatMonthLabel(selectedMonth)}</strong>.
            </p>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate(selectedMonth)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              {generating
                ? 'Generando reporte...'
                : `Generar Reporte de ${formatMonthLabel(selectedMonth)}`}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Mes</th>
                  <th className="py-3 px-4">Estado Cierre</th>
                  <th className="py-3 px-4 text-right">Miembros</th>
                  <th className="py-3 px-4 text-right">Prom. Puntos</th>
                  <th className="py-3 px-4 text-right">Evidencias</th>
                  <th className="py-3 px-4 text-right">Fondo General</th>
                  <th className="py-3 px-6 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {reports.map((rep) => {
                  const active = rep.monthKey === selectedMonth;
                  return (
                    <tr
                      key={rep.id}
                      className={`transition-colors ${
                        active ? 'bg-blue-50/70' : 'hover:bg-slate-50/75'
                      }`}
                    >
                      <td className="py-3 px-6">
                        <button
                          type="button"
                          onClick={() => setSelectedMonth(rep.monthKey)}
                          className="text-left font-semibold text-slate-900 hover:text-blue-700 cursor-pointer"
                        >
                          {formatMonthLabel(rep.monthKey)}
                        </button>
                        <div className="text-xs text-slate-500 font-mono">
                          {rep.monthKey} · {rep.structureSummary.totalLines} líneas
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span
                          className={
                            rep.monthClosed ? 'text-blue-800' : 'text-emerald-700'
                          }
                        >
                          {rep.monthClosed ? 'Cierre aplicado' : 'Corte preliminar'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {rep.structureSummary.totalMembers}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {rep.pillarsSummary.avgQualificationPoints} pts
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {rep.pillarsSummary.totalEvidencias}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(rep.fundSummary.totalOfferings)}
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedMonth(rep.monthKey)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-white cursor-pointer"
                        >
                          Ver Informe
                        </button>
                        <button
                          type="button"
                          onClick={() => exportWorkReportToPdf(rep)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0B1136] rounded-md hover:bg-blue-950 cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Selected Report Full Printable Document */}
      {!selectedReport ? (
        <section className="no-print bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            No existe reporte almacenado para {formatMonthLabel(selectedMonth)}
          </h3>
          <p className="text-xs text-slate-600 max-w-lg mx-auto">
            {selectedMonthClosure
              ? 'Este mes ya cuenta con cierre registrado. Genera el corte completo para almacenarlo en tu historial y exportarlo a PDF.'
              : 'Puedes generar un corte preliminar ahora o esperar a aplicar el Cierre de Mes en el Resumen Ejecutivo para generarlo automáticamente.'}
          </p>
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate(selectedMonth)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            {generating
              ? 'Generando...'
              : `Generar Reporte de ${formatMonthLabel(selectedMonth)}`}
          </button>
        </section>
      ) : (
        <article className="print-report-sheet bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Institutional Report Header */}
          <div className="bg-[#0B1136] text-white px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-blue-200">
                DDL ALAS DE ÁGUILA AD · INFORME MENSUAL OFICIAL
              </div>
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
                Reporte General de la Obra — {formatMonthLabel(selectedReport.monthKey)}
              </h3>
              <div className="text-xs text-blue-100">
                Filial / Iglesia: {selectedReport.branch} · Autoridad:{' '}
                {selectedReport.pastorName} (
                {formatLeadershipLevelLabel(selectedReport.pastorLevel)})
              </div>
            </div>
            <div className="text-left sm:text-right text-xs font-mono space-y-1 shrink-0">
              <div className="font-semibold text-white">
                {selectedReport.monthClosed ? 'ESTADO: MES CERRADO' : 'ESTADO: CORTE PARCIAL'}
              </div>
              <div className="text-blue-200">
                Actualizado:{' '}
                {selectedReport.updatedAt?.toDate
                  ? selectedReport.updatedAt.toDate().toLocaleDateString('es-MX', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })
                  : selectedReport.monthKey}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-8">
            {/* 1. Structure Summary & Level Counts */}
            <section className="space-y-4">
              <div className="border-b border-slate-200 pb-2">
                <h4 className="text-sm font-bold text-slate-900">
                  1. Estructura Completa y Distribución de Liderazgo
                </h4>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {[
                  {
                    label: 'Total Estructura',
                    val: selectedReport.structureSummary.totalMembers,
                  },
                  {
                    label: 'Activos',
                    val: selectedReport.structureSummary.activeMembers,
                  },
                  {
                    label: 'En Seguimiento',
                    val: selectedReport.structureSummary.trackingMembers,
                  },
                  {
                    label: 'Inactivos',
                    val: selectedReport.structureSummary.inactiveMembers,
                  },
                  {
                    label: 'Frontales Directos',
                    val: selectedReport.structureSummary.frontlineCount,
                  },
                  {
                    label: 'Líneas Discipulares',
                    val: selectedReport.structureSummary.totalLines,
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/50"
                  >
                    <div className="text-[11px] font-medium text-slate-500">
                      {kpi.label}
                    </div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {kpi.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
                {selectedReport.structureSummary.levelCounts.map((lc) => (
                  <div
                    key={lc.level}
                    className="flex items-center justify-between px-3 py-2 border border-slate-200 rounded-lg"
                  >
                    <span className="text-slate-600 truncate pr-2">
                      {formatLeadershipLevelLabel(lc.level)}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {lc.count}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. Educational Pillars & Evidences */}
            <section className="space-y-4">
              <div className="border-b border-slate-200 pb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  2. Progreso Consolidado de Pilares y Evidencias Fotográficas
                </h4>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  Promedio Mensual: {selectedReport.pillarsSummary.avgQualificationPoints} /{' '}
                  {MONTHLY_TARGETS.MAX_POINTS} pts · Cumplimiento semanal:{' '}
                  {selectedReport.pillarsSummary.avgWeeklyCompliancePct}%
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
                {[
                  {
                    title: '01. Audio Diario',
                    value: selectedReport.pillarsSummary.totalAudios,
                    unit: 'audios (20% Calif.)',
                    target: `Meta: ${MONTHLY_TARGETS.AUDIOS}/persona`,
                  },
                  {
                    title: '02. Devocionales Virtuales',
                    value: selectedReport.pillarsSummary.totalDevocionales,
                    unit: 'asistencias (20% · 3/sem)',
                    target: `Meta: ${MONTHLY_TARGETS.DEVOCIONALES}/persona`,
                  },
                  {
                    title: '03. Resúmenes de Lectura',
                    value: selectedReport.pillarsSummary.totalResumenes,
                    unit: 'resúmenes (20% · 1/sem)',
                    target: `Meta: ${MONTHLY_TARGETS.RESUMENES}/persona`,
                  },
                  {
                    title: '04. Reunión Social',
                    value: selectedReport.pillarsSummary.totalSociales,
                    unit: 'asistencias (20% · 1/sem)',
                    target: `Meta: ${MONTHLY_TARGETS.REUNIONES_SOCIALES}/persona`,
                  },
                  {
                    title: '05. Evidencias Fotográficas',
                    value: selectedReport.pillarsSummary.totalEvidencias,
                    unit: 'fotos (10% Calif.)',
                    target: `Meta: ${MONTHLY_TARGETS.EVIDENCIAS}/persona`,
                  },
                  {
                    title: '06. Diezmo',
                    value: selectedReport.pillarsSummary.totalDiezmos ?? 0,
                    unit: 'personas (10% Calif.)',
                    target: `Meta: ${MONTHLY_TARGETS.DIEZMOS}+ vez/mes`,
                  },
                ].map((item) => (
                  <div key={item.title} className="border border-slate-200 rounded-lg p-4">
                    <div className="text-xs font-semibold text-slate-800">{item.title}</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#0B1136] mt-1">
                      {item.value}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.unit}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      {item.target}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Discipleship Lines Breakdown */}
            <section className="space-y-3">
              <div className="border-b border-slate-200 pb-2">
                <h4 className="text-sm font-bold text-slate-900">
                  3. Progreso y Ofrendas por Línea Discipular
                </h4>
              </div>

              {selectedReport.linesBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No se registraron líneas discipulares en este período.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs min-w-[740px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <th className="py-2.5 px-4">Línea Discipular</th>
                        <th className="py-2.5 px-3 text-right">Miembros</th>
                        <th className="py-2.5 px-3 text-right">Audios</th>
                        <th className="py-2.5 px-3 text-right">Devoc.</th>
                        <th className="py-2.5 px-3 text-right">Lectura</th>
                        <th className="py-2.5 px-3 text-right">Social</th>
                        <th className="py-2.5 px-3 text-right">Fotos</th>
                        <th className="py-2.5 px-3 text-right">Diezmo</th>
                        <th className="py-2.5 px-3 text-right">Prom. Pts</th>
                        <th className="py-2.5 px-4 text-right">Ofrendas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {selectedReport.linesBreakdown.map((line) => (
                        <tr key={line.lineName}>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {line.lineName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.totalMembers} ({line.activeMembers} act.)
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.audios}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.devocionales}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.resumenes}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.sociales}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.evidencias}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.diezmos ?? 0}/{line.totalMembers}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {line.avgPoints} pts
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0B1136]">
                            {formatCurrency(line.offeringsTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 4. General Fund Summary */}
            <section className="space-y-3">
              <div className="border-b border-slate-200 pb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  4. Fondo General DDL del Mes
                </h4>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#0B1136]">
                  Total Recaudado: {formatCurrency(selectedReport.fundSummary.totalOfferings)}{' '}
                  ({selectedReport.fundSummary.offeringsCount} registros)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {selectedReport.fundSummary.buckets.map((b) => (
                  <div key={b.label} className="border border-slate-200 rounded-lg p-3.5">
                    <div className="text-xs font-medium text-slate-600">{b.label}</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatCurrency(b.amount)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">{b.pct}% del fondo</div>
                  </div>
                ))}
              </div>
            </section>

            {/* 5. Complete Member Details */}
            <section className="space-y-3">
              <div className="border-b border-slate-200 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h4 className="text-sm font-bold text-slate-900">
                  5. Detalle Completo de Miembros y Pilares ({filteredMembers.length})
                </h4>

                <div className="no-print flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Buscar miembro o línea..."
                      className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>
                  <select
                    aria-label="Filtrar miembros por línea"
                    value={lineFilter}
                    onChange={(e) => setLineFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50"
                  >
                    <option value="ALL">Todas las líneas</option>
                    {reportLineOptions.map((ln) => (
                      <option key={ln} value={ln}>
                        {ln}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredMembers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No hay miembros que coincidan con el filtro aplicado.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs min-w-[820px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <th className="py-2.5 px-4">Miembro</th>
                        <th className="py-2.5 px-3">Línea / Discipulador</th>
                        <th className="py-2.5 px-3">Estado</th>
                        <th className="py-2.5 px-3">Nivel de Cierre</th>
                        <th className="py-2.5 px-3">Pilares (Aud/Dev/Lec/Soc/Fot/Diezmo)</th>
                        <th className="py-2.5 px-3 text-right">Puntos</th>
                        <th className="py-2.5 px-4 text-right">Ofrenda Mes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredMembers.map((m) => (
                        <tr key={m.memberId}>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {m.fullName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <div>{m.lineName}</div>
                            <div className="text-[11px] text-slate-500">
                              Disc.: {m.sponsorName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{m.status}</td>
                          <td className="py-2.5 px-3">
                            <span className="font-semibold text-slate-900">
                              {formatLeadershipLevelLabel(m.finalLevel)}
                            </span>
                            {m.previousLevel !== m.finalLevel && (
                              <div className="text-[11px] text-emerald-700">
                                Antes: {formatLeadershipLevelLabel(m.previousLevel)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                            {m.audios}/{MONTHLY_TARGETS.AUDIOS} · {m.devocionales}/
                            {MONTHLY_TARGETS.DEVOCIONALES} · {m.resumenes}/
                            {MONTHLY_TARGETS.RESUMENES} · {m.sociales}/
                            {MONTHLY_TARGETS.REUNIONES_SOCIALES} · {m.evidencias}/
                            {MONTHLY_TARGETS.EVIDENCIAS} · {(m.diezmos ?? 0) >= 1 ? 'Sí' : 'No'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {m.totalPoints}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                            {formatCurrency(m.monthlyOfferingAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 6. Photographic Evidences by Category */}
            <section className="space-y-3">
              <div className="border-b border-slate-200 pb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  6. Evidencias Fotográficas del Mes
                </h4>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  Total registradas: {selectedReport.evidenceSummary.totalCount}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                {selectedReport.evidenceSummary.byCategory.map((cat) => (
                  <div
                    key={cat.category}
                    className="flex items-center justify-between px-3 py-2 border border-slate-200 rounded-lg"
                  >
                    <span className="text-slate-700 truncate pr-2">{cat.category}</span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {cat.count}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </article>
      )}
    </div>
  );
};
