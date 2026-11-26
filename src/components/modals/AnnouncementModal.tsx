import React, { useEffect, useMemo, useState } from 'react';
import { Megaphone, Send, Users, X } from 'lucide-react';
import {
  formatLeadershipLevelLabel,
  NetworkMember,
  VALIDATION_LIMITS,
} from '../../types/ddl';

interface AnnouncementModalProps {
  isOpen: boolean;
  members: NetworkMember[];
  onClose: () => void;
  onSend: (data: {
    recipients: NetworkMember[];
    title: string;
    message: string;
  }) => Promise<number>;
}

type TargetScope = 'ALL_DOWNLINE' | 'BY_LINE' | 'SINGLE_MEMBER';

export const AnnouncementModal: React.FC<AnnouncementModalProps> = ({
  isOpen,
  members,
  onClose,
  onSend,
}) => {
  const linkedMembers = useMemo(
    () => members.filter((m) => Boolean(m.linkedUid)),
    [members]
  );

  const lineNames = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (m.lineName) set.add(m.lineName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [members]);

  const [scope, setScope] = useState<TargetScope>('ALL_DOWNLINE');
  const [selectedLine, setSelectedLine] = useState<string>('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setScope('ALL_DOWNLINE');
    setSelectedLine(lineNames[0] || '');
    setSelectedMemberId(linkedMembers[0]?.id || '');
    setTitle('');
    setMessage('');
    setError(null);
  }, [isOpen, lineNames, linkedMembers]);

  const resolvedRecipients = useMemo(() => {
    if (scope === 'ALL_DOWNLINE') return linkedMembers;
    if (scope === 'BY_LINE') {
      return linkedMembers.filter((m) => m.lineName === selectedLine);
    }
    return linkedMembers.filter((m) => m.id === selectedMemberId);
  }, [scope, linkedMembers, selectedLine, selectedMemberId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (title.trim().length < VALIDATION_LIMITS.NOTIFICATION_TITLE_MIN) {
      setError('Ingresa un título para el aviso (mínimo 2 caracteres).');
      return;
    }
    if (message.trim().length < VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MIN) {
      setError('Escribe el mensaje del aviso (mínimo 2 caracteres).');
      return;
    }
    if (resolvedRecipients.length === 0) {
      setError(
        'Ninguno de los destinatarios seleccionados tiene aún su cuenta vinculada mediante código de invitación.'
      );
      return;
    }

    setSending(true);
    try {
      await onSend({
        recipients: resolvedRecipients,
        title: title.trim(),
        message: message.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el aviso.');
    } finally {
      setSending(false);
    }
  };

  const pendingInviteCount = members.length - linkedMembers.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="announcement-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[#0B1136] shrink-0" />
            <h2 id="announcement-modal-title" className="text-lg font-semibold text-slate-900">
              Hacer un Aviso a tu Línea Discipular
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
            Envía un aviso o palabra de ánimo que llegará directamente a la campana de
            notificaciones de los discípulos bajo tu línea discipular.
          </p>

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Target Scope */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700">Destinatarios</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 'ALL_DOWNLINE' as TargetScope, label: 'Toda mi línea' },
                { id: 'BY_LINE' as TargetScope, label: 'Por línea específica' },
                { id: 'SINGLE_MEMBER' as TargetScope, label: 'Un discípulo' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border text-center transition-colors cursor-pointer ${
                    scope === opt.id
                      ? 'bg-[#0B1136] text-white border-[#0B1136]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {scope === 'BY_LINE' && (
              <select
                aria-label="Seleccionar línea discipular"
                value={selectedLine}
                onChange={(e) => setSelectedLine(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {lineNames.map((ln) => (
                  <option key={ln} value={ln}>
                    {ln}
                  </option>
                ))}
              </select>
            )}

            {scope === 'SINGLE_MEMBER' && (
              <select
                aria-label="Seleccionar discípulo"
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {linkedMembers.length === 0 ? (
                  <option value="">Sin discípulos con cuenta vinculada</option>
                ) : (
                  linkedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} ({formatLeadershipLevelLabel(m.leadershipLevel)} · {m.lineName})
                    </option>
                  ))
                )}
              </select>
            )}

            <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                Lo recibirán <strong>{resolvedRecipients.length}</strong>{' '}
                {resolvedRecipients.length === 1 ? 'perfil activo' : 'perfiles activos'}.
                {pendingInviteCount > 0 && (
                  <span className="text-slate-500">
                    {' '}
                    ({pendingInviteCount}{' '}
                    {pendingInviteCount === 1
                      ? 'miembro aún no reclama su código'
                      : 'miembros aún no reclaman su código'}
                    )
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="announcement-title" className="block text-xs font-medium text-slate-700">
              Título del aviso
            </label>
            <input
              id="announcement-title"
              type="text"
              required
              maxLength={VALIDATION_LIMITS.NOTIFICATION_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Reunión social este viernes 7:00 PM"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="announcement-message" className="font-medium text-slate-700">
                Mensaje del aviso
              </label>
              <span className="font-mono text-slate-400">
                {message.length}/{VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX}
              </span>
            </div>
            <textarea
              id="announcement-message"
              required
              rows={4}
              maxLength={VALIDATION_LIMITS.NOTIFICATION_MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escribe el comunicado, recordatorio o mensaje de ánimo para tu línea..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 resize-none"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={sending || resolvedRecipients.length === 0}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Enviando...' : 'Enviar Aviso'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
