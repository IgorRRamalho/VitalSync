import type { Driver } from "./data";
export const catalog: Record<string, Driver> = {
  gatt: {
    model: "BLE GATT",
    firmware: "Heart Rate / Battery",
    metrics: ["hr_bpm", "battery"],
    characteristic: "2a37",
    hex: "00 B2",
  },
  hplus: {
    model: "HPlus",
    firmware: "Current Stats 33",
    metrics: ["hr_bpm", "steps", "battery"],
    characteristic: "current_stats",
    hex: "33 34 12 00 00 00 00 00 00 64 00 48 00 00",
  },
  id115: {
    model: "ID115",
    firmware: "IDO / VeryFit 02 A0",
    metrics: ["hr_bpm", "steps", "battery"],
    characteristic: "0af7",
    hex: "02 A0 34 12 01 00 " + "00 ".repeat(12) + "56",
  },
  "mi-band": {
    model: "Mi Band 4",
    firmware: "UUID 06 / 07 + GATT",
    metrics: ["steps", "battery", "hr_bpm"],
    characteristic: "00000007-0000-3512-2118-0009af100700",
    hex: "00 34 12",
  },
};
export function decode({
  characteristic,
  hex,
  protocol,
}: {
  characteristic: string;
  hex: string;
  protocol: string;
}) {
  const bad = () => {
    throw Error(
      "Quadro inválido. Confira o protocolo, a característica e os bytes.",
    );
  };
  if (!/^(?: *[\da-f]{2} *)+$/i.test(hex)) return bad();
  const bytes = Uint8Array.from(hex.match(/[\da-f]{2}/gi)!, (x) =>
    parseInt(x, 16),
  );
  const u = characteristic
    .toLowerCase()
    .replace(/^0x/, "")
    .replace(/^0000([\da-f]{4})-0000-1000-8000-00805f9b34fb$/, "$1");
  const n = bytes.length,
    v = new DataView(bytes.buffer),
    f = bytes[0];
  const hr = (b: number) => (b === 255 || !b ? {} : { hr_bpm: b });
  const battery = (b: number) => (b <= 100 ? { battery: b } : bad());
  if (u === "2a19" && n === 1) return battery(f);
  if (u === "2a37" && n >= 2) {
    const extra = n - 2 - (f & 1) - (f & 8 ? 2 : 0);
    if (
      f & 224 ||
      (f & 6) === 4 ||
      (f & 16 ? extra < 2 || extra % 2 : extra !== 0)
    )
      return bad();
    const bpm = f & 1 ? v.getUint16(1, true) : bytes[1];
    return bpm >= 1 && bpm <= 300 ? { hr_bpm: bpm } : bad();
  }
  if (protocol === "hplus" && u === "current_stats" && n >= 14 && f === 51)
    return {
      steps: v.getUint16(1, true),
      ...battery(bytes[9]),
      ...hr(bytes[11]),
    };
  if (protocol === "id115" && u === "0af7" && f === 2) {
    if (bytes[1] === 160 && n >= 19)
      return { steps: v.getUint32(2, true), ...hr(bytes[18]) };
    if (bytes[1] === 5 && n >= 7) return battery(bytes[6]);
  }
  if (protocol === "mi-band" && n >= 3) {
    if (u === catalog["mi-band"].characteristic)
      return { steps: v.getUint16(1, true) };
    if (u === "00000006-0000-3512-2118-0009af100700") return battery(bytes[1]);
  }
  return bad();
}
