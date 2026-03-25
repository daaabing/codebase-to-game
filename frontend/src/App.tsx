import React, { useEffect, useRef, useState } from "react";
import type { World, Npc } from "./types";
import { eventBridge } from "./game/EventBridge";
import Sidebar from "./components/Sidebar";

const CANVAS_ID = "phaser-canvas";

export default function App() {
  const [world, setWorld] = useState<World | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeNpc, setActiveNpc] = useState<Npc | null>(null);
  const [activeQuest, setActiveQuest] = useState<string | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Fetch world data
  useEffect(() => {
    fetch("/api/world")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: World) => setWorld(data))
      .catch((e) => setError(e.message));
  }, []);

  // Boot Phaser once world is loaded
  useEffect(() => {
    if (!world || gameRef.current) return;

    // Lazy-import Phaser to avoid loading it before we need it
    import("phaser").then((PhaserModule) => {
      const Phaser = PhaserModule.default;
      import("./game/GameScene").then(({ GameScene }) => {
        const scene = new GameScene(world);

        gameRef.current = new Phaser.Game({
          type: Phaser.AUTO,
          parent: CANVAS_ID,
          width: window.innerWidth - 320,
          height: window.innerHeight,
          backgroundColor: "#1a1a2e",
          scene: [scene],
          pixelArt: true,
          antialias: false,
          physics: {
            default: "arcade",
            arcade: { gravity: { x: 0, y: 0 }, debug: false },
          },
        });
      });
    });

    return () => {
      if (gameRef.current) {
        gameRef.current.destroy(true);
        gameRef.current = null;
      }
    };
  }, [world]);

  // Listen for NPC interactions from Phaser
  useEffect(() => {
    const onTalk = (npc: Npc) => setActiveNpc(npc);
    const onClose = () => setActiveNpc(null);
    const onQuest = (questId: string) => setActiveQuest(questId);

    eventBridge.on("npc:talk", onTalk);
    eventBridge.on("npc:close", onClose);
    eventBridge.on("quest:activate", onQuest);

    return () => {
      eventBridge.off("npc:talk", onTalk);
      eventBridge.off("npc:close", onClose);
      eventBridge.off("quest:activate", onQuest);
    };
  }, []);

  // Handle window resize
  useEffect(() => {
    const onResize = () => {
      if (gameRef.current) {
        gameRef.current.scale.resize(window.innerWidth - 320, window.innerHeight);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (error) {
    return (
      <div style={styles.center}>
        <div style={styles.errorBox}>
          <div style={{ color: "#ff6b6b", marginBottom: 8 }}>⚠ Failed to load world</div>
          <div style={{ color: "#888", fontSize: 12 }}>{error}</div>
        </div>
      </div>
    );
  }

  if (!world) {
    return (
      <div style={styles.center}>
        <div style={styles.loading}>
          <div style={styles.loadingDot} />
          <span style={{ marginLeft: 12, color: "#7c83fd" }}>Loading world…</span>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.layout}>
      {/* Phaser canvas container */}
      <div
        id={CANVAS_ID}
        ref={containerRef}
        style={styles.canvas}
      />

      {/* Sidebar: quests, timeline, active dialogue */}
      <Sidebar
        world={world}
        activeNpc={activeNpc}
        activeQuest={activeQuest}
        onCloseDialogue={() => {
          setActiveNpc(null);
          eventBridge.emit("npc:close");
        }}
        onActivateQuest={(id) => setActiveQuest(id)}
      />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  layout: {
    display: "flex",
    width: "100vw",
    height: "100vh",
    overflow: "hidden",
  },
  canvas: {
    flex: 1,
    overflow: "hidden",
  },
  center: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "100vw",
    height: "100vh",
  },
  loading: {
    display: "flex",
    alignItems: "center",
    fontSize: 16,
  },
  loadingDot: {
    width: 12,
    height: 12,
    borderRadius: "50%",
    background: "#7c83fd",
    animation: "pulse 1s infinite",
  },
  errorBox: {
    border: "1px solid #ff6b6b44",
    borderRadius: 8,
    padding: "24px 32px",
    background: "#1a0a0a",
    textAlign: "center",
  },
};
