import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Boxes, ChartNoAxesCombined, ChevronRight, Combine, Database, LayoutDashboard, Package, Ruler } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type AppTab = 'summary' | 'layout' | 'koli' | 'ukuran' | 'kombinasi' | 'bundle';

const tabs = [
  { id: 'summary', to: '/', label: 'Ringkasan', crumb: 'Dasbor kuantitas', icon: LayoutDashboard },
  { id: 'layout', to: '/layout-gudang', label: 'Layout Gudang', crumb: 'Layout Gudang', icon: Boxes },
  { id: 'koli', to: '/pcs-per-koli', label: 'Pcs per Koli', crumb: 'Pcs per Koli', icon: Package },
  { id: 'ukuran', to: '/ukuran-koli', label: 'Ukuran Koli', crumb: 'Ukuran Koli', icon: Ruler },
  { id: 'kombinasi', to: '/kombinasi-sku', label: 'Kombinasi SKU', crumb: 'Kombinasi SKU', icon: Combine },
  { id: 'bundle', to: '/database-kombinasi', label: 'Database Kombinasi', crumb: 'Database Kombinasi SKU', icon: Database },
] as const;

/** Shared sidebar, top bar and tab navigation for every page. */
export function AppShell({ active, sidebarExtra, sidebarBottom, children }: { active: AppTab; sidebarExtra?: ReactNode; sidebarBottom?: ReactNode; children: ReactNode }) {
  const current = tabs.find(tab => tab.id === active) ?? tabs[0];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="#" className="brand"><span className="brand-mark"><ChartNoAxesCombined size={22} /></span>sku<span className="text-primary">scope</span></a>
        <div className="nav-label">RUANG ANALISIS</div>
        {tabs.map(tab => <Button key={tab.id} variant="ghost" className={`nav-item ${active === tab.id ? 'active' : ''}`} asChild><Link to={tab.to}><tab.icon />{tab.label}</Link></Button>)}
        {sidebarExtra}
        <div className="sidebar-bottom">{sidebarBottom}<div className="flex items-center gap-3 px-2"><span className="avatar">WA</span><div className="text-xs"><div className="font-medium">Wardah Analytics</div><div className="mt-1 text-muted-foreground">Analisis kuantitas</div></div></div></div>
      </aside>
      <div className="workspace">
        <header className="topbar"><div className="breadcrumb"><span className="text-muted-foreground">Workspace</span><ChevronRight size={12} /><span>{current.crumb}</span></div><div className="flex items-center gap-3"><span className="source-label hidden sm:inline-flex"><span className="status-dot" />Dataset Excel</span><span className="avatar">WA</span></div></header>
        <main className="main-content">
          <nav aria-label="Tab gudang" className="mb-6 flex flex-wrap gap-2 border-b border-border pb-3">
            {tabs.map(tab => <Button key={tab.id} variant={active === tab.id ? 'secondary' : 'ghost'} size="sm" asChild><Link to={tab.to} aria-current={active === tab.id ? 'page' : undefined}><tab.icon />{tab.label}</Link></Button>)}
          </nav>
          {children}
        </main>
      </div>
    </div>
  );
}
