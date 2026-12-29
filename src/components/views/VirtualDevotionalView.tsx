import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  ExternalLink,
  Link2,
  Lock,
  Radio,
  Search,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  createAndStartVirtualDevotional,
  DevotionalCandidateParticipant,
  endVirtualDevotional,
  updateDevotionalPanelists,
} from '../../firebase/ddlService';
import {
  DevotionalStageMode,
  FilialBranch,
  formatLeadershipLevelLabel,
  getCurrentMonthKey,
  getMonthKeyFromWeekKey,
  LeaderProfile,
  NetworkMember,
  normalizeGoogleMeetUrl,
  VALIDATION_LIMITS,
  VirtualDevotional,
  VirtualDevotionalHostQualification,
} from '../../types/ddl';
import { DevotionalReportsPanel } from './DevotionalReportsPanel';
import { VirtualDevotionalStage } from './VirtualDevotionalStage';

interface VirtualDevotionalViewProps {
  leader: LeaderProfile;
  members: NetworkMember[];
  filiales: FilialBranch[];
  pastoralLeaders?: LeaderProfile[];
  selectedWeek: string;
  hostQualification: VirtualDevotionalHostQualification;
  visibleDevotionals: VirtualDevotional[];
  selectedDevotionalId: string | null;
  onSelectDevotionalId: (id: string | null) => void;
}

export const VirtualDevotionalView: React.FC<VirtualDevotionalViewProps> = ({
  leader,
  members,
  filiales,
  pastoralLeaders = [],
  selectedWeek,
  hostQualification,
  visibleDevotionals,
  selectedDevotionalId,
  onSelectDevotionalId,
}) => {
  const [title, setTitle] = useState('Devocional Virtual DDL Alas de Águila');
  const [topic, setTopic] = useState('');
  const [transmissionMode, setTransmissionMode] = useState<'meet' | 'webrtc'>('meet');
  const [meetUrlInput, setMeetUrlInput] = useState('');
  const [stageMode, setStageMode] = useState<DevotionalStageMode>('spotlight');
  const [allowPanelistSwap, setAllowPanelistSwap] = useState(true);
  const [allowViewerChat, setAllowViewerChat] = useState(true);
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [managePanelistsOpen, setManagePanelistsOpen] = useState(false);
  const [managingUids, setManagingUids] = useState<string[]>([]);
  const [savingPanelists, setSavingPanelists] = useState(false);
  const [showReports, setShowReports] = useState(false);

  const monthKey = getMonthKeyFromWeekKey(selectedWeek) || getCurrentMonthKey();

  const candidateParticipants = useMemo<DevotionalCandidateParticipant[]>(() => {
    const map = new Map<string, DevotionalCandidateParticipant>();

    // 1. Autoridades Pastorales (Pastor General y Pastores de Filial) disponibles para cualquier anfitrión calificado
    for (const p of pastoralLeaders) {
      if (!p.uid || p.uid === leader.uid) continue;
      if (p.leadershipLevel !== 'Pastor' && p.leadershipLevel !== 'Pastor de Filial') continue;
      map.set(p.uid, {
        uid: p.uid,
        memberId: p.uid,
        name: p.displayName,
        level: p.leadershipLevel,
        lineName:
          p.leadershipLevel === 'Pastor'
            ? p.branch || 'Iglesia Central'
            : `Filial: ${p.branch || 'Filial DDL'}`,
        isFilialPastor: p.leadershipLevel === 'Pastor de Filial',
        isPastoralAuthority: true,
      });
    }

    // 2. Respaldo desde filiales registradas (para el Pastor General si aún no aparece en líderes)
    if (leader.leadershipLevel === 'Pastor') {
      for (const f of filiales) {
        if (!f.filialPastorUid || f.filialPastorUid === leader.uid) continue;
        if (!map.has(f.filialPastorUid)) {
          map.set(f.filialPastorUid, {
            uid: f.filialPastorUid,
            memberId: f.id,
            name: f.pastorName,
            level: 'Pastor de Filial',
            lineName: `Filial: ${f.branchName}`,
            isFilialPastor: true,
            isPastoralAuthority: true,
          });
        }
      }
    }

    // 3. Discípulos y líderes de la red propia con cuenta vinculada
    for (const m of members) {
      if (m.status === 'Inactivo' || !m.linkedUid || m.linkedUid === leader.uid) continue;
      if (!map.has(m.linkedUid)) {
        map.set(m.linkedUid, {
          uid: m.linkedUid,
          memberId: m.id,
          name: m.fullName,
          level: m.leadershipLevel,
          lineName: m.lineName || 'Sin Línea',
        });
      }
    }

    const rank = (c: DevotionalCandidateParticipant) =>
      c.level === 'Pastor' ? 0 : c.level === 'Pastor de Filial' ? 1 : 2;

    return Array.from(map.values()).sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name, 'es');
    });
  }, [leader.leadershipLevel, leader.uid, pastoralLeaders, filiales, members]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return candidateParticipants;
    return candidateParticipants.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.lineName.toLowerCase().includes(q) ||
        formatLeadershipLevelLabel(c.level).toLowerCase().includes(q)
    );
  }, [candidateParticipants, searchQuery]);

  const liveDevotionals = useMemo(
    () => visibleDevotionals.filter((d) => d.status === 'En Vivo'),
    [visibleDevotionals]
  );

  const activeDevotional = useMemo(() => {
    if (selectedDevotionalId) {
      const matched = visibleDevotionals.find((d) => d.id === selectedDevotionalId);
      if (matched && matched.status === 'En Vivo') return matched;
    }
    const ownLive = liveDevotionals.find((d) => d.hostUid === leader.uid);
    if (ownLive) return ownLive;
    const panelLive = liveDevotionals.find((d) => d.panelistUids.includes(leader.uid));
    if (panelLive) return panelLive;
    if (!hostQualification.eligible && liveDevotionals.length > 0) {
      return liveDevotionals[0];
    }
    return null;
  }, [
    selectedDevotionalId,
    visibleDevotionals,
    liveDevotionals,
    leader.uid,
    hostQualification.eligible,
  ]);

  const toggleSelectUid = (uid: string) => {
    setSelectedUids((prev) => {
      if (prev.includes(uid)) return prev.filter((id) => id !== uid);
      if (prev.length >= VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS) return prev;
      return [...prev, uid];
    });
  };

  const handleStartDevotional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostQualification.eligible) return;
    setErrorMsg(null);

    let normalizedMeetUrl = '';
    if (transmissionMode === 'meet') {
      normalizedMeetUrl = normalizeGoogleMeetUrl(meetUrlInput);
      if (!normalizedMeetUrl) {
        setErrorMsg(
          'Pega un enlace válido de Google Meet (ej. https://meet.google.com/abc-defg-hij) antes de iniciar.'
        );
        return;
      }
    }

    setStarting(true);
    try {
      const selectedParticipants =
        transmissionMode === 'meet'
          ? []
          : candidateParticipants.filter((c) => selectedUids.includes(c.uid));
      const id = await createAndStartVirtualDevotional({
        host: leader,
        title,
        topic,
        participants: selectedParticipants,
        qualificationRefType: hostQualification.refType,
        qualificationRefId: hostQualification.refId,
        allowPanelistSwap,
        allowViewerChat,
        stageMode,
        meetUrl: normalizedMeetUrl,
        monthKey,
      });
      onSelectDevotionalId(id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo iniciar el Devocional Virtual.'
      );
    } finally {
      setStarting(false);
    }
  };

  const handleOpenManagePanelists = () => {
    if (!activeDevotional) return;
    setManagingUids(activeDevotional.panelistUids);
    setManagePanelistsOpen(true);
  };

  const handleSaveManagedPanelists = async () => {
    if (!activeDevotional) return;
    setSavingPanelists(true);
    setErrorMsg(null);
    try {
      const nextParticipants = candidateParticipants.filter((c) =>
        managingUids.includes(c.uid)
      );
      await updateDevotionalPanelists({
        devotional: activeDevotional,
        host: leader,
        nextParticipants,
        monthKey,
      });
      setManagePanelistsOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudieron actualizar los panelistas.'
      );
    } finally {
      setSavingPanelists(false);
    }
  };

  // Reports sub-view inside Devocional Virtual
  if (showReports) {
    return (
      <DevotionalReportsPanel
        uid={leader.uid}
        fallbackDevotionals={visibleDevotionals}
        onBack={() => setShowReports(false)}
      />
    );
  }

  // If inside an active live devotional room (wait until creation commit completes)
  if (!starting && activeDevotional) {
    const mode: 'host' | 'panelist' | 'viewer' =
      activeDevotional.hostUid === leader.uid
        ? 'host'
        : activeDevotional.panelistUids.includes(leader.uid)
          ? 'panelist'
          : 'viewer';

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setShowReports(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <ClipboardList className="w-4 h-4 text-emerald-700" />
            Reportes de devocionales
          </button>
        </div>
        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-1 text-red-600 hover:text-red-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <VirtualDevotionalStage
          devotionalId={activeDevotional.id}
          initialDevotional={activeDevotional}
          mode={mode}
          viewerUid={leader.uid}
          initialDisplayName={leader.displayName}
          onExit={() => onSelectDevotionalId(null)}
          onEndDevotional={
            mode === 'host'
              ? async () => {
                  await endVirtualDevotional(activeDevotional.id);
                  onSelectDevotionalId(null);
                }
              : undefined
          }
          onOpenManagePanelists={mode === 'host' ? handleOpenManagePanelists : undefined}
        />

        {/* Manage Panelists Modal while Live */}
        {managePanelistsOpen && mode === 'host' && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="manage-panelists-title"
          >
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h3 id="manage-panelists-title" className="text-base font-bold text-slate-900">
                    Gestionar Panelistas del Foro
                  </h3>
                  <p className="text-xs text-slate-500">
                    Selecciona hasta {VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS} participantes
                    para compartir cámara, audio o pantalla.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setManagePanelistsOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-2 flex-1">
                {candidateParticipants.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-500">
                    No hay miembros vinculados o pastores disponibles para agregar como panelistas.
                  </div>
                ) : (
                  candidateParticipants.map((c) => {
                    const checked = managingUids.includes(c.uid);
                    return (
                      <label
                        key={c.uid}
                        className={`flex items-center justify-between gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#0B1136] bg-blue-50/60'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {c.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {formatLeadershipLevelLabel(c.level)} · {c.lineName}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setManagingUids((prev) =>
                              prev.includes(c.uid)
                                ? prev.filter((id) => id !== c.uid)
                                : prev.length < VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS
                                  ? [...prev, c.uid]
                                  : prev
                            )
                          }
                          className="rounded border-slate-300 text-[#0B1136] focus:ring-blue-700"
                        />
                      </label>
                    );
                  })
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setManagePanelistsOpen(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingPanelists}
                  onClick={() => void handleSaveManagedPanelists()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-50 cursor-pointer"
                >
                  {savingPanelists ? 'Actualizando...' : 'Guardar panelistas'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Otherwise: Setup / Lobby view
  return (
    <div className="space-y-6">
      {/* Top utility action bar with Reportes de devocionales button */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowReports(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B1136] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <ClipboardList className="w-4 h-4 text-emerald-700" />
          Reportes de devocionales
        </button>
      </div>

      {/* Active Live Streams Banner if another qualified leader is transmitting */}
      {liveDevotionals.length > 0 && (
        <section className="bg-white border border-emerald-300 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 uppercase tracking-wider">
            <Radio className="w-4 h-4 text-red-600 animate-pulse" />
            Devocional Virtual en Vivo ahora
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {liveDevotionals.map((dev) => {
              const isSelectedPanelist = dev.panelistUids.includes(leader.uid);
              return (
                <div
                  key={dev.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="text-sm font-bold text-slate-900 truncate">{dev.title}</h3>
                    <p className="text-xs text-slate-600 truncate">
                      Anfitrión: {dev.hostName} ({formatLeadershipLevelLabel(dev.hostLevel)})
                    </p>
                    <p className="text-[11px] font-medium text-emerald-800">
                      {dev.meetUrl
                        ? isSelectedPanelist
                          ? 'Panelista · Videollamada en Google Meet'
                          : 'Videollamada en Google Meet · Registra tu nombre al entrar'
                        : isSelectedPanelist
                          ? 'Fuiste seleccionado como Panelista del foro'
                          : 'Puedes unirte como espectador'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectDevotionalId(dev.id)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                    {dev.meetUrl
                      ? 'Entrar y abrir Meet'
                      : isSelectedPanelist
                        ? 'Entrar como Panelista'
                        : 'Ver transmisión'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!hostQualification.eligible ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-2xl space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#0B1136] flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900">
              Inicio de Devocional Virtual reservado
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">{hostQualification.reason}</p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
            <div className="font-semibold text-slate-800">¿Cómo puedes participar?</div>
            <p>
              Si el anfitrión te selecciona en su lista de participantes recibirás una invitación
              para entrar como <strong>Panelista</strong> del foro con micrófono, cámara e
              intercambio de pantalla. También podrás unirte como espectador cuando haya un
              Devocional Virtual en vivo.
            </p>
          </div>
        </section>
      ) : (
        <form
          onSubmit={handleStartDevotional}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6"
        >
          <div className="border-b border-slate-200 pb-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <Sparkles className="w-4 h-4" />
                {hostQualification.reason}
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                Preparar Devocional Virtual (Seminario Web y Foro)
              </h2>
              <p className="text-xs text-slate-600">
                {transmissionMode === 'meet' ? (
                  <>
                    Pega el enlace de <strong>Google Meet</strong> y presiona{' '}
                    <strong>Iniciar Devocional Virtual</strong> para activar el botón público{' '}
                    <strong>VER Devocional Virtual</strong>. Cada invitado escribirá su nombre,
                    quedará guardado en <strong>Reportes de devocionales</strong> y entrará directo
                    a Meet.
                  </>
                ) : (
                  <>
                    Serás automáticamente el <strong>Anfitrión</strong>. Selecciona a los
                    panelistas participantes y presiona <strong>Iniciar Devocional Virtual</strong>{' '}
                    para habilitar la transmisión y el botón público{' '}
                    <strong>VER Devocional Virtual</strong>.
                  </>
                )}
              </p>
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="text-slate-500">Anfitrión automático</div>
              <div className="font-bold text-[#0B1136]">{leader.displayName}</div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          <div
            className={
              transmissionMode === 'meet'
                ? 'max-w-2xl space-y-4'
                : 'grid grid-cols-1 lg:grid-cols-12 gap-6'
            }
          >
            {/* Left: Session Config */}
            <div className={transmissionMode === 'meet' ? 'space-y-4' : 'lg:col-span-5 space-y-4'}>
              <div className="space-y-1.5">
                <label htmlFor="dev-title" className="block text-xs font-semibold text-slate-700">
                  Título del Devocional Virtual
                </label>
                <input
                  id="dev-title"
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.DEVOTIONAL_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Devocional General · La Fe que Permanece"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dev-topic" className="block text-xs font-semibold text-slate-700">
                  Cita bíblica o tema central (opcional)
                </label>
                <textarea
                  id="dev-topic"
                  rows={2}
                  maxLength={VALIDATION_LIMITS.DEVOTIONAL_TOPIC_MAX}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Ej. Isaías 40:31 — Renovando las fuerzas en unidad"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 resize-none"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Modo de transmisión</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTransmissionMode('meet');
                      setErrorMsg(null);
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      transmissionMode === 'meet'
                        ? 'border-emerald-700 bg-emerald-50/80'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">Google Meet</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Recomendado para 20–30+ personas y celulares de gama baja.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTransmissionMode('webrtc');
                      setErrorMsg(null);
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      transmissionMode === 'webrtc'
                        ? 'border-[#0B1136] bg-blue-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">Sala integrada</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Video directo dentro de la app (grupos pequeños de 4–6).
                    </div>
                  </button>
                </div>
              </div>

              {transmissionMode === 'meet' ? (
                <div className="p-3.5 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="dev-meet-url"
                      className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5"
                    >
                      <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                      Enlace de Google Meet <span className="text-red-600">*</span>
                    </label>
                    <a
                      href="https://meet.google.com/new"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 hover:underline"
                    >
                      Crear reunión en Meet
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <input
                    id="dev-meet-url"
                    type="url"
                    required
                    maxLength={VALIDATION_LIMITS.DEVOTIONAL_MEET_URL_MAX}
                    value={meetUrlInput}
                    onChange={(e) => {
                      setMeetUrlInput(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="https://meet.google.com/abc-defg-hij"
                    className="w-full px-3 py-2 text-sm bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <p className="text-[11px] text-emerald-900/90 leading-relaxed">
                    Al iniciar, el botón verde público <strong>VER Devocional Virtual</strong> pedirá
                    el nombre del invitado, registrará su asistencia aquí y le abrirá Google Meet
                    con un toque.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Formato inicial de sala</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setStageMode('spotlight')}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        stageMode === 'spotlight'
                          ? 'border-[#0B1136] bg-blue-50/70'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">Escenario Principal</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Un ponente o pantalla grande y panelistas abajo.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageMode('forum')}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        stageMode === 'forum'
                          ? 'border-[#0B1136] bg-blue-50/70'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">Foro en Mosaico</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Todos los panelistas visibles simultáneamente.
                      </div>
                    </button>
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                {transmissionMode === 'webrtc' && (
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowPanelistSwap}
                      onChange={(e) => setAllowPanelistSwap(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0B1136] focus:ring-blue-700"
                    />
                    <span>
                      <strong>Intercambio libre de pantalla (Foro):</strong> permite a los
                      panelistas seleccionados turnarse el escenario principal.
                    </span>
                  </label>
                )}

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowViewerChat}
                    onChange={(e) => setAllowViewerChat(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0B1136] focus:ring-blue-700"
                  />
                  <span>
                    <strong>Mensajes cortos de invitados:</strong> además de emojis religiosos,
                    permite mensajes breves de espectadores públicos.
                  </span>
                </label>
              </div>
            </div>

            {/* Right: Participant / Panelist Selector (WebRTC integrated mode only) */}
            {transmissionMode === 'webrtc' && (
              <div className="lg:col-span-7 flex flex-col border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0B1136]" />
                  <span className="text-xs font-bold text-slate-900">
                    Seleccionar Panelistas ({selectedUids.length}/
                    {VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS})
                  </span>
                </div>
                {candidateParticipants.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedUids(
                          candidateParticipants
                            .slice(0, VALIDATION_LIMITS.DEVOTIONAL_MAX_PANELISTS)
                            .map((c) => c.uid)
                        )
                      }
                      className="text-[11px] font-semibold text-[#0B1136] hover:underline cursor-pointer"
                    >
                      Seleccionar todos
                    </button>
                    {selectedUids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedUids([])}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 border-b border-slate-200">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar miembro, filial o nivel para añadir como panelista..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div className="p-3 overflow-y-auto max-h-[300px] space-y-2 flex-1">
                {filteredCandidates.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500 space-y-1">
                    <p className="font-medium text-slate-700">
                      {candidateParticipants.length === 0
                        ? 'No hay pastores ni miembros vinculados disponibles todavía'
                        : 'No hay coincidencias con tu búsqueda'}
                    </p>
                    <p>
                      Aún puedes presionar <strong>Iniciar Devocional Virtual</strong> para
                      transmitir como Anfitrión único o agregar panelistas luego.
                    </p>
                  </div>
                ) : (
                  filteredCandidates.map((c) => {
                    const selected = selectedUids.includes(c.uid);
                    return (
                      <button
                        key={c.uid}
                        type="button"
                        onClick={() => toggleSelectUid(c.uid)}
                        className={`w-full text-left p-3 rounded-lg border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#0B1136] bg-blue-50/70'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {c.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {formatLeadershipLevelLabel(c.level)} · {c.lineName}
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                            selected
                              ? 'bg-[#0B1136] border-[#0B1136] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Al iniciar, la página pública habilitará el botón{' '}
              <strong>VER Devocional Virtual</strong> para invitados espectadores.
            </span>

            <button
              type="submit"
              disabled={starting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 transition-colors disabled:opacity-55 whitespace-nowrap cursor-pointer"
            >
              <Radio className="w-4 h-4 text-red-400" />
              {starting ? 'Iniciando transmisión...' : 'Iniciar Devocional Virtual'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
