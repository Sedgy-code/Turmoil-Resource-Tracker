import { requireMember } from "@/lib/server/auth";
import { assertSameOrigin } from "@/lib/server/config";
import { errorResponse, privateResponse } from "@/lib/server/errors";
import { addSpendReport, removeSpendReport, spendReports } from "@/lib/server/spend-reports";
import { spendReportRemoveSchema, spendReportSchema } from "@/lib/server/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** This war's Spending Order reports: every member sees them. */
export async function GET() {
  try {
    return privateResponse(await spendReports(await requireMember()));
  } catch (error) { return errorResponse(error); }
}

/** Leaders report a member for spending out of turn or early without asking. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    return privateResponse(await addSpendReport(actor, spendReportSchema.parse(await request.json())));
  } catch (error) { return errorResponse(error); }
}

/** Leaders take a report back. */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    return privateResponse(await removeSpendReport(actor, spendReportRemoveSchema.parse(await request.json()).id));
  } catch (error) { return errorResponse(error); }
}
