import {
  BookOpenIcon,
  BookmarkIcon,
  Building2Icon,
  ClapperboardIcon,
  Disc3Icon,
  DiscIcon,
  Gamepad2Icon,
  LightbulbIcon,
  ListTreeIcon,
  type LucideIcon,
  MusicIcon,
  OrbitIcon,
  PaletteIcon,
  PodcastIcon,
  Repeat2Icon,
  ShapesIcon,
  TvIcon,
  UserIcon,
  UsersIcon,
} from "lucide-react";

import type { NodeType } from "@/lib/graph/node-types";

const ICONS: Record<NodeType, LucideIcon> = {
  film: ClapperboardIcon,
  tv: TvIcon,
  game: Gamepad2Icon,
  book: BookOpenIcon,
  album: Disc3Icon,
  track: MusicIcon,
  podcast: PodcastIcon,
  person: UserIcon,
  group: UsersIcon,
  studio: Building2Icon,
  label: DiscIcon,
  theme: LightbulbIcon,
  trope: Repeat2Icon,
  tone: PaletteIcon,
  universe: OrbitIcon,
  genre: ShapesIcon,
  subgenre: ListTreeIcon,
  moment: BookmarkIcon,
};

/** A node type's icon. It's decorative: the type's label is always shown beside it. */
export function NodeTypeIcon({ type, className }: { type: NodeType; className?: string }) {
  const Icon = ICONS[type];
  return <Icon aria-hidden="true" className={className} />;
}
