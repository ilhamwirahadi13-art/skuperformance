import { createFileRoute } from '@tanstack/react-router';
import { WarehouseDashboard } from '@/components/warehouse-dashboard';

export const Route = createFileRoute('/rekomendasi-perpindahan')({
  head: () => ({ meta: [
    { title: 'Rekomendasi Perpindahan SKU | SKU Scope' },
    { name: 'description', content: 'Rekomendasi perpindahan SKU per rak: kelompok Tertinggi, Menengah, Terendah dari Pareto Ringkasan dengan penempatan ambalan 3 > 4 > 2 dan daftar take out.' },
    { property: 'og:title', content: 'Rekomendasi Perpindahan SKU | SKU Scope' },
    { property: 'og:description', content: 'Bandingkan sell out Ringkasan dengan Layout Gudang untuk rekomendasi penempatan SKU per ambalan dan urutan item.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <WarehouseDashboard view="relocation" />,
});
