// Direct printing to a BLE thermal printer with Web Bluetooth (Chrome on Android).
// The printer is chosen once per app session; Chrome requires a tap to open its
// chooser, so connect() must be called straight from a button press.
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // most 58 mm printers (Xprinter, Goojprt, MPT-II…)
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC / Microchip modules
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];
const CHUNK = 180;  // bytes per write
const PAUSE = 25;   // ms between writes, so cheap printers don't overflow their buffer

let device = null;
let characteristic = null;

export const bleSupported = () => Boolean(navigator.bluetooth);
export const bleConnected = () => Boolean(device?.gatt?.connected && characteristic);
export const bleName = () => device?.name || '';

/** Opens Chrome's printer chooser (needs a tap) if no printer is chosen yet, then connects. */
export async function connect() {
  if (!bleSupported()) throw new Error('This browser has no Bluetooth. Use Chrome on Android.');
  if (bleConnected()) return;
  if (!device) {
    device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
    device.addEventListener('gattserverdisconnected', () => { characteristic = null; });
  }
  await reconnect();
}

/** Reconnects to the printer chosen earlier (no tap needed). */
async function reconnect() {
  const server = await device.gatt.connect();
  for (const uuid of SERVICES) {
    let service;
    try { service = await server.getPrimaryService(uuid); } catch { continue; }
    for (const c of await service.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) { characteristic = c; return; }
    }
  }
  throw new Error('This printer does not support BLE printing. Use RawBT.');
}

export async function printBytes(bytes) {
  if (!bleConnected()) {
    if (device) await reconnect();
    else throw new Error('Press "Connect printer" first.');
  }
  const noResp = characteristic.properties.writeWithoutResponse;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const part = bytes.slice(i, i + CHUNK);
    if (noResp) await characteristic.writeValueWithoutResponse(part);
    else await characteristic.writeValueWithResponse(part);
    await new Promise((r) => setTimeout(r, PAUSE));
  }
}
