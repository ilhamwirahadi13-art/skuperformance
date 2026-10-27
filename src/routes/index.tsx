import { createFileRoute } from '@tanstack/react-router';
import { WarehouseDashboard } from '@/components/warehouse-dashboard';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'Dasbor Kontribusi SKU | Wardah Analytics' },
    { name: 'description', content: 'Analisis kuantitas produk, grafik Pareto, peringkat SKU, heatmap dan review per rak gudang.' },
    { property: 'og:title', content: 'Dasbor Kontribusi SKU | Wardah Analytics' },
    { property: 'og:description', content: 'Lihat kontribusi produk, heatmap kuantitas dan rincian produk serta ambalan pada setiap rak gudang.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <WarehouseDashboard />,
});
