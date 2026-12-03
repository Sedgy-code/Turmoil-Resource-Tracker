import { ApiError } from "./errors";
import { discordReason, DISCORD_API } from "./spending-order";

/**
 * #war-plan: one post per war, kept up to date by the bot (DISCORD_WAR_PLAN_CHANNEL_ID overrides it).
 * PLACEHOLDER until the channel exists: nothing is sent while it is one.
 */
export const WAR_PLAN_CHANNEL_ID = "PLACEHOLDER_WAR_PLAN";
/**
 * #reminders: the weekly resource reminder, leaders' reminders and the weekly vials mention
 * (DISCORD_REMINDERS_CHANNEL_ID overrides it). PLACEHOLDER until the channel exists.
 */
export const REMINDERS_CHANNEL_ID = "PLACEHOLDER_REMINDERS";

const DISCORD_ID = /^\d{5,25}$/;
const warned = new Set<string>();

/** The channel id, or null (said once in the log) while it's still a placeholder. */
function configured(name: string, value: string): string | null {
  if (DISCORD_ID.test(value)) return value;
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`${name} isn't set yet (still a placeholder), so nothing is posted there.`);
  }
  return null;
}

export function warPlanChannel(): string | null {
  return configured("#war-plan channel", process.env.DISCORD_WAR_PLAN_CHANNEL_ID || WAR_PLAN_CHANNEL_ID);
}

export function remindersChannel(): string | null {
  return configured("#reminders channel", process.env.DISCORD_REMINDERS_CHANNEL_ID || REMINDERS_CHANNEL_ID);
}

const headers = (token: string) => ({ Authorization: `Bot ${token}`, "Content-Type": "application/json" });

/** Posts a message as the site's bot. Throws when Discord doesn't take it. */
export async function botSend(channel: string, body: unknown, token: string, fetcher: typeof fetch): Promise<{ id: string }> {
  const response = await fetcher(`${DISCORD_API}/channels/${channel}/messages`, { method: "POST", headers: headers(token), body: JSON.stringify(body) }).catch(() => null);
  if (!response) throw new ApiError(502, "Discord is temporarily unavailable.", "DISCORD_UNAVAILABLE");
  if (!response.ok) throw new ApiError(502, `Discord did not accept the message (${await discordReason(response)}).`, "DISCORD_POST_FAILED");
  const message = (await response.json().catch(() => null)) as { id?: unknown } | null;
  return { id: String(message?.id ?? "") };
}

/** Edits one of the bot's messages. "gone" when it was deleted (or its channel is gone). */
export async function botEdit(channel: string, messageId: string, body: unknown, token: string, fetcher: typeof fetch): Promise<"ok" | "gone"> {
  const response = await fetcher(`${DISCORD_API}/channels/${channel}/messages/${messageId}`, { method: "PATCH", headers: headers(token), body: JSON.stringify(body) }).catch(() => null);
  if (!response) throw new ApiError(502, "Discord is temporarily unavailable.", "DISCORD_UNAVAILABLE");
  if (response.status === 404) return "gone";
  if (!response.ok) throw new ApiError(502, `Discord did not take the edit (${await discordReason(response)}).`, "DISCORD_POST_FAILED");
  return "ok";
}
