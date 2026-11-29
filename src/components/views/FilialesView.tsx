import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Edit3,
  GitFork,
  KeyRound,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  FilialObservedNetworkData,
  fetchFilialFundSettings,
} from '../../firebase/ddlService';
import {
  calculateMonthlyQualificationPoints,
  DEFAULT_FUND_DISTRIBUTION,
  FilialBranch,
  FilialStatus,
  formatCurrency,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  FundDistributionPercentages,
  getCurrentMonthKey,
  getMonthKeyFromWeekKey,
  getRecentMonthKeys,
  LeaderProfile,
  NetworkMember,
  resolveMemberEffectiveLevelForMonth,
  VALIDATION_LIMITS,
} from '../../types/ddl';

interface FilialesViewProps {
  generalPastor: LeaderProfile;
  filiales: FilialBranch[];
  observedData: FilialObservedNetworkData;
  loading: boolean;
  onCreateFilial: (data: {
    branchName: string;
    pastorName: string;
    cityOrZone: string;
    notes: string;
  }) => Promise<{ branchId: string; inviteCode: string; branchCodePrefix: string }>;
  onUpdateFilial: (data: {
    branchId: string;
    branchName: string;
    pastorName: string;
    cityOrZone: string;
    notes: string;
    status: FilialStatus;
  }) => Promise<void>;
  onRegenerateFilialCode: (branch: FilialBranch, nextPastorName?: string) => Promise<string>;
  onDeleteFilial: (branch: FilialBranch) => Promise<void>;
}

type ObservationTab = 'structure' | 'progress' | 'fund';

interface FilialTreeNode {
  member: NetworkMember;
  depth: number;
  children: FilialTreeNode[];
}

function buildFilialHierarchy(
  branchMembers: NetworkMember[],
  filialPastorUid: string
): FilialTreeNode[] {
  const memberIds = new Set(branchMembers.map((m) => m.id));
  const linkedUids = new Set(
    branchMembers.map((m) => m.linkedUid).filter((u): u is string => Boolean(u))
  );

  const memberByLinkedUid = new Map<string, NetworkMember>();
  for (const m of branchMembers) {
    if (m.linkedUid) {
      memberByLinkedUid.set(m.linkedUid, m);
    }
  }

  const childrenMap = new Map<string, NetworkMember[]>();
  const roots: NetworkMember[] = [];

  for (const m of branchMembers) {
    let parentMemberId: string | null = null;
    if (m.sponsorMemberId && m.sponsorMemberId !== 'ROOT' && memberIds.has(m.sponsorMemberId)) {
      parentMemberId = m.sponsorMemberId;
    } else if (m.leaderUid && m.leaderUid !== filialPastorUid && linkedUids.has(m.leaderUid)) {
      const sponsorLeaderMember = memberByLinkedUid.get(m.leaderUid);
      if (sponsorLeaderMember && sponsorLeaderMember.id !== m.id) {
        parentMemberId = sponsorLeaderMember.id;
      }
    }

    if (parentMemberId) {
      const list = childrenMap.get(parentMemberId) || [];
      list.push(m);
      childrenMap.set(parentMemberId, list);
    } else {
      roots.push(m);
    }
  }

  const visited = new Set<string>();
  const toNode = (member: NetworkMember, depth: number): FilialTreeNode => {
    visited.add(member.id);
    const rawChildren = (childrenMap.get(member.id) || [])
      .filter((c) => !visited.has(c.id))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
    return {
      member,
      depth,
      children: rawChildren.map((c) => toNode(c, depth + 1)),
    };
  };

  return roots
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'))
    .map((r) => toNode(r, 0));
}

function getStatusTextClass(status: FilialStatus): string {
  if (status === 'Activa') return 'text-emerald-700';
  if (status === 'Pendiente') return 'text-amber-700';
  return 'text-slate-500';
}

export const FilialesView: React.FC<FilialesViewProps> = ({
  generalPastor,
  filiales,
  observedData,
  loading,
  onCreateFilial,
  onUpdateFilial,
  onRegenerateFilialCode,
  onDeleteFilial,
}) => {
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ObservationTab>('structure');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [progressSearch, setProgressSearch] = useState('');
  const [progressLineFilter, setProgressLineFilter] = useState('ALL');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [filialFundPct, setFilialFundPct] = useState<FundDistributionPercentages>(
    () => ({ ...DEFAULT_FUND_DISTRIBUTION })
  );
  const [loadingFundPct, setLoadingFundPct] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<FilialBranch | null>(null);
  const [formBranchName, setFormBranchName] = useState('');
  const [formPastorName, setFormPastorName] = useState('');
  const [formCityOrZone, setFormCityOrZone] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formStatus, setFormStatus] = useState<FilialStatus>('Activa');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reassign / regenerate FIL code inline panel
  const [reassignTarget, setReassignTarget] = useState<FilialBranch | null>(null);
  const [reassignPastorName, setReassignPastorName] = useState('');
  const [regenerating, setRegenerating] = useState(false);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Auto-select first filial when available
  useEffect(() => {
    if (filiales.length === 0) {
      setSelectedBranchId('');
      return;
    }
    if (!selectedBranchId || !filiales.some((f) => f.id === selectedBranchId)) {
      setSelectedBranchId(filiales[0].id);
    }
  }, [filiales, selectedBranchId]);

  const selectedFilial = useMemo(
    () => filiales.find((f) => f.id === selectedBranchId) ?? null,
    [filiales, selectedBranchId]
  );

  // Load selected filial's fund percentage configuration when a Filial Pastor is active
  useEffect(() => {
    let active = true;
    if (!selectedFilial || !selectedFilial.filialPastorUid) {
      setFilialFundPct({ ...DEFAULT_FUND_DISTRIBUTION });
      setLoadingFundPct(false);
      return;
    }
    setLoadingFundPct(true);
    void fetchFilialFundSettings(selectedFilial.filialPastorUid).then((pct) => {
      if (active) {
        setFilialFundPct(pct);
        setLoadingFundPct(false);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedFilial]);

  const currentMonthKey = getCurrentMonthKey();

  const availableMonths = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(6));
    set.add(currentMonthKey);
    for (const log of observedData.progressLogs) {
      set.add(getMonthKeyFromWeekKey(log.weekKey));
    }
    for (const ev of observedData.evidences) {
      if (ev.eventDate && ev.eventDate.length >= 7) {
        set.add(ev.eventDate.slice(0, 7));
      }
    }
    for (const off of observedData.offerings) {
      if (off.monthKey) set.add(off.monthKey);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [observedData, currentMonthKey]);

  // Quick live stats per filial for the registry cards
  const statsByBranchId = useMemo(() => {
    const map = new Map<
      string,
      { membersCount: number; activeMembersCount: number; linesCount: number; monthFund: number }
    >();
    for (const f of filiales) {
      const bMembers = observedData.members.filter((m) => m.branchId === f.id);
      const bOfferings = observedData.offerings.filter(
        (o) => o.branchId === f.id && o.monthKey === currentMonthKey
      );
      const lines = new Set(bMembers.map((m) => m.lineName).filter(Boolean));
      const monthFund =
        Math.round(
          bOfferings.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
        ) / 100;
      map.set(f.id, {
        membersCount: bMembers.length,
        activeMembersCount: bMembers.filter((m) => m.status !== 'Inactivo').length,
        linesCount: lines.size,
        monthFund,
      });
    }
    return map;
  }, [filiales, observedData, currentMonthKey]);

  // Scoped datasets for the currently selected Filial
  const branchMembers = useMemo(
    () =>
      selectedFilial
        ? observedData.members.filter((m) => m.branchId === selectedFilial.id)
        : [],
    [observedData.members, selectedFilial]
  );

  const branchLogs = useMemo(
    () =>
      selectedFilial
        ? observedData.progressLogs.filter((l) => l.branchId === selectedFilial.id)
        : [],
    [observedData.progressLogs, selectedFilial]
  );

  const branchEvidences = useMemo(
    () =>
      selectedFilial
        ? observedData.evidences.filter((ev) => ev.branchId === selectedFilial.id)
        : [],
    [observedData.evidences, selectedFilial]
  );

  const branchOfferings = useMemo(
    () =>
      selectedFilial
        ? observedData.offerings.filter(
            (o) => o.branchId === selectedFilial.id && o.monthKey === selectedMonth
          )
        : [],
    [observedData.offerings, selectedFilial, selectedMonth]
  );

  // Per-member monthly analytics inside the selected Filial
  const branchMemberMetrics = useMemo(() => {
    return branchMembers.map((member) => {
      const seenWeeks = new Set<string>();
      let audios = 0;
      let devocionales = 0;
      let resumenes = 0;
      let sociales = 0;
      let diezmos = 0;

      for (const l of branchLogs) {
        if (l.memberId !== member.id) continue;
        if (getMonthKeyFromWeekKey(l.weekKey) !== selectedMonth) continue;
        if (seenWeeks.has(l.weekKey)) continue;
        seenWeeks.add(l.weekKey);
        audios += l.audioDiarioCount;
        devocionales += l.devocionalesCount;
        if (l.resumenLecturaDone) resumenes += 1;
        if (l.reunionSocialDone) sociales += 1;
        if (l.diezmoDone) diezmos += 1;
      }

      const seenEv = new Set<string>();
      for (const ev of branchEvidences) {
        if (ev.eventDate.slice(0, 7) !== selectedMonth) continue;
        const matches =
          ev.memberId === member.id ||
          (!member.linkedUid && ev.memberId === 'GENERAL' && ev.leaderUid === member.leaderUid) ||
          (Boolean(member.linkedUid) &&
            ev.memberId === 'GENERAL' &&
            ev.leaderUid === member.linkedUid);
        if (matches) seenEv.add(ev.id);
      }

      const pts = calculateMonthlyQualificationPoints({
        audios,
        devocionales,
        resumenes,
        sociales,
        evidencias: seenEv.size,
        diezmos,
      });

      const resolved = resolveMemberEffectiveLevelForMonth({
        member,
        progressLogs: branchLogs,
        evidences: branchEvidences,
        monthKey: selectedMonth,
      });

      return {
        member,
        audios,
        devocionales,
        resumenes,
        sociales,
        evidencias: seenEv.size,
        diezmos,
        totalPoints: pts.totalPoints,
        resolvedLevel: resolved.level,
        isTestActive: resolved.isTestActive,
      };
    });
  }, [branchMembers, branchLogs, branchEvidences, selectedMonth]);

  const metricsByMemberId = useMemo(() => {
    const map = new Map<string, (typeof branchMemberMetrics)[number]>();
    for (const row of branchMemberMetrics) {
      map.set(row.member.id, row);
    }
    return map;
  }, [branchMemberMetrics]);

  // Discipleship lines summary for the selected Filial
  const branchLinesSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        lineName: string;
        membersCount: number;
        pointsSum: number;
        audios: number;
        devocionales: number;
        resumenes: number;
        sociales: number;
        evidencias: number;
        diezmos: number;
        offeringsTotal: number;
      }
    >();

    for (const row of branchMemberMetrics) {
      const key = row.member.lineName || 'Sin Línea';
      const curr = map.get(key) || {
        lineName: key,
        membersCount: 0,
        pointsSum: 0,
        audios: 0,
        devocionales: 0,
        resumenes: 0,
        sociales: 0,
        evidencias: 0,
        diezmos: 0,
        offeringsTotal: 0,
      };
      curr.membersCount += 1;
      curr.pointsSum += row.totalPoints;
      curr.audios += row.audios;
      curr.devocionales += row.devocionales;
      curr.resumenes += row.resumenes;
      curr.sociales += row.sociales;
      curr.evidencias += row.evidencias;
      if (row.diezmos >= 1) curr.diezmos += 1;
      map.set(key, curr);
    }

    for (const off of branchOfferings) {
      const key = off.lineName || 'Sin Línea';
      const curr = map.get(key) || {
        lineName: key,
        membersCount: 0,
        pointsSum: 0,
        audios: 0,
        devocionales: 0,
        resumenes: 0,
        sociales: 0,
        evidencias: 0,
        diezmos: 0,
        offeringsTotal: 0,
      };
      curr.offeringsTotal += Number(off.amount) || 0;
      map.set(key, curr);
    }

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        avgPoints: item.membersCount > 0 ? Math.round(item.pointsSum / item.membersCount) : 0,
        offeringsTotal: Math.round(item.offeringsTotal * 100) / 100,
      }))
      .sort((a, b) => b.membersCount - a.membersCount || a.lineName.localeCompare(b.lineName, 'es'));
  }, [branchMemberMetrics, branchOfferings]);

  const hierarchyRoots = useMemo(() => {
    if (!selectedFilial) return [];
    return buildFilialHierarchy(branchMembers, selectedFilial.filialPastorUid);
  }, [branchMembers, selectedFilial]);

  const monthOfferingsTotal = useMemo(
    () =>
      Math.round(
        branchOfferings.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
      ) / 100,
    [branchOfferings]
  );

  const avgFilialPoints = useMemo(() => {
    if (branchMemberMetrics.length === 0) return 0;
    const sum = branchMemberMetrics.reduce((acc, r) => acc + r.totalPoints, 0);
    return Math.round(sum / branchMemberMetrics.length);
  }, [branchMemberMetrics]);

  const filteredProgressRows = useMemo(() => {
    const q = progressSearch.trim().toLowerCase();
    return branchMemberMetrics.filter((row) => {
      if (progressLineFilter !== 'ALL' && row.member.lineName !== progressLineFilter) {
        return false;
      }
      if (q) {
        return (
          row.member.fullName.toLowerCase().includes(q) ||
          row.member.lineName.toLowerCase().includes(q) ||
          formatLeadershipLevelLabel(row.resolvedLevel).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [branchMemberMetrics, progressSearch, progressLineFilter]);

  const lineNamesForFilter = useMemo(() => {
    const s = new Set<string>();
    for (const m of branchMembers) {
      if (m.lineName) s.add(m.lineName);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'es'));
  }, [branchMembers]);

  const filialFundBuckets = useMemo(() => {
    const total = monthOfferingsTotal;
    const specs: {
      key: keyof FundDistributionPercentages;
      label: string;
      barClass: string;
    }[] = [
      { key: 'pastorYFilial', label: 'Pastor de Filial', barClass: 'bg-[#0B1136]' },
      {
        key: 'lideresPastorales',
        label: 'Líderes Pastorales y de Línea',
        barClass: 'bg-amber-600',
      },
      {
        key: 'proyectosInfraestructura',
        label: 'Proyectos y Ayuda Social',
        barClass: 'bg-blue-600',
      },
      { key: 'ahorroGeneral', label: 'Ahorro General', barClass: 'bg-slate-600' },
      { key: 'ayudaSocial', label: 'Diezmo', barClass: 'bg-emerald-600' },
    ];
    return specs.map((s) => {
      const pct = Number(filialFundPct[s.key]) || 0;
      return {
        ...s,
        pct,
        amount: Math.round(((total * pct) / 100) * 100) / 100,
      };
    });
  }, [filialFundPct, monthOfferingsTotal]);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const openCreateModal = () => {
    setEditingBranch(null);
    setFormBranchName('');
    setFormPastorName('');
    setFormCityOrZone('');
    setFormNotes('');
    setFormStatus('Pendiente');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (branch: FilialBranch) => {
    setEditingBranch(branch);
    setFormBranchName(branch.branchName);
    setFormPastorName(branch.pastorName);
    setFormCityOrZone(branch.cityOrZone);
    setFormNotes(branch.notes);
    setFormStatus(branch.status);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveBranchModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionNotice(null);
    setActionError(null);

    if (formBranchName.trim().length < VALIDATION_LIMITS.BRANCH_MIN) {
      setFormError('Ingresa el nombre de la filial (mínimo 2 caracteres).');
      return;
    }
    if (formPastorName.trim().length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
      setFormError('Ingresa el nombre del Pastor de Filial asignado.');
      return;
    }

    setFormSaving(true);
    try {
      if (editingBranch) {
        await onUpdateFilial({
          branchId: editingBranch.id,
          branchName: formBranchName.trim(),
          pastorName: formPastorName.trim(),
          cityOrZone: formCityOrZone.trim(),
          notes: formNotes.trim(),
          status: formStatus,
        });
        setActionNotice(`Filial "${formBranchName.trim()}" actualizada correctamente.`);
      } else {
        const res = await onCreateFilial({
          branchName: formBranchName.trim(),
          pastorName: formPastorName.trim(),
          cityOrZone: formCityOrZone.trim(),
          notes: formNotes.trim(),
        });
        setSelectedBranchId(res.branchId);
        setActionNotice(
          `Filial "${formBranchName.trim()}" creada. Código de acceso para el Pastor de Filial: ${res.inviteCode} (prefijo exclusivo de miembros: ${res.branchCodePrefix}-XXXXXX).`
        );
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar la filial.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleConfirmReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget) return;
    setActionError(null);
    setActionNotice(null);
    setRegenerating(true);
    try {
      const nextCode = await onRegenerateFilialCode(reassignTarget, reassignPastorName.trim());
      setActionNotice(
        `Nuevo código generado para "${reassignTarget.branchName}": ${nextCode}. El pastor asignado deberá registrarse con este código.`
      );
      setReassignTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo regenerar el código de la filial.'
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleConfirmDelete = async (branch: FilialBranch) => {
    setActionError(null);
    setActionNotice(null);
    setDeletingId(branch.id);
    try {
      await onDeleteFilial(branch);
      setConfirmDeleteId(null);
      setActionNotice(`Registro de la filial "${branch.branchName}" eliminado.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo eliminar la filial.');
    } finally {
      setDeletingId(null);
    }
  };

  const renderTreeNode = (node: FilialTreeNode): React.ReactNode => {
    const metrics = metricsByMemberId.get(node.member.id);
    const level = metrics?.resolvedLevel ?? node.member.leadershipLevel;
    const points = metrics?.totalPoints ?? 0;

    return (
      <div key={node.member.id} className="space-y-1.5">
        <div
          className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3.5 border border-slate-200 rounded-lg bg-white"
          style={{ marginLeft: `${Math.min(node.depth, 5) * 20}px` }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">{node.member.fullName}</span>
              <span className="text-xs font-medium text-[#0B1136]">
                · {formatLeadershipLevelLabel(level)}
              </span>
            </div>
            <div className="text-xs text-slate-500">
              {node.member.lineName} ·{' '}
              {node.member.linkedUid ? 'Cuenta vinculada' : 'Sin vincular'}
            </div>
          </div>

          <div className="text-right font-mono tabular-nums text-xs shrink-0">
            <div className="font-semibold text-slate-900">{points}/100 pts</div>
            <div className="text-slate-500">{node.children.length} directos</div>
          </div>
        </div>

        {node.children.map((child) => renderTreeNode(child))}
      </div>
    );
  };

  if (generalPastor.leadershipLevel !== 'Pastor') {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">
          Acceso exclusivo del Pastor General
        </h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          El módulo de Filiales está reservado únicamente para la administración y supervisión del
          Pastor General.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Building2 className="w-4 h-4 text-[#0B1136]" />
            <span>Supervisión General · {generalPastor.displayName}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Filiales Independientes DDL
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">
            Crea filiales, asigna su Pastor de Filial con código exclusivo{' '}
            <span className="font-mono font-semibold">FIL-XXXXXX</span> y observa en tiempo real
            sus líneas discipulares, progresos de miembros y Fondo General propio sin mezclarse con
            la Sede Central.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Agregar Filial
        </button>
      </section>

      {actionNotice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-900 flex items-center justify-between gap-3">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-emerald-800 hover:text-emerald-950 cursor-pointer"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-800 flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-700 hover:text-red-950 cursor-pointer"
            aria-label="Cerrar error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Reassign / Regenerate FIL Code Panel */}
      {reassignTarget && (
        <form
          onSubmit={handleConfirmReassign}
          className="bg-white border border-blue-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Reasignar Pastor de Filial / Generar nuevo código FIL
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Filial: <strong>{reassignTarget.branchName}</strong> · El código anterior (
                <span className="font-mono">{reassignTarget.branchInviteCode}</span>) quedará
                revocado y la filial mantendrá sus datos bajo el prefijo{' '}
                <span className="font-mono">{reassignTarget.branchCodePrefix}-XXXXXX</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReassignTarget(null)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Cerrar reasignación"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1 space-y-1.5">
              <label
                htmlFor="reassign-pastor-name"
                className="block text-xs font-medium text-slate-700"
              >
                Nombre del Pastor de Filial asignado
              </label>
              <input
                id="reassign-pastor-name"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                value={reassignPastorName}
                onChange={(e) => setReassignPastorName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setReassignTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={regenerating}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
              >
                {regenerating ? 'Generando...' : 'Generar nuevo código FIL'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filiales Directory */}
      {loading && filiales.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-44 animate-pulse" />
          ))}
        </div>
      ) : filiales.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900">
            Aún no hay filiales registradas
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Agrega tu primera filial para generar su código exclusivo de Pastor de Filial (
            <span className="font-mono">FIL-XXXXXX</span>) y observar su red y Fondo General por
            separado.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Registrar Primera Filial
          </button>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filiales.map((f) => {
            const isSelected = selectedFilial?.id === f.id;
            const stats = statsByBranchId.get(f.id) ?? {
              membersCount: 0,
              activeMembersCount: 0,
              linesCount: 0,
              monthFund: 0,
            };
            const isConfirmingDel = confirmDeleteId === f.id;

            return (
              <div
                key={f.id}
                className={`bg-white rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isSelected
                    ? 'border-2 border-[#0B1136]'
                    : 'border border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedBranchId(f.id)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-base font-bold text-slate-900 truncate">
                        {f.branchName}
                      </div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">
                        Pastor: <strong className="font-semibold">{f.pastorName}</strong>
                        {f.cityOrZone ? ` · ${f.cityOrZone}` : ''}
                      </div>
                    </button>
                    <span
                      className={`text-xs font-semibold shrink-0 ${getStatusTextClass(f.status)}`}
                    >
                      {f.status}
                    </span>
                  </div>

                  {/* Invitation & Exclusive Prefix Codes */}
                  <div className="pt-2.5 border-t border-slate-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Acceso Pastor de Filial:</span>
                      <div className="flex items-center gap-1.5 font-mono tabular-nums">
                        <span className="font-semibold text-[#0B1136] select-all">
                          {f.branchInviteCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(`fil-${f.id}`, f.branchInviteCode)}
                          className="text-blue-700 hover:underline font-sans font-medium cursor-pointer"
                        >
                          {copiedKey === `fil-${f.id}` ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Prefijo miembros filial:</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {f.branchCodePrefix}-XXXXXX
                      </span>
                    </div>
                  </div>

                  {/* Live Snapshot Row */}
                  <div className="pt-2.5 border-t border-slate-200 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-500">Miembros</div>
                      <div className="font-mono font-bold tabular-nums text-slate-900">
                        {stats.membersCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Líneas</div>
                      <div className="font-mono font-bold tabular-nums text-slate-900">
                        {stats.linesCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Fondo Mes</div>
                      <div className="font-mono font-bold tabular-nums text-slate-900">
                        {formatCurrency(stats.monthFund)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBranchId(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0B1136] text-white'
                        : 'text-[#0B1136] border border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {isSelected ? 'Observando' : 'Observar filial'}
                  </button>

                  {isConfirmingDel ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === f.id}
                        onClick={() => void handleConfirmDelete(f)}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                      >
                        {deletingId === f.id ? 'Borrando...' : 'Confirmar'}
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
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReassignTarget(f);
                          setReassignPastorName(f.pastorName);
                        }}
                        title="Reasignar pastor / Nuevo código FIL"
                        className="p-1.5 text-slate-600 hover:text-[#0B1136] hover:bg-slate-100 rounded transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(f)}
                        title="Editar filial"
                        className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(f.id)}
                        title="Eliminar filial"
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Selected Filial Live Observation Workspace */}
      {selectedFilial && (
        <section className="space-y-6">
          {/* Observation Header & Month Selector */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-500">
                OBSERVACIÓN EN TIEMPO REAL · PREFIJO EXCLUSIVO {selectedFilial.branchCodePrefix}-XXXXXX
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-slate-900">
                {selectedFilial.branchName}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Pastor de Filial: <strong>{selectedFilial.pastorName}</strong>
                {selectedFilial.cityOrZone ? ` · ${selectedFilial.cityOrZone}` : ''} ·{' '}
                <span className="font-mono">
                  {selectedFilial.filialPastorUid
                    ? `Cuenta activa (${selectedFilial.branchInviteCode})`
                    : `Pendiente de registro con ${selectedFilial.branchInviteCode}`}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    `header-fil-${selectedFilial.id}`,
                    selectedFilial.branchInviteCode
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono font-semibold text-[#0B1136] border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copiedKey === `header-fil-${selectedFilial.id}` ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {selectedFilial.branchInviteCode}
                  </>
                )}
              </button>

              <select
                aria-label="Mes de observación de la filial"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-2 text-xs font-mono font-medium border border-slate-300 rounded-lg bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {availableMonths.map((mk) => (
                  <option key={mk} value={mk}>
                    {formatMonthLabel(mk)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4-KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Users className="w-4 h-4 text-[#0B1136]" />
                <span>Miembros en Filial</span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {branchMembers.length}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {branchMembers.filter((m) => m.linkedUid).length} cuentas vinculadas
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <GitFork className="w-4 h-4 text-[#0B1136]" />
                <span>Líneas Discipulares</span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {branchLinesSummary.length}
              </div>
              <div className="text-xs text-slate-500">
                Formadas bajo el código {selectedFilial.branchCodePrefix}-XXXXXX
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <TrendingUp className="w-4 h-4 text-[#0B1136]" />
                <span>Promedio Mensual ({formatMonthLabel(selectedMonth)})</span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {avgFilialPoints}/100 pts
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {branchEvidences.filter((ev) => ev.eventDate.slice(0, 7) === selectedMonth).length}{' '}
                evidencias en el mes
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Landmark className="w-4 h-4 text-[#0B1136]" />
                <span>Fondo General Filial ({formatMonthLabel(selectedMonth)})</span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0B1136]">
                {formatCurrency(monthOfferingsTotal)}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {branchOfferings.length}{' '}
                {branchOfferings.length === 1 ? 'ofrenda registrada' : 'ofrendas registradas'}
              </div>
            </div>
          </div>

          {/* Observation Tabs */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center gap-2 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setActiveTab('structure')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'structure'
                    ? 'bg-[#0B1136] text-white'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                Estructura y Líneas Discipulares
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('progress')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'progress'
                    ? 'bg-[#0B1136] text-white'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                Progresos y Niveles ({branchMembers.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('fund')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'fund'
                    ? 'bg-[#0B1136] text-white'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                Fondo General de la Filial
              </button>
            </div>

            {activeTab === 'structure' && (
              <div className="p-5 sm:p-6 space-y-6">
                {/* Summary by Line */}
                <div className="space-y-3">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Resumen por Línea Discipular ({formatMonthLabel(selectedMonth)})
                  </h4>
                  {branchLinesSummary.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Esta filial aún no registra miembros o líneas discipulares.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                            <th className="py-2.5 px-4">Línea</th>
                            <th className="py-2.5 px-3 text-right">Miembros</th>
                            <th className="py-2.5 px-3 text-right">Promedio</th>
                            <th className="py-2.5 px-3 text-right">Audios / Dev / Lect / Soc</th>
                            <th className="py-2.5 px-3 text-right">Evidencias</th>
                            <th className="py-2.5 px-3 text-right">Diezmo</th>
                            <th className="py-2.5 px-4 text-right">Fondo Mes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {branchLinesSummary.map((line) => (
                            <tr key={line.lineName}>
                              <td className="py-2.5 px-4 font-semibold text-slate-900">
                                {line.lineName}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {line.membersCount}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {line.avgPoints}/100 pts
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                {line.audios} / {line.devocionales} / {line.resumenes} /{' '}
                                {line.sociales}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {line.evidencias}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {line.diezmos}/{line.membersCount}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {formatCurrency(line.offeringsTotal)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Hierarchical Tree under Filial Pastor */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900">
                      Árbol de Líneas Discipulares de la Filial
                    </h4>
                    <span className="text-xs font-mono text-slate-500">
                      Raíz: {selectedFilial.pastorName} (Pastor de Filial)
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="py-2.5 px-3.5 rounded-lg bg-[#0B1136] text-white flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold">{selectedFilial.pastorName}</div>
                        <div className="text-xs text-blue-200">
                          Pastor de Filial · {selectedFilial.branchName}
                        </div>
                      </div>
                      <span className="text-xs font-mono text-blue-200">
                        {branchMembers.length}{' '}
                        {branchMembers.length === 1 ? 'miembro en red' : 'miembros en red'}
                      </span>
                    </div>

                    {hierarchyRoots.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">
                        Todavía no se han registrado discípulos bajo la red de esta filial.
                      </p>
                    ) : (
                      <div className="space-y-2">{hierarchyRoots.map(renderTreeNode)}</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'progress' && (
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={progressSearch}
                      onChange={(e) => setProgressSearch(e.target.value)}
                      placeholder="Buscar miembro, línea o nivel..."
                      className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                    />
                  </div>

                  <select
                    aria-label="Filtrar miembros de filial por línea"
                    value={progressLineFilter}
                    onChange={(e) => setProgressLineFilter(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
                  >
                    <option value="ALL">Todas las líneas</option>
                    {lineNamesForFilter.map((ln) => (
                      <option key={ln} value={ln}>
                        {ln}
                      </option>
                    ))}
                  </select>
                </div>

                {filteredProgressRows.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    No hay miembros con progreso registrado para los filtros actuales.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs min-w-[760px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                          <th className="py-2.5 px-4">Miembro / Línea</th>
                          <th className="py-2.5 px-3">Nivel del Mes</th>
                          <th className="py-2.5 px-3 text-right">Puntaje</th>
                          <th className="py-2.5 px-3 text-right">Audios (30)</th>
                          <th className="py-2.5 px-3 text-right">Devocionales (12)</th>
                          <th className="py-2.5 px-3 text-right">Lectura (4)</th>
                          <th className="py-2.5 px-3 text-right">Social (4)</th>
                          <th className="py-2.5 px-3 text-right">Evidencias (4)</th>
                          <th className="py-2.5 px-4 text-right">Diezmo (1+)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredProgressRows.map((row) => (
                          <tr key={row.member.id} className="hover:bg-slate-50/75">
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">
                                {row.member.fullName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.member.lineName} ·{' '}
                                {row.member.linkedUid ? 'Cuenta vinculada' : 'Sin vincular'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-medium text-[#0B1136]">
                              {formatLeadershipLevelLabel(row.resolvedLevel)}
                              {row.isTestActive ? ' (Prueba)' : ''}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                              {row.totalPoints}/100
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {row.audios}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {row.devocionales}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {row.resumenes}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {row.sociales}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {row.evidencias}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              <span
                                className={
                                  row.diezmos >= 1
                                    ? 'font-semibold text-emerald-700'
                                    : 'text-slate-500'
                                }
                              >
                                {row.diezmos >= 1 ? 'Sí (10%)' : 'No'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'fund' && (
              <div className="p-5 sm:p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Fondo General Propio de {selectedFilial.branchName} (
                      {formatMonthLabel(selectedMonth)})
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Administrado exclusivamente por esta filial sin mezclarse con el Fondo General
                      de la Sede Central.
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-bold text-[#0B1136]">
                      {formatCurrency(monthOfferingsTotal)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {loadingFundPct ? 'Cargando %...' : `${branchOfferings.length} registros`}
                    </div>
                  </div>
                </div>

                {/* 5-Bucket Distribution */}
                <div className="space-y-3">
                  {filialFundBuckets.map((bucket) => (
                    <div key={bucket.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{bucket.label}</span>
                        <span className="font-mono tabular-nums text-slate-900">
                          <strong>{formatCurrency(bucket.amount)}</strong> ({bucket.pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${bucket.barClass}`}
                          style={{ width: `${Math.min(100, bucket.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Offering Ledger */}
                {branchOfferings.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center border-t border-slate-200">
                    No hay ofrendas registradas en esta filial para{' '}
                    {formatMonthLabel(selectedMonth)}.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs min-w-[640px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                          <th className="py-2.5 px-4">Fecha</th>
                          <th className="py-2.5 px-3">Líder</th>
                          <th className="py-2.5 px-3">Línea</th>
                          <th className="py-2.5 px-3">Concepto</th>
                          <th className="py-2.5 px-4 text-right">Monto</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {branchOfferings.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                              {item.offeringDate}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-900">
                              {item.leaderName}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{item.lineName}</td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {item.category}
                              {item.notes ? ` · ${item.notes}` : ''}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {formatCurrency(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Create / Edit Filial Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="filial-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 id="filial-modal-title" className="text-lg font-semibold text-slate-900">
                {editingBranch ? 'Editar Filial' : 'Agregar Nueva Filial'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar ventana"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBranchModal} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="f-name" className="block text-xs font-medium text-slate-700">
                  Nombre de la Filial
                </label>
                <input
                  id="f-name"
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.BRANCH_MAX}
                  value={formBranchName}
                  onChange={(e) => setFormBranchName(e.target.value)}
                  placeholder="Ej. Filial Zona Norte AD"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="f-pastor" className="block text-xs font-medium text-slate-700">
                    Pastor de Filial asignado
                  </label>
                  <input
                    id="f-pastor"
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                    value={formPastorName}
                    onChange={(e) => setFormPastorName(e.target.value)}
                    placeholder="Ej. Pr. Daniel Morales"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="f-zone" className="block text-xs font-medium text-slate-700">
                    Ciudad o Zona (opcional)
                  </label>
                  <input
                    id="f-zone"
                    type="text"
                    maxLength={VALIDATION_LIMITS.FILIAL_ZONE_MAX}
                    value={formCityOrZone}
                    onChange={(e) => setFormCityOrZone(e.target.value)}
                    placeholder="Ej. Sector Norte"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              {editingBranch && (
                <div className="space-y-1.5">
                  <label htmlFor="f-status" className="block text-xs font-medium text-slate-700">
                    Estado de la Filial
                  </label>
                  <select
                    id="f-status"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as FilialStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
                  >
                    <option value="Pendiente">Pendiente (esperando registro)</option>
                    <option value="Activa">Activa</option>
                    <option value="Inactiva">Inactiva</option>
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="f-notes" className="block text-xs font-medium text-slate-700">
                  Notas de supervisión (opcional)
                </label>
                <textarea
                  id="f-notes"
                  rows={2}
                  maxLength={VALIDATION_LIMITS.FILIAL_NOTES_MAX}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Observaciones iniciales o cobertura de la filial..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              {!editingBranch && (
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-start gap-2">
                  <KeyRound className="w-4 h-4 text-[#0B1136] shrink-0 mt-0.5" />
                  <span>
                    Al guardar se generará un código{' '}
                    <strong className="font-mono text-[#0B1136]">FIL-XXXXXX</strong> para el Pastor
                    de Filial y un prefijo exclusivo (ej. <strong className="font-mono">F01-XXXXXX</strong>)
                    para los miembros que agregue dentro de esta filial.
                  </span>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1136] rounded-lg hover:bg-blue-950 disabled:opacity-60 cursor-pointer"
                >
                  {formSaving
                    ? 'Guardando...'
                    : editingBranch
                      ? 'Guardar Cambios'
                      : 'Crear Filial y Generar Código'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
