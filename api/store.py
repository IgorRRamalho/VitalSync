"""Single writer. Each ingest, alert transition and outbox entry commits atomically."""

import json
import sqlite3
import time

from .engine import conditions
from .models import METRICS, Automation, Reading, Rules

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS viewers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, team TEXT, token_hash TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS automations(id INTEGER PRIMARY KEY AUTOINCREMENT, config TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS timers(device_id TEXT, kind TEXT, since REAL, PRIMARY KEY(device_id,kind));
CREATE TABLE IF NOT EXISTS mqtt_queue(id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT,topic TEXT,payload TEXT,created REAL);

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
    def __init__(self, path: str, webhook=False, retention_days=30, mqtt=False):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        # Additive migration for existing v1 databases.
        columns = {row["name"] for row in self.db.execute("PRAGMA table_info(alerts)")}
        with self.db:
            if "status" not in columns:
                self.db.execute(
                    "ALTER TABLE alerts ADD COLUMN status TEXT NOT NULL DEFAULT 'active'"
                )
                self.db.execute("UPDATE alerts SET status='resolved' WHERE resolved_at IS NOT NULL")
            if "policy" not in columns:
                self.db.execute("ALTER TABLE alerts ADD COLUMN policy TEXT")
        self.policies = {
            row["id"]: Automation.model_validate_json(row["config"])
            for row in self.db.execute("SELECT * FROM automations")
        }
        self.mqtt = mqtt
        self.webhook = webhook
        self.load_settings(retention_days)

    @staticmethod
    def alert_dict(row):
        alert = dict(row)
        if alert["policy"]:
            alert["policy"] = json.loads(alert["policy"])
        return alert

    def load_settings(self, retention_days):
        self.retention = retention_days * 86400
        row = self.db.execute("SELECT rules FROM settings WHERE id=1").fetchone()
        self.rules = Rules.model_validate_json(row[0]) if row else Rules()

    def session(self, start, end, device_id=None):
        params = [start, end]
        where = "at BETWEEN ? AND ?"
        if device_id:
            where += " AND device_id=?"
            params.append(device_id)
        rows = self.db.execute(
            f"SELECT id,device_id,protocol,at AS timestamp,hr_bpm,spo2,steps,battery FROM readings WHERE {where} ORDER BY at,id LIMIT 10001",
            params,
        ).fetchall()
        if len(rows) > 10000:
            raise ValueError("Narrow the time range")
        sql = "SELECT * FROM alerts WHERE coalesce(resolved_at,?)>=? AND opened_at<=?"
        args = [end, start, end]
        if device_id:
            sql += " AND device_id=?"
            args.append(device_id)
        alerts = self.db.execute(sql + " ORDER BY opened_at LIMIT 10001", args).fetchall()
        if len(alerts) > 10000:
            raise ValueError("Narrow the time range")
        return {"readings": list(map(dict, rows)), "alerts": list(map(self.alert_dict, alerts))}

    def snapshot(self, viewer=None):
        devices = []
        for row in self.db.execute("SELECT * FROM devices ORDER BY device_id"):
            devices.append(dict(name=row["name"], **json.loads(row["state"])))
        alerts = self.db.execute("SELECT * FROM alerts WHERE resolved_at IS NULL ORDER BY id DESC")
        deliveries = dict(self.db.execute("SELECT status, count(*) FROM outbox GROUP BY status"))
        if viewer:
            devices = [d for d in devices if d.get("group") == viewer["team"]]
            ids = {d["device_id"] for d in devices}
            return {
                "devices": devices,
                "alerts": [self.alert_dict(a) for a in alerts if a["device_id"] in ids],
                "viewer": viewer["name"],
                "automations": [],
                "viewers": [],
                "rules": self.rules.model_dump(),
                "webhook": False,
                "mqtt": False,
                "deliveries": {},
                "now": time.time(),
            }
        return {
            "viewers": list(
                map(
                    dict, self.db.execute('SELECT id,name,team AS "group" FROM viewers ORDER BY id')
                )
            ),
            "devices": devices,
            "alerts": list(map(self.alert_dict, alerts)),
            "automations": [dict(id=k, **v.model_dump()) for k, v in self.policies.items()],
            "mqtt": self.mqtt,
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
                if self.mqtt:
                    self.publish(
                        r.device_id,
                        "readings",
                        dict(
                            id=result.lastrowid,
                            device_id=r.device_id,
                            protocol=r.protocol,
                            timestamp=ts,
                            **fields,
                        ),
                        now,
                    )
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

    def publish(self, did, topic, value, now):
        self.db.execute(
            "INSERT INTO mqtt_queue(device_id,topic,payload,created) VALUES (?,?,?,?)",
            (did, f"vitalsync/{did}/{topic}", json.dumps(value), now),
        )

    def evaluate(self, state, now):
        if not state.get("monitored"):
            return
        did = state["device_id"]
        results = conditions(state, self.rules, self.policies, now)
        current = {
            row["kind"]: row
            for row in self.db.execute(
                "SELECT id,kind,status FROM alerts WHERE device_id=? AND resolved_at IS NULL",
                (did,),
            )
        }
        timers = dict(self.db.execute("SELECT kind,since FROM timers WHERE device_id=?", (did,)))
        for kind in timers:
            if kind not in results or results[kind].status != "active":
                self.db.execute("DELETE FROM timers WHERE device_id=? AND kind=?", (did, kind))
        for kind, alert in current.items():
            status = results[kind].status if kind in results else "cancelled"
            if status == alert["status"]:
                continue
            end = now if status in ("resolved", "cancelled") else None
            self.db.execute(
                "UPDATE alerts SET status=?,resolved_at=? WHERE id=?", (status, end, alert["id"])
            )
            self.enqueue("alert." + ("resumed" if status == "active" else status), alert["id"], now)

        for kind, outcome in results.items():
            if kind in current or outcome.status != "active":
                continue
            policy = outcome.policy
            if policy and policy.duration:
                if kind not in timers:
                    self.db.execute("INSERT INTO timers VALUES(?,?,?)", (did, kind, now))
                    continue
                if now - timers[kind] < policy.duration:
                    continue
                self.db.execute("DELETE FROM timers WHERE device_id=? AND kind=?", (did, kind))
            row = self.db.execute(
                "INSERT INTO alerts(device_id,kind,value,threshold,opened_at,policy) VALUES(?,?,?,?,?,?)",
                (
                    did,
                    kind,
                    outcome.value,
                    outcome.threshold,
                    now,
                    policy.model_dump_json() if policy else None,
                ),
            )
            self.enqueue("alert.opened", row.lastrowid, now)

    def set_profile(self, did, profile, now):
        with self.db:
            row = self.db.execute("SELECT state FROM devices WHERE device_id=?", (did,)).fetchone()
            if not row:
                return False
            state = json.loads(row[0])
            state.update(profile.model_dump())
            self.db.execute(
                "UPDATE devices SET state=? WHERE device_id=?", (json.dumps(state), did)
            )
            self.evaluate(state, now)
            return True

    def change_policy(self, now, policy=None, remove=None):
        old = self.policies.copy()
        try:
            with self.db:
                if policy:
                    key = self.db.execute(
                        "INSERT INTO automations(config) VALUES(?)", (policy.model_dump_json(),)
                    ).lastrowid
                    self.policies[key] = policy
                else:
                    key = remove
                    self.db.execute("DELETE FROM automations WHERE id=?", (key,))
                    del self.policies[key]
                for row in self.db.execute("SELECT state FROM devices"):
                    self.evaluate(json.loads(row[0]), now)
                return key
        except Exception:
            self.policies = old
            raise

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
        row = self.db.execute("SELECT * FROM alerts WHERE id=?", (alert_id,)).fetchone()
        alert = self.alert_dict(row)
        message = {"event": event, "alert": alert, "at": now}
        if self.mqtt:
            self.publish(row["device_id"], "alerts", message, now)
        if self.webhook and (not alert["policy"] or alert["policy"]["webhook"]):
            payload = json.dumps(message)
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
        items = list(map(self.alert_dict if table == "alerts" else dict, rows))
        return {"items": items[:limit], "more": len(items) > limit, "through": through}

    def prune(self, now):
        cutoff = now - self.retention
        with self.db:
            self.db.execute("DELETE FROM mqtt_queue WHERE created < ?", (cutoff,))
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
        for table in ("devices", "readings", "alerts", "timers", "mqtt_queue"):
            self.db.execute(f"DELETE FROM {table} WHERE device_id=?", (device_id,))
