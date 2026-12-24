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
  if (state === "estimated") {
    return sensors && outputs === null && validRaw(sensors.raw, true) &&
      between(sensors.ph, 0, 14) && sensors.ec25 === null &&
      between(sensors.tempC, 0, 100) && sensors.rgb === null;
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

const PAGE_SIZE = 120;
const historyOrder = { measuredAt: -1, _id: -1 };
const sensorFields = {
  ph: ["sensors.ph", "sensors.raw.phVoltage", "number"],
  tempC: ["sensors.tempC", "sensors.raw.ntcVoltage", "number"],
  rgb: ["sensors.rgb", "sensors.raw.colorHz", "array"],
};

export async function GET(request) {
  const before = new URL(request.url).searchParams.get("before");
  const cursor = before?.match(/^(\d{1,13})\|(ph-pi-2b:[0-9a-f-]{36})$/);
  if (before !== null && !cursor) return reply({ error: "Invalid history cursor" }, 400);
  if (!storageConfigured()) return reply({
    mode: "demo",
    readings: demoReadings().filter((event) => event.deviceId === PUBLIC_DEVICE_ID),
    nextCursor: null,
  });
  try {
    const collection = await readings();
    const filter = { deviceId: PUBLIC_DEVICE_ID };
    if (cursor) {
      const measuredAt = new Date(Number(cursor[1]));
      filter.$or = [{ measuredAt: { $lt: measuredAt } }, { measuredAt, _id: { $lt: cursor[2] } }];
    }
    const records = await collection.find(filter).sort(historyOrder).limit(PAGE_SIZE + 1).toArray();
    const page = records.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    const nextCursor = records.length > PAGE_SIZE ? `${last.measuredAt.getTime()}|${last._id}` : null;
    const historyRows = page.map(({ _id, ...event }) => event);
    const latestBySensor = {};
    if (!cursor) {
      await Promise.all(Object.entries(sensorFields).map(async ([key, [calibrated, raw, type]]) => {
        const rawKey = raw.split(".").at(-1);
        const recent = historyRows.find((row) => row.sensors?.[key] != null || row.sensors?.raw?.[rawKey] != null);
        latestBySensor[key] = recent ?? await collection.findOne({
          deviceId: PUBLIC_DEVICE_ID,
          $or: [{ [calibrated]: { $type: type } }, { [raw]: { $type: type } }],
        }, { sort: historyOrder, projection: { _id: 0 } });
      }));
    }
    return reply({ mode: "live", readings: historyRows, nextCursor, latestBySensor });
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
