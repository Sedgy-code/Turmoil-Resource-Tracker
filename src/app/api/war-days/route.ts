import { requireMember } from "@/lib/server/auth";
import { assertSameOrigin } from "@/lib/server/config";
import { errorResponse, privateResponse } from "@/lib/server/errors";
import { warPlanSchema, weekSchema } from "@/lib/server/validation";
import { afterWarPlanChange } from "@/lib/server/spending-order";
import { getWarPlan, saveWarPlan } from "@/lib/server/war-plan-post";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A war's plan (default: the current war): the Fight Days and the vials plan. Every member can see it. */
export async function GET(request: Request) {
  try {
    const week = new URL(request.url).searchParams.get("week");
    return privateResponse(await getWarPlan(await requireMember(), week ? weekSchema.parse(week) : undefined));
  } catch (error) { return errorResponse(error); }
}

/**
 * Admins: save a war's plan: the Fight Days (1–5) or a save week, and the vials plan (required).
 * #war-plan is brought up to date straight away; the response says if Discord didn't take it.
 */
export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    const plan = await saveWarPlan(actor, warPlanSchema.parse(await request.json()));
    // Close the #spending-order posts that no longer fit (Fight Day posts in a save week, or the save week
    // post when it isn't one any more). The plan is saved either way; the job tries again at its next run.
    await afterWarPlanChange().catch((error) => console.error("Spending order posts after a change of plan:", error));
    return privateResponse(plan);
  } catch (error) { return errorResponse(error); }
}
