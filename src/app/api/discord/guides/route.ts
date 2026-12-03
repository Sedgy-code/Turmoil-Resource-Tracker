import { z } from "zod";
import { requireMember } from "@/lib/server/auth";
import { assertSameOrigin } from "@/lib/server/config";
import { loadGuidePosts, postGuideChannel } from "@/lib/server/discord-guides";
import { errorResponse, privateResponse } from "@/lib/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Posting a channel's messages one after another can take a few seconds.
export const maxDuration = 60;

const postSchema = z.object({ channel: z.enum(["aboutUs", "ascension", "forge", "game", "rewards"]) }).strict();

/** Leaders: the #about-us and guide posts, and whether each is posted, changed or up to date. */
export async function GET() {
  try {
    return privateResponse(await loadGuidePosts(await requireMember()));
  } catch (error) {
    return errorResponse(error);
  }
}

/** The clan owner: post one channel's messages, or bring them up to date. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireMember();
    return privateResponse(await postGuideChannel(actor, postSchema.parse(await request.json()).channel));
  } catch (error) {
    return errorResponse(error);
  }
}
