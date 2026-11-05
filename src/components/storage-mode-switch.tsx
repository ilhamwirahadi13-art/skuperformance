import { useEffect, useState } from 'react';
import { HardDrive, Cloud, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isOwner, getStorageMode, setStorageMode, type StorageMode } from '@/lib/db';

/** Pilih data bersama (cloud) atau data hanya di laptop ini (lokal). */
/** Unduh Provio Scope sebagai satu file HTML yang mulai kosong dan menyimpan data hanya di laptop pemakainya. */
export function DownloadHtmlButton() {
  if (import.meta.env['VITE_STANDALONE']) return null;
  return (
    <Button variant="outline" size="sm" asChild title="Unduh aplikasi sebagai file HTML">
      <a href="/downloads/provio-scope.html" download="provio-scope.html"><Download />Unduh HTML</a>
    </Button>
  );
}

export function StorageModeSwitch() {
  const [mode, setMode] = useState<StorageMode | null>(null);
  useEffect(() => setMode(getStorageMode()), []);
  if (!mode) return null;
  const local = mode === 'local';
  if (!isOwner()) return <span className="source-label hidden sm:inline-flex"><HardDrive size={14} />Mode Lokal</span>;
  const toggle = () => {
    const msg = local
      ? 'Pindah ke Data Bersama? Data lokal tetap tersimpan di laptop ini dan muncul lagi saat kembali ke Mode Lokal.'
      : 'Pindah ke Mode Lokal? Data hanya disimpan di laptop/browser ini dan tidak tercampur dengan pengguna lain. Data bersama tidak dihapus.';
    if (window.confirm(msg)) setStorageMode(local ? 'cloud' : 'local');
  };
  return (
    <Button variant={local ? 'secondary' : 'outline'} size="sm" onClick={toggle} title="Ganti tempat penyimpanan data">
      {local ? <HardDrive /> : <Cloud />}{local ? 'Mode Lokal' : 'Data Bersama'}
    </Button>
  );
}
