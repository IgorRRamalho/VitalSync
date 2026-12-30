import asyncio
import json
from argparse import Namespace

import httpx
import pytest

from api.adapters import ADAPTERS, CATALOG, load_plugins
from api.models import Packet
from edge.collector import HEART, IDO_NOTIFY, MI, Spool, detect, sensors


def test_gateway_config():
    args = Namespace(
        config="examples/gateway.json", ido_poll=False, characteristic=None, hplus_notify=None
    )
    assert len(sensors(args)) == 2
    assert detect({MI[0], HEART}) == "mi-band"
    assert detect({IDO_NOTIFY, HEART}) == "id115"
    assert detect({HEART}) == "gatt"
    assert detect({"other"}) == "unknown"


def test_spool_survives_reboot_and_rejection(tmp_path):
    path = tmp_path / "edge.sqlite"
    server = "https://example.org"
    s = Spool(path, server)
    for n in range(302):
        s.push({"id": n})
    s.db.close()
    s = Spool(path, server)
    seen = []

    def hub(req):
        seen.append(json.loads(req.content)["id"])
        if len(seen) == 1:
            return httpx.Response(503)
        if len(seen) == 3:
            return httpx.Response(422)
        return httpx.Response(200, json={"inserted": 0})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(hub)) as c:
            with pytest.raises(httpx.HTTPError):
                await s.send_next(c)
            for _ in range(3):
                await s.send_next(c)

    asyncio.run(run())
    assert seen == [0, 0, 1, 2]
    assert s.db.execute("select count(*) from queue where rejected=1").fetchone()[0] == 1
    s.db.close()


def test_plugin():
    try:
        load_plugins("examples")
        r = Packet(
            device_id="demo", protocol="demo-band", characteristic="ff01", hex="A14E50"
        ).decode()
        assert (r.hr_bpm, r.battery) == (78, 80)
        with pytest.raises(ValueError):
            Packet(device_id="demo", protocol="demo-band", characteristic="ff01", hex="01").decode()
    finally:
        del ADAPTERS["demo-band"], CATALOG["demo-band"]


def test_two_peripherals_share_radio_and_keep_distinct_ids(tmp_path, monkeypatch):
    from edge import collector

    connected = set()

    async def scan(address, timeout):
        return address

    class Peripheral:
        def __init__(self, address):
            self.address = address
            self.is_connected = False
            self.characteristic = Namespace(uuid=HEART, properties=["notify"])
            self.services = [Namespace(characteristics=[self.characteristic])]

        async def __aenter__(self):
            connected.add(self.address)
            await asyncio.sleep(0)
            return self

        async def __aexit__(self, *args):
            connected.remove(self.address)

        async def start_notify(self, char, receive):
            if self.address.endswith("01"):
                assert len(connected) == 2
            receive(char, bytes([0, 70 + int(self.address[-1])]))

    monkeypatch.setattr(collector.BleakScanner, "find_device_by_address", scan)
    monkeypatch.setattr(collector, "BleakClient", Peripheral)
    args = Namespace(
        config="examples/gateway.json",
        ido_poll=False,
        characteristic=None,
        hplus_notify=None,
        inspect=False,
    )
    spool = Spool(tmp_path / "sim.sqlite", "https://example.org")

    async def run():
        lock = asyncio.Lock()
        await asyncio.gather(*(collector.stream(sensor, spool, lock) for sensor in sensors(args)))

    asyncio.run(run())
    rows = [json.loads(body) for (body,) in spool.db.execute("SELECT body FROM queue ORDER BY id")]
    assert [(r["device_id"], r["protocol"], r["hex"]) for r in rows] == [
        ("band-01", "gatt", "0047"),
        ("band-02", "id115", "0048"),
    ]
    spool.db.close()
