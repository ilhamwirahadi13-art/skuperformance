import { createFileRoute } from '@tanstack/react-router';
import { SkuComboDashboard } from '@/components/sku-combo-dashboard';

export const Route = createFileRoute('/kombinasi-sku')({
  head: () => ({ meta: [
    { title: 'Kombinasi SKU per PO | Provio Scope' },
    { name: 'description', content: 'Analisa kombinasi SKU per PO: Pareto kombinasi, klasifikasi ABC & slotting, afinitas SKU dan rekomendasi layout dari export transaction_line.' },
    { property: 'og:title', content: 'Kombinasi SKU per PO | Provio Scope' },
    { property: 'og:description', content: 'Lihat kombinasi SKU yang paling sering muncul bersama dalam satu PO untuk penataan gudang.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: SkuComboDashboard,
});
