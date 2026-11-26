import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';
import {
  formatLeadershipLevelLabel,
  getTodayDateStr,
  LeadershipLevel,
  MEMBER_ASSIGNABLE_LEVELS,
  MEMBER_STATUSES,
  MemberStatus,
  NetworkMember,
  VALIDATION_LIMITS,
} from '../../types/ddl';

interface MemberModalProps {
  isOpen: boolean;
  editingMember: NetworkMember | null;
  defaultSponsorId?: string;
  allMembers: NetworkMember[];
  currentLeaderUid: string;
  leaderDisplayName: string;
  isPastoralRole?: boolean;
  memberInvitePrefix?: string;
  onClose: () => void;
  onSave: (data: {
    fullName: string;
    leadershipLevel: LeadershipLevel;
    sponsorMemberId: string;
    lineName: string;
    status: MemberStatus;
    phone: string;
    notes: string;
    joinedDate: string;
    generateInvite?: boolean;
  }) => Promise<void>;
  onGenerateInvite?: (member: NetworkMember) => Promise<string>;
}

function collectDescendantIds(rootId: string, members: NetworkMember[]): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const m of members) {
      if (result.has(m.sponsorMemberId) && !result.has(m.id)) {
        result.add(m.id);
        added = true;
      }
    }
  }
  return result;
}

export const MemberModal: React.FC<MemberModalProps> = ({
  isOpen,
  editingMember,
  defaultSponsorId,
  allMembers,
  currentLeaderUid,
  leaderDisplayName,
  isPastoralRole = false,
  memberInvitePrefix = 'DDL',
  onClose,
  onSave,
  onGenerateInvite,
}) => {
  const [fullName, setFullName] = useState('');
  const [leadershipLevel, setLeadershipLevel] = useState<LeadershipLevel>('Oyente');
  const [sponsorMemberId, setSponsorMemberId] = useState('ROOT');
  const [lineName, setLineName] = useState('');
  const [status, setStatus] = useState<MemberStatus>('Activo');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [joinedDate, setJoinedDate] = useState(getTodayDateStr());
  const [generateInviteOnCreate, setGenerateInviteOnCreate] = useState(true);
  const [modalInviteCode, setModalInviteCode] = useState<string>('');
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ownedMembers = useMemo(
    () => allMembers.filter((m) => m.leaderUid === currentLeaderUid),
    [allMembers, currentLeaderUid]
  );

  const existingLines = useMemo(() => {
    const set = new Set<string>();
    for (const m of ownedMembers) {
      if (m.lineName) set.add(m.lineName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [ownedMembers]);

  const disallowedSponsorIds = useMemo(() => {
    if (!editingMember) return new Set<string>();
    return collectDescendantIds(editingMember.id, ownedMembers);
  }, [editingMember, ownedMembers]);

  const validSponsors = useMemo(
    () => ownedMembers.filter((m) => !disallowedSponsorIds.has(m.id)),
    [ownedMembers, disallowedSponsorIds]
  );

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCopiedCode(false);
    if (editingMember) {
      setFullName(editingMember.fullName);
      setLeadershipLevel(editingMember.leadershipLevel);
      setSponsorMemberId(editingMember.sponsorMemberId);
      setLineName(editingMember.lineName);
      setStatus(editingMember.status);
      setPhone(editingMember.phone);
      setNotes(editingMember.notes);
      setJoinedDate(editingMember.joinedDate);
      setModalInviteCode(editingMember.inviteCode || '');
    } else {
      const initialSponsor = defaultSponsorId || 'ROOT';
      const sponsorObj = ownedMembers.find((m) => m.id === initialSponsor);
      setFullName('');
      setLeadershipLevel('Oyente');
      setSponsorMemberId(sponsorObj ? initialSponsor : 'ROOT');
      setLineName(sponsorObj ? sponsorObj.lineName : `Línea ${existingLines.length + 1}`);
      setStatus('Activo');
      setPhone('');
      setNotes('');
      setJoinedDate(getTodayDateStr());
      setGenerateInviteOnCreate(true);
      setModalInviteCode('');
    }
  }, [isOpen, editingMember, defaultSponsorId, ownedMembers, existingLines.length]);

  const handleSponsorChange = (newSponsorId: string) => {
    setSponsorMemberId(newSponsorId);
    if (newSponsorId !== 'ROOT') {
      const sponsorObj = ownedMembers.find((m) => m.id === newSponsorId);
      if (sponsorObj && !editingMember) {
        setLineName(sponsorObj.lineName);
      }
    }
  };

  if (!isOpen) return null;

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleGenerateInviteClick = async () => {
    if (!editingMember || !onGenerateInvite) return;
    setGeneratingInvite(true);
    setError(null);
    try {
      const code = await onGenerateInvite(editingMember);
      setModalInviteCode(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el código.');
    } finally {
      setGeneratingInvite(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
      setError('Ingresa el nombre completo del miembro (mínimo 2 caracteres).');
      return;
    }
    if (lineName.trim().length < VALIDATION_LIMITS.LINE_NAME_MIN) {
      setError('Ingresa el nombre de la línea discipular (mínimo 2 caracteres).');
      return;
    }
    if (!VALIDATION_LIMITS.DATE_REGEX.test(joinedDate)) {
      setError('Selecciona una fecha de ingreso válida.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        fullName: fullName.trim(),
        leadershipLevel,
        sponsorMemberId,
        lineName: lineName.trim(),
        status,
        phone: phone.trim(),
        notes: notes.trim(),
        joinedDate,
        generateInvite: !editingMember ? generateInviteOnCreate : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar miembro.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="member-modal-title" className="text-lg font-semibold text-slate-900">
            {editingMember ? 'Editar Miembro de la Red' : 'Agregar Nuevo Miembro'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="m-fullname" className="block text-xs font-medium text-slate-700">
                Nombre completo
              </label>
              <input
                id="m-fullname"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Ana Lucía Torres"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="m-level" className="block text-xs font-medium text-slate-700">
                Nivel en DDL
              </label>
              {editingMember && isPastoralRole ? (
                <select
                  id="m-level"
                  value={leadershipLevel}
                  onChange={(e) => setLeadershipLevel(e.target.value as LeadershipLevel)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
                >
                  {MEMBER_ASSIGNABLE_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {formatLeadershipLevelLabel(lvl)}
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  id="m-level"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium flex items-center justify-between gap-2"
                >
                  <span>
                    {formatLeadershipLevelLabel(editingMember ? leadershipLevel : 'Oyente')}
                  </span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {editingMember ? 'Ajuste solo pastoral' : 'Nivel inicial fijo'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="m-sponsor" className="block text-xs font-medium text-slate-700">
                Discipulador directo (Línea Discipular)
              </label>
              <select
                id="m-sponsor"
                value={sponsorMemberId}
                onChange={(e) => handleSponsorChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                <option value="ROOT">Directo bajo {leaderDisplayName} (Frontal)</option>
                {validSponsors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.lineName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="m-line" className="block text-xs font-medium text-slate-700">
                Nombre de la Línea / Rama
              </label>
              <input
                id="m-line"
                type="text"
                required
                list="ddl-line-suggestions"
                maxLength={VALIDATION_LIMITS.LINE_NAME_MAX}
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                placeholder="Ej. Línea 1 - Águilas"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <datalist id="ddl-line-suggestions">
                {existingLines.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="m-status" className="block text-xs font-medium text-slate-700">
                Estado
              </label>
              <select
                id="m-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as MemberStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {MEMBER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="m-joined" className="block text-xs font-medium text-slate-700">
                Fecha de ingreso
              </label>
              <input
                id="m-joined"
                type="date"
                required
                value={joinedDate}
                onChange={(e) => setJoinedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="m-phone" className="block text-xs font-medium text-slate-700">
                Teléfono (opcional)
              </label>
              <input
                id="m-phone"
                type="tel"
                maxLength={VALIDATION_LIMITS.PHONE_MAX}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="WhatsApp"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="m-notes" className="block text-xs font-medium text-slate-700">
              Observaciones de discipulado (opcional)
            </label>
            <textarea
              id="m-notes"
              rows={2}
              maxLength={VALIDATION_LIMITS.NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas sobre avance espiritual, lectura o seguimiento..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          {/* Account Linking / Invitation Code */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            {editingMember ? (
              editingMember.linkedUid ? (
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    Cuenta vinculada: este miembro ya ingresó con su propio correo y gestiona su
                    red.
                  </span>
                </div>
              ) : modalInviteCode ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-700">
                    <span className="font-medium">Código de invitación:</span>{' '}
                    <span className="font-mono font-semibold text-[#0B1136] select-all">
                      {modalInviteCode}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      Compártelo con este miembro para que vincule su cuenta al registrarse.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(modalInviteCode)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar código
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    Aún no tiene código de invitación para vincular su cuenta.
                  </span>
                  {onGenerateInvite && (
                    <button
                      type="button"
                      disabled={generatingInvite}
                      onClick={() => void handleGenerateInviteClick()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1136] border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      {generatingInvite ? 'Generando...' : 'Generar código'}
                    </button>
                  )}
                </div>
              )
            ) : (
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateInviteOnCreate}
                  onChange={(e) => setGenerateInviteOnCreate(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0B1136]"
                />
                <span>
                  Generar código de invitación automáticamente (formato{' '}
                  <span className="font-mono font-semibold">{memberInvitePrefix}-XXXXXX</span>) para
                  que este miembro pueda vincular su cuenta sin duplicarse al registrarse.
                </span>
              </label>
            )}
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
              {saving ? 'Guardando...' : editingMember ? 'Guardar Cambios' : 'Registrar Miembro'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
