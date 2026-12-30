import asyncio
import hmac
import time
from datetime import UTC, datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from api.main import create_app
from api.models import MobileReading, Packet, Rules
from api.store import Store
from api.webhook import deliver

KEY = "x" * 32
EDGE = "y" * 32
ROOT = "/api/v1"
MOBILE = ROOT + "/telemetry/health-connect"
BLE = ROOT + "/telemetry/ble"
DATA = {"device_id": "band:1", "hr_bpm": 178}
FRAME = {"device_id": "band:1", "protocol": "gatt", "characteristic": "2a37", "hex": "00b2"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("API_KEY", KEY)
    monkeypatch.setenv("INGEST_KEY", EDGE)
    monkeypatch.setenv("DATABASE", str(tmp_path / "db"))
    monkeypatch.delenv("WEBHOOK_URL", raising=False)
    with TestClient(create_app(), headers={"Authorization": f"Bearer {KEY}"}) as c:
        yield c


@pytest.mark.parametrize(
    "protocol,char,value,expected",
    [
        ("gatt", "2A37", "00 56", {"hr_bpm": 86}),
        ("gatt", "0x2a37", "19 04 01 10 00 00 04", {"hr_bpm": 260}),
        ("gatt", "00002a19-0000-1000-8000-00805f9b34fb", "00", {"battery": 0}),
        ("mi-band", "00000007-0000-3512-2118-0009af100700", "00 34 12", {"steps": 4660}),
        ("mi-band", "00000006-0000-3512-2118-0009af100700", "00 45 00", {"battery": 69}),
        (
            "hplus",
            "current_stats",
            "33 34 12 00 00 00 00 00 00 64 00 48 00 00",
            {"hr_bpm": 72, "steps": 4660, "battery": 100},
        ),
        (
            "hplus",
            "current_stats",
            "33 34 12 00 00 00 00 00 00 64 00 ff 00 00",
            {"steps": 4660, "battery": 100},
        ),
        ("id115", "0af7", "02a034120100" + "00" * 12 + "56", {"hr_bpm": 86, "steps": 70196}),
        ("id115", "0af7", "02050000000028", {"battery": 40}),
    ],
)
def test_frames(protocol, char, value, expected):
    r = Packet(device_id="a", protocol=protocol, characteristic=char, hex=value).decode()
    assert (
        r.model_dump(exclude_none=True, exclude={"device_id", "protocol", "timestamp"}) == expected
    )


@pytest.mark.parametrize(
    "bad", ["0", "01ff", "08ff", "10ff", "0478", "00ff00", "00zz", "00 00", "ff"]
)
def test_bad_frame(client, bad):
    assert client.post(BLE, json={**FRAME, "hex": bad}).status_code == 422
    assert not client.get(ROOT + "/snapshot").json()["devices"]


def test_scopes_and_stream(client):
    auth = {"Authorization": f"Bearer {EDGE}"}
    assert client.get("/health").status_code == 200
    assert client.get(ROOT + "/snapshot", headers=auth).status_code == 401
    assert (
        client.post(BLE, headers={"Authorization": "Bearer wrong"}, json=FRAME).status_code == 401
    )
    with client.websocket_connect(ROOT + "/ws") as ws:
        ws.send_json({"token": EDGE})
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
    with (
        client.websocket_connect(ROOT + "/ws") as ws,
        client.websocket_connect(ROOT + "/ws/ble") as edge,
    ):
        ws.send_json({"token": KEY})
        assert ws.receive_json()["devices"] == []
        edge.send_json({"token": EDGE})
        assert edge.receive_json()["ready"]
        edge.send_json({})
        assert "error" in edge.receive_json()
        edge.send_json(FRAME)
        assert edge.receive_json()["inserted"] == 1
        assert ws.receive_json()["alerts"][0]["value"] == 178


def test_lifecycle_and_merge(client):
    def snapshot():
        return client.get(ROOT + "/snapshot").json()

    t = time.time()
    frame = {**FRAME, "timestamp": t}
    assert client.post(BLE, json=frame).json()["inserted"] == 1
    assert client.post(BLE, json=frame).json()["inserted"] == 0
    client.post(BLE, json={**FRAME, "characteristic": "2a19", "hex": "50"})
    client.post(MOBILE, json={**DATA, "timestamp": t - 10, "hr_bpm": 70})
    assert snapshot()["devices"][0]["hr_bpm"] == 178
    assert snapshot()["devices"][0]["battery"] == 80
    alert = snapshot()["alerts"][0]["id"]
    assert client.post(f"{ROOT}/alerts/{alert}/ack").status_code == 200
    client.post(MOBILE, json=DATA)
    assert snapshot()["alerts"][0]["acknowledged_at"]
    client.post(MOBILE, json={**DATA, "hr_bpm": 165})
    assert snapshot()["alerts"] == []
    client.post(MOBILE, json=DATA)
    assert snapshot()["alerts"][0]["id"] != alert
    assert client.get(ROOT + "/history?limit=2").json()["more"]
    client.put(ROOT + "/devices/band:1", json={"name": "Pulseira 1"})
    assert snapshot()["devices"][0]["name"] == "Pulseira 1"
    client.delete(ROOT + "/devices/band:1")
    assert not snapshot()["devices"]
    assert not client.get(ROOT + "/alerts").json()["items"]


def test_mobile(client):
    now = datetime.now(UTC).isoformat()
    batch = {"device_id": "a", "samples": [{"time": now, "beatsPerMinute": 75}]}
    assert client.post(MOBILE, json=batch).json()["latest"]["hr_bpm"] == 75
    for invalid in [
        {"timestamp": "2022-01-01"},
        {"spo2": 101},
        {"steps": -1},
        {"battery": True},
        {"timestamp": time.time() + 120},
    ]:
        assert client.post(MOBILE, json={**DATA, **invalid}).status_code == 422
    assert client.put(ROOT + "/rules", json={"hr_limit": 70}).status_code == 200
    assert client.get(ROOT + "/snapshot").json()["alerts"][0]["threshold"] == 70


def test_rules_and_restart(tmp_path):
    path = str(tmp_path / "db")
    s = Store(path)
    t = time.time()
    s.ingest([MobileReading(device_id="old", timestamp=t - 1000, hr_bpm=175)], t)
    s.review(t, Rules(stationary_minutes=1))
    assert not s.snapshot()["alerts"]
    s.ingest([MobileReading(device_id="a", steps=0, battery=15)], t)
    s.review(t + 62)
    assert {a["kind"] for a in s.snapshot()["alerts"]} == {"stationary", "battery"}
    s.db.close()
    s = Store(path)
    assert s.rules.stationary_minutes == 1
    s.review(t + 302)
    assert [a["kind"] for a in s.snapshot()["alerts"]] == ["silence"]
    s.prune(t + 32 * 86400)
    assert not s.snapshot()["devices"]
    s.db.close()


def test_webhook():
    s = Store(":memory:", webhook=True)
    s.ingest([MobileReading(**DATA), MobileReading(device_id="band:1", hr_bpm=99)], time.time())
    events = []

    def receiver(request):
        assert (
            request.headers["X-VitalSync-Signature"]
            == "sha256=" + hmac.digest(b"secret", request.content, "sha256").hex()
        )
        import json

        events.append(json.loads(request.content)["event"])
        return httpx.Response(503 if len(events) == 1 else 204)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(receiver)) as client:

            async def send():
                return await deliver(s.db, client, "http://receiver", "secret")

            assert await send()
            assert not await send()
            s.db.execute("UPDATE outbox SET due=0")
            assert await send()
            assert await send()

    asyncio.run(run())
    assert events == ["alert.opened", "alert.opened", "alert.resolved"]
    assert s.snapshot()["deliveries"] == {"sent": 2}


def test_paging_with_live_ingest(client):
    for bpm in (65, 66, 67):
        client.post(MOBILE, json={**DATA, "hr_bpm": bpm})
    first = client.get(ROOT + "/history?limit=2").json()
    client.post(MOBILE, json=DATA)
    second = client.get(ROOT + f"/history?offset=2&through={first['through']}").json()
    assert [row["hr_bpm"] for row in first["items"] + second["items"]] == [67, 66, 65]


def test_denied_read_with_ingest_key(client):
    auth = {"Authorization": f"Bearer {EDGE}"}
    assert client.post(BLE, headers=auth, json=FRAME).status_code == 200
    assert client.get(ROOT + "/history", headers=auth).status_code == 401
    assert client.delete(ROOT + "/devices/band:1", headers=auth).status_code == 401
    assert client.get(ROOT + "/history").headers["cache-control"] == "no-store"
