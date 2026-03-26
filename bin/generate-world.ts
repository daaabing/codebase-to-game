#!/usr/bin/env tsx
/**
 * /codebase-to-game — main pipeline
 *
 * Pipeline:
 *   Local repo directory (current open repo)
 *     → kill previous server (PID file)
 *     → git ls-files | xargs ctags → top 6-10 NPC files
 *     → git log --diff-filter=D → ghosts (cap 5)
 *     → git log --extended-regexp --grep="^[Rr]evert" → boss (cap 1)
 *     → git log --extended-regexp --grep="fix.*bug|bug.*fix" → enemies (cap 3)
 *     → git log --merges + git log --grep='(#[0-9]+)' → timeline (cap 50, dedup)
 *     → Promise.all: git log --follow -n1 --format="%ct|%an" per NPC
 *     → ONE LLM call → Zod validate → world.json
 *     → On Zod failure: one retry → fallback world
 *     → Express daemon (PID file) → open browser
 */

import { execSync, spawn } from "child_process";
import express from "express";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";
import { simpleGit } from "simple-git";
import { z } from "zod";

// ── Constants ─────────────────────────────────────────────────────────────────
const SKILL_DIR = path.dirname(path.dirname(import.meta.url.replace("file://", "")));
const PID_FILE = "/tmp/codebase-to-game.pid";
const MAX_GHOSTS = 5;
const MAX_ENEMIES = 3;
const MAX_TIMELINE = 50;
const MAX_NPC_FILES = 10;
const START_PORT = 3333;

// ── Zod Schema ────────────────────────────────────────────────────────────────
const ZoneSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
});

const NpcSchema = z.object({
  id: z.string(),
  zone: z.string(),
  role: z.enum(["wizard", "warrior", "merchant", "sage", "guardian", "trickster"]),
  dialogue: z.array(z.string()).length(3),
  deps: z.array(z.string()).default([]),
});

const GhostSchema = z.object({
  id: z.string(),
  zone: z.string(),
  reason: z.string(),
});

const EnemySchema = z.object({
  id: z.string(),
  zone: z.string(),
  from_commit: z.string(),
  hp: z.number().int().min(5).max(50),
  attack: z.number().int().min(5).max(15),
  description: z.string(),
});

const QuestStepSchema = z.object({
  action: z.enum(["talk", "defeat", "find"]),
  target_npc: z.string().optional(),
  target_enemy: z.string().optional(),
});

const QuestSchema = z.object({
  name: z.string(),
  steps: z.array(QuestStepSchema).min(1),
});

const TimelineEntrySchema = z.object({
  sha: z.string(),
  type: z.enum(["boss", "pr", "refactor", "milestone"]),
  label: z.string(),
  pr_title: z.string().nullable().default(null),
  changed_npcs: z.array(z.string()).default([]),
  added_ghosts: z.array(z.string()).default([]),
});

export const WorldSchema = z.object({
  title: z.string(),
  map: z.object({
    zones: z.array(ZoneSchema).min(1).max(6),
    width: z.number().int().min(10).max(40).default(20),
    height: z.number().int().min(8).max(32).default(16),
    layout: z.literal("auto"),
  }),
  npcs: z.array(NpcSchema).min(1).max(10),
  ghosts: z.array(GhostSchema).max(5).default([]),
  enemies: z.array(EnemySchema).max(5).default([]),
  quests: z.array(QuestSchema).min(1).max(5),
  timeline: z.array(TimelineEntrySchema).max(50).default([]),
});

export type World = z.infer<typeof WorldSchema>;

// ── Port detection ────────────────────────────────────────────────────────────
async function getAvailablePort(startPort: number): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    const available = await new Promise<boolean>((resolve) => {
      const server = net.createServer();
      server.once("error", () => resolve(false));
      server.once("listening", () => {
        server.close(() => resolve(true));
      });
      server.listen(port);
    });
    if (available) return port;
  }
  throw new Error(`No available port found starting at ${startPort}`);
}

// ── Kill previous server ──────────────────────────────────────────────────────
function killPreviousServer(): void {
  if (!fs.existsSync(PID_FILE)) return;
  try {
    const content = fs.readFileSync(PID_FILE, "utf8").trim();
    const pid = parseInt(content.split(":")[0], 10);
    if (!isNaN(pid)) {
      try {
        process.kill(pid, "SIGTERM");
        console.log(`  ↳ Stopped previous server (PID ${pid})`);
      } catch {
        // Process already dead — fine
      }
    }
  } catch {
    // PID file malformed — ignore
  }
  try {
    fs.unlinkSync(PID_FILE);
  } catch {
    // ignore
  }
}

// ── Repo parsing ──────────────────────────────────────────────────────────────
interface NpcFile {
  file: string;
  symbolCount: number;
  lastTouched: number | null;
  lastAuthor: string | null;
}

interface GitSignals {
  npcFiles: NpcFile[];
  ghostNames: string[];
  bossCommit: { sha: string; message: string } | null;
  enemyCommits: Array<{ sha: string; message: string }>;
  timeline: Array<{ sha: string; message: string; type: "boss" | "pr" | "refactor" | "milestone" }>;
  readmeSections: string[];
}

async function parseRepo(repoDir: string): Promise<GitSignals> {
  const git = simpleGit(repoDir);

  // ── ctags: only on git-tracked files ─────────────────────────────────────
  console.log("  📂 Parsing repo structure...");
  let ctagsOutput = "";
  try {
    // Get git-tracked files, pipe to ctags
    const trackedFiles = execSync("git ls-files", { cwd: repoDir, encoding: "utf8" })
      .trim()
      .split("\n")
      .filter((f) => f && !f.startsWith("."))
      .filter((f) => /\.(ts|tsx|js|jsx|py|rb|go|java|rs|cpp|c|cs|swift|kt)$/.test(f))
      .slice(0, 500); // hard cap on files fed to ctags

    if (trackedFiles.length > 0) {
      // Write file list to temp file to avoid argv limit
      const tmpList = path.join(os.tmpdir(), `ctags-list-${Date.now()}.txt`);
      fs.writeFileSync(tmpList, trackedFiles.join("\n"));
      try {
        ctagsOutput = execSync(
          `ctags --output-format=u-ctags -f - --fields=+n --languages=all -L "${tmpList}"`,
          { cwd: repoDir, encoding: "utf8", maxBuffer: 5 * 1024 * 1024 }
        );
      } catch {
        // ctags might not support u-ctags format — try classic
        try {
          ctagsOutput = execSync(
            `ctags -f - --fields=+n -L "${tmpList}"`,
            { cwd: repoDir, encoding: "utf8", maxBuffer: 5 * 1024 * 1024 }
          );
        } catch {
          ctagsOutput = "";
        }
      } finally {
        fs.unlinkSync(tmpList);
      }
    }
  } catch (e) {
    console.warn("  ⚠️  ctags failed, continuing without symbol analysis");
  }

  // Group ctags output by file, count symbols per file
  const symbolsByFile = new Map<string, number>();
  for (const line of ctagsOutput.split("\n")) {
    if (!line || line.startsWith("!")) continue;
    const parts = line.split("\t");
    if (parts.length < 4) continue;
    const file = parts[1];
    symbolsByFile.set(file, (symbolsByFile.get(file) || 0) + 1);
  }

  // Sort by symbol count descending, take top NPC files
  const topFiles = Array.from(symbolsByFile.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, MAX_NPC_FILES)
    .map(([file, symbolCount]) => ({ file, symbolCount }));

  // If ctags found nothing, fall back to largest files by line count
  const npcFilesBase =
    topFiles.length > 0
      ? topFiles
      : (() => {
          try {
            const output = execSync("git ls-files", { cwd: repoDir, encoding: "utf8" })
              .trim()
              .split("\n")
              .filter((f) => /\.(ts|tsx|js|jsx|py|rb|go|java|rs|cpp|c|cs)$/.test(f))
              .slice(0, MAX_NPC_FILES)
              .map((file) => ({ file, symbolCount: 1 }));
            return output;
          } catch {
            return [];
          }
        })();

  // Fetch per-file git metadata in parallel
  const npcFiles: NpcFile[] = await Promise.all(
    npcFilesBase.map(async ({ file, symbolCount }) => {
      try {
        const log = await git.log({ file, n: 1, format: "%ct|%an" });
        const latest = log.latest;
        if (latest) {
          const parts = (latest as any).hash?.split("|") ||
            Object.values(latest)[0]?.toString().split("|") || [];
          // simple-git with custom format gives us the raw line in the hash field
          const raw = (latest as any).hash || "";
          const pipeIdx = raw.indexOf("|");
          if (pipeIdx > 0) {
            const ts = parseInt(raw.slice(0, pipeIdx), 10);
            const author = raw.slice(pipeIdx + 1).trim();
            return { file, symbolCount, lastTouched: isNaN(ts) ? null : ts, lastAuthor: author || null };
          }
        }
      } catch {
        // ignore
      }
      return { file, symbolCount, lastTouched: null, lastAuthor: null };
    })
  );

  // ── Ghosts: deleted files ─────────────────────────────────────────────────
  console.log("  👻 Hunting for ghosts...");
  let ghostNames: string[] = [];
  try {
    const deletedOutput = execSync(
      "git log --diff-filter=D --name-only --format='' --no-renames",
      { cwd: repoDir, encoding: "utf8" }
    );
    const allDeleted = deletedOutput
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean)
      .map((f) => path.basename(f, path.extname(f)))
      .filter((name) => /^[A-Z]/.test(name)); // prefer capitalized class-like names

    // Dedup and cap
    ghostNames = [...new Set(allDeleted)].slice(0, MAX_GHOSTS);

    // If not enough capitalized names, fill with any deleted file names
    if (ghostNames.length < 2) {
      const anyDeleted = deletedOutput
        .split("\n")
        .map((f) => f.trim())
        .filter(Boolean)
        .map((f) => path.basename(f, path.extname(f)))
        .filter((name) => name.length > 2);
      ghostNames = [...new Set([...ghostNames, ...anyDeleted])].slice(0, MAX_GHOSTS);
    }
  } catch {
    // no deleted files or git error
  }

  // ── Boss: REVERT commits ──────────────────────────────────────────────────
  console.log("  💀 Looking for boss fights...");
  let bossCommit: { sha: string; message: string } | null = null;
  try {
    const revertLog = execSync(
      "git log --extended-regexp --grep=\"^[Rr]evert\" --oneline -5",
      { cwd: repoDir, encoding: "utf8" }
    );
    const lines = revertLog.trim().split("\n").filter(Boolean);
    if (lines.length > 0) {
      const [sha, ...rest] = lines[0].split(" ");
      bossCommit = { sha, message: rest.join(" ") };
    }
  } catch {
    // no revert commits
  }

  // ── Enemies: bug-fix commits ──────────────────────────────────────────────
  console.log("  🗡  Finding enemies...");
  const enemyCommits: Array<{ sha: string; message: string }> = [];
  try {
    const bugLog = execSync(
      "git log --extended-regexp --grep=\"fix.*bug|bug.*fix\" --oneline -10",
      { cwd: repoDir, encoding: "utf8" }
    );
    for (const line of bugLog.trim().split("\n").filter(Boolean).slice(0, MAX_ENEMIES)) {
      const [sha, ...rest] = line.split(" ");
      enemyCommits.push({ sha, message: rest.join(" ") });
    }
  } catch {
    // no bug fix commits
  }

  // ── Timeline: merges + PR references ─────────────────────────────────────
  console.log("  🌀 Reading timeline fractures...");
  const timelineMap = new Map<string, { sha: string; message: string; type: "boss" | "pr" | "refactor" | "milestone" }>();

  if (bossCommit) {
    timelineMap.set(bossCommit.sha, { ...bossCommit, type: "boss" });
  }

  try {
    // Strategy 1: merge commits
    const mergeLog = execSync(
      "git log --merges --oneline -50",
      { cwd: repoDir, encoding: "utf8" }
    );
    for (const line of mergeLog.trim().split("\n").filter(Boolean)) {
      const [sha, ...rest] = line.split(" ");
      if (!timelineMap.has(sha)) {
        timelineMap.set(sha, { sha, message: rest.join(" "), type: "pr" });
      }
    }
  } catch {
    // no merges
  }

  try {
    // Strategy 2: commits referencing PR numbers (#123)
    const prLog = execSync(
      "git log --extended-regexp --grep='#[0-9]+' --oneline -50",
      { cwd: repoDir, encoding: "utf8" }
    );
    for (const line of prLog.trim().split("\n").filter(Boolean)) {
      const [sha, ...rest] = line.split(" ");
      if (!timelineMap.has(sha)) {
        timelineMap.set(sha, { sha, message: rest.join(" "), type: "pr" });
      }
    }
  } catch {
    // no PR references
  }

  const timeline = Array.from(timelineMap.values()).slice(0, MAX_TIMELINE);

  // ── README sections for zone names ───────────────────────────────────────
  let readmeSections: string[] = [];
  try {
    const readmePath = ["README.md", "readme.md", "README.rst", "README"]
      .map((f) => path.join(repoDir, f))
      .find(fs.existsSync);
    if (readmePath) {
      const content = fs.readFileSync(readmePath, "utf8");
      readmeSections = content
        .split("\n")
        .filter((l) => l.startsWith("## ") || l.startsWith("### "))
        .map((l) => l.replace(/^#+\s*/, "").trim())
        .slice(0, 8);
    }
  } catch {
    // no README
  }

  return { npcFiles, ghostNames, bossCommit, enemyCommits, timeline, readmeSections };
}

// ── LLM call ──────────────────────────────────────────────────────────────────
function buildPrompt(repoName: string, signals: GitSignals): string {
  const npcList = signals.npcFiles
    .map((f) => {
      const name = path.basename(f.file, path.extname(f.file));
      const age = f.lastTouched
        ? Math.floor((Date.now() / 1000 - f.lastTouched) / 86400) + " days ago"
        : "unknown";
      const author = f.lastAuthor || "unknown";
      return `  - ${name} (${f.symbolCount} symbols, last touched ${age} by ${author})`;
    })
    .join("\n");

  const ghostList =
    signals.ghostNames.length > 0
      ? signals.ghostNames.map((g) => `  - ${g}`).join("\n")
      : "  (none detected)";

  const bossLine = signals.bossCommit
    ? `  - ${signals.bossCommit.sha.slice(0, 7)}: ${signals.bossCommit.message}`
    : "  (none detected)";

  const enemyList =
    signals.enemyCommits.length > 0
      ? signals.enemyCommits.map((e) => `  - ${e.sha.slice(0, 7)}: ${e.message}`).join("\n")
      : "  (none detected)";

  const timelineList =
    signals.timeline.length > 0
      ? signals.timeline
          .slice(0, 10)
          .map((t) => `  - ${t.sha.slice(0, 7)} [${t.type}]: ${t.message}`)
          .join("\n")
      : "  (none detected)";

  const readmeList =
    signals.readmeSections.length > 0
      ? signals.readmeSections.map((s) => `  - ${s}`).join("\n")
      : "  (no README sections found)";

  const schema = JSON.stringify(
    {
      title: "string — mythic name like 'React — The Living World'",
      map: {
        zones: [{ id: "string", label: "string (poetic zone name)", description: "string" }],
        width: 20,
        height: 16,
        layout: "auto",
      },
      npcs: [
        {
          id: "string (file basename)",
          zone: "string (must match a zone id)",
          role: "wizard|warrior|merchant|sage|guardian|trickster",
          dialogue: ["what I do in plain English", "who I depend on (names other NPCs)", "one git fact — last touched X days ago by Y"],
          deps: ["string (other NPC ids)"],
        },
      ],
      ghosts: [{ id: "string (deleted file name)", zone: "string", reason: "string (why it died)" }],
      enemies: [
        {
          id: "string (bug name)",
          zone: "string",
          from_commit: "string (sha)",
          hp: "number 5-50",
          attack: "number 5-15",
          description: "string",
        },
      ],
      quests: [{ name: "string", steps: [{ action: "talk|defeat|find", target_npc: "string?", target_enemy: "string?" }] }],
      timeline: [{ sha: "string", type: "boss|pr|refactor|milestone", label: "string", pr_title: "string|null", changed_npcs: [], added_ghosts: [] }],
    },
    null,
    2
  );

  return `You are generating a fantasy RPG world from the "${repoName}" codebase.

CODEBASE SIGNALS:

Top files by symbol count (these become NPCs):
${npcList}

Deleted files in git history (these become ghosts):
${ghostList}

Boss commit (REVERT — becomes the dungeon boss):
${bossLine}

Bug-fix commits (these become enemies):
${enemyList}

Notable commits/PRs (these populate the timeline):
${timelineList}

README section headers (these suggest zone names):
${readmeList}

OUTPUT REQUIREMENTS:
1. Output ONLY valid JSON — no markdown, no explanation, no code fences
2. Match this exact schema:
${schema}

RULES:
- Create 2-4 zones from the README sections or top-level directory names. Make the names poetic (e.g., "hooks" → "The Oracle's Chamber", "utils" → "The Marketplace of Tools")
- Create one NPC per file in the top files list (use the file basename as NPC id)
- Each NPC gets exactly 3 dialogue lines:
    1. "I [what this module does] in plain English — no jargon"
    2. "I work with [deps from the deps array] — we keep each other in balance"
    3. "My secret: I was last touched [N] days ago by [author] — in a commit about [infer from name/context]"
- Assign each NPC to the most fitting zone
- Infer NPC deps from the file names (files that commonly import each other)
- Ghosts: use the deleted file names. The reason should be a mythic backstory ("deprecated in v3 — the new architecture absorbed my purpose")
- Boss enemy: hp=50, attack=15, description from the REVERT commit message
- Regular enemies: hp=10-30, attack=5-10, from the bug-fix commits
- Create 2-3 quests. At least one quest should require talking to 3+ NPCs
- Quest steps must reference real NPC ids from the npcs array or enemy ids from enemies array
- Timeline: include the boss commit + up to 5 notable PRs/merges. Labels should be dramatic ("The Great Refactor", "The Concurrent Revolution", "PR #28839: When Everything Broke")
- If no ghosts/enemies/timeline detected, create 1-2 plausible ones based on the repo's history and purpose

Output ONLY the JSON object. Start with { and end with }.`;
}

async function callLlm(prompt: string, attempt: number): Promise<World> {
  console.log(`  🤖 Calling Claude (attempt ${attempt})...`);

  // Write prompt to temp file to avoid shell escaping issues with large prompts
  const tmpPrompt = path.join(os.tmpdir(), `codebase-to-game-prompt-${Date.now()}.txt`);
  fs.writeFileSync(tmpPrompt, prompt);

  let raw: string;
  try {
    // Use the already-authenticated claude CLI — no API key needed
    raw = execSync(
      `claude -p --model opus --output-format json < "${tmpPrompt}"`,
      {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
        timeout: 120_000,
        shell: "/bin/sh",
      }
    ).trim();
  } finally {
    try { fs.unlinkSync(tmpPrompt); } catch {}
  }

  // claude -p --output-format json wraps response in { result: "...", ... }
  let resultText: string;
  try {
    const envelope = JSON.parse(raw);
    resultText = typeof envelope.result === "string" ? envelope.result : raw;
  } catch {
    resultText = raw;
  }

  // Strip markdown code fences if present
  const jsonStr = resultText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (e) {
    throw new Error(`Invalid JSON from Claude: ${(e as Error).message}\n\nRaw (first 500 chars):\n${resultText.slice(0, 500)}`);
  }

  return WorldSchema.parse(parsed);
}

// ── Fallback world ────────────────────────────────────────────────────────────
function buildFallbackWorld(repoName: string, signals: GitSignals): World {
  const npcId = signals.npcFiles[0]
    ? path.basename(signals.npcFiles[0].file, path.extname(signals.npcFiles[0].file))
    : "Codebase";

  return {
    title: `${repoName} — The Living World`,
    map: {
      zones: [{ id: "core", label: "The Core", description: "The heart of the codebase" }],
      width: 20,
      height: 16,
      layout: "auto",
    },
    npcs: [
      {
        id: npcId,
        zone: "core",
        role: "wizard",
        dialogue: [
          `I am the core of ${repoName}.`,
          "I have no known dependencies — I stand alone.",
          "I have been here since the beginning.",
        ],
        deps: [],
      },
    ],
    ghosts: signals.ghostNames.slice(0, 2).map((g) => ({
      id: g,
      zone: "core",
      reason: "Lost to the sands of refactoring",
    })),
    enemies: [],
    quests: [
      {
        name: "Explore the World",
        steps: [{ action: "talk", target_npc: npcId }],
      },
    ],
    timeline: [],
  };
}

// ── Express server daemon ─────────────────────────────────────────────────────
async function startServer(world: World, repoName: string): Promise<number> {
  const port = await getAvailablePort(START_PORT);
  const frontendDist = path.join(SKILL_DIR, "frontend", "dist");

  const app = express();
  app.use(express.static(frontendDist));

  app.get("/api/world", (_req, res) => {
    res.json(world);
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, repo: repoName, port });
  });

  // SPA fallback
  app.get("*", (_req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });

  await new Promise<void>((resolve) => {
    app.listen(port, "127.0.0.1", () => resolve());
  });

  return port;
}

function spawnDaemon(world: World, repoName: string, port: number): void {
  // Write world.json to a temp file for the daemon to read
  const worldFile = `/tmp/codebase-to-game-world-${port}.json`;
  fs.writeFileSync(worldFile, JSON.stringify(world, null, 2));

  const daemonScript = path.join(path.dirname(import.meta.url.replace("file://", "")), "daemon.ts");
  const child = spawn(
    "npx",
    ["tsx", daemonScript, String(port), worldFile, repoName],
    {
      detached: true,
      stdio: "ignore",
      env: { ...process.env },
    }
  );
  child.unref();

  // Write PID file
  fs.writeFileSync(PID_FILE, `${child.pid}:${port}`);
  console.log(`  ↳ Daemon PID: ${child.pid}, port: ${port}`);
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  const repoDir = process.argv[2];
  if (!repoDir) {
    console.error("Usage: generate-world.ts <repo-directory>");
    process.exit(1);
  }

  // Validate repo directory
  if (!fs.existsSync(repoDir)) {
    console.error(`❌ Directory not found: ${repoDir}`);
    process.exit(1);
  }

  // Validate it's a git repo
  try {
    execSync("git rev-parse --show-toplevel", { cwd: repoDir, stdio: "pipe" });
  } catch {
    console.error(`❌ Not a git repository: ${repoDir}`);
    process.exit(1);
  }

  // Derive repo name from directory
  const repoName = path.basename(repoDir);

  console.log(`\n🎮 /codebase-to-game — ${repoName}`);
  console.log("──────────────────────────────────────");

  // Kill previous server
  killPreviousServer();

  // Parse repo directly — no cloning needed
  console.log(`  🔍 Analyzing codebase...`);
  const signals = await parseRepo(repoDir);

  console.log(`  ↳ Found ${signals.npcFiles.length} NPC candidates`);
  console.log(`  ↳ Found ${signals.ghostNames.length} ghosts`);
  console.log(`  ↳ Boss: ${signals.bossCommit ? signals.bossCommit.message.slice(0, 50) : "none"}`);
  console.log(`  ↳ Enemies: ${signals.enemyCommits.length}`);
  console.log(`  ↳ Timeline entries: ${signals.timeline.length}`);

  // Build LLM prompt
  const prompt = buildPrompt(repoName, signals);

  // Call LLM with one retry
  let world: World;
  try {
    world = await callLlm(prompt, 1);
    console.log(`  ✅ World generated: ${world.npcs.length} NPCs, ${world.map.zones.length} zones`);
  } catch (e) {
    console.warn(`  ⚠️  First LLM attempt failed: ${(e as Error).message.slice(0, 100)}`);
    console.log(`  🔄 Retrying with stricter prompt...`);
    try {
      world = await callLlm(prompt + "\n\nCRITICAL: Output ONLY the JSON object. No markdown. No explanation. Start with { immediately.", 2);
      console.log(`  ✅ World generated on retry: ${world.npcs.length} NPCs`);
    } catch (e2) {
      console.warn(`  ⚠️  Second LLM attempt failed: ${(e2 as Error).message.slice(0, 100)}`);
      console.log(`  🛟 Using fallback world...`);
      world = buildFallbackWorld(repoName, signals);
    }
  }

  // Write world.json to frontend dist for reference
  const worldJsonPath = path.join(SKILL_DIR, "frontend", "dist", "world.json");
  try {
    fs.writeFileSync(worldJsonPath, JSON.stringify(world, null, 2));
  } catch {
    // dist might not exist yet during development
  }

  // Start daemon server
  console.log(`  🚀 Starting game server...`);
  spawnDaemon(world, repoName, await getAvailablePort(START_PORT));

  // Wait a moment for daemon to start
  await new Promise((r) => setTimeout(r, 800));

  // Read the port back from PID file
  let port = START_PORT;
  try {
    const pidContent = fs.readFileSync(PID_FILE, "utf8").trim();
    port = parseInt(pidContent.split(":")[1], 10) || START_PORT;
  } catch {
    // use default
  }

  // Open browser
  const gameUrl = `http://localhost:${port}`;
  console.log(`\n🎮 Your world is ready!`);
  console.log(`   ${gameUrl}\n`);

  try {
    const platform = process.platform;
    if (platform === "darwin") execSync(`open "${gameUrl}"`);
    else if (platform === "linux") execSync(`xdg-open "${gameUrl}"`);
    else if (platform === "win32") execSync(`start "${gameUrl}"`);
  } catch {
    console.log(`   (Could not auto-open browser — visit the URL above)`);
  }
}

main().catch((e) => {
  console.error("❌ Fatal error:", e.message);
  process.exit(1);
});
