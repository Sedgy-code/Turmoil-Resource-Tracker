import { timingSafeMatch } from "@/lib/server/crypto";
import { ApiError, errorResponse, privateResponse } from "@/lib/server/errors";
import { sendWatchMessages } from "@/lib/server/watch-messages";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Called by the Vercel cron in vercel.json (Tuesday 00:15 UTC, as War Day 1 starts); Vercel sends the CRON_SECRET as a bearer token. */
export async function GET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || !timingSafeMatch(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
      throw new ApiError(401, "Scheduled warning messages are not authorized.", "UNAUTHORIZED_JOB");
    }
    return privateResponse(await sendWatchMessages());
  } catch (error) { return errorResponse(error); }
}
