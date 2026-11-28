import { createHash, timingSafeEqual } from "node:crypto";
import { demoReadings } from "../../../lib/demo";
import { readings, storageConfigured } from "../../../lib/readings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function authorized(request, name) {
  const expected = process.env[name];
  const received = request.headers.get("authorization");
  if (!expected || !received) return false;
  const hash = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(received), hash(`Bearer ${expected}`));
}

const validText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const optionalText = (value, max) => value === null || validText(value, max);

function validRaw(raw, allowMissing = false) {
  if (!raw) return false;
  const { phVoltage, ntcVoltage, colorHz } = raw;
  const validVoltage = (value) => between(value, 0, 3.3) || (allowMissing && value === null);
  const validColor = Array.isArray(colorHz) && colorHz.length === 3 &&
    colorHz.every((value) => between(value, 0, 12000));
  return validVoltage(phVoltage) && validVoltage(ntcVoltage) &&
    (validColor || (allowMissing && colorHz === null)) &&
    !(phVoltage === null && ntcVoltage === null && colorHz === null);
}

function validEvent(event) {
  const { eventId, deviceId, measuredAt, state, sensors, outputs, calibrationId, error } = event ?? {};
  if (typeof eventId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(eventId) ||
    typeof deviceId !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(deviceId) ||
    typeof measuredAt !== "string" || measuredAt.length > 35 ||
    !measuredAt.endsWith("Z") || !between(Date.parse(measuredAt), 0, Date.now() + 300000) ||
    !optionalText(calibrationId, 100)) return false;
  if (state === "sensor_error") return sensors === null && outputs === null && validText(error, 200);
  if (state === "calibrating") {
    return sensors && outputs === null && validRaw(sensors.raw, true) &&
      sensors.ph === null && sensors.ec25 === null && sensors.tempC === null && sensors.rgb === null;
  }
  if (state !== "measured" || !sensors || !outputs || !calibrationId) return false;
  const { ph, ec25, tempC, rgb, raw } = sensors;
  const { acidity, conductivity, expectedColor, identity } = outputs;
  return between(ph, 0, 14) && (ec25 === null || between(ec25, 0, 500000)) &&
    between(tempC, -10, 80) && Array.isArray(rgb) && rgb.length === 3 &&
    rgb.every((value) => Number.isInteger(value) && between(value, 0, 255)) && validRaw(raw) &&
    ["Acidic", "Neutral", "Alkaline"].includes(acidity) &&
    (conductivity === null || ["Low", "Medium", "High"].includes(conductivity)) &&
    (expectedColor === null || (validText(expectedColor.label, 50) && /^#[0-9a-f]{6}$/i.test(expectedColor.hex))) &&
    identity && optionalText(identity.label, 80) && validText(identity.reason, 100) &&
    (identity.score === null || between(identity.score, 0, 1)) && optionalText(identity.modelVersion, 100);
}

const PUBLIC_DEVICE_ID = "ph-pi-2b";

export async function GET() {
  // Public read-only access is scoped to the project's configured Pi. POST still requires INGEST_TOKEN.
  if (!storageConfigured()) return reply({
    mode: "demo",
    readings: demoReadings().filter((event) => event.deviceId === PUBLIC_DEVICE_ID),
  });
  try {
    const collection = await readings();
    const rows = await collection.find({ deviceId: PUBLIC_DEVICE_ID }, { projection: { _id: 0 } })
      .sort({ measuredAt: -1, receivedAt: -1 }).limit(120).toArray();
    return reply({ mode: "live", readings: rows });
  } catch (error) {
    console.error("Reading query failed", error.code);
    return reply({ mode: "live", error: "Storage unavailable" }, 503);
  }
}

export async function POST(request) {
  if (!storageConfigured() || !process.env.INGEST_TOKEN) return reply({ error: "Live ingestion is disabled" }, 503);
  if (!authorized(request, "INGEST_TOKEN")) return reply({ error: "Unauthorized" }, 401);
  if (Number(request.headers.get("content-length")) > 8192) return reply({ error: "Payload too large" }, 413);
  let event;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > 8192) return reply({ error: "Payload too large" }, 413);
    event = JSON.parse(body);
  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
  if (!validEvent(event)) return reply({ error: "Invalid reading" }, 422);
  try {
    const collection = await readings();
    const { deviceId, eventId, calibrationId, measuredAt, state, sensors, outputs, error } = event;
    await collection.insertOne({
      _id: `${deviceId}:${eventId.toLowerCase()}`, deviceId, eventId, calibrationId,
      measuredAt: new Date(measuredAt), receivedAt: new Date(), state, sensors, outputs,
      ...(state === "sensor_error" ? { error } : {}),
    });
    return reply({ saved: true, duplicate: false }, 201);
  } catch (error) {
    if (error.code === 11000) return reply({ saved: true, duplicate: true });
    console.error("Reading insert failed", error.code);
    return reply({ error: "Storage unavailable" }, 503);
  }
}
