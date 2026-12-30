import asyncio
import hashlib
import os
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .adapters import CATALOG, load_plugins
from .models import (
    Automation,
    DeviceID,
    HeartRateBatch,
    ImportBatch,
    MobileReading,
    Name,
    Packet,
    Profile,
    Rules,
    Viewer,
)
from .mqtt import publish_loop
from .store import Store
from .webhook import dispatch


def create_app():
    listeners: set[asyncio.Event] = set()
    key = os.getenv("API_KEY", "")
    ingest_key = os.getenv("INGEST_KEY", "")
    webhook = os.getenv("WEBHOOK_URL", "")

    def notify():
        for event in listeners:
            event.set()

    async def monitor():
        next_prune = 0
        while True:
            now = time.time()
            before = store.db.total_changes
            if now >= next_prune:
                store.prune(now)
                next_prune = now + 3600
            store.review(now)
            if store.db.total_changes != before:
                notify()
            await asyncio.sleep(2)

    store: Store
    jobs = []

    @asynccontextmanager
    async def lifespan(app):
        nonlocal store
        if (
            len(key) < 24
            or not key.isascii()
            or (
                ingest_key
                and (len(ingest_key) < 24 or not ingest_key.isascii() or key == ingest_key)
            )
        ):
            raise RuntimeError(
                "Set distinct ASCII keys (24+ characters). Run ./vitalsync up to generate them."
            )
        if webhook and (
            urlsplit(webhook).scheme not in ("https", "http") or not urlsplit(webhook).hostname
        ):
            raise RuntimeError("WEBHOOK_URL requires an absolute HTTP(S) endpoint")
        days = int(os.getenv("RETENTION_DAYS", "30"))
        if days < 1:
            raise RuntimeError("RETENTION_DAYS must be positive")
        load_plugins(os.getenv("PLUGIN_DIR"))
        mqtt_host = os.getenv("MQTT_HOST")
        store = Store(os.getenv("DATABASE", "vitalsync.db"), bool(webhook), days, bool(mqtt_host))
        jobs[:] = [asyncio.create_task(monitor())]
        if mqtt_host:
            jobs.append(asyncio.create_task(publish_loop(store.db, mqtt_host)))
        if webhook:
            jobs.append(
                asyncio.create_task(
                    dispatch(store.db, webhook, os.getenv("WEBHOOK_SECRET", ""), notify)
                )
            )
        try:
            yield
        finally:
            for job in jobs:
                job.cancel()
            await asyncio.gather(*jobs, return_exceptions=True)
            store.db.close()

    app = FastAPI(title="VitalSync", version="1.1.0", lifespan=lifespan)
    bearer = Depends(HTTPBearer(auto_error=False))

    def valid(token, write_only=False):
        if not isinstance(token, str) or not token or not token.isascii():
            return False
        return secrets.compare_digest(token, key) or (
            write_only and secrets.compare_digest(token, ingest_key)
        )

    def protect(write_only=False):
        def check(auth: HTTPAuthorizationCredentials | None = bearer):
            if not auth or not valid(auth.credentials, write_only):
                raise HTTPException(
                    401, "Invalid access key", headers={"WWW-Authenticate": "Bearer"}
                )

        return Depends(check)

    admin = APIRouter(prefix="/api/v1", dependencies=[protect()])
    ingest = APIRouter(prefix="/api/v1/telemetry", dependencies=[protect(True)])

    @app.middleware("http")
    async def privacy(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    @app.get("/health")
    async def health():
        if any(t.done() for t in jobs) or not store.db.execute("SELECT 1").fetchone():
            raise HTTPException(503)
        return {"status": "ok"}

    def accept(payload):
        if isinstance(payload, ImportBatch):
            readings = sorted(payload.records, key=lambda r: r.timestamp)
        elif isinstance(payload, HeartRateBatch):
            readings = payload.readings()
        else:
            readings = [payload.decode() if isinstance(payload, Packet) else payload]
        n = store.ingest(readings, time.time())
        if n:
            notify()
        return {"inserted": n, "latest": readings[-1].model_dump(mode="json")}

    def submit(payload):
        try:
            return accept(payload)
        except ValidationError:
            raise HTTPException(422, "Invalid metric or timestamp") from None
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None

    @ingest.post("/ble")
    async def ble(packet: Packet):
        return submit(packet)

    @ingest.post("/health-connect")
    async def mobile(payload: MobileReading | HeartRateBatch):
        return submit(payload)

    @ingest.post("/batch")
    async def batch(payload: ImportBatch):
        return submit(payload)

    def viewer_for(token):
        if not isinstance(token, str) or not token.startswith("view_"):
            return None
        digest = hashlib.sha256(token.encode()).hexdigest()
        return store.db.execute(
            "SELECT name,team FROM viewers WHERE token_hash=?", (digest,)
        ).fetchone()

    @app.get("/api/v1/snapshot")
    async def snapshot(auth: HTTPAuthorizationCredentials | None = bearer):
        if auth and valid(auth.credentials):
            return store.snapshot()
        viewer = viewer_for(auth.credentials if auth else None)
        if not viewer:
            raise HTTPException(401)
        return store.snapshot(viewer)

    @admin.post("/viewers")
    async def create_viewer(body: Viewer):
        token = "view_" + secrets.token_urlsafe(32)
        with store.db:
            store.db.execute(
                "INSERT INTO viewers(name,team,token_hash) VALUES(?,?,?)",
                (body.name, body.group, hashlib.sha256(token.encode()).hexdigest()),
            )
        notify()
        return {"token": token}

    @admin.delete("/viewers/{viewer_id}")
    async def revoke(viewer_id: int):
        with store.db:
            if (
                not 0 < viewer_id <= 2**63 - 1
                or not store.db.execute("DELETE FROM viewers WHERE id=?", (viewer_id,)).rowcount
            ):
                raise HTTPException(404)
        notify()
        return {"revoked": viewer_id}

    @admin.get("/session")
    async def session(
        start: float = Query(ge=0, allow_inf_nan=False),
        end: float = Query(ge=0, allow_inf_nan=False),
        device_id: DeviceID | None = None,
    ):
        if end <= start or end - start > 86400:
            raise HTTPException(422, "Choose a window of up to 24h")
        try:
            return store.session(start, end, device_id)
        except ValueError as e:
            raise HTTPException(413, str(e)) from None

    @admin.get("/drivers")
    async def drivers():
        return CATALOG

    @admin.post("/decode")
    async def decode(packet: Packet):
        try:
            return packet.decode().model_dump(
                include={"hr_bpm", "battery", "steps", "spo2"}, exclude_none=True
            )
        except ValueError:
            raise HTTPException(422, "Invalid packet") from None

    @admin.put("/devices/{device_id}/profile")
    async def profile(device_id: DeviceID, body: Profile):
        if not store.set_profile(device_id, body, time.time()):
            raise HTTPException(404)
        notify()
        return body

    @admin.post("/automations")
    async def add_automation(body: Automation):
        if len(store.policies) >= 100:
            raise HTTPException(422, "At most 100 rules")
        id = store.change_policy(time.time(), policy=body)
        notify()
        return {"id": id}

    @admin.delete("/automations/{rule_id}")
    async def delete_automation(rule_id: int):
        if rule_id not in store.policies:
            raise HTTPException(404)
        store.change_policy(time.time(), remove=rule_id)
        notify()
        return {"removed": rule_id}

    @admin.get("/history")
    async def history(
        device_id: DeviceID | None = None,
        limit: int = Query(50, ge=1, le=500),
        offset: int = Query(0, ge=0, le=2**63 - 1),
        through: int | None = Query(None, ge=0, le=2**63 - 1),
    ):
        return store.history("readings", device_id, limit, offset, through)

    @admin.get("/alerts")
    async def alerts(
        device_id: DeviceID | None = None,
        limit: int = Query(50, ge=1, le=500),
        offset: int = Query(0, ge=0, le=2**63 - 1),
        through: int | None = Query(None, ge=0, le=2**63 - 1),
    ):
        return store.history("alerts", device_id, limit, offset, through)

    @admin.post("/alerts/{alert_id}/ack")
    async def ack(alert_id: int):
        if not 0 < alert_id <= 2**63 - 1 or not store.acknowledge(alert_id, time.time()):
            raise HTTPException(409, "Alert no longer pending")
        notify()
        return {"acknowledged": True}

    @admin.put("/rules")
    async def rules(rules: Rules):
        store.review(time.time(), rules)
        notify()
        return rules

    @admin.put("/devices/{device_id}")
    async def rename(device_id: DeviceID, body: Name):
        with store.db:
            if not store.db.execute(
                "UPDATE devices SET name=? WHERE device_id=?", (body.name, device_id)
            ).rowcount:
                raise HTTPException(404)
        notify()
        return body

    @admin.delete("/devices/{device_id}")
    async def remove(device_id: DeviceID):
        with store.db:
            store.delete(device_id)
        notify()
        return {"removed": device_id}

    @admin.post("/webhooks/retry")
    async def retry():
        with store.db:
            count = store.db.execute(
                "UPDATE outbox SET status='pending',attempts=0,due=0 WHERE status='failed'"
            ).rowcount
        notify()
        return {"queued": count}

    async def authorize(ws, write_only):
        await ws.accept()
        try:
            message = await asyncio.wait_for(ws.receive_json(), 5)
            if isinstance(message, dict):
                token = message.get("token")
                if valid(token, write_only):
                    return True
                if not write_only and viewer_for(token):
                    return token
        except (TimeoutError, ValueError, WebSocketDisconnect, KeyError):
            pass
        await ws.close(4401)
        return False

    @app.websocket("/api/v1/ws/ble")
    async def ble_stream(ws: WebSocket):
        if not await authorize(ws, True):
            return
        try:
            await ws.send_json({"ready": True})
            while True:
                try:
                    await ws.send_json(accept(Packet.model_validate(await ws.receive_json())))
                except (ValueError, KeyError):
                    await ws.send_json({"error": "Invalid BLE packet"})
        except WebSocketDisconnect:
            return

    @app.websocket("/api/v1/ws")
    async def live(ws: WebSocket):
        access = await authorize(ws, False)
        if not access:
            return
        event = asyncio.Event()
        listeners.add(event)
        event.set()
        try:
            while True:
                try:
                    await asyncio.wait_for(event.wait(), 15)
                except TimeoutError:
                    pass
                event.clear()
                viewer = None if access is True else viewer_for(access)
                if access is not True and not viewer:
                    await ws.close(4401)
                    return
                await asyncio.wait_for(ws.send_json(store.snapshot(viewer)), 5)
                await asyncio.sleep(0.2)
        except (TimeoutError, OSError, WebSocketDisconnect):
            pass
        finally:
            listeners.discard(event)

    app.include_router(admin)
    app.include_router(ingest)
    static = Path(os.getenv("STATIC_DIR", "web/out"))
    if static.is_dir():
        app.mount("/", StaticFiles(directory=static, html=True))
    return app


app = create_app()
