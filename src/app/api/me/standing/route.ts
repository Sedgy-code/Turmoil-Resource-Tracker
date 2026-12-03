import { requireMember } from "@/lib/server/auth";
import { errorResponse, privateResponse } from "@/lib/server/errors";
import { myStanding } from "@/lib/server/ranking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The member's own standing for the Turmoil Troublemakers guide (shown on their Me page). */
export async function GET() {
  try { return privateResponse(await myStanding(await requireMember())); }
  catch (error) { return errorResponse(error); }
}
