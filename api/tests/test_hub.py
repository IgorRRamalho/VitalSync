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
    assert {a["kind"]: a["status"] for a in s.snapshot()["alerts"]} == {
        "silence": "active",
        "battery": "offline",
        "stationary": "offline",
    }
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


def test_expired_metric_is_not_recovery():
    store = Store(":memory:", webhook=True)
    t = int(time.time()) - 1000

    def read(at, **values):
        store.ingest([MobileReading(device_id="band", timestamp=t + at, **values)], t + at)

    read(0, hr_bpm=178)
    first = store.snapshot()["alerts"][0]["id"]
    read(290, battery=80)
    store.review(t + 301)
    store.review(t + 310)
    assert [(a["id"], a["status"]) for a in store.snapshot()["alerts"]] == [(first, "stale")]
    assert [r[0] for r in store.db.execute("select event from outbox order by id")] == [
        "alert.opened",
        "alert.stale",
    ]
    store.review(t + 600)
    assert {a["kind"]: a["status"] for a in store.snapshot()["alerts"]} == {
        "high_hr": "offline",
        "silence": "active",
    }
    read(605, hr_bpm=180)
    assert store.snapshot()["alerts"][0]["id"] == first
    assert store.snapshot()["alerts"][0]["status"] == "active"
    read(610, hr_bpm=100)
    assert store.snapshot()["alerts"] == []
    assert (
        store.db.execute("select status from alerts where id=?", (first,)).fetchone()[0]
        == "resolved"
    )


def test_group_viewer_revoked_while_connected(client):
    for device in ("a", "b"):
        client.post(MOBILE, json={**DATA, "device_id": device})
    assert client.put(ROOT + "/devices/a/profile", json={"group": "A", "person": "P1"}).is_success
    token = client.post(ROOT + "/viewers", json={"name": "Supervisor", "group": "A"}).json()[
        "token"
    ]
    auth = {"Authorization": "Bearer " + token}
    snap = client.get(ROOT + "/snapshot", headers=auth).json()
    assert [d["person"] for d in snap["devices"]] == ["P1"]
    assert [a["device_id"] for a in snap["alerts"]] == ["a"]
    assert client.get(ROOT + "/history", headers=auth).status_code == 401
    assert client.post(BLE, json=FRAME, headers=auth).status_code == 401
    with client.websocket_connect(ROOT + "/ws") as ws:
        ws.send_json({"token": token})
        assert len(ws.receive_json()["devices"]) == 1
        assert client.delete(ROOT + "/viewers/1").is_success
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
    assert client.get(ROOT + "/snapshot", headers=auth).status_code == 401


def test_lab_preview_session_and_automation(client):
    drivers = client.get(ROOT + "/drivers").json()
    for protocol, info in drivers.items():
        assert client.post(
            ROOT + "/decode",
            json={
                **FRAME,
                "protocol": protocol,
                "hex": info["hex"],
                "characteristic": info["characteristic"],
            },
        ).is_success
    assert client.get(ROOT + "/snapshot").json()["devices"] == []
    assert client.post(ROOT + "/decode", json={**FRAME, "hex": "001212"}).status_code == 422
    rule = {
        "name": "Sprint",
        "device_id": "a",
        "conditions": [{"metric": "hr_bpm", "operator": "gt", "value": 100}],
    }
    assert client.post(ROOT + "/automations", json=rule).is_success
    t = int(time.time())
    packet = {
        "records": [
            {"device_id": "a", "protocol": "apple-health", "hr_bpm": 150, "timestamp": t},
            {"device_id": "b", "hr_bpm": 140, "timestamp": t},
        ]
    }
    assert client.post(ROOT + "/telemetry/batch", json=packet).json()["inserted"] == 2
    assert client.post(ROOT + "/telemetry/batch", json=packet).json()["inserted"] == 0
    snap = client.get(ROOT + "/snapshot").json()
    session = client.get(ROOT + f"/session?start={t - 1}&end={t + 2}&device_id=a").json()
    assert len(session["readings"]) == 1
    assert (
        session["alerts"] == snap["alerts"] and session["alerts"][0]["policy"]["name"] == "Sprint"
    )
    assert client.get(ROOT + "/session?start=0&end=100000").status_code == 422
    assert client.delete(ROOT + "/automations/1").is_success
    assert client.get(ROOT + "/alerts").json()["items"][0]["status"] == "cancelled"


def test_duration_group_and_persistence(tmp_path):
    from api.models import Automation, Profile

    t = int(time.time()) - 1200
    path = str(tmp_path / "store.db")
    s = Store(path, webhook=True)
    s.change_policy(
        t,
        Automation(
            name="rule",
            duration=20,
            group="A",
            webhook=False,
            conditions=[
                {"metric": "hr_bpm", "operator": "gt", "value": 115},
                {"metric": "battery", "operator": "lte", "value": 40},
            ],
        ),
    )

    def sample(at, hr_bpm):
        s.ingest(
            [MobileReading(device_id="a", timestamp=t + at, hr_bpm=hr_bpm, battery=30)], t + at
        )

    sample(0, 122)
    s.review(t + 21)
    assert not s.snapshot()["alerts"]
    s.set_profile("a", Profile(group="A"), t + 30)
    sample(44, 100)
    sample(50, 140)
    s.review(t + 65)
    assert not s.snapshot()["alerts"]
    s.db.close()
    s = Store(path, webhook=True)
    s.review(t + 71)
    assert [a["kind"] for a in s.snapshot()["alerts"]] == ["rule-1"]
    s.review(t + 400)
    s.ingest([MobileReading(device_id="a", timestamp=t + 401, hr_bpm=130)], t + 401)
    assert s.snapshot()["alerts"][0]["status"] == "stale"
    sample(410, 90)
    assert not s.snapshot()["alerts"]
    assert {a[0] for a in s.db.execute("SELECT DISTINCT alert_id FROM outbox")} == {2}
    s.db.close()


def test_mqtt_ack_and_retry():
    from api.mqtt import drain_one

    s = Store(":memory:", mqtt=True)
    s.ingest([MobileReading(**DATA)], time.time())
    sent = []

    class Broker:
        async def publish(self, topic, payload, qos, retain):
            assert qos == 1 and not retain
            sent.append(topic)
            if len(sent) == 1:
                raise OSError

    async def loop():
        with pytest.raises(OSError):
            await drain_one(s.db, Broker())
        while await drain_one(s.db, Broker()):
            pass

    asyncio.run(loop())
    assert sent == ["vitalsync/band:1/readings"] * 2 + ["vitalsync/band:1/alerts"]
    s.db.close()


def test_upgrade_keeps_previous_alerts(tmp_path):
    import sqlite3

    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE alerts(id INTEGER PRIMARY KEY AUTOINCREMENT,device_id TEXT NOT NULL,
        kind TEXT NOT NULL,value REAL,threshold REAL,opened_at REAL,acknowledged_at REAL,resolved_at REAL);
        INSERT INTO alerts VALUES(1,'a','high_hr',180,165,120,124,130);
        INSERT INTO alerts VALUES(2,'a','high_hr',170,165,140,145,NULL);
    """)
    db.close()
    for _ in range(2):
        store = Store(path)
        rows = store.history("alerts", None, 5, 0)["items"]
        assert [(r["status"], r["acknowledged_at"]) for r in rows] == [
            ("active", 145),
            ("resolved", 124),
        ]
        store.db.close()
