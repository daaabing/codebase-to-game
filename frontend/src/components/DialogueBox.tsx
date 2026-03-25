import React, { useState } from "react";
import type { Npc, Quest } from "../types";

interface Props {
  npc: Npc;
  quests: Quest[];
  activeQuestId: string | null;
  onClose: () => void;
  onActivateQuest: (id: string) => void;
}

export default function DialogueBox({ npc, quests, activeQuestId, onClose, onActivateQuest }: Props) {
  const [lineIndex, setLineIndex] = useState(0);
  const lines = [npc.greeting, ...npc.dialogue];

  const advance = () => {
    if (lineIndex < lines.length - 1) {
      setLineIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  return (
    <div style={s.overlay}>
      <div style={s.box}>
        {/* NPC name bar */}
        <div style={s.nameBar}>
          <span style={s.npcName}>{npc.name}</span>
          <span style={s.role}>{npc.role}</span>
          <button style={s.closeBtn} onClick={onClose} title="Close [E]">✕</button>
        </div>

        {/* Dialogue text */}
        <div style={s.textArea}>
          <span style={s.dialogueText}>{lines[lineIndex]}</span>
        </div>

        {/* Navigation */}
        <div style={s.footer}>
          <span style={s.counter}>{lineIndex + 1}/{lines.length}</span>
          <div style={s.btns}>
            {quests.length > 0 && lineIndex === lines.length - 1 && (
              quests.map((q) => (
                <button
                  key={q.id}
                  style={{ ...s.btn, ...s.questBtn, ...(activeQuestId === q.id ? s.questActive : {}) }}
                  onClick={() => onActivateQuest(q.id)}
                >
                  {activeQuestId === q.id ? "✓ Tracking" : `⚔ ${q.title}`}
                </button>
              ))
            )}
            <button style={s.btn} onClick={advance}>
              {lineIndex < lines.length - 1 ? "Next →" : "Farewell"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: "flex",
    alignItems: "flex-end",
    padding: "0 0 16px 0",
    zIndex: 20,
    pointerEvents: "none",
  },
  box: {
    width: "100%",
    background: "#0a0a14ee",
    border: "1px solid #7c83fd44",
    borderRadius: "0 0 0 0",
    fontFamily: "Courier New, monospace",
    pointerEvents: "all",
  },
  nameBar: {
    display: "flex",
    alignItems: "center",
    padding: "8px 12px",
    borderBottom: "1px solid #1e2030",
    gap: 8,
  },
  npcName: {
    fontSize: 12,
    color: "#7c83fd",
    fontWeight: "bold",
    letterSpacing: 1,
  },
  role: {
    fontSize: 9,
    color: "#445566",
    flex: 1,
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#334455",
    fontSize: 12,
    cursor: "pointer",
    padding: "0 4px",
    fontFamily: "Courier New, monospace",
  },
  textArea: {
    padding: "12px 14px",
    minHeight: 56,
  },
  dialogueText: {
    fontSize: 11,
    color: "#ccddee",
    lineHeight: 1.6,
  },
  footer: {
    display: "flex",
    alignItems: "center",
    padding: "6px 12px 10px",
    gap: 8,
  },
  counter: {
    fontSize: 9,
    color: "#334455",
    flex: 1,
  },
  btns: {
    display: "flex",
    gap: 6,
  },
  btn: {
    padding: "4px 10px",
    background: "#1a1a2e",
    border: "1px solid #2a2a4e",
    borderRadius: 3,
    color: "#7c83fd",
    fontSize: 9,
    cursor: "pointer",
    fontFamily: "Courier New, monospace",
    letterSpacing: 0.5,
  },
  questBtn: {
    color: "#ffb347",
    border: "1px solid #ffb34744",
  },
  questActive: {
    color: "#98fb98",
    border: "1px solid #98fb9844",
  },
};
