"""Decode characteristic *values*, without BLE transport headers or pairing keys."""

from typing import Protocol


class Adapter(Protocol):
    def parse(self, characteristic: str, data: bytes) -> dict[str, int]: ...


def short_uuid(value: str) -> str:
    value = value.lower().removeprefix("0x")
    if value.startswith("0000") and value.endswith("-0000-1000-8000-00805f9b34fb"):
        return value[4:8]
    return value


class GattAdapter:
    def parse(self, characteristic: str, data: bytes) -> dict[str, int]:
        match short_uuid(characteristic):
            case "2a19" if len(data) == 1:
                return {"battery": data[0]}
            case "2a37" if len(data) >= 2:
                flags = data[0]
                end = 3 if flags & 1 else 2
                # Energy Expended follows HR. RR intervals occupy the rest.
                fixed = end + (2 if flags & 8 else 0)
                extra = len(data) - fixed
                if flags & 0xE0 or (extra < 2 or extra % 2 if flags & 16 else extra != 0):
                    raise ValueError("Invalid Heart Rate Measurement length or flags")
                if flags & 6 == 4:
                    raise ValueError("Sensor reports no skin contact")
                return {"hr_bpm": int.from_bytes(data[1:end], "little")}
        raise ValueError("Expected 2A37 (Heart Rate) or 2A19 (Battery Level)")


def optional_hr(value: int) -> dict[str, int]:
    return {} if value in (0, 255) else {"hr_bpm": value}


class HPlusAdapter(GattAdapter):
    def parse(self, characteristic: str, data: bytes) -> dict[str, int]:
        if characteristic != "current_stats":
            return super().parse(characteristic, data)
        if len(data) < 14 or data[0] != 0x33:
            raise ValueError("Expected HPlus Current Stats (33, at least 14 bytes)")
        return dict(
            steps=int.from_bytes(data[1:3], "little"),
            battery=data[9],
            **optional_hr(data[11]),
        )


class ID115Adapter(GattAdapter):
    """IDO/VeryFit GET replies only. Live Data contains the last known HR."""

    def parse(self, characteristic: str, data: bytes) -> dict[str, int]:
        if short_uuid(characteristic) != "0af7":
            return super().parse(characteristic, data)
        if data[:2] == bytes.fromhex("02 a0") and len(data) >= 19:
            return dict(steps=int.from_bytes(data[2:6], "little"), **optional_hr(data[18]))
        if data[:2] == bytes.fromhex("02 05") and len(data) >= 7:
            return {"battery": data[6]}
        raise ValueError("Expected IDO 02 A0 live data or 02 05 battery response")


class MiBandAdapter(GattAdapter):
    def parse(self, characteristic: str, data: bytes) -> dict[str, int]:
        match characteristic.lower():
            case "00000006-0000-3512-2118-0009af100700" if len(data) >= 3:
                return {"battery": data[1]}
            case "00000007-0000-3512-2118-0009af100700" if len(data) >= 3:
                return {"steps": int.from_bytes(data[1:3], "little")}
        return super().parse(characteristic, data)


ADAPTERS: dict[str, Adapter] = {
    "gatt": GattAdapter(),
    "hplus": HPlusAdapter(),
    "id115": ID115Adapter(),
    "mi-band": MiBandAdapter(),
}

# Examples are synthetic characteristic values, safe to preview in the packet lab.
CATALOG = {
    "gatt": {
        "model": "BLE GATT",
        "firmware": "Heart Rate / Battery",
        "metrics": ["hr_bpm", "battery"],
        "characteristic": "2a37",
        "hex": "00 B2",
    },
    "hplus": {
        "model": "HPlus",
        "firmware": "Current Stats 33",
        "metrics": ["hr_bpm", "steps", "battery"],
        "characteristic": "current_stats",
        "hex": "33 34 12 00 00 00 00 00 00 64 00 48 00 00",
    },
    "id115": {
        "model": "ID115",
        "firmware": "IDO / VeryFit 02 A0",
        "metrics": ["hr_bpm", "steps", "battery"],
        "characteristic": "0af7",
        "hex": "02 A0 34 12 01 00 " + "00 " * 12 + "56",
    },
    "mi-band": {
        "model": "Mi Band 4",
        "firmware": "UUID 06 / 07 + GATT",
        "metrics": ["steps", "battery", "hr_bpm"],
        "characteristic": "00000007-0000-3512-2118-0009af100700",
        "hex": "00 34 12",
    },
}


def load_plugins(directory):
    """Load locally installed, trusted parsers only. Never import from HTTP input."""
    import importlib.util
    import re
    from pathlib import Path

    if not directory:
        return
    for path in sorted(Path(directory).glob("*.py")):
        if path.name.startswith("_"):
            continue
        spec = importlib.util.spec_from_file_location(f"vitalsync_driver_{path.stem}", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        name = module.PROTOCOL
        if (
            not re.fullmatch(r"[a-z][a-z0-9-]{1,39}", name)
            or name in ADAPTERS
            or name in ("apple-health", "rest", "open-wearables", "health-connect")
        ):
            raise ValueError(f"Invalid or duplicate driver {name}")
        info = module.INFO
        if not set(CATALOG["gatt"]).issubset(info):
            raise ValueError(f"Missing metadata in {path.name}")
        driver = module.Adapter()
        result = driver.parse(info["characteristic"], bytes.fromhex(info["hex"]))
        if not result or not set(result) <= set(info["metrics"]) <= {
            "hr_bpm",
            "battery",
            "steps",
            "spo2",
        }:
            raise ValueError(f"Invalid sample for {name}")
        ADAPTERS[name] = driver
        CATALOG[name] = info
