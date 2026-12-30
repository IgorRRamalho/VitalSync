"""Forward notifications from a paired device. Keep Bluetooth access on the host."""

import argparse
import asyncio
import os
from datetime import UTC, datetime

import httpx
from bleak import BleakClient, BleakScanner
from bleak.exc import BleakError

HEART = "00002a37-0000-1000-8000-00805f9b34fb"
BATTERY = "00002a19-0000-1000-8000-00805f9b34fb"
IDO_NOTIFY = "00000af7-0000-1000-8000-00805f9b34fb"
IDO_WRITE = "00000af6-0000-1000-8000-00805f9b34fb"
MI = ["0000000" + n + "-0000-3512-2118-0009af100700" for n in "67"]


async def stream(args, queue):
    device = await BleakScanner.find_device_by_address(args.address, timeout=12)
    if not device:
        raise BleakError("Device not found")
    async with BleakClient(device) as client:
        chars = {char.uuid: char for service in client.services for char in service.characteristics}
        if args.inspect:
            for char in chars.values():
                print(char.uuid, ", ".join(char.properties))
            return

        def receive(char, data):
            name = char.uuid
            if args.hplus_notify and name == args.hplus_notify.lower():
                if data[:1] != b"\x33":
                    return
                name = "current_stats"
            if name == IDO_NOTIFY and data[:2] not in (b"\x02\xa0", b"\x02\x05"):
                return
            if queue.full():
                queue.get_nowait()
                print("Buffer full, oldest unsent reading discarded")
            queue.put_nowait(
                {
                    "device_id": args.device,
                    "protocol": args.protocol,
                    "characteristic": name,
                    "hex": data.hex(),
                    "timestamp": datetime.now(UTC).isoformat(),
                }
            )

        targets = [HEART, BATTERY]
        if args.protocol == "hplus" and args.hplus_notify:
            targets.append(args.hplus_notify.lower())
        elif args.protocol == "mi-band":
            targets.extend(MI)
        elif args.protocol == "id115":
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
            if "read" in char.properties and uuid in [BATTERY, *MI]:
                reads.append(char)
        if not subscribed and not reads:
            raise SystemExit("No compatible characteristics. Run with --inspect.")
        print("Connected. Forwarding readings.")
        counter = 0
        while client.is_connected:
            if counter % 60 == 0:
                for char in reads:
                    receive(char, await client.read_gatt_char(char))
            if args.ido_poll and counter % 10 == 0:
                for key in (0xA0, 0x05):
                    await client.write_gatt_char(IDO_WRITE, bytes([2, key]))
                    await asyncio.sleep(0.3)
            counter += 1
            await asyncio.sleep(1)


async def forward(args, queue):
    async with httpx.AsyncClient(
        headers={"Authorization": "Bearer " + os.environ["INGEST_KEY"]}
    ) as http:
        while True:
            item = await queue.get()
            while True:
                try:
                    r = await http.post(args.url.rstrip("/") + "/api/v1/telemetry/ble", json=item)
                    if r.status_code in (401, 403, 404):
                        raise SystemExit("Check INGEST_KEY and --url")
                    if r.status_code == 422:
                        print("Frame rejected:", r.json().get("detail"))
                        break
                    r.raise_for_status()
                    break
                except httpx.HTTPError as exc:
                    print(type(exc).__name__, "retrying in 3s")
                    await asyncio.sleep(3)


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scan", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--address", help="Bluetooth address or macOS peripheral UUID")
    parser.add_argument("--device", help="Stable pseudonymous identifier")
    parser.add_argument("--protocol", choices=["gatt", "mi-band", "id115", "hplus"], default="gatt")
    parser.add_argument("--hplus-notify", help="Full Current Stats characteristic UUID")
    parser.add_argument(
        "--ido-poll",
        action="store_true",
        help="Request live data and battery every 10s on compatible IDO firmware",
    )
    parser.add_argument("--url", default="http://127.0.0.1:3082")
    args = parser.parse_args()
    if args.scan:
        for d in await BleakScanner.discover():
            print(d.address, d.name or "?")
        return
    if not args.address:
        parser.error("--address required")
    if args.inspect:
        await stream(args, None)
        return
    if args.ido_poll and args.protocol != "id115":
        parser.error("--ido-poll requires --protocol id115")
    if not os.getenv("INGEST_KEY") or not args.device:
        parser.error("Set INGEST_KEY and --device")
    queue = asyncio.Queue(maxsize=300)
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(forward(args, queue))
        while True:
            try:
                await stream(args, queue)
            except (BleakError, OSError) as exc:
                print(exc)
            print("Reconnecting in 5s")
            await asyncio.sleep(5)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
