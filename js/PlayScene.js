/**
 * PlayScene.js — Main game scene for Neon Grid.
 *
 * Responsibilities:
 *   - Draw the blueprint grid background
 *   - Render Power Plant (source) and House (sink) nodes with glow + pulse
 *   - Sync wire visuals from GraphManager state each frame (dynamic rendering)
 *   - Orchestrate GraphManager, InputManager & GameLoop
 *   - HUD: speed controls, score/status, starvation countdowns
 *   - Game Over screen
 */

class PlayScene extends Phaser.Scene {
    constructor() {
        super({ key: 'PlayScene' });

        // Rendered nodes — { graphic, type, x, y, graphId }
        this.nodes = [];
        // Active wire visuals keyed by GraphManager edge ID
        this._wirePool = new Map();
        this.gridGraphics = null;

        /** @type {GraphManager} */
        this.graph = null;
        /** @type {InputManager} */
        this.inputManager = null;
        /** @type {GameLoop} */
        this.gameLoop = null;

        // ── HUD / UI elements ──
        this._hudStatus = null;     // top-right status text
        this._hudSpeed = null;      // bottom-right speed text
        this._speedButtons = [];    // speed control button texts
        this._starvationTexts = new Map(); // nodeId → Phaser text object
        this._gameOverGroup = null; // container for game over overlay
        this._meltdownGraphic = null;
    }

    // ── PRELOAD ──────────────────────────────────────────────────────────
    preload() {
        // No external assets needed.
    }

    // ── CREATE ───────────────────────────────────────────────────────────
    create() {
        const { width, height } = this.scale;

        // 1) Blueprint grid
        this.gridGraphics = this.add.graphics();
        this._drawGrid(width, height);

        // 2) Graph engine
        this.graph = new GraphManager();

        // 3) Initial layout: 1 plant + 2 houses
        this._createInitialLayout(width, height);

        // 4) Input system
        this.inputManager = new InputManager(this, this.graph);

        // 5) Game loop
        this.gameLoop = new GameLoop(this, this.graph);

        // 6) Speed keyboard controls
        this.input.keyboard.on('keydown-UP', () => this.gameLoop.speedUp());
        this.input.keyboard.on('keydown-DOWN', () => this.gameLoop.speedDown());

        // 7) HUD
        this._createHUD();

        // 8) Redraw grid on window resize
        this.scale.on('resize', (gameSize) => {
            this._drawGrid(gameSize.width, gameSize.height);
        });
    }

    // ── UPDATE (called every frame) ──────────────────────────────────────
    update(time, delta) {
        // Game loop tick
        if (this.gameLoop) {
            this.gameLoop.update(time, delta);
        }

        // Pulse all nodes
        this._animateNodes(time);

        // Sync wire visuals from graph state
        this._syncWires();

        // Animate wires (flash + particles)
        this._animateWires(time, delta);

        // Input manager tick
        if (this.inputManager) {
            this.inputManager.update(time, delta);
        }

        // Update HUD
        this._updateHUD();
    }

    // =====================================================================
    //  GRID RENDERING
    // =====================================================================

    _drawGrid(width, height) {
        const g = this.gridGraphics;
        g.clear();
        g.lineStyle(GRID.LINE_WIDTH, GRID.LINE_COLOR, GRID.LINE_ALPHA);

        for (let x = 0; x <= width; x += GRID.CELL_SIZE) {
            g.moveTo(x, 0);
            g.lineTo(x, height);
        }
        for (let y = 0; y <= height; y += GRID.CELL_SIZE) {
            g.moveTo(0, y);
            g.lineTo(width, y);
        }
        g.strokePath();
    }

    // =====================================================================
    //  NODE RENDERING
    // =====================================================================

    /**
     * Create a Power Plant node (glowing circle).
     */
    _createPlant(x, y, graphId) {
        const g = this.add.graphics();

        g.fillStyle(COLORS.PLANT_GLOW, NODE.GLOW_ALPHA);
        g.fillCircle(0, 0, NODE.GLOW_RADIUS);

        g.fillStyle(COLORS.PLANT_GLOW, NODE.GLOW_ALPHA * 1.5);
        g.fillCircle(0, 0, NODE.GLOW_RADIUS * 0.7);

        g.fillStyle(COLORS.PLANT_CORE, 1);
        g.fillCircle(0, 0, NODE.PLANT_RADIUS);

        g.fillStyle(0xffffff, 0.3);
        g.fillCircle(-4, -4, NODE.PLANT_RADIUS * 0.35);

        g.setPosition(x, y);

        const node = { graphic: g, type: 'plant', x, y, graphId: graphId || null };
        this.nodes.push(node);
        return node;
    }

    /**
     * Create a House node (glowing square).
     */
    _createHouse(x, y, graphId) {
        const g = this.add.graphics();
        const half = NODE.HOUSE_SIZE / 2;

        g.fillStyle(COLORS.HOUSE_GLOW, NODE.GLOW_ALPHA);
        g.fillRoundedRect(
            -NODE.GLOW_RADIUS, -NODE.GLOW_RADIUS,
            NODE.GLOW_RADIUS * 2, NODE.GLOW_RADIUS * 2, 6
        );

        g.fillStyle(COLORS.HOUSE_GLOW, NODE.GLOW_ALPHA * 1.5);
        const midGlow = NODE.GLOW_RADIUS * 0.7;
        g.fillRoundedRect(-midGlow, -midGlow, midGlow * 2, midGlow * 2, 4);

        g.fillStyle(COLORS.HOUSE_CORE, 1);
        g.fillRoundedRect(-half, -half, NODE.HOUSE_SIZE, NODE.HOUSE_SIZE, 3);

        g.fillStyle(0xffffff, 0.25);
        g.fillRoundedRect(-half + 4, -half + 4,
            NODE.HOUSE_SIZE * 0.4, NODE.HOUSE_SIZE * 0.4, 2
        );

        g.setPosition(x, y);

        const node = { graphic: g, type: 'house', x, y, graphId: graphId || null };
        this.nodes.push(node);
        return node;
    }

    // =====================================================================
    //  WIRE RENDERING (DYNAMIC)
    // =====================================================================

    _thermalToColor(thermal) {
        if (thermal <= THERMAL.COOL_MAX) return COLORS.WIRE_COOL;
        if (thermal <= THERMAL.WARM_MAX) return COLORS.WIRE_WARM;
        if (thermal <= THERMAL.HOT_MAX)  return COLORS.WIRE_HOT;
        return COLORS.WIRE_CRITICAL;
    }

    _createWireVisual(edgeId, startX, startY, endX, endY, thermal, flow) {
        const hasFlow = flow > 0;
        const color = this._thermalToColor(thermal);
        const isCritical = thermal > THERMAL.HOT_MAX && hasFlow;

        const glowG = this.add.graphics();
        glowG.lineStyle(WIRE.GLOW_WIDTH, color, WIRE.GLOW_ALPHA);
        glowG.beginPath(); glowG.moveTo(startX, startY); glowG.lineTo(endX, endY); glowG.strokePath();

        const wireG = this.add.graphics();
        wireG.lineStyle(WIRE.WIDTH, color, 1);
        wireG.beginPath(); wireG.moveTo(startX, startY); wireG.lineTo(endX, endY); wireG.strokePath();

        const particles = [];
        for (let i = 0; i < WIRE.PARTICLE_COUNT; i++) {
            const dot = this.add.graphics();
            const pColor = thermal <= THERMAL.COOL_MAX ? 0xffffff : color;
            dot.fillStyle(pColor, 0.9);
            dot.fillCircle(0, 0, WIRE.PARTICLE_RADIUS);
            const progress = i / WIRE.PARTICLE_COUNT;
            dot.setPosition(
                startX + (endX - startX) * progress,
                startY + (endY - startY) * progress
            );
            dot.setVisible(hasFlow);
            particles.push({ graphic: dot, progress });
        }

        const visual = {
            edgeId, startX, startY, endX, endY,
            thermal, color, isCritical, flow: flow || 0,
            glowGraphic: glowG, wireGraphic: wireG, particles,
        };
        this._wirePool.set(edgeId, visual);
        return visual;
    }

    _updateWireVisual(visual, thermal, flow, startX, startY, endX, endY) {
        const hasFlow = flow > 0;
        const color = this._thermalToColor(thermal);
        const isCritical = thermal > THERMAL.HOT_MAX && hasFlow;

        // Update coordinates dynamically so particles flow the right way
        const coordsChanged = visual.startX !== startX || visual.startY !== startY || visual.endX !== endX || visual.endY !== endY;
        visual.startX = startX;
        visual.startY = startY;
        visual.endX = endX;
        visual.endY = endY;

        if (visual.color !== color || visual.flow !== flow || visual.thermal !== thermal || coordsChanged) {
            visual.glowGraphic.clear();
            visual.glowGraphic.lineStyle(WIRE.GLOW_WIDTH, color, WIRE.GLOW_ALPHA);
            visual.glowGraphic.beginPath();
            visual.glowGraphic.moveTo(visual.startX, visual.startY);
            visual.glowGraphic.lineTo(visual.endX, visual.endY);
            visual.glowGraphic.strokePath();

            visual.wireGraphic.clear();
            visual.wireGraphic.lineStyle(WIRE.WIDTH, color, 1);
            visual.wireGraphic.beginPath();
            visual.wireGraphic.moveTo(visual.startX, visual.startY);
            visual.wireGraphic.lineTo(visual.endX, visual.endY);
            visual.wireGraphic.strokePath();

            for (const p of visual.particles) {
                p.graphic.clear();
                const pColor = thermal <= THERMAL.COOL_MAX ? 0xffffff : color;
                p.graphic.fillStyle(pColor, 0.9);
                p.graphic.fillCircle(0, 0, WIRE.PARTICLE_RADIUS);
                p.graphic.setVisible(hasFlow);
            }
            visual.color = color;
        }
        visual.thermal = thermal;
        visual.isCritical = isCritical;
        visual.flow = flow || 0;
    }

    _destroyWireVisual(visual) {
        visual.glowGraphic.destroy();
        visual.wireGraphic.destroy();
        for (const p of visual.particles) p.graphic.destroy();
    }

    _syncWires() {
        if (!this.graph) return;
        const currentSegments = this.graph.getVisualSegments();
        const liveIds = new Set();

        for (const seg of currentSegments) {
            liveIds.add(seg.id);
            if (this._wirePool.has(seg.id)) {
                this._updateWireVisual(this._wirePool.get(seg.id), seg.thermal, seg.flow, seg.startX, seg.startY, seg.endX, seg.endY);
            } else {
                this._createWireVisual(
                    seg.id, seg.startX, seg.startY, seg.endX, seg.endY,
                    seg.thermal, seg.flow
                );
            }
        }
        for (const [edgeId, visual] of this._wirePool) {
            if (!liveIds.has(edgeId)) {
                this._destroyWireVisual(visual);
                this._wirePool.delete(edgeId);
            }
        }
    }

    // =====================================================================
    //  INITIAL LAYOUT (replaces old _createDemoLayout)
    // =====================================================================

    _createInitialLayout(width, height) {
        const cx = Math.floor(width / 2 / GRID.CELL_SIZE);
        const cy = Math.floor(height / 2 / GRID.CELL_SIZE);

        // 1 Power Plant at center
        const plantId = this.graph.addNode('plant', cx, cy);
        const plantNode = this.graph.getNode(plantId);
        this._createPlant(plantNode.x, plantNode.y, plantId);

        // 2 Houses nearby (4-5 cells away)
        const offsets = [
            { dx: -4, dy: -2 },
            { dx:  4, dy:  2 },
        ];
        for (const off of offsets) {
            const hx = cx + off.dx;
            const hy = cy + off.dy;
            const houseId = this.graph.addNode('house', hx, hy);
            const houseNode = this.graph.getNode(houseId);
            this._createHouse(houseNode.x, houseNode.y, houseId);
        }
    }

    // =====================================================================
    //  HUD — Speed Controls (bottom-right)
    // =====================================================================

    _createHUD() {
        const hudStyle = {
            fontFamily: '"Inter", "Segoe UI", monospace',
            fontSize: '14px',
            color: '#8ab4d8',
            stroke: '#0a0f18',
            strokeThickness: 3,
        };

        const btnStyle = {
            fontFamily: '"Inter", "Segoe UI", monospace',
            fontSize: '18px',
            color: '#00e5ff',
            backgroundColor: '#0d1a2a',
            padding: { x: 8, y: 4 },
            stroke: '#0a0f18',
            strokeThickness: 2,
        };

        // ── Status HUD (top-right) ──
        this._hudStatus = this.add.text(0, 0, '', {
            ...hudStyle,
            fontSize: '15px',
            align: 'right',
            lineSpacing: 6,
        }).setOrigin(1, 0).setDepth(2000).setScrollFactor(0);

        // ── Speed label (bottom-right) ──
        this._hudSpeed = this.add.text(0, 0, '▶', {
            fontFamily: '"Inter", "Segoe UI", monospace',
            fontSize: '20px',
            color: '#00e5ff',
            stroke: '#0a0f18',
            strokeThickness: 3,
        }).setOrigin(1, 1).setDepth(2000).setScrollFactor(0);

        // ── Speed buttons (bottom-right row) ──
        const buttons = [
            { label: '◀◀', action: () => this.gameLoop.speedDown() },
            { label: '⏸', action: () => this.gameLoop.togglePause() },
            { label: '▶▶', action: () => this.gameLoop.speedUp() },
        ];

        buttons.forEach((b, i) => {
            const txt = this.add.text(0, 0, b.label, btnStyle)
                .setOrigin(0.5, 1)
                .setDepth(2000)
                .setScrollFactor(0)
                .setInteractive({ useHandCursor: true });

            txt.on('pointerover', () => {
                txt.setColor('#ffffff');
                txt.setShadow(0, 0, '#00e5ff', 6, true, true);
            });
            txt.on('pointerout', () => {
                txt.setColor('#00e5ff');
                txt.setShadow(0, 0, 'transparent', 0);
            });
            txt.on('pointerdown', b.action);
            this._speedButtons.push(txt);
        });

        // ── Legend (top-left) ──
        this.add.text(20, 20,
            '⚡ NEON GRID\n\n' +
            'Drag nodes to draw wires\n' +
            'Right-click to remove\n' +
            '↑/↓  Speed control',
            { ...hudStyle, fontSize: '12px', color: '#4a6a8a', lineSpacing: 5 }
        ).setDepth(2000).setScrollFactor(0);

        // Position all HUD elements
        this._positionHUD();
        this.scale.on('resize', () => this._positionHUD());
    }

    _positionHUD() {
        const { width, height } = this.scale;
        const pad = 20;

        // Status HUD — top right
        if (this._hudStatus) {
            this._hudStatus.setPosition(width - pad, pad);
        }

        // Speed label — bottom right
        if (this._hudSpeed) {
            this._hudSpeed.setPosition(width - pad, height - pad);
        }

        // Speed buttons — bottom right, to the left of speed label
        const btnY = height - pad;
        const speedLabelWidth = this._hudSpeed ? this._hudSpeed.width + 12 : 40;
        const totalBtnWidth = this._speedButtons.length * 50;
        const startX = width - pad - speedLabelWidth - totalBtnWidth;

        this._speedButtons.forEach((btn, i) => {
            btn.setPosition(startX + i * 50 + 25, btnY);
        });
    }

    // =====================================================================
    //  HUD — Update each frame
    // =====================================================================

    _updateHUD() {
        if (!this.gameLoop || this.gameLoop.gameOver) return;

        const counts = this.gameLoop.getHouseCounts();
        const timeStr = this.gameLoop.getTimeString();
        const score = this.gameLoop.score;
        const speedLabel = this.gameLoop.getSpeedLabel();

        if (this._hudStatus) {
            this._hudStatus.setText(
                `Houses: ${counts.powered} / ${counts.total}\n` +
                `Time: ${timeStr}\n` +
                `Score: ${score}`
            );
        }

        if (this._hudSpeed) {
            this._hudSpeed.setText(speedLabel);
        }
    }

    // =====================================================================
    //  STARVATION COUNTDOWN DISPLAY
    // =====================================================================

    /**
     * Called by GameLoop each tick with the current starvation counters.
     * @param {Map<number, number>} counters  — nodeId → ticks unpowered
     */
    _updateStarvationDisplays(counters) {
        // Remove texts for houses no longer starving
        for (const [nodeId, txt] of this._starvationTexts) {
            if (!counters.has(nodeId)) {
                txt.destroy();
                this._starvationTexts.delete(nodeId);
            }
        }

        // Create/update texts
        for (const [nodeId, ticks] of counters) {
            const node = this.graph.getNode(nodeId);
            if (!node) continue;

            const remaining = GAMEPLAY.STARVATION_LIMIT - ticks;
            const fraction = remaining / GAMEPLAY.STARVATION_LIMIT;

            // Color: green → yellow → red as timer runs down
            let color;
            if (fraction > 0.5) color = '#44ff88';
            else if (fraction > 0.25) color = '#ffcc00';
            else color = '#ff3344';

            if (this._starvationTexts.has(nodeId)) {
                const txt = this._starvationTexts.get(nodeId);
                txt.setText(`${remaining}`);
                txt.setColor(color);
                txt.setPosition(node.x, node.y - NODE.GLOW_RADIUS - 12);
            } else {
                const txt = this.add.text(node.x, node.y - NODE.GLOW_RADIUS - 12,
                    `${remaining}`, {
                    fontFamily: '"Inter", monospace',
                    fontSize: '13px',
                    fontStyle: 'bold',
                    color: color,
                    stroke: '#000000',
                    strokeThickness: 3,
                }).setOrigin(0.5, 1).setDepth(1500);
                this._starvationTexts.set(nodeId, txt);
            }
        }
    }

    // =====================================================================
    //  MELTDOWN ANIMATION
    // =====================================================================

    _showMeltdownFlash(cell) {
        const cx = cell.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
        const cy = cell.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
        
        const g = this.add.graphics();
        g.setDepth(3000);

        // Flash over the specific cell tile
        g.fillStyle(0xffffff, 1);
        g.fillRect(cx - 15, cy - 15, 30, 30);

        g.lineStyle(6, 0xff0000, 0.8);
        g.strokeRect(cx - 20, cy - 20, 40, 40);

        this._meltdownGraphic = g;

        this.tweens.add({
            targets: g,
            alpha: { from: 1, to: 0 },
            duration: 800,
            ease: 'Power2',
        });
    }

    // =====================================================================
    //  GAME OVER SCREEN
    // =====================================================================

    /**
     * Show the game over overlay.
     * @param {string} reason — "House lost power" or "Wire meltdown"
     * @param {number} score  — final score
     */
    _showGameOver(reason, score) {
        const { width, height } = this.scale;

        // ── Semi-transparent dark overlay ──
        const overlay = this.add.graphics();
        overlay.fillStyle(0x000000, 0.75);
        overlay.fillRect(0, 0, width, height);
        overlay.setDepth(4000).setScrollFactor(0);

        // ── "GRID FAILURE" title ──
        const titleStyle = {
            fontFamily: '"Inter", "Segoe UI", sans-serif',
            fontSize: '56px',
            fontStyle: 'bold',
            color: '#ff2233',
            stroke: '#660000',
            strokeThickness: 4,
        };
        const title = this.add.text(width / 2, height / 2 - 80, 'GRID FAILURE', titleStyle)
            .setOrigin(0.5)
            .setDepth(4001)
            .setScrollFactor(0);

        // Glow pulse on title
        this.tweens.add({
            targets: title,
            alpha: { from: 1, to: 0.5 },
            yoyo: true,
            repeat: -1,
            duration: 800,
            ease: 'Sine.easeInOut',
        });

        // ── Reason ──
        const reasonStyle = {
            fontFamily: '"Inter", "Segoe UI", sans-serif',
            fontSize: '20px',
            color: '#cc8888',
            stroke: '#000000',
            strokeThickness: 2,
        };
        this.add.text(width / 2, height / 2 - 10, reason, reasonStyle)
            .setOrigin(0.5)
            .setDepth(4001)
            .setScrollFactor(0);

        // ── Final score ──
        const scoreStyle = {
            fontFamily: '"Inter", monospace',
            fontSize: '24px',
            color: '#00e5ff',
            stroke: '#000000',
            strokeThickness: 3,
        };
        this.add.text(width / 2, height / 2 + 30, `Score: ${score}`, scoreStyle)
            .setOrigin(0.5)
            .setDepth(4001)
            .setScrollFactor(0);

        // ── Time survived ──
        const timeStr = this.gameLoop ? this.gameLoop.getTimeString() : '00:00';
        this.add.text(width / 2, height / 2 + 60, `Time: ${timeStr}`, {
            ...reasonStyle,
            fontSize: '16px',
            color: '#8ab4d8',
        }).setOrigin(0.5).setDepth(4001).setScrollFactor(0);

        // ── RESTART button ──
        const restartBtn = this.add.text(width / 2, height / 2 + 120, '[ RESTART ]', {
            fontFamily: '"Inter", "Segoe UI", monospace',
            fontSize: '24px',
            fontStyle: 'bold',
            color: '#00e5ff',
            backgroundColor: '#0d1a2a',
            padding: { x: 24, y: 10 },
            stroke: '#003355',
            strokeThickness: 2,
        }).setOrigin(0.5)
          .setDepth(4001)
          .setScrollFactor(0)
          .setInteractive({ useHandCursor: true });

        restartBtn.on('pointerover', () => {
            restartBtn.setColor('#ffffff');
            restartBtn.setShadow(0, 0, '#00e5ff', 10, true, true);
        });
        restartBtn.on('pointerout', () => {
            restartBtn.setColor('#00e5ff');
            restartBtn.setShadow(0, 0, 'transparent', 0);
        });
        restartBtn.on('pointerdown', () => {
            // Clean restart — reload the scene
            this._cleanup();
            this.scene.restart();
        });
    }

    /**
     * Clean up DOM/state before restart.
     */
    _cleanup() {
        // Destroy starvation texts
        for (const [, txt] of this._starvationTexts) {
            txt.destroy();
        }
        this._starvationTexts.clear();

        // Destroy meltdown graphic
        if (this._meltdownGraphic) {
            this._meltdownGraphic.destroy();
            this._meltdownGraphic = null;
        }

        // Destroy wire pool
        for (const [, visual] of this._wirePool) {
            this._destroyWireVisual(visual);
        }
        this._wirePool.clear();
    }

    // =====================================================================
    //  ANIMATIONS
    // =====================================================================

    _animateNodes(time) {
        if (this.gameLoop && this.gameLoop.speed === 0) return;
        
        for (const node of this.nodes) {
            const pulse = 1 + Math.sin(time * NODE.PULSE_SPEED) * NODE.PULSE_AMPLITUDE;
            node.graphic.setScale(pulse);
        }
    }

    _animateWires(time, delta) {
        // Pause particles when game is paused
        const paused = this.gameLoop && this.gameLoop.speed === 0;

        for (const wire of this._wirePool.values()) {
            // Critical flash (only when not paused and has flow)
            if (wire.isCritical && !paused) {
                const flash = 0.65 + 0.35 * Math.sin(time * 0.001 * THERMAL.FLASH_SPEED);
                wire.wireGraphic.setAlpha(flash);
                wire.glowGraphic.setAlpha(flash * WIRE.GLOW_ALPHA);
            }

            // Particle movement: skip if paused or no flow
            if (paused || wire.flow <= 0) continue;

            const speed = WIRE.PARTICLE_SPEED * (delta / 1000);
            for (const p of wire.particles) {
                p.progress += speed;
                if (p.progress >= 1) p.progress -= 1;
                const px = wire.startX + (wire.endX - wire.startX) * p.progress;
                const py = wire.startY + (wire.endY - wire.startY) * p.progress;
                p.graphic.setPosition(px, py);
            }
        }
    }
}
