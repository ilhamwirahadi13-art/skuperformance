import { createFileRoute } from '@tanstack/react-router';
import { KoliSizePage } from '@/components/koli-size-page';

export const Route = createFileRoute('/ukuran-koli')({
  head: () => ({ meta: [
    { title: 'Ukuran Koli SKU | Provio Scope' },
    { name: 'description', content: 'Panjang, lebar dan tinggi koli setiap SKU untuk menentukan ambalan di Layout Gudang, dengan template dan upload massal.' },
    { property: 'og:title', content: 'Ukuran Koli SKU | Provio Scope' },
    { property: 'og:description', content: 'Kelola ukuran koli SKU untuk menata posisi SKU di gudang.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: KoliSizePage,
});
