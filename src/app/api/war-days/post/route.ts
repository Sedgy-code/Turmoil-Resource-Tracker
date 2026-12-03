import { requireMember } from "@/lib/server/auth";
import { assertSameOrigin } from "@/lib/server/config";
import { errorResponse, privateResponse } from "@/lib/server/errors";
import { warPlanRetrySchema } from "@/lib/server/validation";
import { retryWarPlanPost } from "@/lib/server/war-plan-post";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admins: Try again, when #war-plan wasn't updated or members weren't pinged after a save. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    const { week } = warPlanRetrySchema.parse(await request.json());
    return privateResponse(await retryWarPlanPost(actor, week));
  } catch (error) { return errorResponse(error); }
}
