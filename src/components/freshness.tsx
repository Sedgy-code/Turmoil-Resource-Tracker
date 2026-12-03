"use client";

import { useT, type Translate } from "@/lib/i18n";

/** How long ago a member last saved, and a coloured dot for how fresh that is. */
export function ago(date: string | null, t: Translate) {
  if (!date) return t("Not yet updated");
  const minutes = Math.max(
    0,
    Math.round((Date.now() - new Date(date).getTime()) / 60000),
  );
  if (minutes < 1) return t("Just now");
  if (minutes < 60) return t("{count}m ago", { count: minutes });
  if (minutes < 1440) return t("{count}h ago", { count: Math.floor(minutes / 60) });
  return t("{count}d ago", { count: Math.floor(minutes / 1440) });
}
function freshness(date: string | null) {
  if (!date) return { color: "stale", label: "Never updated" };
  const elapsed = Math.max(0, Date.now() - new Date(date).getTime());
  if (elapsed < 24 * 60 * 60 * 1000) return { color: "fresh", label: "Updated under 24 hours ago" };
  if (elapsed < 7 * 24 * 60 * 60 * 1000) return { color: "aging", label: "Updated 1–7 days ago" };
  return { color: "stale", label: "Updated a week ago or longer" };
}
export function Freshness({ date }: { date: string | null }) {
  const t = useT();
  const status = freshness(date);
  return <span className={`freshness ${status.color}`} title={t(status.label)}><i aria-hidden="true" />{date ? ago(date, t) : t("Never updated")}</span>;
}
