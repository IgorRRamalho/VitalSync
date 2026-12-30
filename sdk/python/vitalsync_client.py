"""Small synchronous client. Pass a server base URL and a key with the required scope."""

import re

import httpx


class VitalSync:
    def __init__(self, server: str, key: str):
        self.http = httpx.Client(
            base_url=server.rstrip("/") + "/api/v1/",
            timeout=15,
            follow_redirects=False,
            headers={"Authorization": f"Bearer {key}"},
        )

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def close(self):
        self.http.close()

    def _request(self, path, body=None, **params):
        response = self.http.request(
            "GET" if body is None else "POST",
            path,
            json=body,
            params={k: v for k, v in params.items() if v is not None},
        )
        response.raise_for_status()
        return response.json()

    def send(self, device_id: str, **reading):
        return self._request(
            "telemetry/health-connect", {"device_id": device_id, "protocol": "rest", **reading}
        )

    def batch(self, records):
        return self._request("telemetry/batch", {"records": list(records)})

    def ble(self, device_id, protocol, characteristic, hex_value, timestamp=None):
        packet = {
            "device_id": device_id,
            "protocol": protocol,
            "characteristic": characteristic,
            "hex": hex_value,
        }
        if timestamp is not None:
            packet["timestamp"] = timestamp
        return self._request("telemetry/ble", packet)

    def snapshot(self):
        return self._request("snapshot")

    def history(self, device_id=None):
        return self._pages("history", device_id)

    def alerts(self, device_id=None):
        return self._pages("alerts", device_id)

    def _pages(self, path, device_id):
        through = None
        offset = 0
        while True:
            page = self._request(
                path, device_id=device_id, limit=500, offset=offset, through=through
            )
            yield from page["items"]
            if not page["more"]:
                return
            offset += len(page["items"])
            through = page["through"]

    def acknowledge(self, alert_id: int):
        if not re.fullmatch("[1-9][0-9]*", str(alert_id)):
            raise ValueError("Invalid alert ID")
        return self._request(f"alerts/{alert_id}/ack", {})

    def session(self, start, end, device_id=None):
        return self._request("session", start=start, end=end, device_id=device_id)
