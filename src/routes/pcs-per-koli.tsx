import { createFileRoute } from '@tanstack/react-router';
import { PackSizePage } from '@/components/pack-size-page';

export const Route = createFileRoute('/pcs-per-koli')({
  head: () => ({ meta: [
    { title: 'Pcs per Koli SKU | Provio Scope' },
    { name: 'description', content: 'Data isi koli (pcs per karton) setiap SKU dengan template, upload massal, pencarian dan ekspor CSV.' },
    { property: 'og:title', content: 'Pcs per Koli SKU | Provio Scope' },
    { property: 'og:description', content: 'Kelola jumlah pcs per koli untuk setiap SKU gudang.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: PackSizePage,
});
