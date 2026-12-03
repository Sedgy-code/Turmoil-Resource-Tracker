"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronDown, LoaderCircle, Send } from "lucide-react";
import { GUIDE_CHANNELS, GUIDE_SITE, guideMessages, type DiscordEmbed, type DiscordGuideMessage, type GuideChannel } from "@/lib/discord-guides";
import { localeFor, useLanguage } from "@/lib/i18n";
import type { GuidePostResult, GuidePostsState } from "@/lib/server/discord-guides";
import "./guide-posts.css";

async function request<T>(init?: RequestInit): Promise<T> {
  const response = await fetch("/api/discord/guides", { cache: "no-store", ...init, headers: { "Content-Type": "application/json" } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Something went wrong. Please try again.");
  return result as T;
}

/** The pictures as this Hub serves them, so the preview shows the files that are about to go out. */
const localPicture = (url: string) => (url.startsWith(GUIDE_SITE) ? url.slice(GUIDE_SITE.length) : url);

/** **bold** inside a line, as Discord shows it. */
function inline(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, index) => (part.length > 4 && part.startsWith("**") && part.endsWith("**")
    ? <strong key={index}>{part.slice(2, -2)}</strong>
    : <Fragment key={index}>{part}</Fragment>));
}

/** An embed's text: Discord's bold and ``` code blocks; bullets (•) are plain text in the posts. */
function DiscordMarkdown({ text }: { text: string }) {
  const pieces = text.split("```");
  return <>{pieces.map((piece, index) => (index % 2 === 1
    ? <pre key={index} className="guide-code"><code>{piece.replace(/^\n/, "").replace(/\n$/, "")}</code></pre>
    : <p key={index} className="guide-text">{piece.replace(/^\n/, "").replace(/\n$/, "").split("\n").map((line, row) => <Fragment key={row}>{row > 0 && <br />}{inline(line)}</Fragment>)}</p>))}</>;
}

/** One Discord card: the first embed and, when it has a gallery, the pictures of the embeds sharing its link. */
function EmbedCard({ embeds }: { embeds: DiscordEmbed[] }) {
  const [first] = embeds;
  const pictures = embeds.map((embed) => embed.image?.url).filter((url): url is string => !!url);
  return <div className="guide-embed">
    {first.title && <strong className="guide-embed-title">{first.title}</strong>}
    {first.description && <DiscordMarkdown text={first.description} />}
    {pictures.length > 0 && <div className={`guide-gallery${pictures.length > 1 ? " several" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {pictures.map((url) => <img key={url} src={localPicture(url)} alt={first.title ?? ""} loading="lazy" />)}
    </div>}
    {first.footer && <small className="guide-embed-footer">{first.footer.text}</small>}
  </div>;
}

/** Embeds that share a link show as one card in Discord. */
function cardsOf(message: DiscordGuideMessage): DiscordEmbed[][] {
  const cards: DiscordEmbed[][] = [];
  for (const embed of message.embeds) {
    const last = cards[cards.length - 1];
    if (last && embed.url && last[0].url === embed.url) last.push(embed);
    else cards.push([embed]);
  }
  return cards;
}

function Preview({ channel }: { channel: GuideChannel }) {
  return <div className="guide-discord" lang="en" dir="ltr">
    {guideMessages(channel).map((message, index) => <div key={index} className="guide-message">
      {message.embeds.length > 0 && cardsOf(message).map((embeds, card) => <EmbedCard key={card} embeds={embeds} />)}
    </div>)}
  </div>;
}

function ChannelCard({ channel, info, canPost, busy, failure, onPost }: {
  channel: GuideChannel;
  info: GuidePostsState["channels"][number];
  canPost: boolean;
  busy: boolean;
  failure: string;
  onPost: () => void;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const name = `#${channel.name}`;
  const when = info.postedAt
    ? new Date(info.postedAt).toLocaleDateString(localeFor(language), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "";
  return <section className="panel guide-channel" data-channel={channel.key}>
    <header>
      <h2>{name}</h2>
      <span className={`guide-status ${info.status}`}>
        {t(info.status === "new" ? "Not posted yet" : info.status === "changed" ? "Changed since it was posted" : "Up to date")}
      </span>
    </header>
    {when && <p className="guide-when">{t("Last sent {date}", { date: when })}</p>}
    {info.status === "current"
      ? <button type="button" className="button" disabled><CheckCircle2 size={15} aria-hidden="true" /> {t("Up to date")}</button>
      : <button type="button" className="button primary" disabled={!canPost || busy} onClick={onPost}>
        {busy ? <LoaderCircle size={15} className="spin" /> : <Send size={15} aria-hidden="true" />}
        {t(info.status === "new" ? "Post to #{channel}" : "Update #{channel}", { channel: channel.name })}
      </button>}
    {failure && <p className="guide-error" role="alert">{failure}</p>}
    <button type="button" className="guide-more" aria-expanded={open} onClick={() => setOpen(!open)}>
      <ChevronDown size={14} aria-hidden="true" /> {open ? t("Hide the preview") : t("Show the preview")}
    </button>
    {open && <Preview channel={channel} />}
  </section>;
}

/** Leadership → Discord Posts: #about-us and the guide channels, each with its preview and button. */
export function GuidePosts({ notify }: { notify: (message: string, error?: boolean) => void }) {
  const { t } = useLanguage();
  const [state, setState] = useState<GuidePostsState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    setError("");
    try { setState(await request<GuidePostsState>()); } catch (failure) { setError((failure as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function post(channel: GuideChannel, status: string) {
    const question = status === "new"
      ? t("Post to #{channel} in Discord now, as the Clan Hub bot?", { channel: channel.name })
      : t("Update the Clan Hub bot’s messages in #{channel}? Only its own messages change.", { channel: channel.name });
    if (!window.confirm(question)) return;
    setBusy(channel.key);
    setFailures((current) => ({ ...current, [channel.key]: "" }));
    try {
      const result = await request<GuidePostResult>({ method: "POST", body: JSON.stringify({ channel: channel.key }) });
      setState(result.state);
      notify(result.upToDate ? t("Up to date") : t(status === "new" ? "Posted to #{channel}." : "Updated #{channel}.", { channel: channel.name }));
    } catch (failure) {
      const message = t((failure as Error).message);
      setFailures((current) => ({ ...current, [channel.key]: message }));
      notify(message, true);
    } finally { setBusy(null); }
  }

  if (!state) return <section className="panel war-empty">{error
    ? <><p>{t(error)}</p><button className="button primary" onClick={() => void load()}>{t("Try again")}</button></>
    : <LoaderCircle size={22} className="spin" />}</section>;
  return <div className="guide-posts">
    <section className="panel guide-intro">
      <p>{t("The Clan Hub’s bot posts these. Check the preview, then press the button. Sapphire’s old posts aren’t touched: delete them by hand once the new ones are up.")}</p>
      {state.demo
        ? <p className="guide-note">{t("Demo mode: nothing is sent to Discord.")}</p>
        : !state.canPost && <p className="guide-note">{t("Only the clan owner can post these. You can still check the previews.")}</p>}
    </section>
    {GUIDE_CHANNELS.map((channel) => {
      const info = state.channels.find((entry) => entry.key === channel.key);
      return info && <ChannelCard key={channel.key} channel={channel} info={info} canPost={state.canPost}
        busy={busy === channel.key} failure={failures[channel.key] ?? ""} onPost={() => void post(channel, info.status)} />;
    })}
  </div>;
}
