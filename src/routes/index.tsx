import { createFileRoute } from '@tanstack/react-router';
import { WarehouseDashboard } from '@/components/warehouse-dashboard';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'Ringkasan Sell Out | Wardah Analytics' },
    { name: 'description', content: 'Data sell out Ringkasan dan rekomendasi perpindahan SKU dari Kombinasi SKU.' },
    { property: 'og:title', content: 'Ringkasan Sell Out | Wardah Analytics' },
    { property: 'og:description', content: 'Unggah sell out dan lihat rekomendasi perpindahan SKU berdasarkan kombinasi picking.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <WarehouseDashboard />,
});
