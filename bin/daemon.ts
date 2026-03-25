#!/usr/bin/env tsx
/**
 * Express daemon — runs detached, serves the game frontend + world API
 * Invoked by generate-world.ts via child_process.spawn with detached: true
 *
 * Args: [port, worldJsonPath, repoName]
 */

import express from "express";
import fs from "fs";
import path from "path";

const port = parseInt(process.argv[2], 10) || 3333;
const worldJsonPath = process.argv[3];
const repoName = process.argv[4] || "unknown";

const SKILL_DIR = path.dirname(path.dirname(import.meta.url.replace("file://", "")));
const frontendDist = path.join(SKILL_DIR, "frontend", "dist");

if (!worldJsonPath || !fs.existsSync(worldJsonPath)) {
  console.error("Daemon: world.json not found at", worldJsonPath);
  process.exit(1);
}

const world = JSON.parse(fs.readFileSync(worldJsonPath, "utf8"));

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

app.listen(port, "127.0.0.1", () => {
  // Daemon running silently
});
