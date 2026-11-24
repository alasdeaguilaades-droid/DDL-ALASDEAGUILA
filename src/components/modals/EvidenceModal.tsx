import React, { useEffect, useMemo, useState } from 'react';
import { ImagePlus, Lock, ShieldCheck, Upload, X } from 'lucide-react';
import {
  EVIDENCE_CATEGORIES,
  EvidenceCategory,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  getTodayDateStr,
  MONTHLY_TARGETS,
  MonthClosure,
  NetworkMember,
  VALIDATION_LIMITS,
} from '../../types/ddl';
import { compressImageToDataUrl } from '../../utils/imageCompressor';

interface EvidenceModalProps {
  isOpen: boolean;
  members: NetworkMember[];
  currentLeaderUid: string;
  isPastoralRole?: boolean;
  closedMonths?: Map<string, MonthClosure>;
  ownMemberRecord?: NetworkMember | null;
  onClose: () => void;
  onSave: (data: {
    title: string;
    category: EvidenceCategory;
    eventDate: string;
    memberId: string;
    lineName: string;
    description: string;
    imageDataUrl: string;
  }) => Promise<void>;
}

export const EvidenceModal: React.FC<EvidenceModalProps> = ({
  isOpen,
  members,
  currentLeaderUid,
  isPastoralRole = false,
  closedMonths,
  ownMemberRecord,
  onClose,
  onSave,
}) => {
  const selectableMembers = useMemo(
    () =>
      isPastoralRole
        ? members
        : members.filter((m) => m.leaderUid === currentLeaderUid),
    [members, currentLeaderUid, isPastoralRole]
  );
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EvidenceCategory>('Reunión Social Semanal');
  const [eventDate, setEventDate] = useState(getTodayDateStr());
  const [memberId, setMemberId] = useState('GENERAL');
  const [lineName, setLineName] = useState('');
  const [description, setDescription] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [processingImage, setProcessingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedMonthKey = eventDate && eventDate.length >= 7 ? eventDate.slice(0, 7) : '';
  const activeClosure = selectedMonthKey ? closedMonths?.get(selectedMonthKey) : undefined;
  const lockedByClosure = Boolean(activeClosure && !isPastoralRole);

  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setCategory('Reunión Social Semanal');
    setEventDate(getTodayDateStr());
    setMemberId(ownMemberRecord ? ownMemberRecord.id : 'GENERAL');
    setLineName(ownMemberRecord ? ownMemberRecord.lineName : '');
    setDescription('');
    setImageDataUrl('');
    setError(null);
  }, [isOpen, ownMemberRecord]);

  if (!isOpen) return null;

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Selecciona un archivo de imagen válido (JPG, PNG o WebP).');
      return;
    }

    setError(null);
    setProcessingImage(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo procesar la fotografía.');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleMemberChange = (selectedId: string) => {
    setMemberId(selectedId);
    if (ownMemberRecord && selectedId === ownMemberRecord.id) {
      setLineName(ownMemberRecord.lineName);
      return;
    }
    if (selectedId !== 'GENERAL') {
      const found = selectableMembers.find((m) => m.id === selectedId);
      if (found) setLineName(found.lineName);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (lockedByClosure && activeClosure) {
      setError(
        `El mes ${formatMonthLabel(selectedMonthKey)} fue cerrado por ${activeClosure.pastorName}. Solo el Pastor General o Pastor de Filial pueden agregar evidencias después del cierre.`
      );
      return;
    }
    if (title.trim().length < VALIDATION_LIMITS.EVIDENCE_TITLE_MIN) {
      setError('Ingresa un título descriptivo (mínimo 2 caracteres).');
      return;
    }
    if (!imageDataUrl) {
      setError('Debes cargar una fotografía de evidencia.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        category,
        eventDate,
        memberId,
        lineName: lineName.trim(),
        description: description.trim(),
        imageDataUrl,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la evidencia.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="evidence-modal-title" className="text-lg font-semibold text-slate-900">
            Subir Evidencia Fotográfica
          </h2>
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
          {lockedByClosure && activeClosure && (
            <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                <strong>Mes cerrado ({formatMonthLabel(selectedMonthKey)}):</strong> Cerrado por{' '}
                {activeClosure.pastorName} ({formatLeadershipLevelLabel(activeClosure.pastorLevel)}).
                Solo el Pastor General o Pastor de Filial pueden cargar evidencias para este mes.
              </span>
            </div>
          )}

          {activeClosure && isPastoralRole && (
            <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/70 text-xs text-blue-950 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B1136] shrink-0 mt-0.5" />
              <span>
                El mes {formatMonthLabel(selectedMonthKey)} ya tiene cierre aplicado. Estás cargando
                evidencia con permiso especial pastoral.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Photo Picker */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Fotografía de respaldo (Meta mensual: {MONTHLY_TARGETS.EVIDENCIAS} fotos · 10% del escalafón)
            </span>
            <label className="block border border-dashed border-slate-300 rounded-xl p-4 text-center hover:border-blue-700 hover:bg-slate-50 transition-colors cursor-pointer">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
              {processingImage ? (
                <div className="py-6 text-sm text-slate-600">Optimizando fotografía...</div>
              ) : imageDataUrl ? (
                <div className="space-y-3">
                  <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                    <img
                      src={imageDataUrl}
                      alt="Vista previa de evidencia"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                    <Upload className="w-3.5 h-3.5" />
                    Cambiar fotografía
                  </div>
                </div>
              ) : (
                <div className="py-6 flex flex-col items-center gap-2 text-slate-500">
                  <ImagePlus className="w-7 h-7 text-slate-400" />
                  <div className="text-sm font-medium text-slate-700">
                    Haz clic para seleccionar una fotografía
                  </div>
                  <div className="text-xs text-slate-400">
                    JPG, PNG o WebP — Se optimiza automáticamente al subir
                  </div>
                </div>
              )}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="ev-title" className="block text-xs font-medium text-slate-700">
                Título de la actividad
              </label>
              <input
                id="ev-title"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.EVIDENCE_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Reunión Social Línea Alpha"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-category" className="block text-xs font-medium text-slate-700">
                Categoría del modelo
              </label>
              <select
                id="ev-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as EvidenceCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {EVIDENCE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'Devocional Virtual'
                      ? 'Devocional Virtual (Captura de reunión virtual)'
                      : cat === 'Reunión Social Semanal'
                        ? 'Reunión Social Semanal (Foto de la reunión)'
                        : cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="ev-date" className="block text-xs font-medium text-slate-700">
                Fecha
              </label>
              <input
                id="ev-date"
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-member" className="block text-xs font-medium text-slate-700">
                Miembro vinculado
              </label>
              <select
                id="ev-member"
                value={memberId}
                onChange={(e) => handleMemberChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                <option value="GENERAL">Actividad general de red</option>
                {ownMemberRecord && (
                  <option value={ownMemberRecord.id}>
                    Mi progreso personal ({ownMemberRecord.fullName})
                  </option>
                )}
                {selectableMembers
                  .filter((m) => m.id !== ownMemberRecord?.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.leaderUid !== currentLeaderUid
                        ? `${m.fullName} (${m.lineName})`
                        : m.fullName}
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-line" className="block text-xs font-medium text-slate-700">
                Línea (opcional)
              </label>
              <input
                id="ev-line"
                type="text"
                maxLength={VALIDATION_LIMITS.LINE_NAME_MAX}
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                placeholder="Ej. Línea 1"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-desc" className="block text-xs font-medium text-slate-700">
              Descripción o resumen de la labor
            </label>
            <textarea
              id="ev-desc"
              rows={2}
              maxLength={VALIDATION_LIMITS.EVIDENCE_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalles de asistencia, temas compartidos o acuerdos..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || processingImage || lockedByClosure}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Subiendo...' : 'Guardar Evidencia'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
