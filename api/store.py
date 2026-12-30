"""Single writer. Each ingest, alert transition and outbox entry commits atomically."""

import json
import sqlite3
import time

from .models import METRICS, Reading, Rules

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, rules TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices(
    device_id TEXT PRIMARY KEY, name TEXT, state TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS readings(
    id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL,
    at REAL NOT NULL, protocol TEXT NOT NULL, hr_bpm INTEGER, spo2 REAL, steps INTEGER, battery INTEGER,
    signature TEXT NOT NULL,
    UNIQUE(device_id, at, signature)
);
CREATE INDEX IF NOT EXISTS timeline ON readings(at DESC, id DESC);
CREATE INDEX IF NOT EXISTS by_device ON readings(device_id, at DESC, id DESC);
CREATE TABLE IF NOT EXISTS alerts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL,
    kind TEXT NOT NULL, value REAL, threshold REAL,
    opened_at REAL, acknowledged_at REAL, resolved_at REAL
);
CREATE UNIQUE INDEX IF NOT EXISTS active ON alerts(device_id, kind) WHERE resolved_at IS NULL;
CREATE TABLE IF NOT EXISTS outbox(
    id INTEGER PRIMARY KEY AUTOINCREMENT, alert_id INTEGER REFERENCES alerts(id) ON DELETE CASCADE,
    event TEXT NOT NULL, payload TEXT NOT NULL, attempts INTEGER DEFAULT 0,
    due REAL NOT NULL, status TEXT DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS pending ON outbox(status, due);
CREATE INDEX IF NOT EXISTS delivery_order ON outbox(alert_id, status, id);
"""


class Store:
    def __init__(self, path: str, webhook=False, retention_days=30):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.webhook = webhook
        self.retention = retention_days * 86400
        row = self.db.execute("SELECT rules FROM settings WHERE id=1").fetchone()
        self.rules = Rules.model_validate_json(row[0]) if row else Rules()

    def snapshot(self):
        devices = []
        for row in self.db.execute("SELECT * FROM devices ORDER BY device_id"):
            devices.append(dict(name=row["name"], **json.loads(row["state"])))
        alerts = self.db.execute("SELECT * FROM alerts WHERE resolved_at IS NULL ORDER BY id DESC")
        deliveries = dict(self.db.execute("SELECT status, count(*) FROM outbox GROUP BY status"))
        return {
            "devices": devices,
            "alerts": list(map(dict, alerts)),
            "rules": self.rules.model_dump(),
            "webhook": self.webhook,
            "deliveries": deliveries,
            "now": time.time(),
        }

    def ingest(self, readings: list[Reading], now: float):
        if any(r.timestamp.timestamp() < now - self.retention for r in readings):
            raise ValueError("Reading outside retention window")
        inserted = 0
        with self.db:
            for r in readings:
                ts = r.timestamp.timestamp()
                fields = {k: getattr(r, k) for k in METRICS if getattr(r, k) is not None}
                result = self.db.execute(
                    "INSERT OR IGNORE INTO readings(device_id,at,protocol,hr_bpm,spo2,steps,battery,signature) VALUES(?,?,?,?,?,?,?,?)",
                    (
                        r.device_id,
                        ts,
                        r.protocol,
                        r.hr_bpm,
                        r.spo2,
                        r.steps,
                        r.battery,
                        json.dumps([r.protocol, fields]),
                    ),
                )
                if not result.rowcount:
                    continue
                inserted += 1
                row = self.db.execute(
                    "SELECT state FROM devices WHERE device_id=?", (r.device_id,)
                ).fetchone()
                state = (
                    json.loads(row[0])
                    if row
                    else {"device_id": r.device_id, "times": {}, "trend": [], "timestamp": 0}
                )
                if ts >= now - self.rules.silence_seconds:
                    state["monitored"] = True
                previous = state["timestamp"]
                if ts >= previous:
                    state.update(protocol=r.protocol, timestamp=ts)
                for key, value in fields.items():
                    last = state["times"].get(key, 0)
                    if ts < last:
                        continue
                    if key == "steps" and (
                        state.get(key) != value or ts - last > self.rules.silence_seconds
                    ):
                        state["last_step_change"] = ts
                    if key == "hr_bpm":
                        if ts - last > self.rules.silence_seconds:
                            state["trend"] = []
                        state["trend"] = (state["trend"] + [value])[-40:]
                    state["times"][key] = ts
                    state[key] = value
                self.db.execute(
                    "INSERT INTO devices(device_id,state) VALUES(?,?) ON CONFLICT(device_id) DO UPDATE SET state=excluded.state",
                    (r.device_id, json.dumps(state)),
                )
                # Historical imports populate the timeline without paging operators.
                if ts >= now - self.rules.silence_seconds:
                    self.evaluate(state, now)
        return inserted

    def evaluate(self, state, now):
        if not state.get("monitored"):
            return
        rules = self.rules
        did = state["device_id"]
        age = now - state["timestamp"]
        quiet = rules.silence_seconds
        conditions = {}
        if age >= quiet:
            conditions["silence"] = (int(age), quiet)
        if (
            now - state["times"].get("hr_bpm", 0) < quiet
            and state.get("hr_bpm", 0) > rules.hr_limit
        ):
            conditions["high_hr"] = (state["hr_bpm"], rules.hr_limit)
        if (
            state.get("battery", 101) <= rules.battery_limit
            and now - state["times"]["battery"] < quiet
        ):
            conditions["battery"] = (state["battery"], rules.battery_limit)
        if rules.stationary_minutes and now - state["times"].get("steps", 0) < quiet:
            minutes = int((now - state["last_step_change"]) / 60)
            if minutes >= rules.stationary_minutes:
                conditions["stationary"] = (minutes, rules.stationary_minutes)
        current = dict(
            self.db.execute(
                "SELECT kind,id FROM alerts WHERE device_id=? AND resolved_at IS NULL",
                (did,),
            )
        )
        for kind in current.keys() - conditions.keys():
            self.db.execute("UPDATE alerts SET resolved_at=? WHERE id=?", (now, current[kind]))
            self.enqueue("alert.resolved", current[kind], now)
        for kind in conditions.keys() - current.keys():
            row = self.db.execute(
                "INSERT INTO alerts(device_id,kind,value,threshold,opened_at) VALUES(?,?,?,?,?)",
                (did, kind, *conditions[kind], now),
            )
            self.enqueue("alert.opened", row.lastrowid, now)

    def review(self, now, rules=None):
        with self.db:
            if rules:
                self.db.execute(
                    "INSERT OR REPLACE INTO settings VALUES(1,?)",
                    (rules.model_dump_json(),),
                )
                self.rules = rules
            for row in self.db.execute("SELECT state FROM devices"):
                self.evaluate(json.loads(row[0]), now)

    def acknowledge(self, alert_id, now):
        with self.db:
            result = self.db.execute(
                "UPDATE alerts SET acknowledged_at=? WHERE id=? AND resolved_at IS NULL AND acknowledged_at IS NULL",
                (now, alert_id),
            )
            return result.rowcount

    def enqueue(self, event, alert_id, now):
        if self.webhook:
            row = self.db.execute("SELECT * FROM alerts WHERE id=?", (alert_id,)).fetchone()
            payload = json.dumps({"event": event, "alert": dict(row)})
            self.db.execute(
                "INSERT INTO outbox(alert_id,event,payload,due) VALUES(?,?,?,?)",
                (alert_id, event, payload, now),
            )

    def history(self, table, device_id, limit, offset, through=None):
        if table == "alerts":
            sql = "SELECT * FROM alerts"
            order = "id DESC"
        else:
            sql = "SELECT id,device_id,at AS timestamp,protocol,hr_bpm,spo2,steps,battery FROM readings"
            order = "at DESC,id DESC"
        # Freeze pagination at the last insertion, including late-arriving samples.
        if through is None:
            target = "alerts" if table == "alerts" else "readings"
            through = self.db.execute(f"SELECT COALESCE(max(id), 0) FROM {target}").fetchone()[0]
        sql += " WHERE id<=?"
        args = [through]
        if device_id:
            sql += " AND device_id=?"
            args.append(device_id)
        rows = self.db.execute(
            sql + f" ORDER BY {order} LIMIT ? OFFSET ?", (*args, limit + 1, offset)
        )
        items = list(map(dict, rows))
        return {"items": items[:limit], "more": len(items) > limit, "through": through}

    def prune(self, now):
        cutoff = now - self.retention
        with self.db:
            self.db.execute("DELETE FROM readings WHERE at < ?", (cutoff,))
            self.db.execute("DELETE FROM alerts WHERE resolved_at < ?", (cutoff,))
            for row in self.db.execute("SELECT device_id,state FROM devices"):
                state = json.loads(row["state"])
                if state["timestamp"] < cutoff:
                    self.delete(row["device_id"])
                    continue
                for key, stamp in list(state["times"].items()):
                    if stamp < cutoff:
                        state.pop(key, None)
                        state["times"].pop(key)
                        if key == "hr_bpm":
                            state["trend"] = []
                self.db.execute(
                    "UPDATE devices SET state=? WHERE device_id=?",
                    (json.dumps(state), row["device_id"]),
                )

    def delete(self, device_id):
        for table in ("devices", "readings", "alerts"):
            self.db.execute(f"DELETE FROM {table} WHERE device_id=?", (device_id,))
