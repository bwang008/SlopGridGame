/**
 * InputManager.js — Bridges Phaser pointer input to GraphManager.
 *
 * State machine:
 *   IDLE    → waiting for user input
 *   DRAWING → user is painting wire cells via drag or click-move-click
 *   ERASING → user is right-click dragging to erase wires
 *
 * Uses Bresenham interpolation for clean single-cell-wide paths.
 */

class InputManager {
    constructor(scene, graph) {
        this.scene = scene;
        this.graph = graph;

        this.state = 'IDLE';
        this.path = [];
        this.previewGraphic = null;

        scene.input.on('pointerdown', this._onPointerDown, this);
        scene.input.on('pointermove', this._onPointerMove, this);
        scene.input.on('pointerup',   this._onPointerUp,   this);
        scene.game.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // ── Helpers ──

    _snapToGrid(px, py) {
        return { gx: Math.floor(px / GRID.CELL_SIZE), gy: Math.floor(py / GRID.CELL_SIZE) };
    }

    _isValidWireTarget(gx, gy) {
        const cell = this.graph.getCell(gx, gy);
        if (cell && (cell.type === 'plant' || cell.type === 'house')) return false;
        if (this.path.some(p => p.gx === gx && p.gy === gy)) return false;
        return true; // allows existing wires (for connecting paths)
    }

    // ── Pointer Events ──

    _onPointerDown(pointer) {
        if (pointer.button === 2) {
            if (this.state === 'DRAWING') this._cancelDrawing();
            this.state = 'ERASING';
            this._eraseAt(pointer.x, pointer.y);
            return;
        }
        if (pointer.button === 0) {
            if (this.state === 'IDLE') {
                this.state = 'DRAWING';
                this.path = [];
                const snap = this._snapToGrid(pointer.x, pointer.y);
                if (this._isValidWireTarget(snap.gx, snap.gy)) {
                    this.path.push({ gx: snap.gx, gy: snap.gy });
                }
                this._drawPreview();
            } else if (this.state === 'DRAWING') {
                this._commitDrawing();
            }
        }
    }

    _onPointerMove(pointer) {
        if (this.state === 'ERASING') {
            this._eraseAt(pointer.x, pointer.y);
            return;
        }
        if (this.state === 'DRAWING') {
            const snap = this._snapToGrid(pointer.x, pointer.y);
            if (this.path.length === 0) {
                if (this._isValidWireTarget(snap.gx, snap.gy)) {
                    this.path.push({ gx: snap.gx, gy: snap.gy });
                    this._drawPreview();
                }
                return;
            }
            const last = this.path[this.path.length - 1];
            if (last.gx !== snap.gx || last.gy !== snap.gy) {
                this._bresenhamInterpolate(last, snap);
                this._drawPreview();
            }
        }
    }

    _onPointerUp(pointer) {
        if (pointer.button === 2) {
            if (this.state === 'ERASING') this.state = 'IDLE';
            return;
        }
        if (pointer.button === 0 && this.state === 'DRAWING') {
            if (this.path.length > 1) {
                this._commitDrawing();
            }
            // If path.length <= 1, stay in DRAWING for click-move-click
        }
    }

    // ── Bresenham Line Interpolation ──

    _bresenhamInterpolate(from, to) {
        let cx = from.gx, cy = from.gy;
        const dx = Math.abs(to.gx - cx), dy = Math.abs(to.gy - cy);
        const sx = cx < to.gx ? 1 : -1, sy = cy < to.gy ? 1 : -1;
        let err = dx - dy;

        while (cx !== to.gx || cy !== to.gy) {
            const e2 = 2 * err;
            if (e2 > -dy) { err -= dy; cx += sx; }
            if (e2 < dx)  { err += dx; cy += sy; }
            if (this._isValidWireTarget(cx, cy)) {
                this.path.push({ gx: cx, gy: cy });
            } else {
                break; // stop at obstacles
            }
        }
    }

    // ── Actions ──

    _commitDrawing() {
        if (this.path.length > 0) {
            let added = false;
            for (const p of this.path) {
                if (this.graph.addWire(p.gx, p.gy)) added = true;
            }
            // Connect consecutive path cells only
            for (let i = 0; i < this.path.length - 1; i++) {
                this.graph.connectWires(
                    this.path[i].gx, this.path[i].gy,
                    this.path[i + 1].gx, this.path[i + 1].gy
                );
            }
            this.graph.recalculateFlow();
        }
        this._cancelDrawing();
    }

    _cancelDrawing() {
        this.state = 'IDLE';
        this.path = [];
        if (this.previewGraphic) this.previewGraphic.clear();
    }

    _eraseAt(px, py) {
        const snap = this._snapToGrid(px, py);
        if (this.graph.removeWire(snap.gx, snap.gy)) {
            this.graph.recalculateFlow();
        }
    }

    // ── Preview Rendering ──

    _drawPreview() {
        if (!this.previewGraphic) {
            this.previewGraphic = this.scene.add.graphics();
            this.previewGraphic.setDepth(1000);
        }
        const g = this.previewGraphic;
        g.clear();
        if (this.path.length === 0) return;

        const color = 0x00e5ff;

        // Glow path
        g.lineStyle(WIRE.GLOW_WIDTH, color, WIRE.GLOW_ALPHA);
        g.beginPath();
        for (let i = 0; i < this.path.length; i++) {
            const cx = this.path[i].gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            const cy = this.path[i].gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            i === 0 ? g.moveTo(cx, cy) : g.lineTo(cx, cy);
        }
        g.strokePath();

        // Main path
        g.lineStyle(WIRE.WIDTH, color, 0.9);
        g.beginPath();
        for (let i = 0; i < this.path.length; i++) {
            const cx = this.path[i].gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            const cy = this.path[i].gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            i === 0 ? g.moveTo(cx, cy) : g.lineTo(cx, cy);
        }
        g.strokePath();

        // Cell indicators
        g.fillStyle(color, 0.4);
        for (const p of this.path) {
            const cx = p.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            const cy = p.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            g.fillRect(cx - 4, cy - 4, 8, 8);
        }
    }

    update(time, delta) {}
}
