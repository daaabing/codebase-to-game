# /codebase-to-game

Turn the codebase you have open into a browser-based RPG. Classes become NPCs,
deleted files become ghosts, bug-fix commits become enemies, reverts become boss
fights, merged PRs become timeline fractures. Playable in under 2 minutes.

## Usage

Just run it from any git repo — no arguments needed:

```
/codebase-to-game
```

## What the skill does

1. Scans the current repo with Universal Ctags + git signals
2. Makes ONE LLM call (Claude Opus) → validated `world.json`
3. Starts a local Express server (daemon, survives across calls)
4. Opens the game in your browser

## Requirements

Run `~/.claude/skills/codebase-to-game/setup` once to install dependencies.

## Environment

- `ANTHROPIC_API_KEY` — required

---

Run the skill by executing this bash:

```bash
# Validate setup
if [ ! -f ~/.claude/skills/codebase-to-game/frontend/dist/index.html ]; then
  echo "ERROR: Frontend not built. Run: ~/.claude/skills/codebase-to-game/setup"
  exit 1
fi

if [ -z "$ANTHROPIC_API_KEY" ]; then
  echo "ERROR: ANTHROPIC_API_KEY is not set."
  exit 1
fi

# Must be run inside a git repo
if ! git rev-parse --show-toplevel &>/dev/null; then
  echo "ERROR: Not inside a git repository."
  echo "Open Claude Code in a git repo and try again."
  exit 1
fi

REPO_ROOT=$(git rev-parse --show-toplevel)
echo "🎮 Generating game for: $REPO_ROOT"

# Run the generator against the current repo
npx tsx ~/.claude/skills/codebase-to-game/bin/generate-world.ts "$REPO_ROOT"
```

After the bash command completes, tell the user the game is ready and the browser tab has opened.
If there's an error, show the error message and suggest running the setup script.
