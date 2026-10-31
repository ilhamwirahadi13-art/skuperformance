import { createFileRoute } from '@tanstack/react-router';
import { SkuBundlePage } from '@/components/sku-bundle-page';

export const Route = createFileRoute('/database-kombinasi')({
  head: () => ({ meta: [
    { title: 'Database Kombinasi SKU | SKU Scope' },
    { name: 'description', content: 'Database bundle SKU: barcode bundle, barcode BOM dan nama SKU dengan template dan upload massal.' },
    { property: 'og:title', content: 'Database Kombinasi SKU | SKU Scope' },
    { property: 'og:description', content: 'Kelola isi BOM setiap bundle SKU untuk semua pengguna.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: SkuBundlePage,
});
