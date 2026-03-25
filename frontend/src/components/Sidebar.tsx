import React, { useState } from "react";
import type { World, Npc } from "../types";
import DialogueBox from "./DialogueBox";

interface Props {
  world: World;
  activeNpc: Npc | null;
  activeQuest: string | null;
  onCloseDialogue: () => void;
  onActivateQuest: (id: string) => void;
}

type Tab = "quests" | "timeline" | "ghosts";

export default function Sidebar({ world, activeNpc, activeQuest, onCloseDialogue, onActivateQuest }: Props) {
  const [tab, setTab] = useState<Tab>("quests");

  return (
    <div style={s.sidebar}>
      {/* Header */}
      <div style={s.header}>
        <div style={s.title}>{world.title}</div>
        <div style={s.subtitle}>{world.map.zones.length} zones · {world.npcs.length} NPCs</div>
      </div>

      {/* Active dialogue overlay */}
      {activeNpc && (
        <DialogueBox
          npc={activeNpc}
          quests={world.quests.filter((q) => q.giver === activeNpc.id)}
          activeQuestId={activeQuest}
          onClose={onCloseDialogue}
          onActivateQuest={onActivateQuest}
        />
      )}

      {/* Tabs */}
      <div style={s.tabs}>
        {(["quests", "timeline", "ghosts"] as Tab[]).map((t) => (
          <button
            key={t}
            style={{ ...s.tab, ...(tab === t ? s.tabActive : {}) }}
            onClick={() => setTab(t)}
          >
            {t === "quests" ? "⚔ Quests" : t === "timeline" ? "📜 History" : "👻 Ghosts"}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={s.content}>
        {tab === "quests" && <QuestsTab world={world} activeQuestId={activeQuest} onActivateQuest={onActivateQuest} />}
        {tab === "timeline" && <TimelineTab world={world} />}
        {tab === "ghosts" && <GhostsTab world={world} />}
      </div>

      {/* Zone list */}
      <div style={s.zones}>
        <div style={s.sectionTitle}>ZONES</div>
        {world.map.zones.map((zone) => (
          <div key={zone.id} style={s.zoneItem}>
            <span style={{ ...s.zoneDot, background: zone.color || "#556677" }} />
            <span style={s.zoneName}>{zone.name}</span>
            <span style={s.zoneTheme}>{zone.theme}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuestsTab({ world, activeQuestId, onActivateQuest }: {
  world: World;
  activeQuestId: string | null;
  onActivateQuest: (id: string) => void;
}) {
  if (!world.quests.length) return <Empty text="No quests yet. Talk to NPCs." />;
  return (
    <div>
      {world.quests.map((quest) => (
        <div
          key={quest.id}
          style={{ ...s.questItem, ...(activeQuestId === quest.id ? s.questActive : {}) }}
          onClick={() => onActivateQuest(quest.id)}
        >
          <div style={s.questTitle}>{quest.title}</div>
          <div style={s.questDesc}>{quest.description}</div>
          {activeQuestId === quest.id && (
            <div style={s.questSteps}>
              {quest.steps.map((step, i) => (
                <div key={i} style={s.step}>· {step}</div>
              ))}
              <div style={{ ...s.step, color: "#ffd700", marginTop: 4 }}>
                ★ {quest.reward}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TimelineTab({ world }: { world: World }) {
  if (!world.timeline.length) return <Empty text="No timeline events found." />;

  const fmt = (ts: number) => {
    const d = new Date(ts * 1000);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
  };

  const typeColor: Record<string, string> = {
    merge:   "#7c83fd",
    feature: "#98fb98",
    fix:     "#ffb347",
    revert:  "#ff6b6b",
    other:   "#888",
  };

  return (
    <div style={s.timeline}>
      {world.timeline.slice(0, 30).map((entry) => (
        <div key={entry.sha} style={s.timelineItem}>
          <span style={{ ...s.timelineDot, color: typeColor[entry.type] ?? "#888" }}>●</span>
          <div style={s.timelineContent}>
            <div style={s.timelineMsg}>{entry.message.slice(0, 60)}{entry.message.length > 60 ? "…" : ""}</div>
            <div style={s.timelineMeta}>
              <span style={{ color: "#888" }}>{entry.author}</span>
              <span style={{ color: "#556677", marginLeft: 8 }}>{fmt(entry.timestamp)}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function GhostsTab({ world }: { world: World }) {
  if (!world.ghosts.length) return <Empty text="No deleted files found. Clean repo!" />;
  return (
    <div>
      {world.ghosts.map((ghost) => (
        <div key={ghost.id} style={s.ghostItem}>
          <div style={s.ghostName}>†{ghost.name}</div>
          <div style={s.ghostLament}>"{ghost.lament}"</div>
          <div style={s.ghostMeta}>last by {ghost.lastAuthor}</div>
        </div>
      ))}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div style={s.empty}>{text}</div>;
}

const s: Record<string, React.CSSProperties> = {
  sidebar: {
    width: 320,
    height: "100vh",
    background: "#0e0e18",
    borderLeft: "1px solid #1e2030",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    fontFamily: "Courier New, monospace",
  },
  header: {
    padding: "16px 16px 12px",
    borderBottom: "1px solid #1e2030",
    flexShrink: 0,
  },
  title: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#7c83fd",
    letterSpacing: 1,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 10,
    color: "#556677",
  },
  tabs: {
    display: "flex",
    borderBottom: "1px solid #1e2030",
    flexShrink: 0,
  },
  tab: {
    flex: 1,
    padding: "8px 4px",
    background: "transparent",
    border: "none",
    borderBottom: "2px solid transparent",
    color: "#556677",
    fontSize: 10,
    fontFamily: "Courier New, monospace",
    cursor: "pointer",
    letterSpacing: 0.5,
  },
  tabActive: {
    color: "#7c83fd",
    borderBottom: "2px solid #7c83fd",
  },
  content: {
    flex: 1,
    overflowY: "auto",
    padding: 12,
  },
  zones: {
    padding: "10px 12px",
    borderTop: "1px solid #1e2030",
    flexShrink: 0,
    maxHeight: 140,
    overflowY: "auto",
  },
  sectionTitle: {
    fontSize: 9,
    color: "#334455",
    letterSpacing: 2,
    marginBottom: 6,
  },
  zoneItem: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "2px 0",
  },
  zoneDot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    flexShrink: 0,
  },
  zoneName: {
    fontSize: 10,
    color: "#99aabb",
    flex: 1,
  },
  zoneTheme: {
    fontSize: 9,
    color: "#445566",
  },
  questItem: {
    padding: "8px 10px",
    marginBottom: 6,
    border: "1px solid #1e2030",
    borderRadius: 4,
    cursor: "pointer",
    transition: "border-color 0.15s",
  },
  questActive: {
    border: "1px solid #7c83fd44",
    background: "#7c83fd08",
  },
  questTitle: {
    fontSize: 11,
    color: "#ccddee",
    marginBottom: 2,
  },
  questDesc: {
    fontSize: 9,
    color: "#556677",
    lineHeight: 1.4,
  },
  questSteps: {
    marginTop: 8,
  },
  step: {
    fontSize: 9,
    color: "#88aabb",
    lineHeight: 1.6,
  },
  timeline: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  timelineItem: {
    display: "flex",
    gap: 6,
    alignItems: "flex-start",
  },
  timelineDot: {
    fontSize: 8,
    flexShrink: 0,
    marginTop: 2,
  },
  timelineContent: {
    flex: 1,
  },
  timelineMsg: {
    fontSize: 9,
    color: "#99aabb",
    lineHeight: 1.4,
    wordBreak: "break-word",
  },
  timelineMeta: {
    fontSize: 8,
    marginTop: 1,
  },
  ghostItem: {
    padding: "8px 10px",
    marginBottom: 6,
    border: "1px solid #88ccff22",
    borderRadius: 4,
    background: "#88ccff04",
  },
  ghostName: {
    fontSize: 11,
    color: "#88ccff",
    marginBottom: 3,
  },
  ghostLament: {
    fontSize: 9,
    color: "#557788",
    fontStyle: "italic",
    lineHeight: 1.4,
    marginBottom: 3,
  },
  ghostMeta: {
    fontSize: 8,
    color: "#334455",
  },
  empty: {
    color: "#334455",
    fontSize: 10,
    padding: "16px 0",
    textAlign: "center",
  },
};
