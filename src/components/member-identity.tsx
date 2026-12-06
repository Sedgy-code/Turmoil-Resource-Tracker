"use client";

import { useEffect, useState } from "react";
import { cosmeticItem, equippedCosmetics } from "@/lib/dew";
import type { Member } from "@/lib/types";
import { SnipeBadge, AwardBadges } from "./recognition";
import { useT } from "@/lib/i18n";
import { LEADERSHIP_TAGS, type LeadershipTitle } from "@/lib/leadership-titles";
import { TROUBLEMAKER_ICON } from "@/lib/troublemakers";

type IdentityMember = Pick<Member, "username" | "avatarUrl" | "badge" | "cosmetics"> & {
  id?: string; holidayUntil?: string | null; leadershipTitle?: LeadershipTitle; troublemaker?: boolean;
};

/**
 * The member's Discord role tags (Leader, Officer, Clan Strategy and Policy Advisor, Troublemaker),
 * each with its Discord role icon. Shown with their name on every page.
 */
export function MemberTags({ member }: { member: IdentityMember }) {
  const t = useT();
  const title = member.leadershipTitle && LEADERSHIP_TAGS[member.leadershipTitle] ? member.leadershipTitle : null;
  if (!title && !member.troublemaker) return null;
  const label = title && ({ LEADER: t("Leader"), OFFICER: t("Officer"), ADVISOR: t("Clan Strategy and Policy Advisor") })[title];
  return (
    <span className="member-tags">
      {title && <span className="member-tag member-tag-lead" title={label!}><img src={LEADERSHIP_TAGS[title].icon} alt="" width={14} height={14} /><span className="member-tag-label">{label}</span></span>}
      {member.troublemaker && <span className="member-tag member-tag-tm" title={t("Troublemaker")}><img src={TROUBLEMAKER_ICON} alt="" width={14} height={14} /><span className="member-tag-label">{t("Troublemaker")}</span></span>}
    </span>
  );
}

/** Cosmetic styles come only from the trusted reward catalog. Snipe attendees also get a 🎯 count. */
export function MemberName({ member, tags = true }: { member: IdentityMember; tags?: boolean }) {
  const t = useT();
  const slots = equippedCosmetics(member);
  const badge = cosmeticItem(slots.badge, "badge");
  const accent = cosmeticItem(slots.accent, "accent");
  return (
    <span className={`member-name${accent?.style ? ` cosmetic-accent-${accent.style}` : ""}`}>
      <span className="member-name-text">{member.username}</span>
      {badge && <span className="member-cosmetic" role="img" title={t(badge.name)} aria-label={t(badge.name)}>{badge.symbol}</span>}
      {member.id && <SnipeBadge memberId={member.id} />}
      {member.id && <AwardBadges memberId={member.id} />}
      {member.holidayUntil && <span className="member-holiday" role="img" title={t("Away until {date}", { date: member.holidayUntil })} aria-label={t("Away until {date}", { date: member.holidayUntil })}>🏖️</span>}
      {tags && <MemberTags member={member} />}
    </span>
  );
}

export function MemberTitle({ member }: { member: IdentityMember }) {
  const t = useT();
  const title = cosmeticItem(equippedCosmetics(member).title, "title");
  return title ? <span className="member-title">{t(title.name)}</span> : null;
}

export function MemberAvatar({ member, small = false }: { member: IdentityMember; small?: boolean }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [member.avatarUrl]);
  // Picture-less avatars take gold or emerald (the crest's colours), picked from the name so it never changes.
  const tone = [...member.username].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 2 ? "emerald" : "gold";
  const frame = cosmeticItem(equippedCosmetics(member).frame, "frame");
  return (
    <span
      className={`avatar${small ? " small" : ""}${frame?.style ? ` cosmetic-frame-${frame.style}` : ""}`}
      style={{ background: `color-mix(in srgb, var(--${tone}) 22%, var(--panel))`, color: `var(--${tone})` }}
      title={frame ? t(frame.name) : undefined}
      aria-hidden="true"
    >
      {member.avatarUrl && !failed ? (
        <img src={member.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : member.username.slice(0, 2).toUpperCase()}
    </span>
  );
}
