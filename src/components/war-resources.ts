import type { ComponentType } from "react";
import type { ResourceKey } from "@/lib/resources";
import { EggIcon, HammerIcon, HorseshoeIcon, KeyIcon, TicketIcon } from "./resource-icons";

type Icon = ComponentType<{
  size?: number;
  className?: string;
  strokeWidth?: number;
}>;
/** Resources with war points on the dashboard (Clan Tech Vials, stored as "potions", are tracked only). */
type GuidedResource = Exclude<ResourceKey, "potions">;
export const essentials: {
  key: GuidedResource;
  icon: Icon;
  label: string;
  color: string;
}[] = [
  // Colours as in the game: green skills, gold keys, purple mounts, icy hammers.
  { key: "skillTickets", icon: TicketIcon, label: "Skill Tickets", color: "green" },
  { key: "mountKeys", icon: KeyIcon, label: "Mount Keys", color: "gold" },
  {
    key: "mountsToMerge",
    icon: HorseshoeIcon,
    label: "Mounts to Merge",
    color: "purple",
  },
  { key: "hammers", icon: HammerIcon, label: "Hammers", color: "ice" },
];
/** The Clan page's cards, in the leaders' order: Hammers, Skill Tickets, Total eggs/pets, Mount Keys, Mounts to Merge. */
export const dashboardResources = (["hammers", "skillTickets", "eggsPetsTotal", "mountKeys", "mountsToMerge"] as const).map((key) =>
  key === "eggsPetsTotal"
    ? { key, icon: EggIcon, label: "Total eggs/pets", color: "eggs" }
    : essentials.find((item) => item.key === key)!,
) satisfies typeof essentials;
