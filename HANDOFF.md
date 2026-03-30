# 🎮 Neon Grid — Agent Handoff Document

> **All 4 phases are complete.** The game is fully playable.

## Project Summary

**Neon Grid** is a 2D web-based puzzle survival game built with **Phaser 3** (vanilla JS, no build tools). The aesthetic is minimalist dark-mode neon, inspired by *Mini Motorways*.

**Core Gameplay:** The player connects Power Plants (sources) to Houses (sinks) by drawing wires on a grid. Current flows through the wires based on graph math. If a wire exceeds its thermal capacity, it overheats and fails. If a house goes too long without power, the game ends. New houses spawn over time with increasing frequency.

---

## Tech Stack
- **Engine:** Phaser 3.90.0 (loaded via CDN, no npm/bundler)
- **Rendering:** WebGL with anti-aliasing
- **Architecture:** Modular JS files loaded via `<script>` tags in `index.html`
- **Run:** Open `index.html` directly in a browser

---

## Architecture

```
PlayScene.js (orchestrator)
  ├── GraphManager.js  — pure data/math, no Phaser dependency
  ├── InputManager.js  — reads Phaser input, calls GraphManager to mutate graph
  └── GameLoop.js      — ticks time, spawns houses, checks win/lose conditions
```

---

## File Manifest

| File | Purpose |
|---|---|
| `index.html` | Entry point — loads Phaser CDN + all JS modules |
| `js/constants.js` | Shared config: grid, colors, thermal thresholds, gameplay tuning |
| `js/main.js` | Phaser engine init — WebGL, auto-resize |
| `js/GraphManager.js` | Pure-math graph engine — nodes, edges, BFS flow, thermal tracking |
| `js/InputManager.js` | Pointer events — wire drawing, preview, right-click removal |
| `js/GameLoop.js` | Tick system — speed, spawning, starvation, failure, score |
| `js/PlayScene.js` | Main scene — rendering, HUD, game over, animations |

---

## Gameplay Loop

1. Game starts with **1 plant** (center) + **2 houses** (nearby)
2. Player draws wires from plant to houses (left-click drag)
3. `recalculateFlow()` runs each tick — distributes power via BFS
4. Wires heat up based on load, changing color: **cyan → orange → red → critical**
5. New houses spawn every N ticks (interval shrinks over time)
6. **Unpowered houses** show a countdown timer (30 ticks → game over)
7. **Starvation resets** when a house gets powered again
8. **Wire failure** (thermal ≥ 100) triggers meltdown animation → game over
9. Arrow keys / UI buttons control speed (0=paused, 1-3x)
10. Score = cumulative powered houses per tick
11. **(Incoming in Phase 5):** Wires are now freeform grid paths, drawn anywhere.

---

## Key Constants (js/constants.js)

| Constant | Value | Purpose |
|---|---|---|
| `GAMEPLAY.STARVATION_LIMIT` | 30 | Ticks before unpowered house = game over |
| `GAMEPLAY.SPAWN_INTERVAL_INITIAL` | 15 | Ticks between house spawns |
| `GAMEPLAY.SPAWN_INTERVAL_MIN` | 5 | Minimum spawn interval (max difficulty) |
| `GAMEPLAY.SPAWN_ACCELERATION` | 0.95 | Multiplier applied each spawn |
| `GAMEPLAY.TICK_INTERVAL_NORMAL` | 1000 | ms per tick at speed 1 |
| `GAMEPLAY.MIN_SPAWN_DISTANCE` | 3 | Min grid cells from existing nodes |

---

## File Locations

```
SlopGridGame/
├── index.html              ← entry point
├── js/
│   ├── constants.js        ← shared config
│   ├── GraphManager.js     ← graph math engine
│   ├── InputManager.js     ← pointer input
│   ├── GameLoop.js         ← game loop
│   ├── PlayScene.js        ← main scene + UI
│   └── main.js             ← Phaser init
├── HANDOFF.md              ← this file
└── AGENT_LOG.md            ← work log
```
