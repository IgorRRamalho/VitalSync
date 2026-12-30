"""Smoke test. Run against a disposable instance with distinct credentials."""

import os
import time

from python.vitalsync_client import VitalSync

url = os.environ.get("VITALSYNC_URL", "http://localhost:3082")
t = int(time.time())
with VitalSync(url, os.environ["INGEST_KEY"]) as source:
    assert source.send("sdk-py", hr_bpm=70)["inserted"] == 1
    assert source.ble("sdk-py", "gatt", "2a37", "00 b2")["latest"]["hr_bpm"] == 178
    assert source.batch([{"device_id": "sdk-py", "steps": 12}])["inserted"] == 1

with VitalSync(url, os.environ["API_KEY"]) as hub:
    assert len(list(hub.history("sdk-py"))) >= 3
    assert len(hub.session(t - 1, t + 30, "sdk-py")["readings"]) >= 3
    alert = next(hub.alerts("sdk-py"))
    assert hub.acknowledge(alert["id"])["acknowledged"]
    assert hub.snapshot()["devices"]
