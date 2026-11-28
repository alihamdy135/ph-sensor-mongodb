"""ADS1115 pH/10k NTC input and TCS3200-style color board drivers.

The photographed color board is treated as a TCS3200/GY-31 frequency-output module.
All GPIO inputs must stay at 3.3 V or below.
"""
import math
import time


class Sensors:
    def __init__(self, profile):
        import RPi.GPIO as GPIO
        from smbus2 import SMBus

        self.GPIO = GPIO
        self.profile = profile
        self.bus = SMBus(1)
        self.adc_address = int(profile.get("ads1115_address", "0x48"), 0)
        self.pins = profile.get("tcs3200_pins", {})
        self.color_pins = {
            "s0": int(self.pins.get("s0_bcm", 17)),
            "s1": int(self.pins.get("s1_bcm", 27)),
            "s2": int(self.pins.get("s2_bcm", 22)),
            "s3": int(self.pins.get("s3_bcm", 23)),
            "out": int(self.pins.get("out_bcm", 24)),
        }
        self.gpio_ready = False
        try:
            GPIO.setmode(GPIO.BCM)
            GPIO.setup(self.color_pins["s0"], GPIO.OUT, initial=GPIO.LOW)
            GPIO.setup(self.color_pins["s1"], GPIO.OUT, initial=GPIO.HIGH)
            GPIO.setup(self.color_pins["s2"], GPIO.OUT, initial=GPIO.LOW)
            GPIO.setup(self.color_pins["s3"], GPIO.OUT, initial=GPIO.LOW)
            GPIO.setup(self.color_pins["out"], GPIO.IN, pull_up_down=GPIO.PUD_DOWN)
            self.gpio_ready = True
        except (OSError, ValueError):
            self.close()
            raise

    def adc_voltage(self, channel):
        if channel not in range(4):
            raise ValueError("ADS1115 channel must be A0 through A3")
        mux = 4 + channel
        # Single shot, AINx-to-GND, +/-4.096 V range, 128 samples/s.
        # The ADS1115 supply is 3.3 V; its inputs still must remain <= 3.3 V.
        config = 0x8000 | (mux << 12) | 0x0200 | 0x0100 | (4 << 5) | 0x0003
        self.bus.write_i2c_block_data(self.adc_address, 0x01, [(config >> 8) & 0xFF, config & 0xFF])
        time.sleep(0.012)
        raw = self.bus.read_i2c_block_data(self.adc_address, 0x00, 2)
        value = (raw[0] << 8) | raw[1]
        if value & 0x8000:
            value -= 0x10000
        voltage = value * 4.096 / 32768.0
        if voltage < 0:
            raise ValueError(f"ADS1115 A{channel} returned a negative voltage")
        if voltage > 3.25:
            raise ValueError(f"ADS1115 A{channel} is above 3.25 V; power off and check the input divider")
        return voltage

    def color_frequency(self, s2, s3):
        gpio = self.GPIO
        gpio.output(self.color_pins["s2"], s2)
        gpio.output(self.color_pins["s3"], s3)
        time.sleep(float(self.profile.get("color_settle_seconds", 0.05)))
        count = [0]

        def pulse(_channel):
            count[0] += 1

        pin = self.color_pins["out"]
        gpio.add_event_detect(pin, gpio.FALLING, callback=pulse)
        duration = float(self.profile.get("color_integration_seconds", 0.2))
        try:
            start = time.monotonic()
            time.sleep(duration)
            elapsed = time.monotonic() - start
        finally:
            gpio.remove_event_detect(pin)
        frequency = count[0] / elapsed
        if not math.isfinite(frequency) or frequency > 12000:
            raise ValueError("TCS3200 output is outside the configured 2% frequency range")
        return frequency

    def color_frequencies(self):
        # S2/S3 filter selections: red=LOW/LOW, green=HIGH/HIGH,
        # blue=LOW/HIGH on the TCS3200.
        gpio = self.GPIO
        low, high = gpio.LOW, gpio.HIGH
        return [
            self.color_frequency(low, low),
            self.color_frequency(high, high),
            self.color_frequency(low, high),
        ]

    def read_raw(self):
        raw = {"phVoltage": None, "ntcVoltage": None, "colorHz": None}
        for field, setting, default in (
            ("phVoltage", "ph_channel", 0),
            ("ntcVoltage", "ntc_channel", 1),
        ):
            channel = self.profile.get(setting, default)
            if channel is None:
                continue
            try:
                raw[field] = round(self.adc_voltage(int(channel)), 5)
            except (OSError, ValueError) as failure:
                print(f"{field} unavailable: {failure}", flush=True)
        try:
            raw["colorHz"] = [round(value, 1) for value in self.color_frequencies()]
        except (OSError, ValueError, RuntimeError) as failure:
            print(f"colorHz unavailable: {failure}", flush=True)
        if all(value is None for value in raw.values()):
            raise ValueError("No sensor inputs available; check the Pi service logs")
        return raw

    def close(self):
        try:
            self.bus.close()
        except (AttributeError, OSError):
            pass
        if getattr(self, "gpio_ready", False):
            self.GPIO.cleanup(list(self.color_pins.values()))
            self.gpio_ready = False
