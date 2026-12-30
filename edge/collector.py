"""Run one BLE connection per configured peripheral and a durable HTTP queue."""

import argparse
import asyncio
import json
import logging
import os
import re
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from bleak import BleakClient, BleakScanner
from bleak.exc import BleakError

LOG = logging.getLogger("vitalsync.edge")
HEART = "00002a37-0000-1000-8000-00805f9b34fb"
BATTERY = "00002a19-0000-1000-8000-00805f9b34fb"
IDO_NOTIFY = "00000af7-0000-1000-8000-00805f9b34fb"
IDO_WRITE = "00000af6-0000-1000-8000-00805f9b34fb"
MI = ["0000000" + n + "-0000-3512-2118-0009af100700" for n in "67"]


class Spool:
    """Delete only after ACK. Preserve rejected packets for inspection."""

    def __init__(self, path, server):
        path = Path(path).expanduser()
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        path.touch(mode=0o600, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY,server TEXT,body TEXT,rejected INTEGER DEFAULT 0)"
        )
        self.db.execute("CREATE INDEX IF NOT EXISTS pending ON queue(server,rejected,id)")
        self.server = server
        self.ready = asyncio.Event()

    def push(self, frame):
        with self.db:
            self.db.execute(
                "INSERT INTO queue(server,body) VALUES(?,?)", (self.server, json.dumps(frame))
            )
        self.ready.set()

    async def send_next(self, http):
        row = self.db.execute(
            "SELECT id,body FROM queue WHERE server=? AND rejected=0 ORDER BY id LIMIT 1",
            (self.server,),
        ).fetchone()
        if row is None:
            self.ready.clear()
            await self.ready.wait()
            return
        response = await http.post(self.server + "/api/v1/telemetry/ble", json=json.loads(row[1]))
        with self.db:
            if response.status_code == 422:
                self.db.execute("UPDATE queue SET rejected=1 WHERE id=?", (row[0],))
                LOG.warning("Rejected frame %s retained in spool", row[0])
                return
            response.raise_for_status()
            if "inserted" not in response.json():
                raise ValueError("Unexpected hub response")
            self.db.execute("DELETE FROM queue WHERE id=?", (row[0],))


def detect(chars, hplus=None):
    if hplus and hplus.lower() in chars:
        return "hplus"
    if IDO_NOTIFY in chars:
        return "id115"
    if any(c in chars for c in MI):
        return "mi-band"
    if HEART in chars or BATTERY in chars:
        return "gatt"
    return "unknown"


def capabilities(chars, hplus=None):
    keys = {
        HEART: "hr_bpm",
        BATTERY: "battery",
        MI[0]: "battery",
        MI[1]: "steps",
        IDO_NOTIFY: "steps, last_hr, battery",
    }
    if hplus:
        keys[hplus.lower()] = "steps, hr_bpm, battery"
    return {k: keys[k] for k in chars if k in keys}


async def stream(args, queue, scan_lock):
    # Some Bluetooth adapters allow only one discovery at a time.
    async with scan_lock:
        device = await BleakScanner.find_device_by_address(args.address, timeout=12)
        if not device:
            raise BleakError("Device not found")
    async with BleakClient(device) as client:
        chars = {char.uuid: char for service in client.services for char in service.characteristics}
        found = detect(chars, args.hplus_notify)
        if args.inspect:
            print("Detected:", found, capabilities(chars, args.hplus_notify))
            for char in chars.values():
                print(char.uuid, ", ".join(char.properties))
            return
        protocol = found if args.protocol == "auto" else args.protocol

        def receive(char, data):
            name = char.uuid
            if protocol == "hplus" and args.hplus_notify and name == args.hplus_notify.lower():
                if data[:1] != b"\x33":
                    return
                name = "current_stats"
            if (
                protocol == "id115"
                and name == IDO_NOTIFY
                and data[:2] not in (b"\x02\xa0", b"\x02\x05")
            ):
                return
            queue.push(
                {
                    "device_id": args.device,
                    "protocol": protocol,
                    "characteristic": name,
                    "hex": data.hex(),
                    "timestamp": datetime.now(UTC).isoformat(),
                }
            )

        targets = [HEART, BATTERY]
        if args.characteristic:
            targets = [args.characteristic.lower()]
        elif protocol == "hplus" and args.hplus_notify:
            targets.append(args.hplus_notify.lower())
        elif protocol == "mi-band":
            targets.extend(MI)
        elif protocol == "id115":
            targets.append(IDO_NOTIFY)
        reads = []
        subscribed = False
        for uuid in targets:
            char = chars.get(uuid)
            if not char:
                continue
            if {"notify", "indicate"}.intersection(char.properties):
                await client.start_notify(char, receive)
                subscribed = True
            if "read" in char.properties and (uuid in [BATTERY, *MI] or args.characteristic):
                reads.append(char)
        poll = args.ido_poll and protocol == "id115" and IDO_WRITE in chars
        if not subscribed and not reads:
            raise BleakError("No compatible characteristics. Run with --inspect.")
        LOG.info("%s connected (%s)", args.device, protocol)
        counter = 0
        while client.is_connected:
            if counter % 60 == 0:
                for char in reads:
                    receive(char, await client.read_gatt_char(char))
            if poll and counter % 10 == 0:
                for key in (0xA0, 0x05):
                    await client.write_gatt_char(IDO_WRITE, bytes([2, key]))
                    await asyncio.sleep(0.3)
            counter += 1
            await asyncio.sleep(1)


async def maintain(args, queue, scan_lock):
    while True:
        try:
            await stream(args, queue, scan_lock)
        except (BleakError, OSError, ValueError, RuntimeError) as exc:
            LOG.warning("%s: %s", args.device, exc)
        await asyncio.sleep(5)


async def forward(queue):
    async with httpx.AsyncClient(
        headers={"Authorization": "Bearer " + os.environ["INGEST_KEY"]}
    ) as http:
        while True:
            try:
                await queue.send_next(http)
            except (httpx.HTTPError, ValueError) as exc:
                LOG.warning("Hub unavailable (%s). Keeping data, retrying in 3s.", exc)
                await asyncio.sleep(3)


def sensors(args):
    items = json.loads(Path(args.config).read_text()) if args.config else [{}]
    if not isinstance(items, list) or not items:
        raise ValueError("Expected a non-empty JSON array")
    devices = []
    for obj in items:
        if not isinstance(obj, dict) or not set(obj) <= {
            "device",
            "protocol",
            "address",
            "characteristic",
            "hplus_notify",
            "ido_poll",
        }:
            raise ValueError("Invalid sensor fields")
        sensor = argparse.Namespace(**(vars(args) | obj))
        if not isinstance(sensor.device, str) or not re.fullmatch(
            r"[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}", sensor.device
        ):
            raise ValueError("Missing or invalid device ID")
        if not isinstance(sensor.address, str) or not sensor.address.strip():
            raise ValueError("Missing address")
        if not isinstance(sensor.protocol, str) or not re.fullmatch(
            "[a-z][a-z0-9-]{1,39}", sensor.protocol
        ):
            raise ValueError("Invalid protocol")
        if any(
            x.device == sensor.device or x.address.lower() == sensor.address.lower()
            for x in devices
        ):
            raise ValueError("Duplicate device or address")
        if not isinstance(sensor.ido_poll, bool) or (
            sensor.ido_poll and sensor.protocol != "id115"
        ):
            raise ValueError("ido_poll requires id115")
        for field in (sensor.hplus_notify, sensor.characteristic):
            if field is not None and (
                not isinstance(field, str) or not re.fullmatch("[a-fA-F0-9-]{36}", field)
            ):
                raise ValueError("Use full characteristic UUIDs")
        if sensor.characteristic and sensor.protocol == "auto":
            raise ValueError("Set an explicit driver with characteristic")
        devices.append(sensor)
    return devices


async def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scan", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--config", help="JSON array of authorized sensors")
    parser.add_argument("--address", help="Bluetooth address or macOS peripheral UUID")
    parser.add_argument("--device", help="Stable pseudonymous identifier")
    parser.add_argument(
        "--protocol", default="auto", help="auto, gatt, hplus, id115, mi-band or plugin"
    )
    parser.add_argument("--characteristic", help="Full custom plugin characteristic UUID")
    parser.add_argument("--hplus-notify", help="Full Current Stats characteristic UUID")
    parser.add_argument("--ido-poll", action="store_true")
    parser.add_argument("--url", default="http://127.0.0.1:3082")
    parser.add_argument("--spool", default="~/.vitalsync/gateway.sqlite")
    args = parser.parse_args()
    if args.scan:
        for d, adv in (await BleakScanner.discover(return_adv=True)).values():
            print(d.address, d.name or "?", adv.rssi, "dBm", ", ".join(adv.service_uuids))
        return
    lock = asyncio.Lock()
    if args.inspect:
        if not args.address:
            parser.error("--address required for --inspect")
        return await stream(args, None, lock)
    if not os.getenv("INGEST_KEY"):
        parser.error("Set INGEST_KEY")
    url = urlsplit(args.url)
    if (
        url.scheme not in ("http", "https")
        or not url.hostname
        or url.username
        or url.query
        or url.fragment
    ):
        parser.error("Use an HTTP(S) base URL")
    try:
        devices = sensors(args)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    spool = Spool(args.spool, args.url.rstrip("/"))
    try:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(forward(spool))
            for device in devices:
                tasks.create_task(maintain(device, spool, lock))
    finally:
        spool.db.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
