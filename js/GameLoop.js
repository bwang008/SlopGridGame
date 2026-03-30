/**
 * GameLoop.js — Tick-based game loop for Neon Grid.
 *
 * Manages:
 *   - Configurable tick system (not every frame)
 *   - Speed controls (0=paused, 1=normal, 2=fast, 3=fastest)
 *   - House spawning with increasing difficulty
 *   - Flow recalculation each tick
 *   - House starvation timers → game over
 *   - Wire thermal failure → game over
 *   - Score tracking
 *
 * ZERO Phaser dependencies — operates via PlayScene + GraphManager refs.
 */

class GameLoop {
    /**
     * @param {PlayScene} scene   — the orchestrator scene
     * @param {GraphManager} graph — the pure-math graph engine
     */
    constructor(scene, graph) {
        this.scene = scene;
        this.graph = graph;

        // ── Speed / Tick ──
        this.speed = 1;                         // 0=paused, 1=normal, 2=fast, 3=fastest
        this._tickAccumulator = 0;              // ms accumulated since last tick
        this._tickInterval = GAMEPLAY.TICK_INTERVAL_NORMAL; // current ms per tick

        // ── House spawning ──
        this._spawnInterval = GAMEPLAY.SPAWN_INTERVAL_INITIAL; // ticks between spawns
        this._ticksSinceLastSpawn = 0;

        // ── Starvation tracking ──
        // Map<nodeId, ticksUnpowered>
        this._starvationCounters = new Map();

        // ── Score / time ──
        this.totalTicks = 0;
        this.elapsedMs = 0;
        this.score = 0;

        // ── Game state ──
        this.gameOver = false;
        this._meltdownEdgeId = null;     // edge that caused meltdown (for animation)
        this._meltdownTimer = 0;         // ms remaining for meltdown flash
        this._meltdownTriggered = false; // prevents re-trigger
    }

    // ═════════════════════════════════════════════════════════════════════
    //  SPEED CONTROLS
    // ═════════════════════════════════════════════════════════════════════

    /** Increase speed (max 3). */
    speedUp() {
        if (this.gameOver) return;
        this.speed = Math.min(3, this.speed + 1);
    }

    /** Decrease speed (min 0 = paused). */
    speedDown() {
        if (this.gameOver) return;
        this.speed = Math.max(0, this.speed - 1);
    }

    /** Toggle between paused (0) and normal (1). */
    togglePause() {
        if (this.gameOver) return;
        this.speed = this.speed === 0 ? 1 : 0;
    }

    /** Human-readable speed label. */
    getSpeedLabel() {
        switch (this.speed) {
            case 0: return '⏸';
            case 1: return '▶';
            case 2: return '▶▶';
            case 3: return '▶▶▶';
            default: return '▶';
        }
    }

    // ═════════════════════════════════════════════════════════════════════
    //  MAIN UPDATE (called every Phaser frame)
    // ═════════════════════════════════════════════════════════════════════

    /**
     * @param {number} time  — total ms elapsed (Phaser clock)
     * @param {number} delta — ms since last frame
     */
    update(time, delta) {
        if (this.gameOver) return;

        // Handle meltdown animation before game over
        if (this._meltdownTriggered) {
            this._meltdownTimer -= delta;
            if (this._meltdownTimer <= 0) {
                this.gameOver = true;
                this.scene._showGameOver('Wire meltdown', this.score);
            }
            return;
        }

        // Paused
        if (this.speed === 0) return;

        // Accumulate time (speed multiplier)
        this.elapsedMs += delta;
        this._tickAccumulator += delta * this.speed;

        // Fire ticks
        while (this._tickAccumulator >= this._tickInterval) {
            this._tickAccumulator -= this._tickInterval;
            this._onTick();
        }
    }

    // ═════════════════════════════════════════════════════════════════════
    //  TICK LOGIC
    // ═════════════════════════════════════════════════════════════════════

    _onTick() {
        this.totalTicks++;

        // 1. Recalculate flow
        this.graph.recalculateFlow();

        // 2. Check wire failures
        if (this._checkWireFailure()) return; // meltdown started

        // 3. House spawning
        this._ticksSinceLastSpawn++;
        if (this._ticksSinceLastSpawn >= this._spawnInterval) {
            this._spawnHouse();
            this._ticksSinceLastSpawn = 0;
            // Accelerate difficulty
            this._spawnInterval = Math.max(
                GAMEPLAY.SPAWN_INTERVAL_MIN,
                this._spawnInterval * GAMEPLAY.SPAWN_ACCELERATION
            );
        }

        // 4. Starvation tracking
        if (this._checkStarvation()) return; // game over

        // 5. Update score
        const allHouses = this.graph.getAllNodes().filter(n => n.type === 'house');
        const unpowered = this.graph.getUnpoweredHouses();
        const poweredCount = allHouses.length - unpowered.length;
        this.score += poweredCount;
    }

    // ═════════════════════════════════════════════════════════════════════
    //  HOUSE SPAWNING
    // ═════════════════════════════════════════════════════════════════════

    _spawnHouse() {
        const { width, height } = this.scene.scale;
        const maxGX = Math.floor(width / GRID.CELL_SIZE) - 1;
        const maxGY = Math.floor(height / GRID.CELL_SIZE) - 1;
        const minDist = GAMEPLAY.MIN_SPAWN_DISTANCE;
        const allNodes = this.graph.getAllNodes();

        // Try random positions (cap attempts to avoid infinite loop)
        for (let attempt = 0; attempt < 200; attempt++) {
            const gx = 1 + Math.floor(Math.random() * (maxGX - 1));
            const gy = 1 + Math.floor(Math.random() * (maxGY - 1));

            // Check if cell is already occupied by a wire
            const existingCell = this.graph.getCell(gx, gy);
            if (existingCell) continue;

            // Check distance from existing nodes
            let tooClose = false;
            for (const node of allNodes) {
                const dx = Math.abs(node.gridX - gx);
                const dy = Math.abs(node.gridY - gy);
                if (Math.max(dx, dy) < minDist) {
                    tooClose = true;
                    break;
                }
            }
            if (tooClose) continue;

            // Valid position — spawn!
            const nodeId = this.graph.addNode('house', gx, gy);
            const node = this.graph.getNode(nodeId);
            this.scene._createHouse(node.x, node.y, nodeId);
            return;
        }
        // If no valid position found after 200 attempts, skip this spawn
    }

    // ═════════════════════════════════════════════════════════════════════
    //  STARVATION TRACKING
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Track unpowered houses and check for game over.
     * Returns true if game over triggered.
     */
    _checkStarvation() {
        const unpowered = this.graph.getUnpoweredHouses();
        const unpoweredIds = new Set(unpowered.map(h => h.id));

        // Reset counters for houses that are now powered
        for (const [houseId] of this._starvationCounters) {
            if (!unpoweredIds.has(houseId)) {
                this._starvationCounters.delete(houseId);
            }
        }

        // Increment counters for unpowered houses
        for (const house of unpowered) {
            const current = this._starvationCounters.get(house.id) || 0;
            const newVal = current + 1;
            this._starvationCounters.set(house.id, newVal);

            if (newVal >= GAMEPLAY.STARVATION_LIMIT) {
                this.gameOver = true;
                this.scene._showGameOver(`House at (${house.gridX},${house.gridY}) lost power`, this.score);
                return true;
            }
        }

        // Update visual countdowns on scene
        this.scene._updateStarvationDisplays(this._starvationCounters);
        return false;
    }

    // ═════════════════════════════════════════════════════════════════════
    //  WIRE FAILURE DETECTION
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Check if any wire just reached thermal >= 100 and failed.
     * If so, start the meltdown animation.
     * Returns true if meltdown started.
     */
    _checkWireFailure() {
        for (const cell of this.graph.getAllWires()) {
            if (cell.failed && !this._meltdownTriggered) {
                this._meltdownTriggered = true;
                this._meltdownEdgeId = `${cell.gx},${cell.gy}`;
                this._meltdownTimer = 800; // ms for flash animation
                this.scene._showMeltdownFlash(cell);
                return true;
            }
        }
        return false;
    }

    // ═════════════════════════════════════════════════════════════════════
    //  STATUS QUERIES (for HUD)
    // ═════════════════════════════════════════════════════════════════════

    /** Returns { powered, total } house counts. */
    getHouseCounts() {
        const allHouses = this.graph.getAllNodes().filter(n => n.type === 'house');
        const unpowered = this.graph.getUnpoweredHouses();
        return {
            powered: allHouses.length - unpowered.length,
            total: allHouses.length,
        };
    }

    /** Returns elapsed time as "MM:SS". */
    getTimeString() {
        const totalSec = Math.floor(this.elapsedMs / 1000);
        const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
        const ss = String(totalSec % 60).padStart(2, '0');
        return `${mm}:${ss}`;
    }
}
