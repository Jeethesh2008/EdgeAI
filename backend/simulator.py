"""
ESP32 MQTT Hardware Simulator
-----------------------------
Publishes realistic acoustic & environmental JSON payloads every 2 seconds
to localhost:1883 on topic 'campus/acoustic/node1'.

Periodically simulates high-decibel anomaly spikes (> 85 dB) labeled
as 'Horns' or 'Construction' to test alerts without physical hardware.
"""

import json
import random
import time
import paho.mqtt.client as mqtt

MQTT_BROKER = "localhost"
MQTT_PORT = 1883
MQTT_TOPIC = "campus/acoustic/node1"
PUBLISH_INTERVAL_SEC = 2.0


def on_connect(client, userdata, flags, reason_code, properties):
    if not reason_code.is_failure:
        print(f"[SIMULATOR] Connected to Mosquitto at {MQTT_BROKER}:{MQTT_PORT}")
    else:
        print(f"[SIMULATOR] Connection failed: {reason_code}")


def generate_payload(temp: float, humidity: float, tick: int) -> dict:
    """
    Generate realistic Edge-AI telemetry.
    Forces/allows an anomaly spike roughly ~20% of the time (or every 6th tick).
    """
    is_anomaly = (tick % 6 == 0) or (random.random() < 0.15)

    if is_anomaly:
        anomaly_class = random.choice(["Horns", "Construction"])
        db = round(random.uniform(86.2, 102.5), 1)
        dominant_prob = round(random.uniform(0.82, 0.96), 2)
        remainder = round(1.0 - dominant_prob, 2)
        other_prob_1 = round(random.uniform(0.0, remainder), 2)
        other_prob_2 = round(max(0.0, 1.0 - dominant_prob - other_prob_1), 2)

        if anomaly_class == "Horns":
            probs = {
                "Ambient": other_prob_1,
                "Horns": dominant_prob,
                "Construction": other_prob_2,
            }
        else:
            probs = {
                "Ambient": other_prob_1,
                "Horns": other_prob_2,
                "Construction": dominant_prob,
            }
        sound_class = anomaly_class
    else:
        sound_class = "Ambient"
        db = round(random.uniform(46.0, 72.5), 1)
        ambient_prob = round(random.uniform(0.84, 0.97), 2)
        remainder = round(1.0 - ambient_prob, 2)
        horns_prob = round(random.uniform(0.0, remainder), 2)
        constr_prob = round(max(0.0, 1.0 - ambient_prob - horns_prob), 2)
        probs = {
            "Ambient": ambient_prob,
            "Horns": horns_prob,
            "Construction": constr_prob,
        }

    # Simulated Edge Impulse INT8 inference time on ESP32 (in milliseconds)
    latency_ms = random.randint(18, 42)

    return {
        "db": db,
        "class": sound_class,
        "probabilities": probs,
        "temp": round(temp, 1),
        "humidity": round(humidity, 1),
        "latency_ms": latency_ms,
    }


def main():
    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id="esp32-hardware-simulator",
    )
    client.on_connect = on_connect

    print(f"[SIMULATOR] Connecting to {MQTT_BROKER}:{MQTT_PORT}...")
    client.connect(MQTT_BROKER, MQTT_PORT, keepalive=60)
    client.loop_start()

    # Smooth baseline environmental state
    current_temp = 29.5
    current_humidity = 60.0
    tick = 1

    try:
        while True:
            # Drift temperature & humidity slightly for realism
            current_temp = min(38.0, max(20.0, current_temp + random.uniform(-0.2, 0.2)))
            current_humidity = min(85.0, max(35.0, current_humidity + random.uniform(-0.5, 0.5)))

            payload = generate_payload(current_temp, current_humidity, tick)
            json_str = json.dumps(payload)

            result = client.publish(MQTT_TOPIC, json_str, qos=1)
            if result.rc == mqtt.MQTT_ERR_SUCCESS:
                tag = " [ALERT SPIKE]" if payload["db"] > 85.0 else ""
                print(f"[PUBLISHED #{tick}]{tag} {json_str}")
            else:
                print(f"[ERROR] Publish failed with code: {result.rc}")

            tick += 1
            time.sleep(PUBLISH_INTERVAL_SEC)

    except KeyboardInterrupt:
        print("\n[SIMULATOR] Stopping simulator...")
    finally:
        client.loop_stop()
        client.disconnect()
        print("[SIMULATOR] Disconnected cleanly.")


if __name__ == "__main__":
    main()