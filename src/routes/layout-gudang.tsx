import { createFileRoute } from '@tanstack/react-router';
import { WarehouseDashboard } from '@/components/warehouse-dashboard';

export const Route = createFileRoute('/layout-gudang')({
  head: () => ({ meta: [
    { title: 'Layout Gudang & Stok | Provio Scope' },
    { name: 'description', content: 'Layout gudang Display, Storage dan Promotion Storage dengan heatmap stok per rak dan ambalan, template koordinat dan upload massal.' },
    { property: 'og:title', content: 'Layout Gudang & Stok | Provio Scope' },
    { property: 'og:description', content: 'Pantau stok dan susunan rak gudang berdasarkan koordinat inventori yang diunggah.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <WarehouseDashboard view="layout" />,
});
