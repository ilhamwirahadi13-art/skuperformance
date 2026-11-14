export type SellOutSettings = { days: number; replenishments: number };
export const DEFAULT_SELL_OUT_SETTINGS: SellOutSettings = { days: 30, replenishments: 4 };

export function validSellOutDivisor(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

export function normalizeSellOutSettings(settings?: Partial<SellOutSettings>): SellOutSettings {
  return {
    days: validSellOutDivisor(settings?.days ?? NaN) ? Number(settings?.days) : DEFAULT_SELL_OUT_SETTINGS.days,
    replenishments: validSellOutDivisor(settings?.replenishments ?? NaN) ? Number(settings?.replenishments) : DEFAULT_SELL_OUT_SETTINGS.replenishments,
  };
}