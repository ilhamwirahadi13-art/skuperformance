import { useRef, useState } from 'react';
import { FileDown, RotateCcw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { parseRecords, templateHeaders } from '@/lib/import';
import type { WarehouseRow } from '@/lib/warehouse';

export function BulkImport({ onLoaded, onReset, onClear, datasetLabel = 'Ringkasan' }: { onLoaded: (rows: WarehouseRow[], name: string) => void | Promise<void>; onReset: () => void; onClear: () => void; datasetLabel?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function downloadTemplate() {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([[...templateHeaders], ['SKU-001', 'Contoh Produk A', 'WARDAH', 'DAL-8.2.4', 120], ['SKU-001', 'Contoh Produk A', 'WARDAH', 'SDR-1.1.1', 45], ['SKU-002', 'Contoh Produk B', 'WARDAH', 'DCCR-1.3.2', 30], ['SKU-003', 'Contoh Produk C', 'EMINA', 'YDR-1.1.1', 20], ['SKU-004', 'Contoh Produk D', 'WARDAH', 'LDR-1.1.1', 15]]);
    sheet['!cols'] = [14, 40, 12, 14, 10].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Data');
    XLSX.writeFile(book, 'template-data-gudang.xlsx');
  }

  async function handleFile(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer());
      const sheet = book.Sheets[book.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('Lembar data tidak ditemukan');
      const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      const { rows, errors } = parseRecords(records);
      if (!rows.length) toast.error('Tidak ada baris valid. Gunakan template yang tersedia.', { description: errors.slice(0, 3).join(' · ') });
      else {
        await onLoaded(rows, file.name);
        toast.success(`${rows.length} baris dimuat dari ${file.name}`, errors.length ? { description: `${errors.length} baris dilewati: ${errors.slice(0, 3).join(' · ')}` } : undefined);
      }
    } catch { toast.error('File tidak dapat dibaca. Pastikan formatnya .xlsx, .xls, atau .csv.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }

  return <>
    <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Pilih file data gudang" onChange={event => handleFile(event.target.files?.[0])} />
    <Button variant="outline" size="sm" onClick={downloadTemplate}><FileDown />Unduh template</Button>
    <Button size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Memproses…' : 'Upload massal'}</Button>
    <Button variant="ghost" size="sm" onClick={onReset} aria-label="Kembalikan data awal"><RotateCcw /></Button>
    <Button variant="ghost" size="sm" className="text-destructive" aria-label="Hapus semua data" onClick={() => { if (window.confirm(`Hapus SEMUA data ${datasetLabel} untuk semua pengunjung? Data tab lain tidak berubah. Tindakan ini tidak bisa dibatalkan.`)) onClear(); }}><Trash2 /></Button>
  </>;
}
