# codebase-to-game

A [Claude Code](https://claude.ai/code) skill that turns any git repo into a playable browser RPG — in under 2 minutes.

Open Claude Code in a codebase, run `/codebase-to-game`, and explore it as a fantasy world:

- **Classes become NPCs** — the top files by symbol count, each with dialogue about what they do
- **Deleted files become ghosts** — haunting the zones they used to live in
- **Bug-fix commits become enemies** — spawn in the zone where the bug lived
- **Revert commits become boss fights** — high HP, high attack, born from chaos
- **Merged PRs become timeline fractures** — a history you can scroll in the sidebar

![demo screenshot placeholder](https://placehold.co/800x450/0a0a14/7c83fd?text=codebase-to-game)

---

## Installation

```bash
~/.claude/skills/codebase-to-game/setup
```

This installs Node dependencies and builds the frontend once. Takes ~30 seconds.

**Requirements:**
- Node.js 18+
- Claude Code (already authenticated — no separate API key needed)
- Universal Ctags (optional but recommended — `brew install universal-ctags`)

---

## Usage

Open Claude Code inside any git repository, then:

```
/codebase-to-game
```

That's it. Claude will:
1. Scan your repo with ctags + git history
2. Call Claude Opus to generate a `world.json` tailored to your codebase
3. Start a local Express server
4. Open the game in your browser

---

## How it works

```
your open repo (cwd)
    │
    ├── git ls-files | ctags        → top files by symbol count → NPCs
    ├── git log --diff-filter=D     → deleted files → ghosts
    ├── git log --grep="revert"     → revert commits → boss enemy
    ├── git log --grep="fix.*bug"   → bug-fix commits → enemies
    ├── git log --merges            → merged PRs → timeline fractures
    └── README.md sections          → zone names
          │
          ▼
    ONE LLM call (claude-opus-4-6, adaptive thinking)
          │
          ▼
    world.json (Zod-validated)
          │
          ▼
    Express daemon (port 3333) + Phaser 3 + React frontend
          │
          ▼
    browser opens automatically
```

### The game

- **WASD / arrow keys** — move your character
- **E** — talk to an NPC when in range
- **Sidebar** — quests, timeline history, ghost list, zone map

Each NPC says exactly three things:
1. What the file does, in plain English
2. Which other files it depends on
3. A git fact — who last touched it and when

---

## Tech stack

| Layer | Tech |
|---|---|
| World generation | `claude -p` CLI + `claude-opus-4-6` |
| Repo analysis | Universal Ctags + `simple-git` |
| Schema validation | Zod |
| Game engine | Phaser 3 |
| Frontend | React 18 + TypeScript + Vite |
| Server | Express (detached daemon) |
| Runtime | Node 18+ via `tsx` |

---

## File structure

```
codebase-to-game/
├── SKILL.md                  ← Claude Code skill definition
├── setup                     ← one-time install script
├── package.json
├── bin/
│   ├── generate-world.ts     ← main pipeline (ctags + git + LLM + daemon)
│   └── daemon.ts             ← detached Express server
└── frontend/
    ├── index.html
    ├── vite.config.ts
    └── src/
        ├── App.tsx
        ├── types.ts
        ├── game/
        │   ├── GameScene.ts  ← Phaser 3 scene
        │   └── EventBridge.ts
        └── components/
            ├── Sidebar.tsx
            └── DialogueBox.tsx
```

---

## As a gstack skill

This ships as a [gstack](https://github.com/anthropics/claude-code) skill. If you have gstack installed:

```bash
# install
cp -r . ~/.claude/skills/codebase-to-game
~/.claude/skills/codebase-to-game/setup

# use (from inside any git repo in Claude Code)
/codebase-to-game
```

---

## License

MIT
