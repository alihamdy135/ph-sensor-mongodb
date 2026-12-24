"""Send manufacturer calibration commands and inspect raw reference measurements."""
import argparse
import json
from sensors import Sensors

parser = argparse.ArgumentParser()
parser.add_argument("--profile", default="calibration.json")
parser.add_argument("channel", choices=["ph", "ec", "rgb", "temperature"])
parser.add_argument("command", nargs="?", default="i")
args = parser.parse_args()
with open(args.profile) as stream:
    sensors = Sensors(json.load(stream))
try:
    if args.channel == "rgb":
        clear, rgb = sensors.color_raw()
        print(json.dumps({"clear": clear, "rgb": rgb}))
    elif args.channel == "temperature":
        print(sensors.temperature())
    else:
        address = sensors.ph_address if args.channel == "ph" else sensors.ec_address
        print(sensors.ezo(address, args.command) or "OK")
finally:
    sensors.bus.close()
