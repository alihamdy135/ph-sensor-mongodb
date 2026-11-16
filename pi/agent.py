"""Capture a sample, run local inference, display it and sync durable events."""
import argparse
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

from model import FEATURES, UNKNOWN, feature_vector, predict
from sensors import Sensors


def config(path):
    return json.loads(Path(path).read_text())


def valid_profile(profile):
    for key in ("calibration_id", "protocol_id"):
        if not isinstance(profile.get(key), str) or not 1 <= len(profile[key].strip()) <= 100:
            raise ValueError(f"Set {key} after calibration")
    if not re.fullmatch(r"28-[0-9a-f]{12}", profile.get("temperature_sensor_id", "")):
        raise ValueError("Set the DS18B20 ID from /sys/bus/w1/devices")
    dark, white = profile["rgb_dark"], profile["rgb_white"]
    if len(dark) != 3 or len(white) != 3 or any(
        type(d) is not int or type(w) is not int or not 0 <= d < w < 10240 for d, w in zip(dark, white)
    ):
        raise ValueError("Record three unsaturated dark/white reference channels")
    if type(profile["minimum_clear"]) is not int or not 0 < profile["minimum_clear"] < 10240:
        raise ValueError("Set minimum_clear from an optical chamber validation run")
    if not math.isfinite(profile["neutral_center"]) or not 0 <= profile["neutral_center"] <= 14:
        raise ValueError("Set neutral_center for the sample protocol")
    if not math.isfinite(profile["neutral_tolerance"]) or not 0 <= profile["neutral_tolerance"] < 1:
        raise ValueError("Set neutral_tolerance using measured uncertainty")
    ec_bands = profile.get("ec_bands")
    if ec_bands is not None and (len(ec_bands) != 2 or not 0 <= ec_bands[0] < ec_bands[1] <= 500000):
        raise ValueError("Set two ordered conductivity thresholds")
    previous = -1
    for band in profile["indicator_chart"]:
        if (not previous < band["max_ph"] <= 14 or not 0 <= band["max_ph"] or
                not 1 <= len(band["label"].strip()) <= 50 or not re.fullmatch(r"#[0-9a-fA-F]{6}", band["hex"])):
            raise ValueError("Use ascending pH bounds and valid names/colors for indicator chart")
        previous = band["max_ph"]
    if profile["indicator_chart"] and previous != 14:
        raise ValueError("End the indicator chart at pH 14")


def load_model(path, profile):
    model = config(path)
    if (model.get("format") != 1 or model.get("features") != FEATURES or
            model.get("release_passed") is not True or model.get("data_type") != "measured" or
            model.get("protocol_id") != profile["protocol_id"]):
        raise ValueError("Model must pass the measured-data gate and match the measurement protocol")
    return model


def outputs_for(sensors, profile, model):
    ph = sensors["ph"]
    center, tolerance = profile["neutral_center"], profile["neutral_tolerance"]
    acidity = "Neutral" if abs(ph - center) <= tolerance else ("Acidic" if ph < center else "Alkaline")
    conductivity = None
    if profile["ec_bands"] is not None:
        low, high = profile["ec_bands"]
        conductivity = "Low" if sensors["ec25"] < low else ("Medium" if sensors["ec25"] < high else "High")
    band = next((item for item in profile["indicator_chart"] if ph <= item["max_ph"]), None)
    color = {"label": band["label"], "hex": band["hex"]} if band else None
    label, score, reason = predict(model, feature_vector(sensors)) if model else (UNKNOWN, None, "Identity model inactive")
    return {"acidity": acidity, "conductivity": conductivity, "expectedColor": color, "identity": {
        "label": None if label == UNKNOWN else label, "score": score, "reason": reason,
        "modelVersion": model["model_version"] if model else None,
    }}


def send_pending(queue, endpoint, token):
    for event_id, body in queue.execute("SELECT event_id, body FROM outbox WHERE rejected IS NULL ORDER BY rowid LIMIT 20").fetchall():
        request = Request(endpoint, data=body.encode("utf-8"), method="POST", headers={
            "Content-Type": "application/json", "Authorization": f"Bearer {token}",
        })
        try:
            with urlopen(request, timeout=4) as response:
                if not json.load(response).get("saved"):
                    raise ValueError("Server did not acknowledge the event")
        except HTTPError as error:
            if error.code not in (400, 413, 422):
                print(f"Sync pending: HTTP {error.code}", flush=True)
                break
            with queue:
                queue.execute("UPDATE outbox SET rejected = ? WHERE event_id = ?", (error.code, event_id))
            print(f"Sync rejected event {event_id}: HTTP {error.code}", flush=True)
        except (URLError, OSError, ValueError):
            print("Sync pending: connection or server response unavailable", flush=True)
            break
        else:
            with queue:
                queue.execute("DELETE FROM outbox WHERE event_id = ?", (event_id,))


def lcd_write(display, event):
    if not display:
        return
    sensors = event["sensors"]
    if sensors:
        label = event["outputs"]["identity"]["label"] or event["outputs"]["acidity"]
        first = f'pH{sensors["ph"]:.1f} EC{sensors["ec25"]:.0f}'
        second = label
    else:
        first, second = "Sensor error", "Check sensors"
    try:
        display.cursor_pos = (0, 0)
        display.write_string(first[:16].ljust(16))
        display.cursor_pos = (1, 0)
        display.write_string(second[:16].ljust(16))
    except (OSError, UnicodeError) as failure:
        print(f"LCD unavailable: {failure}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", default="calibration.json")
    parser.add_argument("--model")
    parser.add_argument("--panel-sample", action="store_true", help="Enable identity for a confirmed known-panel sample")
    parser.add_argument("--device", default="ph-pi-2b")
    parser.add_argument("--lcd-address", type=lambda value: int(value, 0))
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--flush-only", action="store_true")
    parser.add_argument("--interval", type=float, default=10)
    parser.add_argument("--queue", default="outbox.sqlite3")
    args = parser.parse_args()
    if (not re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", args.device) or
            not math.isfinite(args.interval) or args.interval < 2):
        parser.error("Use a valid device ID and a sampling interval of at least two seconds")
    url, token = os.environ.get("PH_API_URL"), os.environ.get("PH_INGEST_TOKEN")
    if bool(url) != bool(token):
        parser.error("Set both PH_API_URL and PH_INGEST_TOKEN for synchronization")
    if url and not url.startswith(("https://", "http://localhost:", "http://127.0.0.1:")):
        parser.error("Use HTTPS for cloud sync")
    if args.flush_only and not url:
        parser.error("--flush-only requires the API URL and token")
    queue = sqlite3.connect(args.queue)
    queue.execute("CREATE TABLE IF NOT EXISTS outbox (event_id TEXT PRIMARY KEY, body TEXT NOT NULL, rejected INTEGER)")
    if args.flush_only:
        send_pending(queue, url, token)
        return
    if args.panel_sample and (not args.model or not args.once):
        parser.error("Confirm the known panel per sample with --once --panel-sample --model")
    profile = config(args.profile)
    valid_profile(profile)
    model = load_model(args.model, profile) if args.panel_sample else None
    display = None
    if args.lcd_address is not None:
        from RPLCD.i2c import CharLCD
        try:
            display = CharLCD("PCF8574", address=args.lcd_address, port=1, cols=16, rows=2)
        except OSError as failure:
            print(f"LCD unavailable: {failure}", flush=True)
    hardware = None
    while True:
        event = {
            "deviceId": args.device, "eventId": str(uuid4()), "calibrationId": profile["calibration_id"],
            "state": "measured", "sensors": None, "outputs": None,
        }
        try:
            if hardware is None:
                hardware = Sensors(profile)
            sensors = hardware.read()
        except (OSError, ValueError) as failure:
            if hardware is not None:
                hardware.bus.close()
                hardware = None
            event.update(state="sensor_error", error=(str(failure)[:200] or "Sensor read failed"))
        else:
            event.update(sensors=sensors, outputs=outputs_for(sensors, profile, model))
        event["measuredAt"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        body = json.dumps(event, ensure_ascii=True, allow_nan=False)
        with queue:
            queue.execute("INSERT INTO outbox (event_id, body) VALUES (?, ?)", (event["eventId"], body))
        lcd_write(display, event)
        print(body, flush=True)
        if url:
            send_pending(queue, url, token)
        if args.once:
            return
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
