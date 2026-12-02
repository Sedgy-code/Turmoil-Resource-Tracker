import { requireMember } from "@/lib/server/auth";
import { assertSameOrigin } from "@/lib/server/config";
import { errorResponse, privateResponse } from "@/lib/server/errors";
import { clanDaysSchema, weekSchema } from "@/lib/server/validation";
import { afterWarPlanChange } from "@/lib/server/spending-order";
import { getClanDays, setClanDays } from "@/lib/server/war-days";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The clan days for a war (default: the current war). Every member can see them. */
export async function GET(request: Request) {
  try {
    const week = new URL(request.url).searchParams.get("week");
    return privateResponse(await getClanDays(await requireMember(), week ? weekSchema.parse(week) : undefined));
  } catch (error) { return errorResponse(error); }
}

/** Admins: pick which war days (1–5) the clan spends on, or make the war a save week (nobody spends). */
export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    const plan = await setClanDays(actor, clanDaysSchema.parse(await request.json()));
    // Close the #spending-order posts that no longer fit (clan day posts in a save week, or the save week
    // post when it isn't one any more). The plan is saved either way; the job tries again at its next run.
    await afterWarPlanChange().catch((error) => console.error("Spending order posts after a change of plan:", error));
    return privateResponse(plan);
  } catch (error) { return errorResponse(error); }
}
