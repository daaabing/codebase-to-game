import Phaser from "phaser";
import type { World, Npc, Zone, Enemy, Ghost } from "../types";
import { eventBridge } from "./EventBridge";

const TILE = 32;

// Sprite color palette — maps sprite name to tint
const SPRITE_COLORS: Record<string, number> = {
  wizard:   0x7c83fd,
  knight:   0xc0c0c0,
  merchant: 0xffd700,
  scholar:  0xa8d8ea,
  ghost:    0x88ccff,
  warrior:  0xff6b6b,
  sage:     0x98fb98,
  rogue:    0xff9966,
  bard:     0xffb347,
};

const ENEMY_COLORS: Record<string, number> = {
  bug:   0xff3333,
  revert: 0xff8800,
  debt:  0x886600,
};

const ZONE_BG: Record<string, number> = {
  forest:   0x1a2e1a,
  dungeon:  0x1a1a2e,
  town:     0x2e1a1a,
  mountain: 0x2e2e1a,
  castle:   0x1a1a1a,
  swamp:    0x1a2a1a,
  desert:   0x2e2a1a,
  default:  0x1a1a2e,
};

interface SpriteData {
  sprite: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  npc: Npc;
  interactKey?: Phaser.Input.Keyboard.Key;
}

interface EnemyData {
  sprite: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  enemy: Enemy;
  hp: number;
}

interface GhostData {
  sprite: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  ghost: Ghost;
  alpha: number;
  alphaDir: number;
}

export class GameScene extends Phaser.Scene {
  private world: World;
  private player!: Phaser.GameObjects.Rectangle;
  private playerLabel!: Phaser.GameObjects.Text;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  };
  private npcs: SpriteData[] = [];
  private enemies: EnemyData[] = [];
  private ghosts: GhostData[] = [];
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private zoneLabels: Phaser.GameObjects.Text[] = [];
  private interactHint!: Phaser.GameObjects.Text;
  private nearbyNpc: Npc | null = null;
  private isTalking = false;
  private mapWidth: number;
  private mapHeight: number;
  private playerSpeed = 180;

  constructor(world: World) {
    super({ key: "GameScene" });
    this.world = world;
    this.mapWidth = world.map.width * TILE;
    this.mapHeight = world.map.height * TILE;
  }

  create() {
    // World bounds
    this.physics.world.setBounds(0, 0, this.mapWidth, this.mapHeight);
    this.cameras.main.setBounds(0, 0, this.mapWidth, this.mapHeight);

    this.buildZones();
    this.buildWalls();
    this.buildNpcs();
    this.buildEnemies();
    this.buildGhosts();
    this.buildPlayer();
    this.buildUI();
    this.setupControls();

    // Close dialogue on npc:close from React
    eventBridge.on("npc:close", () => {
      this.isTalking = false;
    });
  }

  private buildZones() {
    const zones = this.world.map.zones;
    const cols = Math.ceil(Math.sqrt(zones.length));
    const zoneW = Math.floor(this.world.map.width / cols);
    const zoneH = Math.floor(this.world.map.height / Math.ceil(zones.length / cols));

    zones.forEach((zone, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * zoneW * TILE;
      const y = row * zoneH * TILE;
      const w = zoneW * TILE;
      const h = zoneH * TILE;

      const bg = ZONE_BG[zone.theme] ?? ZONE_BG.default;
      const rect = this.add.rectangle(x + w / 2, y + h / 2, w - 4, h - 4, bg);
      rect.setDepth(0);

      // Zone border
      const border = this.add.rectangle(x + w / 2, y + h / 2, w - 2, h - 2);
      border.setStrokeStyle(1, 0x334455, 0.6);
      border.setDepth(0);

      // Zone name label
      const label = this.add.text(x + 8, y + 8, zone.name.toUpperCase(), {
        fontSize: "10px",
        color: "#556677",
        fontFamily: "Courier New",
      });
      label.setDepth(1);
      this.zoneLabels.push(label);

      // Store zone bounds for NPC placement
      (zone as Zone & { _x: number; _y: number; _w: number; _h: number })._x = x;
      (zone as Zone & { _x: number; _y: number; _w: number; _h: number })._y = y;
      (zone as Zone & { _x: number; _y: number; _w: number; _h: number })._w = w;
      (zone as Zone & { _x: number; _y: number; _w: number; _h: number })._h = h;
    });
  }

  private buildWalls() {
    this.walls = this.physics.add.staticGroup();
    const wallThick = 16;

    // Border walls
    const borders = [
      { x: this.mapWidth / 2, y: -wallThick / 2, w: this.mapWidth, h: wallThick },
      { x: this.mapWidth / 2, y: this.mapHeight + wallThick / 2, w: this.mapWidth, h: wallThick },
      { x: -wallThick / 2, y: this.mapHeight / 2, w: wallThick, h: this.mapHeight },
      { x: this.mapWidth + wallThick / 2, y: this.mapHeight / 2, w: wallThick, h: this.mapHeight },
    ];

    borders.forEach(({ x, y, w, h }) => {
      const wall = this.walls.create(x, y, undefined) as Phaser.Physics.Arcade.Sprite;
      wall.setVisible(false);
      wall.setImmovable(true);
      (wall.body as Phaser.Physics.Arcade.StaticBody).setSize(w, h);
    });
  }

  private getZonePosition(zoneId: string, index: number, total: number): { x: number; y: number } {
    const zones = this.world.map.zones;
    const cols = Math.ceil(Math.sqrt(zones.length));
    const zoneW = Math.floor(this.world.map.width / cols);
    const zoneH = Math.floor(this.world.map.height / Math.ceil(zones.length / cols));

    const zoneIdx = zones.findIndex((z) => z.id === zoneId);
    if (zoneIdx < 0) {
      // fallback: scatter across map
      const t = total > 1 ? index / (total - 1) : 0.5;
      return {
        x: 64 + t * (this.mapWidth - 128),
        y: this.mapHeight / 2,
      };
    }

    const col = zoneIdx % cols;
    const row = Math.floor(zoneIdx / cols);
    const zx = col * zoneW * TILE + 32;
    const zy = row * zoneH * TILE + 32;
    const zw = zoneW * TILE - 64;
    const zh = zoneH * TILE - 64;

    // Distribute within zone
    const perRow = Math.max(1, Math.ceil(Math.sqrt(total)));
    const localCol = index % perRow;
    const localRow = Math.floor(index / perRow);
    const step = Math.min(zw / perRow, zh / perRow, 64);

    return {
      x: zx + 32 + localCol * step,
      y: zy + 32 + localRow * step,
    };
  }

  private buildNpcs() {
    this.world.npcs.forEach((npc, i) => {
      const pos = this.getZonePosition(npc.zone, i, this.world.npcs.length);
      const color = SPRITE_COLORS[npc.sprite] ?? 0x7c83fd;

      const sprite = this.add.rectangle(pos.x, pos.y, 20, 24, color);
      sprite.setDepth(2);

      // Eyes (white dots)
      this.add.circle(pos.x - 4, pos.y - 4, 2, 0xffffff).setDepth(3);
      this.add.circle(pos.x + 4, pos.y - 4, 2, 0xffffff).setDepth(3);

      const label = this.add.text(pos.x, pos.y + 18, npc.name, {
        fontSize: "9px",
        color: "#cccccc",
        fontFamily: "Courier New",
        backgroundColor: "#00000088",
        padding: { x: 2, y: 1 },
      });
      label.setOrigin(0.5, 0);
      label.setDepth(3);

      this.npcs.push({ sprite, label, npc });
    });
  }

  private buildEnemies() {
    this.world.enemies.forEach((enemy, i) => {
      const pos = this.getZonePosition(enemy.zone, i + this.world.npcs.length, this.world.enemies.length + this.world.npcs.length);
      const color = ENEMY_COLORS[enemy.type] ?? 0xff3333;

      const sprite = this.add.rectangle(pos.x + 64, pos.y + 32, 18, 18, color);
      sprite.setDepth(2);

      // X eyes
      const lbl = this.add.text(sprite.x, sprite.y - 14, enemy.name, {
        fontSize: "8px",
        color: "#ff8888",
        fontFamily: "Courier New",
        backgroundColor: "#00000099",
        padding: { x: 2, y: 1 },
      });
      lbl.setOrigin(0.5, 0);
      lbl.setDepth(3);

      this.enemies.push({ sprite, label: lbl, enemy, hp: enemy.hp });
    });
  }

  private buildGhosts() {
    this.world.ghosts.forEach((ghost, i) => {
      // Ghosts haunt zone boundaries — scatter along edges
      const t = i / Math.max(this.world.ghosts.length, 1);
      const x = 64 + t * (this.mapWidth - 128);
      const y = 64 + Math.sin(t * Math.PI * 2) * (this.mapHeight / 3 - 64) + this.mapHeight / 2;

      const sprite = this.add.rectangle(x, y, 16, 20, 0x88ccff, 0.35);
      sprite.setDepth(2);

      const label = this.add.text(x, y - 16, `†${ghost.name}`, {
        fontSize: "8px",
        color: "#88ccff",
        fontFamily: "Courier New",
      });
      label.setAlpha(0.6);
      label.setOrigin(0.5, 1);
      label.setDepth(3);

      this.ghosts.push({ sprite, label, ghost, alpha: 0.35, alphaDir: 1 });
    });
  }

  private buildPlayer() {
    const startX = this.mapWidth / 2;
    const startY = this.mapHeight / 2;

    this.player = this.add.rectangle(startX, startY, 20, 24, 0x00ff88);
    this.player.setDepth(4);

    // Player eyes
    this.add.circle(startX - 4, startY - 4, 2, 0x002211).setDepth(5);
    this.add.circle(startX + 4, startY - 4, 2, 0x002211).setDepth(5);

    this.playerLabel = this.add.text(startX, startY + 18, "YOU", {
      fontSize: "9px",
      color: "#00ff88",
      fontFamily: "Courier New",
      backgroundColor: "#00000088",
      padding: { x: 2, y: 1 },
    });
    this.playerLabel.setOrigin(0.5, 0);
    this.playerLabel.setDepth(5);

    // Physics body on player (use rectangle physics approximation)
    this.physics.add.existing(this.player);
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    body.setCollideWorldBounds(true);

    // Add physics to NPC sprites for collision
    this.npcs.forEach(({ sprite }) => {
      this.physics.add.existing(sprite, true); // static
      this.physics.add.collider(this.player, sprite);
    });

    this.physics.add.collider(this.player, this.walls);

    this.cameras.main.startFollow(this.player, true, 0.08, 0.08);
  }

  private buildUI() {
    this.interactHint = this.add.text(0, 0, "", {
      fontSize: "10px",
      color: "#ffff88",
      fontFamily: "Courier New",
      backgroundColor: "#000000bb",
      padding: { x: 6, y: 3 },
    });
    this.interactHint.setScrollFactor(0);
    this.interactHint.setDepth(10);
    this.interactHint.setVisible(false);

    // HUD title
    const title = this.add.text(8, 8, this.world.title, {
      fontSize: "11px",
      color: "#7c83fd",
      fontFamily: "Courier New",
      backgroundColor: "#00000099",
      padding: { x: 6, y: 3 },
    });
    title.setScrollFactor(0);
    title.setDepth(10);

    // Controls hint
    const controls = this.add.text(8, this.cameras.main.height - 24, "WASD / ↑↓←→ to move  |  E to interact", {
      fontSize: "9px",
      color: "#556677",
      fontFamily: "Courier New",
      backgroundColor: "#00000088",
      padding: { x: 4, y: 2 },
    });
    controls.setScrollFactor(0);
    controls.setDepth(10);
  }

  private setupControls() {
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      up:    this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };

    // E to interact
    this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E).on("down", () => {
      if (this.nearbyNpc && !this.isTalking) {
        this.isTalking = true;
        eventBridge.emit("npc:talk", this.nearbyNpc);
      } else if (this.isTalking) {
        this.isTalking = false;
        eventBridge.emit("npc:close");
      }
    });
  }

  update(_time: number, _delta: number) {
    if (this.isTalking) return;

    this.movePlayer();
    this.updateNpcLabels();
    this.updateGhosts(_delta);
    this.checkProximity();
  }

  private movePlayer() {
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    const left  = this.cursors.left.isDown  || this.wasd.left.isDown;
    const right = this.cursors.right.isDown || this.wasd.right.isDown;
    const up    = this.cursors.up.isDown    || this.wasd.up.isDown;
    const down  = this.cursors.down.isDown  || this.wasd.down.isDown;

    let vx = 0;
    let vy = 0;
    if (left)  vx -= this.playerSpeed;
    if (right) vx += this.playerSpeed;
    if (up)    vy -= this.playerSpeed;
    if (down)  vy += this.playerSpeed;

    // Diagonal normalization
    if (vx !== 0 && vy !== 0) {
      vx *= 0.707;
      vy *= 0.707;
    }

    body.setVelocity(vx, vy);

    // Sync label to player
    this.playerLabel.setPosition(this.player.x, this.player.y + 14);
  }

  private updateNpcLabels() {
    this.npcs.forEach(({ sprite, label }) => {
      label.setPosition(sprite.x, sprite.y + 14);
    });
    this.enemies.forEach(({ sprite, label }) => {
      label.setPosition(sprite.x, sprite.y - 14);
    });
  }

  private updateGhosts(delta: number) {
    this.ghosts.forEach((g) => {
      // Ghostly pulse
      g.alpha += g.alphaDir * (delta / 4000);
      if (g.alpha >= 0.5) { g.alpha = 0.5; g.alphaDir = -1; }
      if (g.alpha <= 0.1) { g.alpha = 0.1; g.alphaDir = 1; }
      g.sprite.setAlpha(g.alpha);
      g.label.setAlpha(g.alpha * 1.5);

      // Drift
      g.sprite.x += Math.sin(Date.now() / 2000 + g.ghost.deletedAt) * 0.2;
      g.sprite.y += Math.cos(Date.now() / 3000 + g.ghost.deletedAt) * 0.15;
      g.label.setPosition(g.sprite.x, g.sprite.y - 16);
    });
  }

  private checkProximity() {
    const INTERACT_RANGE = 52;
    let closest: Npc | null = null;
    let minDist = Infinity;

    this.npcs.forEach(({ sprite, npc }) => {
      const dist = Phaser.Math.Distance.Between(
        this.player.x, this.player.y,
        sprite.x, sprite.y
      );
      if (dist < INTERACT_RANGE && dist < minDist) {
        minDist = dist;
        closest = npc;
      }
    });

    this.nearbyNpc = closest;

    if (closest) {
      this.interactHint.setText(`[E] Talk to ${(closest as Npc).name}`);
      this.interactHint.setPosition(
        this.cameras.main.width / 2 - this.interactHint.width / 2,
        this.cameras.main.height - 50
      );
      this.interactHint.setVisible(true);
    } else {
      this.interactHint.setVisible(false);
    }
  }
}
