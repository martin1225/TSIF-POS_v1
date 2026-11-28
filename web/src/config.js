// Device settings (Apps Script URL, API key, agent, printer). Stored in localStorage.
const KEY = 'tsi.config';

export const PRINT_METHODS = {
  ble: 'Bluetooth direct (BLE printer)',
  rawbt: 'RawBT app (classic Bluetooth)',
  html: 'Browser print (PDF / other)',
};

export function getConfig() {
  try {
    return { printMethod: 'ble', copies: 1, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { printMethod: 'ble', copies: 1 };
  }
}

export function saveConfig(cfg) {
  localStorage.setItem(KEY, JSON.stringify(cfg));
}

export const isConfigured = (c) => Boolean(c.url && c.key && c.agent);
