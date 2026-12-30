import asyncio
import hmac
import time

import httpx


async def deliver(db, client, url, secret):
    # Keep transitions in order per alert, even across failures and restarts.
    row = db.execute(
        """
        SELECT * FROM outbox o WHERE status='pending' AND due<=?
        AND NOT EXISTS (SELECT 1 FROM outbox p WHERE p.alert_id=o.alert_id
                        AND p.id<o.id AND p.status='pending')
        ORDER BY id LIMIT 1
    """,
        (time.time(),),
    ).fetchone()
    if not row:
        return False
    body = row["payload"].encode()
    headers = {
        "Content-Type": "application/json",
        "X-VitalSync-Delivery": str(row["id"]),
    }
    if secret:
        headers["X-VitalSync-Signature"] = (
            "sha256=" + hmac.digest(secret.encode(), body, "sha256").hex()
        )
    try:
        response = await client.post(url, content=body, headers=headers)
        ok = response.is_success
    except httpx.HTTPError:
        ok = False
    count = row["attempts"] + 1
    status = "sent" if ok else ("failed" if count >= 6 else "pending")
    with db:
        db.execute(
            "UPDATE outbox SET status=?,attempts=?,due=? WHERE id=?",
            (status, count, time.time() + 2**count, row["id"]),
        )
    return True


async def dispatch(db, url, secret, notify):
    async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
        while True:
            if await deliver(db, client, url, secret):
                notify()
            else:
                await asyncio.sleep(0.5)
