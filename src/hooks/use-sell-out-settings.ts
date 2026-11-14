import { useEffect, useState } from 'react';
import { getStorageMode } from '@/lib/db';
import { DEFAULT_SELL_OUT_SETTINGS, normalizeSellOutSettings, type SellOutSettings } from '@/lib/sell-out-settings';

const EVENT = 'provio-sell-out-settings';
const key = () => `provio-sell-out-settings-${getStorageMode()}`;

function readSettings(): SellOutSettings {
  try { return normalizeSellOutSettings(JSON.parse(localStorage.getItem(key()) ?? '{}')); }
  catch { return DEFAULT_SELL_OUT_SETTINGS; }
}

export function useSellOutSettings() {
  const [settings, setSettings] = useState(DEFAULT_SELL_OUT_SETTINGS);
  useEffect(() => {
    const read = () => setSettings(readSettings());
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener('storage', read);
    return () => { window.removeEventListener(EVENT, read); window.removeEventListener('storage', read); };
  }, []);
  const save = (value: SellOutSettings) => {
    const next = normalizeSellOutSettings(value);
    setSettings(next);
    try { localStorage.setItem(key(), JSON.stringify(next)); } catch { /* Still usable for this session. */ }
    window.dispatchEvent(new Event(EVENT));
  };
  return { settings, save };
}