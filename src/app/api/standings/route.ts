import { requireMember } from "@/lib/server/auth";
import { standingsReport } from "@/lib/server/standings";
import { errorResponse, privateResponse } from "@/lib/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return privateResponse(await standingsReport(await requireMember()));
  } catch (error) { return errorResponse(error); }
}
