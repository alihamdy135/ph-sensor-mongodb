"""Append one labeled, calibrated sample from agent.py --once to a lab CSV."""
import argparse
import csv
import fcntl
import json
import math
from pathlib import Path
import sys

from model import FEATURES, feature_vector

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
parser.add_argument("--profile", default="calibration.json", type=Path)
parser.add_argument("--sample-id", required=True)
parser.add_argument("--session-id", required=True)
parser.add_argument("--compound", required=True)
parser.add_argument("--mmol-l", required=True, type=float)
args = parser.parse_args()
if not math.isfinite(args.mmol_l) or args.mmol_l < 0:
    parser.error("Concentration must be finite and nonnegative")
if any(not value.strip() for value in [args.sample_id, args.session_id, args.compound]):
    parser.error("IDs and compound label are required")
try:
    event = json.loads(sys.stdin.readline())
except json.JSONDecodeError:
    parser.error("Pipe the JSON output of agent.py --once to this command")
profile = json.loads(args.profile.read_text())
if event.get("state") != "measured" or event.get("calibrationId") != profile["calibration_id"]:
    parser.error("No measured event with the selected calibration was received")
row = [args.sample_id, args.session_id, profile["protocol_id"], event["calibrationId"],
       event["measuredAt"], args.compound, args.mmol_l, *feature_vector(event["sensors"])]
header = ["sample_id", "session_id", "protocol_id", "calibration_id", "timestamp_utc",
          "compound_name", "concentration_mmol_l", *FEATURES]
with args.output.open("a+", newline="") as stream:
    fcntl.flock(stream, fcntl.LOCK_EX)
    stream.seek(0)
    reader = csv.reader(stream)
    existing_header = next(reader, None)
    if existing_header is not None and existing_header != header:
        parser.error("Existing CSV columns do not match the collection schema")
    if any(record and record[0] == args.sample_id for record in reader):
        parser.error("Sample ID already exists in the output file")
    writer = csv.writer(stream)
    if existing_header is None:
        writer.writerow(header)
    writer.writerow(row)
