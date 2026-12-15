/**
 * POST /api/rate — the requester's rating of a resolved ticket, from the link in
 * the "How did we do?" e-mail. No sign-in: the signed token in the link is the
 * permission, and it only lets them set the rating of that one entry.
 */
import type { NextRequest } from "next/server";
import { getRecord, writeRecord } from "@/lib/db/workspace";
import { verifyRatingToken } from "@/lib/rating/token";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: unknown; score?: unknown; comment?: unknown } | null;
  const target = verifyRatingToken(String(body?.token ?? ""));
  if (!target) return json({ error: "This rating link is invalid or has expired." }, 400);
  const score = Number(body?.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) return json({ error: "Pick a score from 1 to 5." }, 400);
  const comment = String(body?.comment ?? "").trim().slice(0, 1000);
  try {
    const found = await getRecord(target.workspace, target.recordId);
    if (!found || (found.logKey !== "workItems" && found.logKey !== "bugs")) return json({ error: "This ticket no longer exists." }, 404);
    await writeRecord(target.workspace, {
      ...found.record,
      stakeholderRating: score,
      ratedAt: new Date().toISOString(),
      ratingComment: comment || null,
    });
    return json({ ok: true });
  } catch (err) {
    console.error("[rate]", err);
    return json({ error: "Could not save your rating. Please try again." }, 500);
  }
}
