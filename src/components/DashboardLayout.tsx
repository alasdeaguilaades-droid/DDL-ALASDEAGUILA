import React, { useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Building2,
  Camera,
  GitFork,
  Landmark,
  LogOut,
  Menu,
  Plus,
  Presentation,
  UserCircle2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  AppSection,
  formatLeadershipLevelLabel,
  formatWeekLabel,
  isExemptLeadershipLevel,
  LeaderProfile,
} from '../types/ddl';
import { AccessibilityControls } from './AccessibilityControls';

interface DashboardLayoutProps {
  leader: LeaderProfile;
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  selectedWeek: string;
  availableWeeks: string[];
  onChangeWeek: (weekKey: string) => void;
  onOpenNewMember: () => void;
  onSignOut: () => void;
  hasLiveTeaching?: boolean;
  hasLiveDevotional?: boolean;
  children: React.ReactNode;
}

const BASE_NAV_ITEMS: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Resumen Ejecutivo', icon: BarChart3 },
  { id: 'tree', label: 'Líneas Discipulares', icon: GitFork },
  { id: 'education', label: 'Modelo Educativo', icon: BookOpenCheck },
  { id: 'members', label: 'Directorio de Red', icon: Users },
  { id: 'evidences', label: 'Evidencias de Labor', icon: Camera },
  { id: 'teachings', label: 'Enseñanzas', icon: Presentation },
  { id: 'devotional', label: 'Devocional Virtual', icon: Video },
];

const SECTION_TITLES: Record<AppSection, string> = {
  overview: 'Resumen Ejecutivo',
  tree: 'Mapa de Líneas Discipulares',
  education: 'Control del Modelo Educativo',
  members: 'Directorio de Miembros Asignados',
  evidences: 'Evidencias Fotográficas de Labor',
  teachings: 'Enseñanzas',
  devotional: 'Devocional Virtual',
  branches: 'Filiales',
  fund: 'Fondo General DDL',
  reports: 'Reportes de la Obra',
  profile: 'Perfil del Líder',
};

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  leader,
  activeSection,
  onSelectSection,
  selectedWeek,
  availableWeeks,
  onChangeWeek,
  onOpenNewMember,
  onSignOut,
  hasLiveTeaching = false,
  hasLiveDevotional = false,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const canViewGeneralFund = isExemptLeadershipLevel(leader.leadershipLevel);
  const isGeneralPastor = leader.leadershipLevel === 'Pastor';

  const navItems = [
    ...BASE_NAV_ITEMS,
    ...(isGeneralPastor
      ? [{ id: 'branches' as AppSection, label: 'Filiales', icon: Building2 }]
      : []),
    ...(canViewGeneralFund
      ? [{ id: 'fund' as AppSection, label: 'Fondo General DDL', icon: Landmark }]
      : []),
    { id: 'profile' as AppSection, label: 'Mi Perfil', icon: UserCircle2 },
  ];

  const handleNavClick = (section: AppSection) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B1136] text-white">
      <div className="p-5 border-b border-white/10 flex items-center gap-3">
        <div className="w-11 h-11 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-[#0B1136]">
          <img
            src="/assets/aistudio/DDL_FONDO_GRUPO_Mesa_de_trabajo_1_5c6e9b1e.jpg"
            alt="DDL Alas de Águila AD"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold tracking-tight text-white truncate">
            DDL Alas de Águila
          </div>
          <div className="text-xs text-blue-200 truncate">
            Centro de Liderazgo AD
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navegación principal">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.id === 'teachings' && hasLiveTeaching && (
                <span
                  className="ml-auto w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"
                  title="Enseñanza en vivo"
                />
              )}
              {item.id === 'devotional' && hasLiveDevotional && (
                <span
                  className="ml-auto w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0"
                  title="Devocional Virtual en vivo"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3">
        <div className="min-w-0 space-y-0.5">
          <div className="text-sm font-medium text-white truncate">{leader.displayName}</div>
          <div className="text-xs text-blue-200 truncate">
            {formatLeadershipLevelLabel(leader.leadershipLevel)} · {leader.branch}
          </div>
          {leader.branchCodePrefix && (
            <div className="text-[11px] font-mono text-blue-300/90 truncate">
              Prefijo filial: {leader.branchCodePrefix}-XXXXXX
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Cerrar menú"
              className="absolute top-4 right-4 text-slate-300 hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                Centro DDL
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="text-base font-semibold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
            <AccessibilityControls
              variant="header"
              contextLabel={SECTION_TITLES[activeSection]}
            />

            <select
              aria-label="Seleccionar semana de evaluación"
              value={selectedWeek}
              onChange={(e) => onChangeWeek(e.target.value)}
              className="hidden sm:block px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {availableWeeks.map((wk) => (
                <option key={wk} value={wk}>
                  {formatWeekLabel(wk)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenNewMember}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1136] text-white text-xs font-semibold rounded-lg hover:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Nuevo Miembro</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
