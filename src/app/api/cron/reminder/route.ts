import { timingSafeMatch } from "@/lib/server/crypto";
import { sendWeeklyReminder } from "@/lib/server/reminders";
import { sendVialsMention } from "@/lib/server/vials-mention";
import { sendWarPlanDms } from "@/lib/server/war-plan-post";
import { ApiError, errorResponse, privateResponse } from "@/lib/server/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Called by the Vercel cron in vercel.json (Monday 12:00 UTC); Vercel sends the CRON_SECRET as a bearer
 * token. The weekly resource reminder, the weekly vials mention (both in #reminders), and a DM to each
 * leader if the war starting tomorrow has no complete plan. Each on its own: one failing never stops the rest.
 */
export async function GET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || !timingSafeMatch(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
      throw new ApiError(401, "Scheduled reminder access is not authorized.", "UNAUTHORIZED_JOB");
    }
    const vials = await sendVialsMention().catch((error) => { console.error("Weekly vials mention:", error); return { posted: false, members: 0, failed: true }; });
    const leaders = await sendWarPlanDms().catch((error) => { console.error("War plan DMs:", error); return { sent: 0, notSent: 0, failed: true }; });
    return privateResponse({ ...await sendWeeklyReminder(), vials, leaders });
  } catch (error) { return errorResponse(error); }
}
