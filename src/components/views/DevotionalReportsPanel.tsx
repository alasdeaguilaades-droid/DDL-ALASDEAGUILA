import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  RefreshCw,
  Search,
  Users,
  Video,
} from 'lucide-react';
import {
  DevotionalReportAttendeeRow,
  fetchDevotionalAttendanceReport,
  fetchDevotionalReportHistory,
} from '../../firebase/ddlService';
import { formatLeadershipLevelLabel, VirtualDevotional } from '../../types/ddl';

interface DevotionalReportsPanelProps {
  uid: string;
  fallbackDevotionals: VirtualDevotional[];
  onBack: () => void;
}

function getDevotionalStartMs(dev: VirtualDevotional): number {
  if (dev.startedAtMs && dev.startedAtMs > 0) return dev.startedAtMs;
  if (dev.createdAt?.seconds) return dev.createdAt.seconds * 1000;
  return 0;
}

function formatDateLabel(ms: number): string {
  if (!ms) return 'Fecha no disponible';
  return new Date(ms).toLocaleDateString('es-ES', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTimeLabel(ms: number): string {
  if (!ms) return '--:--';
  return new Date(ms).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationLabel(dev: VirtualDevotional): string {
  const start = getDevotionalStartMs(dev);
  if (!start) return '—';
  if (dev.status === 'En Vivo') return 'En curso';
  if (!dev.endedAtMs || dev.endedAtMs <= start) return '—';
  const mins = Math.max(1, Math.round((dev.endedAtMs - start) / 60_000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

function roleLabel(role: 'host' | 'panelist' | 'viewer'): string {
  if (role === 'host') return 'Anfitrión';
  if (role === 'panelist') return 'Panelista';
  return 'Invitado';
}

export const DevotionalReportsPanel: React.FC<DevotionalReportsPanelProps> = ({
  uid,
  fallbackDevotionals,
  onBack,
}) => {
  const [devotionals, setDevotionals] = useState<VirtualDevotional[]>(fallbackDevotionals);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    fallbackDevotionals[0]?.id || null
  );
  const [attendanceByDevId, setAttendanceByDevId] = useState<
    Record<string, DevotionalReportAttendeeRow[]>
  >({});
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedList, setCopiedList] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const fetched = await fetchDevotionalReportHistory(uid);
      const merged = new Map<string, VirtualDevotional>();
      for (const d of fallbackDevotionals) merged.set(d.id, d);
      for (const d of fetched) merged.set(d.id, d);
      const sorted = Array.from(merged.values()).sort((a, b) => {
        const aLive = a.status === 'En Vivo' ? 1 : 0;
        const bLive = b.status === 'En Vivo' ? 1 : 0;
        if (aLive !== bLive) return bLive - aLive;
        return getDevotionalStartMs(b) - getDevotionalStartMs(a);
      });
      setDevotionals(sorted);
      setSelectedId((prev) => {
        if (prev && sorted.some((d) => d.id === prev)) return prev;
        return sorted[0]?.id || null;
      });
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'No se pudo cargar el historial de devocionales.'
      );
    } finally {
      setLoadingList(false);
    }
  }, [uid, fallbackDevotionals]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const loadAttendanceFor = useCallback(async (devId: string) => {
    setLoadingAttendance(true);
    setAttendanceError(null);
    try {
      const rows = await fetchDevotionalAttendanceReport(devId);
      setAttendanceByDevId((prev) => ({ ...prev, [devId]: rows }));
    } catch (err) {
      setAttendanceError(
        err instanceof Error ? err.message : 'No se pudo cargar la asistencia de esta transmisión.'
      );
    } finally {
      setLoadingAttendance(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    if (attendanceByDevId[selectedId] !== undefined) return;
    void loadAttendanceFor(selectedId);
  }, [selectedId, attendanceByDevId, loadAttendanceFor]);

  const selectedDevotional = useMemo(
    () => devotionals.find((d) => d.id === selectedId) || null,
    [devotionals, selectedId]
  );

  const selectedRows = useMemo(
    () => (selectedId ? attendanceByDevId[selectedId] || [] : []),
    [selectedId, attendanceByDevId]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return selectedRows;
    return selectedRows.filter(
      (r) =>
        r.displayName.toLowerCase().includes(q) ||
        roleLabel(r.role).toLowerCase().includes(q) ||
        (r.source === 'web_publica' ? 'web pública' : 'plataforma').includes(q)
    );
  }, [selectedRows, searchQuery]);

  const selectedStats = useMemo(() => {
    let publicGuests = 0;
    let platformMembers = 0;
    for (const r of selectedRows) {
      if (r.source === 'web_publica') publicGuests += 1;
      else platformMembers += 1;
    }
    return {
      total: selectedRows.length,
      publicGuests,
      platformMembers,
    };
  }, [selectedRows]);

  const handleRefreshAll = async () => {
    setAttendanceByDevId({});
    await loadHistory();
    if (selectedId) {
      await loadAttendanceFor(selectedId);
    }
  };

  const handleCopyList = async () => {
    if (!selectedDevotional) return;
    const startMs = getDevotionalStartMs(selectedDevotional);
    const lines = [
      `Reporte de Devocional Virtual`,
      `Título: ${selectedDevotional.title}`,
      `Fecha: ${formatDateLabel(startMs)} (${formatTimeLabel(startMs)})`,
      `Duración: ${formatDurationLabel(selectedDevotional)}`,
      `Total de asistentes: ${selectedRows.length}`,
      '',
      ...selectedRows.map(
        (r, idx) =>
          `${idx + 1}. ${r.displayName} (${roleLabel(r.role)} · ${formatTimeLabel(r.firstJoinedAtMs)})`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2500);
    } catch {
      setAttendanceError('No se pudo copiar automáticamente la lista.');
    }
  };

  const handleExportCsv = () => {
    if (!selectedDevotional) return;
    const startMs = getDevotionalStartMs(selectedDevotional);
    const dateStr = startMs ? new Date(startMs).toISOString().slice(0, 10) : 'sin-fecha';
    const header = [
      'Devocional',
      'Fecha',
      'Nombre',
      'Rol',
      'Origen',
      'Hora de ingreso',
      'Ingresos registrados',
    ];
    const csvLines = [
      header.map(escapeCsvCell).join(','),
      ...selectedRows.map((r) =>
        [
          selectedDevotional.title,
          formatDateLabel(startMs),
          r.displayName,
          roleLabel(r.role),
          r.source === 'web_publica' ? 'Web pública' : 'Plataforma',
          formatTimeLabel(r.firstJoinedAtMs),
          String(r.entriesCount),
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-devocional-${dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B1136] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver a Devocional Virtual
            </button>
          </div>
          <h2 className="text-xl font-bold text-slate-900">Reportes de devocionales</h2>
          <p className="text-xs text-slate-600">
            Registro histórico de transmisiones con fecha, duración y lista de asistentes que
            ingresaron su nombre.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefreshAll()}
          disabled={loadingList || loadingAttendance}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-55 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingList || loadingAttendance ? 'animate-spin' : ''}`}
          />
          Actualizar reportes
        </button>
      </div>

      {listError && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {listError}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Transmisiones
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {devotionals.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Asistentes (seleccionado)
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {selectedId && attendanceByDevId[selectedId] ? selectedStats.total : '—'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Web pública
          </div>
          <div className="mt-1 text-2xl font-bold text-[#0B1136] tabular-nums">
            {selectedId && attendanceByDevId[selectedId] ? selectedStats.publicGuests : '—'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Desde plataforma
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-700 tabular-nums">
            {selectedId && attendanceByDevId[selectedId] ? selectedStats.platformMembers : '—'}
          </div>
        </div>
      </div>

      {/* Main Split: History List + Selected Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Transmissions List */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Historial de transmisiones
            </h3>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {devotionals.length}
            </span>
          </div>

          {loadingList && devotionals.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Cargando transmisiones...
            </div>
          ) : devotionals.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-1">
              <p className="font-semibold text-slate-700">Aún no hay devocionales registrados</p>
              <p>
                Cuando inicies un Devocional Virtual, aparecerá aquí junto con la asistencia.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {devotionals.map((dev) => {
                const startMs = getDevotionalStartMs(dev);
                const isSelected = dev.id === selectedId;
                const cachedCount = attendanceByDevId[dev.id]?.length;
                return (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(dev.id);
                      setSearchQuery('');
                    }}
                    className={`w-full text-left p-4 transition-colors cursor-pointer space-y-1.5 ${
                      isSelected ? 'bg-emerald-50/75 border-l-4 border-emerald-700' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 line-clamp-2">
                        {dev.title}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded shrink-0 ${
                          dev.status === 'En Vivo'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {dev.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {formatDateLabel(startMs)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {formatTimeLabel(startMs)} · {formatDurationLabel(dev)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Video className="w-3 h-3" />
                        {dev.meetUrl ? 'Google Meet' : 'Sala integrada'}
                      </span>
                      {cachedCount !== undefined && (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                          <Users className="w-3 h-3" />
                          {cachedCount} {cachedCount === 1 ? 'asistente' : 'asistentes'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Selected Devotional Attendance Detail */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!selectedDevotional ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Selecciona una transmisión a la izquierda para ver su lista de asistencia.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {selectedDevotional.title}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Anfitrión: <strong>{selectedDevotional.hostName}</strong> (
                    {formatLeadershipLevelLabel(selectedDevotional.hostLevel)}) ·{' '}
                    {formatDateLabel(getDevotionalStartMs(selectedDevotional))} ·{' '}
                    {formatTimeLabel(getDevotionalStartMs(selectedDevotional))} · Duración:{' '}
                    {formatDurationLabel(selectedDevotional)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={selectedRows.length === 0}
                    onClick={() => void handleCopyList()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    {copiedList ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ¡Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar lista
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={selectedRows.length === 0}
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exportar CSV
                  </button>
                </div>
              </div>

              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar asistente por nombre, rol u origen..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  Mostrando {filteredRows.length} de {selectedRows.length}
                </span>
              </div>

              {attendanceError && (
                <div className="m-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                  {attendanceError}
                </div>
              )}

              {loadingAttendance && !attendanceByDevId[selectedDevotional.id] ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Cargando lista de asistencia...
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 space-y-1">
                  <p className="font-semibold text-slate-700">
                    {selectedRows.length === 0
                      ? 'Aún no hay asistentes registrados en esta transmisión'
                      : 'Sin coincidencias con tu búsqueda'}
                  </p>
                  {selectedRows.length === 0 && (
                    <p>
                      Cada persona que escriba su nombre al entrar desde{' '}
                      <strong>VER Devocional Virtual</strong> aparecerá registrada aquí.
                    </p>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">#</th>
                        <th className="py-2.5 px-4 font-semibold">Nombre</th>
                        <th className="py-2.5 px-4 font-semibold">Rol</th>
                        <th className="py-2.5 px-4 font-semibold">Origen</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Hora de ingreso</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row, index) => (
                        <tr key={row.key} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {row.displayName}
                            {row.entriesCount > 1 && (
                              <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                                ({row.entriesCount} ingresos)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                                row.role === 'host'
                                  ? 'bg-amber-100 text-amber-800'
                                  : row.role === 'panelist'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {roleLabel(row.role)}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {row.source === 'web_publica' ? 'Web pública' : 'Plataforma'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 text-right tabular-nums">
                            {formatTimeLabel(row.firstJoinedAtMs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
