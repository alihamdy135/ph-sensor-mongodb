"""Drivers for Atlas EZO-pH / EZO-EC, DS18B20 and TCS34725."""
import time
from pathlib import Path


class Sensors:
    def __init__(self, profile):
        from smbus2 import SMBus, i2c_msg

        self.profile = profile
        self.bus = SMBus(1)
        self.message = i2c_msg
        self.ph_address = 0x63
        self.ec_address = 0x64
        self.color_address = 0x29
        try:
            if self.bus.read_byte_data(self.color_address, 0x92) not in (0x44, 0x4D):
                raise ValueError("TCS34725 sensor ID mismatch")
            # 24 ms integration, 1x gain. Keep the same settings for references and samples.
            self.bus.write_byte_data(self.color_address, 0x81, 246)
            self.bus.write_byte_data(self.color_address, 0x8F, 0)
            self.bus.write_byte_data(self.color_address, 0x80, 1)
            time.sleep(0.01)
            self.bus.write_byte_data(self.color_address, 0x80, 3)
            time.sleep(0.05)
        except (OSError, ValueError):
            self.bus.close()
            raise

    def ezo(self, address, command):
        self.bus.i2c_rdwr(self.message.write(address, command.encode("ascii")))
        for _ in range(24):
            time.sleep(0.1)
            response = self.message.read(address, 32)
            self.bus.i2c_rdwr(response)
            status, *body = list(response)
            if status == 1:
                return bytes(body).split(b"\0", 1)[0].decode("ascii")
            if status != 254:
                raise ValueError(f"EZO 0x{address:02x} returned status {status}")
        raise ValueError(f"EZO 0x{address:02x} timed out")

    def temperature(self):
        path = Path("/sys/bus/w1/devices") / self.profile["temperature_sensor_id"] / "w1_slave"
        first, second = path.read_text().splitlines()
        if not first.endswith("YES") or "t=" not in second:
            raise ValueError("DS18B20 CRC or temperature read failed")
        value = int(second.rsplit("t=", 1)[1]) / 1000
        if not -10 <= value <= 80:
            raise ValueError("Temperature outside configured instrument range")
        return value

    def color_raw(self):
        if not self.bus.read_byte_data(self.color_address, 0x93) & 1:
            raise ValueError("Color conversion is pending")
        raw = self.bus.read_i2c_block_data(self.color_address, 0xB4, 8)
        clear, *rgb = [int.from_bytes(bytes(raw[index:index + 2]), "little") for index in range(0, 8, 2)]
        if max(clear, *rgb) >= 10240:
            raise ValueError("Color sensor is saturated at current integration time")
        return clear, rgb

    def read(self):
        temp = self.temperature()
        ph = float(self.ezo(self.ph_address, f"RT,{temp:.2f}"))
        conductivity = self.ezo(self.ec_address, f"RT,{temp:.2f}")
        if "," in conductivity:
            raise ValueError("Configure EZO-EC to output conductivity only")
        ec = float(conductivity)
        if not 0 <= ph <= 14 or not 0 <= ec <= 500000:
            raise ValueError("pH or conductivity outside configured instrument range")
        clear, rgb = self.color_raw()
        if clear < self.profile["minimum_clear"]:
            raise ValueError("Color chamber light level is too low")
        channels = [
            round(255 * min(1, max(0, (raw - dark) / (white - dark))))
            for raw, dark, white in zip(rgb, self.profile["rgb_dark"], self.profile["rgb_white"])
        ]
        return {"ph": ph, "ec25": ec, "tempC": temp, "rgb": channels}
