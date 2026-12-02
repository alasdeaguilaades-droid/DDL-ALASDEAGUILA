import React, { useMemo, useState } from 'react';
import { Camera, Check, Lock, Maximize2, Plus, Search, Trash2, X } from 'lucide-react';
import {
  EVIDENCE_CATEGORIES,
  formatMonthLabel,
  getCurrentMonthKey,
  MonthClosure,
  NetworkMember,
  WorkEvidence,
  WorkReport,
} from '../../types/ddl';

interface EvidenceGalleryViewProps {
  evidences: WorkEvidence[];
  members: NetworkMember[];
  currentLeaderUid: string;
  isPastoralRole?: boolean;
  closedMonths?: Map<string, MonthClosure>;
  workReports?: WorkReport[];
  onOpenNewEvidence: () => void;
  onDeleteEvidence: (evidenceId: string) => Promise<void>;
  onPurgeClosedMonthEvidences?: (monthKey: string) => Promise<number>;
}

export const EvidenceGalleryView: React.FC<EvidenceGalleryViewProps> = ({
  evidences,
  members,
  currentLeaderUid,
  isPastoralRole = false,
  closedMonths,
  workReports = [],
  onOpenNewEvidence,
  onDeleteEvidence,
  onPurgeClosedMonthEvidences,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selectedItem, setSelectedItem] = useState<WorkEvidence | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [purgingMonthKey, setPurgingMonthKey] = useState<string | null>(null);
  const [purgeNotice, setPurgeNotice] = useState<string | null>(null);

  const closedList = useMemo(
    () =>
      closedMonths
        ? Array.from(closedMonths.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey))
        : [],
    [closedMonths]
  );

  const currentMonthKey = getCurrentMonthKey();

  const galleryStatus = useMemo(() => {
    const countsByMonth = new Map<string, number>();
    let openMonthCount = 0;
    let currentMonthCount = 0;

    for (const ev of evidences) {
      const mk = ev.eventDate.slice(0, 7);
      countsByMonth.set(mk, (countsByMonth.get(mk) || 0) + 1);
      if (mk === currentMonthKey) currentMonthCount += 1;
      if (!closedMonths?.get(mk)) openMonthCount += 1;
    }

    const reportByMonth = new Map<string, WorkReport>();
    for (const r of workReports) {
      reportByMonth.set(r.monthKey, r);
    }

    const closedWithLeftoverPhotos: { closure: MonthClosure; count: number }[] = [];
    const purgedClosedMonths: { closure: MonthClosure; archivedCount: number }[] = [];

    for (const closure of closedList) {
      const remaining = countsByMonth.get(closure.monthKey) || 0;
      if (remaining > 0) {
        closedWithLeftoverPhotos.push({ closure, count: remaining });
      } else {
        const rep = reportByMonth.get(closure.monthKey);
        purgedClosedMonths.push({
          closure,
          archivedCount: rep?.evidenceSummary.totalCount ?? 0,
        });
      }
    }

    return {
      currentMonthCount,
      openMonthCount,
      closedWithLeftoverPhotos,
      purgedClosedMonths,
    };
  }, [evidences, closedMonths, closedList, workReports, currentMonthKey]);

  const memberMap = useMemo(() => {
    const m = new Map<string, NetworkMember>();
    for (const item of members) m.set(item.id, item);
    return m;
  }, [members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evidences.filter((ev) => {
      if (categoryFilter !== 'ALL' && ev.category !== categoryFilter) return false;
      if (q) {
        return (
          ev.title.toLowerCase().includes(q) ||
          ev.description.toLowerCase().includes(q) ||
          ev.lineName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [evidences, categoryFilter, search]);

  const handleDelete = async (id: string) => {
    setDeleting(true);
    try {
      await onDeleteEvidence(id);
      setConfirmDeleteId(null);
      if (selectedItem?.id === id) setSelectedItem(null);
    } finally {
      setDeleting(false);
    }
  };

  const handlePurgeMonth = async (monthKey: string) => {
    if (!onPurgeClosedMonthEvidences) return;
    setPurgingMonthKey(monthKey);
    setPurgeNotice(null);
    try {
      const deletedCount = await onPurgeClosedMonthEvidences(monthKey);
      setPurgeNotice(
        `Se eliminaron ${deletedCount} ${
          deletedCount === 1 ? 'fotografía de evidencia' : 'fotografías de evidencia'
        } de ${formatMonthLabel(
          monthKey
        )} (respaldadas en Reportes de la Obra) y se actualizó Evidencias Fotográficas de Labor.`
      );
    } finally {
      setPurgingMonthKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar evidencia por título, línea o detalle..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <select
            aria-label="Filtrar por categoría"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="ALL">Todas las categorías ({evidences.length})</option>
            {EVIDENCE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onOpenNewEvidence}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Subir Evidencia
        </button>
      </section>

      {/* Estado de Evidencias Fotográficas de Labor */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <Camera className="w-4 h-4 text-[#0B1136] shrink-0" />
            <span>
              <strong>Estado de Evidencias Fotográficas de Labor:</strong>{' '}
              <span className="font-mono font-semibold text-slate-900">{evidences.length}</span>{' '}
              {evidences.length === 1 ? 'fotografía activa' : 'fotografías activas'} (
              <span className="font-mono">{galleryStatus.currentMonthCount}</span> en{' '}
              {formatMonthLabel(currentMonthKey)} ·{' '}
              <span className="font-mono">{galleryStatus.openMonthCount}</span> en meses abiertos)
            </span>
          </div>
          {galleryStatus.purgedClosedMonths.length > 0 && (
            <span className="text-xs font-medium text-emerald-700">
              Meses cerrados depurados:{' '}
              {galleryStatus.purgedClosedMonths
                .map((item) =>
                  item.archivedCount > 0
                    ? `${formatMonthLabel(item.closure.monthKey)} (${item.archivedCount} resp.)`
                    : formatMonthLabel(item.closure.monthKey)
                )
                .join(', ')}
            </span>
          )}
        </div>

        {galleryStatus.closedWithLeftoverPhotos.length > 0 && (
          <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 space-y-2">
            <div className="font-semibold">
              Hay fotografías de meses cerrados pendientes de eliminar:
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {galleryStatus.closedWithLeftoverPhotos.map(({ closure, count }) => (
                <div
                  key={closure.monthKey}
                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-amber-300 rounded-md"
                >
                  <span>
                    <strong>{formatMonthLabel(closure.monthKey)}:</strong> {count}{' '}
                    {count === 1 ? 'foto' : 'fotos'}
                  </span>
                  {isPastoralRole && onPurgeClosedMonthEvidences && (
                    <button
                      type="button"
                      disabled={purgingMonthKey === closure.monthKey}
                      onClick={() => void handlePurgeMonth(closure.monthKey)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white font-semibold rounded hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      {purgingMonthKey === closure.monthKey ? 'Eliminando...' : 'Borrar fotos'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {purgeNotice && (
          <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{purgeNotice}</span>
          </div>
        )}
      </section>

      {closedList.length > 0 && !isPastoralRole && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-950 flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Meses cerrados:</strong>{' '}
            {closedList.map((c) => formatMonthLabel(c.monthKey)).join(', ')}. Solo el Pastor
            General o Pastor de Filial pueden cargar o modificar evidencias de meses cerrados.
          </span>
        </div>
      )}

      {filtered.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Camera className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900">
            {evidences.length === 0
              ? galleryStatus.purgedClosedMonths.length > 0
                ? 'Galería limpia: sin fotografías activas pendientes'
                : 'Aún no hay fotografías de evidencia cargadas'
              : 'No se encontraron evidencias con este filtro'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {evidences.length === 0 && galleryStatus.purgedClosedMonths.length > 0
              ? 'Las fotografías de los meses cerrados fueron eliminadas al aplicar el cierre y su historial quedó respaldado en Reportes de la Obra. Sube nuevas evidencias para el mes en curso.'
              : 'Documenta reuniones sociales semanales, devocionales virtuales, resúmenes de lectura y visitas de seguimiento con respaldo fotográfico.'}
          </p>
          {evidences.length === 0 && (
            <button
              type="button"
              onClick={onOpenNewEvidence}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Subir Evidencia del Mes
            </button>
          )}
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((ev) => {
            const memberName =
              ev.memberId === 'GENERAL'
                ? 'Actividad de Red'
                : memberMap.get(ev.memberId)?.fullName || 'Miembro de Red';
            const isConfirming = confirmDeleteId === ev.id;
            const canDeleteThisEvidence = ev.leaderUid === currentLeaderUid || isPastoralRole;

            return (
              <article
                key={ev.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                <div
                  onClick={() => setSelectedItem(ev)}
                  className="aspect-video bg-slate-100 relative overflow-hidden cursor-pointer group"
                >
                  <img
                    src={ev.imageDataUrl}
                    alt={ev.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <button
                    type="button"
                    aria-label="Ampliar fotografía"
                    className="absolute bottom-2.5 right-2.5 p-2 bg-slate-950/75 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-xs text-slate-500 font-mono">
                      {ev.eventDate} · {ev.category}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 leading-snug">
                      {ev.title}
                    </h3>
                    <div className="text-xs text-slate-500">
                      {memberName}
                      {ev.lineName ? ` · ${ev.lineName}` : ''}
                    </div>
                    {ev.description && (
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed pt-1">
                        {ev.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setSelectedItem(ev)}
                      className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      Ver detalle
                    </button>

                    {!canDeleteThisEvidence ? (
                      <span className="text-[11px] text-slate-400">De otro líder</span>
                    ) : closedMonths?.get(ev.eventDate.slice(0, 7)) && !isPastoralRole ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                        <Lock className="w-3 h-3" />
                        Mes cerrado
                      </span>
                    ) : isConfirming ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDelete(ev.id)}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                        >
                          {deleting ? 'Borrando...' : 'Eliminar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ev.id)}
                        aria-label="Eliminar evidencia"
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Lightbox Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  {selectedItem.title}
                </h3>
                <div className="text-xs text-slate-500 font-mono">
                  {selectedItem.eventDate} · {selectedItem.category}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Cerrar vista ampliada"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-900 max-h-[65vh] flex items-center justify-center overflow-hidden">
              <img
                src={selectedItem.imageDataUrl}
                alt={selectedItem.title}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            {selectedItem.description && (
              <div className="p-5 text-sm text-slate-700 leading-relaxed">
                {selectedItem.description}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
