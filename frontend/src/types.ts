export interface Zone {
  id: string;
  name: string;
  theme: string;
  color: string;
  description: string;
}

export interface Npc {
  id: string;
  name: string;
  role: string;
  zone: string;
  sprite: string;
  greeting: string;
  dialogue: string[];
  quest?: string;
}

export interface Ghost {
  id: string;
  name: string;
  file: string;
  lastAuthor: string;
  deletedAt: number;
  lament: string;
}

export interface Enemy {
  id: string;
  name: string;
  type: "bug" | "revert" | "debt";
  zone: string;
  hp: number;
  description: string;
}

export interface Quest {
  id: string;
  title: string;
  description: string;
  giver: string;
  steps: string[];
  reward: string;
}

export interface TimelineEntry {
  sha: string;
  message: string;
  author: string;
  timestamp: number;
  type: "merge" | "feature" | "fix" | "revert" | "other";
}

export interface World {
  title: string;
  map: {
    zones: Zone[];
    width: number;
    height: number;
    layout: "auto";
  };
  npcs: Npc[];
  ghosts: Ghost[];
  enemies: Enemy[];
  quests: Quest[];
  timeline: TimelineEntry[];
}
