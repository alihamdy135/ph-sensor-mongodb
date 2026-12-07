"""Read the PH-Sensor prototype and sync measurements to its HTTPS API."""
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

from sensors import Sensors


def load_json(path):
    return json.loads(Path(path).read_text())


def numeric(value, low, high):
    return isinstance(value, (int, float)) and math.isfinite(value) and low <= value <= high


def calibration_ready(profile):
    ph = profile.get("ph_calibration", {})
    temp = profile.get("ntc_calibration", {})
    color = profile.get("color_calibration", {})
    return (
        isinstance(profile.get("calibration_id"), str) and bool(profile["calibration_id"].strip())
        and numeric(ph.get("voltage_at_ph4"), 0, 3.25)
        and numeric(ph.get("voltage_at_ph7"), 0, 3.25)
        and ph["voltage_at_ph4"] != ph["voltage_at_ph7"]
        and numeric(temp.get("fixed_resistor_ohms"), 100, 1000000)
        and numeric(temp.get("beta_kelvin"), 1000, 10000)
        and numeric(temp.get("nominal_resistance_ohms"), 100, 100000)
        and numeric(temp.get("nominal_temp_c"), -10, 80)
        and all(
            isinstance(color.get(key), list) and len(color[key]) == 3
            and all(numeric(v, 0, 12000) for v in color[key])
            for key in ("dark_hz", "white_hz")
        )
        and all(dark < white for dark, white in zip(color["dark_hz"], color["white_hz"]))
        and numeric(profile.get("neutral_tolerance"), 0, 1)
        and isinstance(profile.get("indicator_chart"), list)
    )


def derive(raw, profile):
    ph_cfg = profile["ph_calibration"]
    ph = 4 + (raw["phVoltage"] - ph_cfg["voltage_at_ph4"]) * 3 / (
        ph_cfg["voltage_at_ph7"] - ph_cfg["voltage_at_ph4"]
    )
    if not 0 <= ph <= 14:
        raise ValueError("Calibrated pH is outside 0 to 14; check pH calibration points")
    ntc_cfg = profile["ntc_calibration"]
    vcc = float(profile.get("adc_supply_voltage", 3.3))
    voltage = raw["ntcVoltage"]
    if not 0 < voltage < vcc:
        raise ValueError("NTC divider voltage is at a rail; check resistor and thermistor wiring")
    resistance = ntc_cfg["fixed_resistor_ohms"] * voltage / (vcc - voltage)
    kelvin = 1 / (
        1 / (ntc_cfg["nominal_temp_c"] + 273.15)
        + math.log(resistance / ntc_cfg["nominal_resistance_ohms"]) / ntc_cfg["beta_kelvin"]
    )
    temp_c = kelvin - 273.15
    if not -10 <= temp_c <= 80:
        raise ValueError("Calibrated temperature is outside -10 to 80 C; check the NTC profile")

    color_cfg = profile["color_calibration"]
    rgb = [
        max(0, min(255, round(255 * (hz - dark) / (white - dark))))
        for hz, dark, white in zip(raw["colorHz"], color_cfg["dark_hz"], color_cfg["white_hz"])
    ]
    tolerance = profile["neutral_tolerance"]
    acidity = "Acidic" if ph < 7 - tolerance else ("Alkaline" if ph > 7 + tolerance else "Neutral")
    band = next((item for item in profile["indicator_chart"] if ph <= item["max_ph"]), None)
    expected = {"label": band["label"], "hex": band["hex"]} if band else None
    return {
        "ph": round(ph, 3), "ec25": None, "tempC": round(temp_c, 2), "rgb": rgb, "raw": raw,
    }, {
        "acidity": acidity, "conductivity": None, "expectedColor": expected,
        "identity": {
            "label": None, "score": None,
            "reason": "No measured-data compound identification model is installed for this device.",
            "modelVersion": None,
        },
    }


def derive_scaled(raw):
    """Map 0–3.3 V to display-only pH and temperature estimates."""
    ph_voltage = raw["phVoltage"]
    ntc_voltage = raw["ntcVoltage"]
    if ph_voltage is None or ntc_voltage is None:
        return None
    return {
        "ph": round(ph_voltage * 14 / 3.3, 3),
        "ec25": None,
        "tempC": round(ntc_voltage * 100 / 3.3, 2),
        "rgb": None,
        "raw": raw,
    }


def send_pending(queue, endpoint, token):
    rows = queue.execute(
        "SELECT event_id, body FROM outbox WHERE rejected IS NULL ORDER BY rowid LIMIT 20"
    ).fetchall()
    for event_id, body in rows:
        request = Request(endpoint, data=body.encode("utf-8"), method="POST", headers={
            "Content-Type": "application/json", "Authorization": f"Bearer {token}",
        })
        try:
            with urlopen(request, timeout=8) as response:
                if response.status not in (200, 201):
                    raise ValueError("Server did not acknowledge the reading")
        except HTTPError as error:
            if error.code not in (400, 413, 422):
                print(f"Sync pending: HTTP {error.code}", flush=True)
                break
            with queue:
                queue.execute("UPDATE outbox SET rejected = ? WHERE event_id = ?", (error.code, event_id))
            print(f"Sync rejected event {event_id}: HTTP {error.code}", flush=True)
        except HTTPError as error:
            if error.code not in (400, 413, 422):
                print(f"Sync pending: HTTP {error.code}", flush=True)
                break
            with queue:
                queue.execute("UPDATE outbox SET rejected = ? WHERE event_id = ?", (error.code, event_id))
            print(f"Sync rejected event {event_id}: HTTP {error.code}", flush=True)
        except URLError as error:
            print(f"Sync pending: {error.reason}", flush=True)
            break
        except (OSError, ValueError) as error:
            print(f"Sync pending: {error}", flush=True)
            break
        else:
            with queue:
                queue.execute("DELETE FROM outbox WHERE event_id = ?", (event_id,))
            print(f"Uploaded event {event_id}", flush=True)


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", default="/etc/ph-sensor/calibration.json")
    parser.add_argument("--device", default="ph-pi-2b")
    parser.add_argument("--interval", type=float, default=5)
    parser.add_argument("--queue", default="/var/lib/ph-sensor/outbox.sqlite3")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", args.device) or args.interval < 2:
        parser.error("Use a valid device ID and a sampling interval of at least two seconds")
    endpoint = os.environ.get("PH_API_URL")
    token = os.environ.get("PH_INGEST_TOKEN")
    if not endpoint or not token:
        parser.error("Set PH_API_URL and PH_INGEST_TOKEN in /etc/ph-sensor/agent.env")
    if not endpoint.startswith("https://"):
        parser.error("Cloud synchronization requires HTTPS")

    profile = load_json(args.profile)
    queue = sqlite3.connect(args.queue)
    queue.execute(
        "CREATE TABLE IF NOT EXISTS outbox (event_id TEXT PRIMARY KEY, body TEXT NOT NULL, rejected INTEGER)"
    )
    hardware = None
    while True:
        event = {
            "deviceId": args.device, "eventId": str(uuid4()),
            "calibrationId": profile.get("calibration_id"), "measuredAt": None,
            "state": "calibrating", "sensors": None, "outputs": None,
        }
        try:
            if hardware is None:
                hardware = Sensors(profile)
            raw = hardware.read_raw()
            event["sensors"] = {
                "ph": None, "ec25": None, "tempC": None, "rgb": None, "raw": raw,
            }
            if all(value is not None for value in raw.values()) and calibration_ready(profile):
                try:
                    event["sensors"], event["outputs"] = derive(raw, profile)
                except (ValueError, KeyError, ZeroDivisionError) as failure:
                    print(f"Sending raw inputs: {failure}", flush=True)
                else:
                    event["state"] = "measured"
            elif raw.get("phVoltage") is not None and raw.get("ntcVoltage") is not None:
                # Display-only linear estimates, explicitly marked uncalibrated.
                event["sensors"] = derive_scaled(raw)
                event["state"] = "estimated"
        except (OSError, ValueError, KeyError, RuntimeError, ZeroDivisionError) as failure:
            if hardware is not None:
                hardware.close()
                hardware = None
            event.update(state="sensor_error", sensors=None, outputs=None, error=str(failure)[:200])
        event["measuredAt"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        body = json.dumps(event, allow_nan=False)
        with queue:
            queue.execute("INSERT INTO outbox (event_id, body) VALUES (?, ?)", (event["eventId"], body))
            queue.execute("DELETE FROM outbox WHERE rowid IN (SELECT rowid FROM outbox ORDER BY rowid DESC LIMIT -1 OFFSET 2880)")
        print(body, flush=True)
        send_pending(queue, endpoint, token)
        if args.once:
            return
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
