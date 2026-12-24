#!/usr/bin/env bash
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run with sudo: sudo bash pi_scripts/install_pi_agent.sh" >&2
  exit 1
fi

PI_USER="${SUDO_USER:-phwom}"
id "${PI_USER}" >/dev/null 2>&1 || { echo "User not found: ${PI_USER}" >&2; exit 1; }
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="/opt/ph-sensor/pi"
CONFIG_DIR="/etc/ph-sensor"
STATE_DIR="/var/lib/ph-sensor"

apt-get update
apt-get install -y python3-venv python3-rpi-lgpio i2c-tools

install -d -o root -g "${PI_USER}" -m 0750 "${CONFIG_DIR}"
install -d -o "${PI_USER}" -g "${PI_USER}" -m 0750 "${STATE_DIR}"
install -d -o root -g root -m 0755 "${APP_DIR}"
install -m 0644 "${REPO_DIR}/pi_scripts/agent.py" "${APP_DIR}/agent.py"
install -m 0644 "${REPO_DIR}/pi_scripts/sensors.py" "${APP_DIR}/sensors.py"
install -m 0644 "${REPO_DIR}/pi_scripts/requirements.txt" "${APP_DIR}/requirements.txt"

if [[ ! -f "${CONFIG_DIR}/calibration.json" ]]; then
  install -m 0640 -o root -g "${PI_USER}" "${REPO_DIR}/pi_scripts/calibration.example.json" "${CONFIG_DIR}/calibration.json"
fi
if [[ ! -f "${CONFIG_DIR}/agent.env" ]]; then
  install -m 0640 -o root -g "${PI_USER}" "${REPO_DIR}/pi_scripts/agent.env.example" "${CONFIG_DIR}/agent.env"
fi

python3 -m venv --system-site-packages "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/pip" install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install -r "${APP_DIR}/requirements.txt"
usermod -aG i2c,gpio "${PI_USER}"

install -m 0644 "${REPO_DIR}/pi_scripts/ph-sensor-agent.service" /etc/systemd/system/ph-sensor-agent.service
sed -i "s/^User=phwom$/User=${PI_USER}/" /etc/systemd/system/ph-sensor-agent.service
systemctl daemon-reload

echo
echo "Installed. Edit these two files before starting the service:"
echo "  sudo nano /etc/ph-sensor/agent.env"
echo "  sudo nano /etc/ph-sensor/calibration.json"
echo
echo "Then reboot once for i2c/gpio group membership and enable automatic start:"
echo "  sudo systemctl enable --now ph-sensor-agent"
echo "  sudo systemctl status ph-sensor-agent"
echo "  sudo journalctl -u ph-sensor-agent -f"
