"""Fictional driver: copy to plugins/ and restart to try the packet lab."""

PROTOCOL = "demo-band"
INFO = {
    "model": "Demo Band",
    "firmware": "Example v1",
    "metrics": ["hr_bpm", "battery"],
    "characteristic": "ff01",
    "hex": "A1 4E 50",
}


class Adapter:
    def parse(self, characteristic: str, data: bytes):
        if characteristic.lower() != "ff01" or len(data) != 3 or data[0] != 0xA1:
            raise ValueError("Expected ff01: A1 <bpm> <battery>")
        return {"hr_bpm": data[1], "battery": data[2]}
