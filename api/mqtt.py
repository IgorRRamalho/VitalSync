"""Single, ordered publisher. QoS 1 can redeliver after an interrupted ACK."""

import asyncio
import logging
import os
import ssl

import aiomqtt


async def drain_one(db, client):
    row = db.execute("SELECT * FROM mqtt_queue ORDER BY id LIMIT 1").fetchone()
    if not row:
        return False
    await client.publish(row["topic"], row["payload"], qos=1, retain=False)
    with db:
        db.execute("DELETE FROM mqtt_queue WHERE id=?", (row["id"],))
    return True


async def publish_loop(db, host):
    tls = os.getenv("MQTT_TLS", "true").lower() != "false"
    port = int(os.getenv("MQTT_PORT") or (8883 if tls else 1883))
    while True:
        try:
            async with aiomqtt.Client(
                host,
                port=port,
                username=os.getenv("MQTT_USER") or None,
                password=os.getenv("MQTT_PASSWORD") or None,
                tls_context=ssl.create_default_context() if tls else None,
                timeout=10,
            ) as client:
                while True:
                    if not await drain_one(db, client):
                        await asyncio.sleep(0.3)
        except (aiomqtt.MqttError, OSError, TimeoutError):
            logging.getLogger(__name__).warning("MQTT offline, retrying in 5 seconds")
            await asyncio.sleep(5)
