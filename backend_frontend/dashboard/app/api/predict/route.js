import { screenCompounds } from "../../../lib/compound-screening.mjs";

export const runtime = "nodejs";

export async function POST(request) {
  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON object." }, { status: 400 });
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Send a JSON object." }, { status: 400 });
  }
  try {
    return Response.json(screenCompounds(input));
  } catch (error) {
    if (error instanceof RangeError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    console.error("Prediction failed", error);
    return Response.json({ error: "Prediction is temporarily unavailable." }, { status: 503 });
  }
}
