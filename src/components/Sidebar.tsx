import {
  BookOpenCheck,
  Compass,
  GitBranch,
  LayoutDashboard,
  MailSearch,
  ShieldAlert,
  X,
} from 'lucide-react';
import {COMPANY_NAME} from '../data/illustrativeData';
import type {NavSection} from '../types/supply';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'core' | 'roadmap';
  tag?: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'control-tower',
    label: 'Snapshot',
    icon: LayoutDashboard,
    group: 'core',
  },
  {
    id: 'vendor-wip',
    label: 'Mail Sync',
    icon: MailSearch,
    group: 'core',
  },
  {
    id: 'po-quality',
    label: 'PO Fix',
    icon: ShieldAlert,
    group: 'core',
  },
  {
    id: 'allocation-workbench',
    label: 'Allocation Workbench',
    icon: GitBranch,
    group: 'roadmap',
    tag: 'Future',
  },
  {
    id: 'policy-assistant',
    label: 'Sourcing Policy Assistant',
    icon: BookOpenCheck,
    group: 'roadmap',
    tag: 'Future',
  },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const coreItems = NAV_ITEMS.filter((item) => item.group === 'core');
  const roadmapItems = NAV_ITEMS.filter((item) => item.group === 'roadmap');

  const handleNavigate = (section: NavSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-teal-900 text-white">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-teal-900 leading-tight truncate">
              {COMPANY_NAME}
            </div>
            <div className="text-sm font-semibold text-slate-900 leading-tight">
              Product Supply Control Tower
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-800"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div>
          <div className="px-2.5 pb-2 text-xs font-medium text-slate-500">
            Operations
          </div>
          <ul className="space-y-1">
            {coreItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-sm font-medium transition-colors text-left focus-visible:outline-2 focus-visible:outline-teal-800 ${
                      isActive
                        ? 'bg-teal-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-teal-100' : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate whitespace-nowrap">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="pt-4 border-t border-slate-200">
          <div className="px-2.5 pb-2 text-xs font-medium text-slate-500">
            Planned Modules
          </div>
          <ul className="space-y-1">
            {roadmapItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between gap-2 rounded-md px-2.5 py-2.5 text-sm font-medium transition-colors text-left focus-visible:outline-2 focus-visible:outline-teal-800 ${
                      isActive
                        ? 'bg-teal-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-teal-100' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    </span>
                    {item.tag && (
                      <span
                        className={`text-[11px] shrink-0 whitespace-nowrap ${
                          isActive ? 'text-teal-200' : 'text-slate-400'
                        }`}
                      >
                        {item.tag}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="border-t border-slate-200 px-4 py-3.5 bg-slate-50">
        <div className="text-xs font-medium text-slate-700">
          Browser-Local State
        </div>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Workbooks are parsed locally in browser memory. Original cell values are preserved without external storage.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] h-full">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
