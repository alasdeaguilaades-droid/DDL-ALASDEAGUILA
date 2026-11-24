import React, { useEffect, useMemo, useState } from 'react';
import { CircleDollarSign, X } from 'lucide-react';
import {
  getTodayDateStr,
  NetworkMember,
  OFFERING_CATEGORIES,
  OfferingCategory,
  VALIDATION_LIMITS,
} from '../../types/ddl';

interface OfferingModalProps {
  isOpen: boolean;
  members: NetworkMember[];
  ownMemberRecord?: NetworkMember | null;
  leaderBranch: string;
  onClose: () => void;
  onSave: (data: {
    lineName: string;
    amount: number;
    category: OfferingCategory;
    offeringDate: string;
    notes: string;
  }) => Promise<void>;
}

export const OfferingModal: React.FC<OfferingModalProps> = ({
  isOpen,
  members,
  ownMemberRecord,
  leaderBranch,
  onClose,
  onSave,
}) => {
  const lineSuggestions = useMemo(() => {
    const set = new Set<string>();
    if (ownMemberRecord?.lineName) set.add(ownMemberRecord.lineName);
    for (const m of members) {
      if (m.lineName) set.add(m.lineName);
    }
    if (leaderBranch) {
      set.add(`General · ${leaderBranch}`);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [members, ownMemberRecord, leaderBranch]);

  const [lineName, setLineName] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<OfferingCategory>('Ofrenda de Línea Discipular');
  const [offeringDate, setOfferingDate] = useState(getTodayDateStr());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLineName(ownMemberRecord?.lineName || lineSuggestions[0] || '');
    setAmountInput('');
    setCategory('Ofrenda de Línea Discipular');
    setOfferingDate(getTodayDateStr());
    setNotes('');
    setError(null);
  }, [isOpen, ownMemberRecord, lineSuggestions]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedLine = lineName.trim();
    const numericAmount = Number(amountInput);

    if (trimmedLine.length < VALIDATION_LIMITS.LINE_NAME_MIN) {
      setError('Indica el nombre de la línea discipular que promovió la ofrenda.');
      return;
    }
    if (
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > VALIDATION_LIMITS.OFFERING_AMOUNT_MAX
    ) {
      setError('Ingresa un monto válido mayor a 0.');
      return;
    }
    if (!VALIDATION_LIMITS.DATE_REGEX.test(offeringDate)) {
      setError('Selecciona una fecha válida.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        lineName: trimmedLine,
        amount: Math.round(numericAmount * 100) / 100,
        category,
        offeringDate,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la ofrenda.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offering-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CircleDollarSign className="w-5 h-5 text-[#0B1136] shrink-0" />
            <h2 id="offering-modal-title" className="text-lg font-semibold text-slate-900">
              Registrar Ofrenda de Línea Discipular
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
          <p className="text-xs text-slate-500 leading-relaxed">
            Registra las ofrendas o ingresos promovidos por tu línea discipular. El consolidado del{' '}
            <strong>Fondo General DDL</strong> y los totales por línea son visibles únicamente en el
            perfil del Pastor General y Pastor de Filial.
          </p>

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="off-line" className="block text-xs font-medium text-slate-700">
                Línea discipular promotora
              </label>
              <input
                id="off-line"
                type="text"
                required
                list="offering-line-suggestions"
                maxLength={VALIDATION_LIMITS.LINE_NAME_MAX}
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                placeholder="Ej. Línea 1 - Águilas"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <datalist id="offering-line-suggestions">
                {lineSuggestions.map((ln) => (
                  <option key={ln} value={ln} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="off-amount" className="block text-xs font-medium text-slate-700">
                Monto de la ofrenda
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500">
                  $
                </span>
                <input
                  id="off-amount"
                  type="number"
                  required
                  min="0.01"
                  max={VALIDATION_LIMITS.OFFERING_AMOUNT_MAX}
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-7 pr-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="off-category" className="block text-xs font-medium text-slate-700">
                Concepto / Origen
              </label>
              <select
                id="off-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as OfferingCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {OFFERING_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="off-date" className="block text-xs font-medium text-slate-700">
                Fecha de registro
              </label>
              <input
                id="off-date"
                type="date"
                required
                value={offeringDate}
                onChange={(e) => setOfferingDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="off-notes" className="block text-xs font-medium text-slate-700">
              Observaciones o referencia (opcional)
            </label>
            <textarea
              id="off-notes"
              rows={2}
              maxLength={VALIDATION_LIMITS.OFFERING_NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Ofrenda reunida en reunión social semanal o actividad de discipulado..."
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
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Guardar Ofrenda'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
