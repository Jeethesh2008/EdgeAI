"""
Edge-AI Acoustic Anomaly Detection & Environmental Monitoring - Backend Server
------------------------------------------------------------------------------
- Subscribes to Mosquitto MQTT broker (localhost:1883) on topic: campus/acoustic/node1
- Stores incoming JSON telemetry in local SQLite database (acoustic_logs.db)
- Flags alerts automatically when dB > 85.0
- Exposes CORS-enabled REST API endpoints for the React dashboard
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any, Dict, List

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import paho.mqtt.client as mqtt
import uvicorn

# ---------------------------------------------------------------------------
# Configuration Constants
# ---------------------------------------------------------------------------
MQTT_BROKER = "localhost"
MQTT_PORT = 1883
MQTT_TOPIC = "campus/acoustic/node1"
ALERT_THRESHOLD_DB = 85.0

# Always store the SQLite DB in the same folder as server.py
DB_PATH = Path(__file__).resolve().parent / "acoustic_logs.db"

mqtt_connected = False


# ---------------------------------------------------------------------------
# SQLite Helper Functions
# ---------------------------------------------------------------------------
def get_db_connection() -> sqlite3.Connection:
    """Create a thread-safe SQLite connection returning dictionary-like rows."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create the acoustic_logs table if it does not exist yet."""
    with get_db_connection() as conn:
        # WAL mode improves concurrent read/write stability between MQTT & FastAPI
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acoustic_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                db REAL NOT NULL,
                predicted_class TEXT NOT NULL,
                probabilities TEXT NOT NULL,
                temp REAL NOT NULL,
                humidity REAL NOT NULL,
                latency_ms REAL NOT NULL,
                is_alert INTEGER NOT NULL
            )
            """
        )
        conn.commit()


def insert_reading(payload: Dict[str, Any]) -> None:
    """Validate and insert one MQTT JSON payload into SQLite."""
    db_level = float(payload["db"])
    predicted_class = str(payload["class"])
    probabilities_json = json.dumps(payload.get("probabilities", {}))
    temp = float(payload["temp"])
    humidity = float(payload["humidity"])
    latency_ms = float(payload["latency_ms"])

    is_alert = 1 if db_level > ALERT_THRESHOLD_DB else 0
    timestamp = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO acoustic_logs (
                timestamp, db, predicted_class, probabilities,
                temp, humidity, latency_ms, is_alert
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                timestamp,
                db_level,
                predicted_class,
                probabilities_json,
                temp,
                humidity,
                latency_ms,
                is_alert,
            ),
        )
        conn.commit()


def row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    """Convert a SQLite Row into a clean JSON-serializable API dictionary."""
    try:
        parsed_probs = json.loads(row["probabilities"])
    except json.JSONDecodeError:
        parsed_probs = {}

    return {
        "id": row["id"],
        "timestamp": row["timestamp"],
        "db": row["db"],
        "class": row["predicted_class"],
        "probabilities": parsed_probs,
        "temp": row["temp"],
        "humidity": row["humidity"],
        "latency_ms": row["latency_ms"],
        "is_alert": bool(row["is_alert"]),
    }


# ---------------------------------------------------------------------------
# MQTT Callbacks (paho-mqtt 2.x CallbackAPIVersion.VERSION2)
# ---------------------------------------------------------------------------
def on_connect(
    client: mqtt.Client,
    userdata: Any,
    flags: mqtt.ConnectFlags,
    reason_code: mqtt.ReasonCode,
    properties: Any,
) -> None:
    global mqtt_connected
    if not reason_code.is_failure:
        mqtt_connected = True
        print(f"[MQTT] Connected to {MQTT_BROKER}:{MQTT_PORT}")
        client.subscribe(MQTT_TOPIC)
        print(f"[MQTT] Subscribed to topic: {MQTT_TOPIC}")
    else:
        mqtt_connected = False
        print(f"[MQTT] Connection failed with reason code: {reason_code}")


def on_disconnect(
    client: mqtt.Client,
    userdata: Any,
    disconnect_flags: mqtt.DisconnectFlags,
    reason_code: mqtt.ReasonCode,
    properties: Any,
) -> None:
    global mqtt_connected
    mqtt_connected = False
    print(f"[MQTT] Disconnected (reason: {reason_code}). Reconnecting automatically...")


def on_message(
    client: mqtt.Client,
    userdata: Any,
    msg: mqtt.MQTTMessage,
) -> None:
    """Triggered whenever a new JSON message arrives on campus/acoustic/node1."""
    try:
        raw_payload = msg.payload.decode("utf-8")
        data = json.loads(raw_payload)

        required_keys = {"db", "class", "probabilities", "temp", "humidity", "latency_ms"}
        if not required_keys.issubset(data.keys()):
            missing = required_keys - set(data.keys())
            print(f"[MQTT] Ignoring payload missing keys: {missing}")
            return

        insert_reading(data)
        alert_tag = " [ALERT!]" if float(data["db"]) > ALERT_THRESHOLD_DB else ""
        print(
            f"[DB LOG]{alert_tag} dB={data['db']} | Class={data['class']} | "
            f"Temp={data['temp']}C | Hum={data['humidity']}% | Latency={data['latency_ms']}ms"
        )
    except Exception as exc:
        print(f"[MQTT] Error processing message: {exc}")


# ---------------------------------------------------------------------------
# FastAPI Lifespan & Application Setup
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: initialize database and start MQTT background network thread
    init_db()
    print(f"[DB] SQLite initialized at: {DB_PATH}")

    mqtt_client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id="fastapi-acoustic-backend",
    )
    mqtt_client.on_connect = on_connect
    mqtt_client.on_disconnect = on_disconnect
    mqtt_client.on_message = on_message

    try:
        mqtt_client.connect_async(MQTT_BROKER, MQTT_PORT, keepalive=60)
        mqtt_client.loop_start()
    except Exception as exc:
        print(f"[MQTT] Could not start MQTT client: {exc}")

    yield  # Application runs while yielded

    # Shutdown: cleanly disconnect MQTT
    mqtt_client.loop_stop()
    mqtt_client.disconnect()
    print("[MQTT] Client stopped cleanly.")


app = FastAPI(
    title="Edge-AI Acoustic & Environmental Monitoring API",
    version="1.0.0",
    lifespan=lifespan,
)

# Enable CORS so your React dashboard (localhost:3000 / localhost:5173) can fetch data
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# REST API Endpoints
# ---------------------------------------------------------------------------
@app.get("/")
def health_check() -> Dict[str, Any]:
    """Quick health-check endpoint to verify server and MQTT status."""
    return {
        "status": "running",
        "mqtt_connected": mqtt_connected,
        "mqtt_topic": MQTT_TOPIC,
        "alert_threshold_db": ALERT_THRESHOLD_DB,
    }


@app.get("/api/latest")
def get_latest_reading() -> Dict[str, Any]:
    """Return the single most recent acoustic & environmental reading."""
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT * FROM acoustic_logs ORDER BY id DESC LIMIT 1"
        ).fetchone()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="No readings recorded yet. Start simulator.py or power on ESP32.",
        )

    return row_to_dict(row)


@app.get("/api/history")
def get_history(
    limit: int = Query(default=50, ge=1, le=1000, description="Number of recent records")
) -> List[Dict[str, Any]]:
    """Return the most recent readings (newest first) for dashboard charts and tables."""
    with get_db_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM acoustic_logs ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()

    return [row_to_dict(row) for row in rows]


@app.get("/api/alerts")
def get_alerts() -> List[Dict[str, Any]]:
    """Return all readings where db > 85 (is_alert = 1), newest first."""
    with get_db_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM acoustic_logs WHERE db > ? ORDER BY id DESC",
            (ALERT_THRESHOLD_DB,),
        ).fetchall()

    return [row_to_dict(row) for row in rows]


if __name__ == "__main__":
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)