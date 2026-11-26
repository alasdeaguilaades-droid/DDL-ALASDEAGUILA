import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CircleDollarSign,
  Landmark,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_FUND_DISTRIBUTION,
  formatCurrency,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  FundDistributionPercentages,
  getCurrentMonthKey,
  getLeaderOfferingPercentage,
  getRecentMonthKeys,
  isExemptLeadershipLevel,
  LeaderProfile,
  OfferingRecord,
} from '../../types/ddl';

interface GeneralFundViewProps {
  leader: LeaderProfile;
  offerings: OfferingRecord[];
  distribution: FundDistributionPercentages;
  loading: boolean;
  onOpenNewOffering: () => void;
  onDeleteOffering: (offeringId: string) => Promise<void>;
  onSaveDistribution: (next: FundDistributionPercentages) => Promise<void>;
}

interface DistributionBucketMeta {
  key: keyof FundDistributionPercentages;
  label: string;
  subtitle: string;
  color: string;
  barClass: string;
  isSuperior?: boolean;
}

function getDistributionBuckets(pastorLevel: LeaderProfile['leadershipLevel']): DistributionBucketMeta[] {
  const isFilialPastor = pastorLevel === 'Pastor de Filial';
  return [
    {
      key: 'pastorYFilial',
      label: isFilialPastor ? 'Pastor de Filial' : 'Pastor General',
      subtitle: isFilialPastor
        ? 'Porcentaje superior asignado a cobertura pastoral de esta filial'
        : 'Porcentaje superior asignado a cobertura pastoral de la Sede Central',
      color: '#0B1136',
      barClass: 'bg-[#0B1136]',
      isSuperior: true,
    },
    {
      key: 'lideresPastorales',
      label: 'Líderes Pastorales y de Línea',
      subtitle: 'Se reparte únicamente entre Líder de Línea y Líder Pastoral',
      color: '#D97706',
      barClass: 'bg-amber-600',
    },
    {
      key: 'proyectosInfraestructura',
      label: 'Proyectos y Ayuda Social',
      subtitle: 'Proyectos de mejora, equipamiento y asistencia solidaria a familias',
      color: '#2563EB',
      barClass: 'bg-blue-600',
    },
    {
      key: 'ahorroGeneral',
      label: 'Ahorro General',
      subtitle: 'Reserva estratégica y sostenibilidad del centro DDL',
      color: '#475569',
      barClass: 'bg-slate-600',
    },
    {
      key: 'ayudaSocial',
      label: 'Diezmo',
      subtitle: 'Aporte ministerial de diezmo del Fondo General DDL',
      color: '#059669',
      barClass: 'bg-emerald-600',
    },
  ];
}

export const GeneralFundView: React.FC<GeneralFundViewProps> = ({
  leader,
  offerings,
  distribution,
  loading,
  onOpenNewOffering,
  onDeleteOffering,
  onSaveDistribution,
}) => {
  const canViewFund = isExemptLeadershipLevel(leader.leadershipLevel);
  const pastorBucketLabel =
    leader.leadershipLevel === 'Pastor de Filial' ? 'Pastor de Filial' : 'Pastor General';
  const distributionBuckets = useMemo(
    () => getDistributionBuckets(leader.leadershipLevel),
    [leader.leadershipLevel]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(6));
    set.add(getCurrentMonthKey());
    for (const off of offerings) {
      if (off.monthKey) set.add(off.monthKey);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [offerings]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [selectedLine, setSelectedLine] = useState<string>('ALL');
  const [hoveredBucket, setHoveredBucket] = useState<keyof FundDistributionPercentages | null>(null);
  const [editingPct, setEditingPct] = useState(false);
  const [draftPct, setDraftPct] = useState<FundDistributionPercentages>(distribution);
  const [savingPct, setSavingPct] = useState(false);
  const [pctError, setPctError] = useState<string | null>(null);
  const [pctNotice, setPctNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    setDraftPct(distribution);
  }, [distribution]);

  const monthOfferings = useMemo(() => {
    const byMonth =
      selectedMonth === 'ALL'
        ? offerings
        : offerings.filter((o) => o.monthKey === selectedMonth);
    return selectedLine === 'ALL'
      ? byMonth
      : byMonth.filter((o) => o.lineName === selectedLine);
  }, [offerings, selectedMonth, selectedLine]);

  const lineOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of offerings) {
      if (o.lineName) set.add(o.lineName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [offerings]);

  const totalAmount = useMemo(
    () => monthOfferings.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
    [monthOfferings]
  );

  // Totals by Discipleship Line
  const lineSummary = useMemo(() => {
    const map = new Map<
      string,
      { lineName: string; total: number; count: number; leaders: Set<string> }
    >();
    for (const o of monthOfferings) {
      const key = o.lineName || 'Sin Línea';
      const current = map.get(key) || {
        lineName: key,
        total: 0,
        count: 0,
        leaders: new Set<string>(),
      };
      current.total += Number(o.amount) || 0;
      current.count += 1;
      current.leaders.add(o.leaderUid);
      map.set(key, current);
    }
    return Array.from(map.values())
      .map((item) => ({
        lineName: item.lineName,
        total: Math.round(item.total * 100) / 100,
        count: item.count,
        leadersCount: item.leaders.size,
        sharePct: totalAmount > 0 ? Math.round((item.total / totalAmount) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [monthOfferings, totalAmount]);

  // Totals by Leader for the selected period
  const leaderSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        leaderUid: string;
        leaderName: string;
        leaderLevel: OfferingRecord['leaderLevel'];
        lines: Set<string>;
        count: number;
        total: number;
        latestDate: string;
      }
    >();

    for (const o of monthOfferings) {
      const current = map.get(o.leaderUid) || {
        leaderUid: o.leaderUid,
        leaderName: o.leaderName,
        leaderLevel: o.leaderLevel,
        lines: new Set<string>(),
        count: 0,
        total: 0,
        latestDate: o.offeringDate,
      };
      current.total += Number(o.amount) || 0;
      current.count += 1;
      current.lines.add(o.lineName);
      if (o.offeringDate > current.latestDate) {
        current.latestDate = o.offeringDate;
      }
      map.set(o.leaderUid, current);
    }

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        linesText: Array.from(row.lines).join(', '),
        total: Math.round(row.total * 100) / 100,
        sharePct: totalAmount > 0 ? Math.round((row.total / totalAmount) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [monthOfferings, totalAmount]);

  // Calculated allocation per bucket
  const distributionRows = useMemo(() => {
    return distributionBuckets.map((meta) => {
      const pct = Number(distribution[meta.key]) || 0;
      const allocatedAmount = Math.round(((totalAmount * pct) / 100) * 100) / 100;
      const dynamicSubtitle =
        meta.key === 'lideresPastorales'
          ? `Líder de Línea (${getLeaderOfferingPercentage('Líder de Línea', distribution)}%) · Líder Pastoral (${getLeaderOfferingPercentage('Líder Pastoral', distribution)}%)`
          : meta.subtitle;
      return {
        ...meta,
        subtitle: dynamicSubtitle,
        pct,
        allocatedAmount,
      };
    });
  }, [distributionBuckets, distribution, totalAmount]);

  // Donut chart segments (stroke-dasharray on SVG circle with r = 70, circumference = 439.822)
  const donutSegments = useMemo(() => {
    const radius = 70;
    const circumference = 2 * Math.PI * radius;
    let cumulativeFraction = 0;

    return distributionRows.map((row) => {
      const fraction = Math.max(0, row.pct) / 100;
      const dashLength = fraction * circumference;
      const offset = -cumulativeFraction * circumference;
      cumulativeFraction += fraction;
      return {
        ...row,
        radius,
        circumference,
        dashArray: `${dashLength} ${circumference - dashLength}`,
        dashOffset: offset,
      };
    });
  }, [distributionRows]);

  const draftSum =
    Math.round(
      ((Number(draftPct.ahorroGeneral) || 0) +
        (Number(draftPct.ayudaSocial) || 0) +
        (Number(draftPct.proyectosInfraestructura) || 0) +
        (Number(draftPct.lideresPastorales) || 0) +
        (Number(draftPct.pastorYFilial) || 0)) *
        10
    ) / 10;

  const handleSavePct = async (e: React.FormEvent) => {
    e.preventDefault();
    setPctError(null);
    setPctNotice(null);
    setSavingPct(true);
    try {
      await onSaveDistribution(draftPct);
      setPctNotice('Porcentajes de distribución actualizados correctamente.');
      setEditingPct(false);
    } catch (err) {
      setPctError(err instanceof Error ? err.message : 'No se pudieron guardar los porcentajes.');
    } finally {
      setSavingPct(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteOffering(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  if (!canViewFund) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">Acceso restringido a nivel pastoral</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          El módulo Fondo General DDL y los montos totales por línea discipular están habilitados
          únicamente para Pastor General y Pastor de Filial.
        </p>
      </section>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6 h-72 animate-pulse" />
      </div>
    );
  }

  const activeBucket = hoveredBucket
    ? distributionRows.find((b) => b.key === hoveredBucket)
    : distributionRows[0];

  const periodLabel =
    selectedMonth === 'ALL' ? 'Acumulado Histórico' : formatMonthLabel(selectedMonth);

  return (
    <div className="space-y-6">
      {/* Header & Period Filters */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Landmark className="w-4 h-4 text-[#0B1136]" />
            <span>
              Administración Pastoral · {formatLeadershipLevelLabel(leader.leadershipLevel)} ·{' '}
              {leader.branch}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Fondo General DDL
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Consolidado mensual de ofrendas por línea discipular, registros por líder y distribución
            gráfica porcentual del fondo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Filtrar por mes"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 text-xs font-mono font-medium border border-slate-300 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="ALL">Todo el historial</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthLabel(mk)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por línea discipular"
            value={selectedLine}
            onChange={(e) => setSelectedLine(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700 max-w-[180px]"
          >
            <option value="ALL">Todas las líneas</option>
            {lineOptions.map((ln) => (
              <option key={ln} value={ln}>
                {ln}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setEditingPct((prev) => !prev);
              setPctError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Configurar %
          </button>

          <button
            type="button"
            onClick={onOpenNewOffering}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            <CircleDollarSign className="w-4 h-4" />
            Registrar Ofrenda
          </button>
        </div>
      </section>

      {pctNotice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{pctNotice}</span>
        </div>
      )}

      {/* Optional Percentage Configuration Editor */}
      {editingPct && (
        <form
          onSubmit={handleSavePct}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Ajustar Porcentajes de Distribución del Fondo
              </h3>
              <p className="text-xs text-slate-500">
                Los 5 rubros deben sumar exactamente 100%, manteniendo un porcentaje superior para{' '}
                <strong>{pastorBucketLabel}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraftPct({ ...DEFAULT_FUND_DISTRIBUTION });
                setPctError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restablecer valores base
            </button>
          </div>

          {pctError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-800">
              {pctError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {distributionBuckets.map((bucket) => (
              <div key={bucket.key} className="space-y-1.5">
                <label
                  htmlFor={`pct-${bucket.key}`}
                  className="block text-xs font-medium text-slate-700"
                >
                  {bucket.label}
                </label>
                <div className="relative">
                  <input
                    id={`pct-${bucket.key}`}
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={draftPct[bucket.key]}
                    onChange={(e) =>
                      setDraftPct((prev) => ({
                        ...prev,
                        [bucket.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full pl-3 pr-7 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                    %
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-mono tabular-nums">
              Suma total:{' '}
              <span
                className={`font-bold ${draftSum === 100 ? 'text-emerald-700' : 'text-red-700'}`}
              >
                {draftSum}%
              </span>{' '}
              / 100%
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingPct(false);
                  setDraftPct(distribution);
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPct || draftSum !== 100}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-50 cursor-pointer"
              >
                {savingPct ? 'Guardando...' : 'Guardar Distribución'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Total Fondo ({periodLabel})
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
            {formatCurrency(totalAmount)}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {monthOfferings.length} {monthOfferings.length === 1 ? 'ofrenda registrada' : 'ofrendas registradas'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Líneas Discipulares con Aporte</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
            {lineSummary.length}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {lineSummary[0]
              ? `Mayor aporte: ${lineSummary[0].lineName} (${formatCurrency(lineSummary[0].total)})`
              : 'Sin registros en este período'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Líderes con Registro</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
            {leaderSummary.length}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {leaderSummary[0]
              ? `Top: ${leaderSummary[0].leaderName}`
              : 'Esperando registros mensuales'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            {pastorBucketLabel} ({distribution.pastorYFilial}%)
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0B1136]">
            {formatCurrency((totalAmount * distribution.pastorYFilial) / 100)}
          </div>
          <div className="text-xs text-slate-500">Porcentaje superior asignado</div>
        </div>
      </section>

      {/* Graphical Distribution Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Donut Chart */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div className="border-b border-slate-200 pb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Gráfica de Distribución Porcentual
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Proporción de los 5 rubros del Fondo General DDL ({periodLabel})
            </p>
          </div>

          <div className="flex flex-col items-center justify-center py-2">
            <div className="relative w-52 h-52">
              <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90" role="img" aria-label="Gráfica circular de distribución del Fondo General DDL">
                <circle
                  cx="90"
                  cy="90"
                  r="70"
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="24"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="90"
                    cy="90"
                    r={seg.radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={hoveredBucket === seg.key ? 28 : 24}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredBucket(seg.key)}
                    onMouseLeave={() => setHoveredBucket(null)}
                  />
                ))}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none">
                <span className="text-[11px] font-medium text-slate-500 leading-tight">
                  {activeBucket ? activeBucket.label : 'Total Fondo'}
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {activeBucket ? `${activeBucket.pct}%` : '100%'}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  {activeBucket
                    ? formatCurrency(activeBucket.allocatedAmount)
                    : formatCurrency(totalAmount)}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 grid grid-cols-1 gap-1.5 text-xs">
            {distributionRows.map((row) => (
              <div
                key={row.key}
                onMouseEnter={() => setHoveredBucket(row.key)}
                onMouseLeave={() => setHoveredBucket(null)}
                className="flex items-center justify-between py-1 px-1.5 rounded hover:bg-slate-50 transition-colors cursor-default"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="text-slate-700 truncate font-medium">{row.label}</span>
                </div>
                <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                  {row.pct}% · {formatCurrency(row.allocatedAmount)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Horizontal Bar Breakdown */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Asignación Exacta por Destino del Fondo
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Montos distribuidos automáticamente sobre {formatCurrency(totalAmount)}
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#0B1136]">
              Base: 100%
            </span>
          </div>

          <div className="space-y-4">
            {distributionRows.map((row) => (
              <div
                key={row.key}
                onMouseEnter={() => setHoveredBucket(row.key)}
                onMouseLeave={() => setHoveredBucket(null)}
                className="space-y-1.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="text-sm font-semibold text-slate-900">{row.label}</span>
                    {row.isSuperior && (
                      <span className="ml-2 text-xs font-medium text-[#0B1136]">
                        · Porcentaje superior
                      </span>
                    )}
                    <div className="text-xs text-slate-500">{row.subtitle}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <span className="text-sm font-bold text-slate-900">
                      {formatCurrency(row.allocatedAmount)}
                    </span>
                    <span className="text-xs text-slate-500 ml-2">({row.pct}%)</span>
                  </div>
                </div>
                <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${row.barClass}`}
                    style={{ width: `${Math.min(100, row.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Total Generated per Discipleship Line */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Monto Total Generado por Línea Discipular
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Aportación acumulada de cada línea discipular durante {periodLabel}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {lineSummary.length} {lineSummary.length === 1 ? 'línea' : 'líneas'}
          </span>
        </div>

        {lineSummary.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Aún no hay ofrendas registradas para {periodLabel}.
            </p>
            <button
              type="button"
              onClick={onOpenNewOffering}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 cursor-pointer"
            >
              <CircleDollarSign className="w-4 h-4" />
              Registrar Primera Ofrenda
            </button>
          </div>
        ) : (
          <div className="p-6 space-y-4">
            {lineSummary.map((line) => (
              <div key={line.lineName} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">{line.lineName}</span>
                    <span className="text-xs text-slate-500 ml-2 font-mono tabular-nums">
                      {line.count} {line.count === 1 ? 'registro' : 'registros'} ·{' '}
                      {line.leadersCount} {line.leadersCount === 1 ? 'líder' : 'líderes'}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums shrink-0">
                    <span className="font-bold text-slate-900">{formatCurrency(line.total)}</span>
                    <span className="text-xs text-slate-500 ml-2">({line.sharePct}%)</span>
                  </div>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0B1136] rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(2, line.sharePct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Monthly Registry per Leader */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Registro Mensual por Líder ({periodLabel})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Resumen de los registros realizados por cada líder en el período seleccionado
            </p>
          </div>
        </div>

        {leaderSummary.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            No se encontraron registros de líderes en {periodLabel}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Líder</th>
                  <th className="py-3 px-4">Línea(s) Discipular(es)</th>
                  <th className="py-3 px-4 text-right">Registros</th>
                  <th className="py-3 px-4 text-right">Último Registro</th>
                  <th className="py-3 px-6 text-right">Monto Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {leaderSummary.map((row) => (
                  <tr key={row.leaderUid} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-3 px-6">
                      <div className="font-medium text-slate-900">{row.leaderName}</div>
                      <div className="text-xs text-slate-500">
                        {formatLeadershipLevelLabel(row.leaderLevel)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 text-xs">{row.linesText}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {row.count}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                      {row.latestDate}
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums">
                      <div className="font-semibold text-slate-900">
                        {formatCurrency(row.total)}
                      </div>
                      <div className="text-[11px] text-slate-500">{row.sharePct}% del fondo</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Detailed Ledger of Individual Entries */}
      {monthOfferings.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              Detalle de Ofrendas Registradas
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Historial individual de movimientos recibidos en {periodLabel}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Fecha</th>
                  <th className="py-3 px-4">Líder</th>
                  <th className="py-3 px-4">Línea Discipular</th>
                  <th className="py-3 px-4">Concepto / Notas</th>
                  <th className="py-3 px-4 text-right">Monto</th>
                  <th className="py-3 px-6 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {monthOfferings.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {item.offeringDate}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.leaderName}</div>
                      <div className="text-xs text-slate-500">
                        {formatLeadershipLevelLabel(item.leaderLevel)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-800 font-medium">{item.lineName}</td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-medium text-slate-800">{item.category}</div>
                      {item.notes && (
                        <div className="text-xs text-slate-500 max-w-xs truncate">{item.notes}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatCurrency(item.amount)}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      {confirmDeleteId === item.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleConfirmDelete(item.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                          >
                            {deletingId === item.id ? 'Borrando...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Eliminar registro de ${item.leaderName}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
