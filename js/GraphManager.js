/**
 * GraphManager.js — Spatial grid graph engine for Neon Grid.
 * Models the game board as a 2D cell map. Wire cells track explicit connections
 * so only deliberately drawn paths render visually and carry flow.
 * ZERO Phaser dependencies.
 */

class GraphManager {
    constructor() {
        this.nodes = new Map();
        this.cells = new Map();
        this._nextNodeId = 1;
    }

    _cellKey(gx, gy) { return `${gx},${gy}`; }

    // ─── Node CRUD ───────────────────────────────────────────────

    addNode(type, gridX, gridY) {
        const id = this._nextNodeId++;
        const node = {
            id, type, gridX, gridY,
            x: gridX * GRID.CELL_SIZE + GRID.CELL_SIZE / 2,
            y: gridY * GRID.CELL_SIZE + GRID.CELL_SIZE / 2,
            supply: type === 'plant' ? GAMEPLAY.DEFAULT_SUPPLY : 0,
            demand: type === 'house' ? GAMEPLAY.DEFAULT_DEMAND : 0,
            receivedPower: 0,
        };
        this.nodes.set(id, node);
        this.cells.set(this._cellKey(gridX, gridY), {
            type, gx: gridX, gy: gridY, nodeId: id, failed: false
        });
        return id;
    }

    removeNode(nodeId) {
        const node = this.nodes.get(nodeId);
        if (node) {
            this.cells.delete(this._cellKey(node.gridX, node.gridY));
            this.nodes.delete(nodeId);
        }
    }

    // ─── Wire CRUD ───────────────────────────────────────────────

    addWire(gx, gy, capacity) {
        const key = this._cellKey(gx, gy);
        if (this.cells.has(key)) return false;
        this.cells.set(key, {
            type: 'wire', gx, gy,
            capacity: capacity != null ? capacity : GAMEPLAY.DEFAULT_CAPACITY,
            currentFlow: 0, thermal: 0, failed: false,
            connections: new Set(),
        });
        return true;
    }

    removeWire(gx, gy) {
        const key = this._cellKey(gx, gy);
        const cell = this.cells.get(key);
        if (cell && cell.type === 'wire') {
            for (const connKey of cell.connections) {
                const nb = this.cells.get(connKey);
                if (nb && nb.connections) nb.connections.delete(key);
            }
            this.cells.delete(key);
            return true;
        }
        return false;
    }

    connectWires(gx1, gy1, gx2, gy2) {
        const k1 = this._cellKey(gx1, gy1);
        const k2 = this._cellKey(gx2, gy2);
        const c1 = this.cells.get(k1);
        const c2 = this.cells.get(k2);
        if (!c1 || !c2) return;
        if (c1.connections) c1.connections.add(k2);
        if (c2.connections) c2.connections.add(k1);
    }

    // ─── Getters ─────────────────────────────────────────────────

    getNode(id) { return this.nodes.get(id) || null; }
    getAllNodes() { return Array.from(this.nodes.values()); }
    getCell(gx, gy) { return this.cells.get(this._cellKey(gx, gy)) || null; }
    getAllWires() { return Array.from(this.cells.values()).filter(c => c.type === 'wire'); }

    // ─── Neighbors ───────────────────────────────────────────────

    _getNeighbors(gx, gy) {
        const key = this._cellKey(gx, gy);
        const cell = this.cells.get(key);
        if (!cell) return [];

        const neighbors = [];
        const added = new Set();

        // Wire-to-wire: explicit connections only
        if (cell.type === 'wire' && cell.connections) {
            for (const connKey of cell.connections) {
                const nb = this.cells.get(connKey);
                if (nb && !nb.failed && !added.has(connKey)) {
                    neighbors.push(nb);
                    added.add(connKey);
                }
            }
        }

        // Wire↔Node: spatial 4-way adjacency
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (Math.abs(dx) + Math.abs(dy) !== 1) continue; // Only 4-way
                const nKey = this._cellKey(gx + dx, gy + dy);
                if (added.has(nKey)) continue;
                const nb = this.cells.get(nKey);
                if (!nb || nb.failed) continue;
                if ((cell.type === 'wire' && (nb.type === 'plant' || nb.type === 'house')) ||
                    ((cell.type === 'plant' || cell.type === 'house') && nb.type === 'wire')) {
                    neighbors.push(nb);
                    added.add(nKey);
                }
            }
        }
        return neighbors;
    }

    // ─── Flow Calculation ────────────────────────────────────────

    recalculateFlow() {
        this.flowVectors = new Map(); // Tracks direction and amount of net flow between adjacent cells

        for (const cell of this.cells.values()) {
            if (cell.type === 'wire' && !cell.failed) cell.currentFlow = 0;
        }
        for (const node of this.nodes.values()) {
            if (node.type === 'house') node.receivedPower = 0;
        }

        const remainingSupply = new Map();
        for (const node of this.nodes.values()) {
            if (node.type === 'plant') remainingSupply.set(node.id, node.supply);
        }

        const houses = this.getAllNodes().filter(n => n.type === 'house');
        for (const house of houses) {
            let remainingDemand = house.demand;
            while (remainingDemand > 0) {
                const result = this._bfsToPlant(house.gridX, house.gridY, remainingSupply);
                if (!result) break;
                const { plantId, path } = result;
                const plantSupply = remainingSupply.get(plantId);
                let maxFlow = Math.min(remainingDemand, plantSupply);
                for (const c of path) {
                    if (c.type === 'wire') maxFlow = Math.min(maxFlow, c.capacity - c.currentFlow);
                }
                maxFlow = Math.max(0, maxFlow);
                if (maxFlow <= 0) break;
                for (const c of path) { if (c.type === 'wire') c.currentFlow += maxFlow; }

                // Track directional flow vectors from Plant -> House
                for (let i = 0; i < path.length - 1; i++) {
                    const fromCell = path[i];
                    const toCell = path[i+1];
                    const edgeStr = `${fromCell.gx},${fromCell.gy}|${toCell.gx},${toCell.gy}`;
                    this.flowVectors.set(edgeStr, (this.flowVectors.get(edgeStr) || 0) + maxFlow);
                }

                remainingSupply.set(plantId, plantSupply - maxFlow);
                remainingDemand -= maxFlow;
                house.receivedPower += maxFlow;
            }
        }
        this._updateThermals();
    }

    _bfsToPlant(startX, startY, remainingSupply) {
        const startKey = this._cellKey(startX, startY);
        const startCell = this.cells.get(startKey);
        if (!startCell) return null;
        const visited = new Set([startKey]);
        const parent = new Map();
        const queue = [startCell];
        while (queue.length > 0) {
            const current = queue.shift();
            if (current.type === 'plant' && (remainingSupply.get(current.nodeId) || 0) > 0) {
                const path = [];
                let step = current;
                while (step) {
                    path.unshift(step);
                    const pKey = parent.get(this._cellKey(step.gx, step.gy));
                    step = pKey ? this.cells.get(pKey) : null;
                }
                return { plantId: current.nodeId, path };
            }
            for (const nb of this._getNeighbors(current.gx, current.gy)) {
                if (nb.type === 'house') continue;
                if (nb.type === 'wire' && nb.currentFlow >= nb.capacity) continue;
                const nbKey = this._cellKey(nb.gx, nb.gy);
                if (!visited.has(nbKey)) {
                    visited.add(nbKey);
                    parent.set(nbKey, this._cellKey(current.gx, current.gy));
                    queue.push(nb);
                }
            }
        }
        return null;
    }

    _updateThermals() {
        const threshold = GAMEPLAY.THERMAL_LOAD_THRESHOLD;
        const heatRate = GAMEPLAY.THERMAL_HEAT_RATE;
        const coolRate = GAMEPLAY.THERMAL_COOL_RATE;
        for (const cell of this.cells.values()) {
            if (cell.type !== 'wire' || cell.failed) continue;
            const loadFraction = cell.capacity > 0 ? cell.currentFlow / cell.capacity : 0;
            if (loadFraction > threshold) {
                cell.thermal += heatRate * loadFraction;
            } else {
                cell.thermal -= coolRate;
            }
            cell.thermal = Math.max(0, Math.min(100, cell.thermal));
            if (cell.thermal >= 100) { cell.failed = true; cell.currentFlow = 0; }
        }
    }

    // ─── Query Methods ───────────────────────────────────────────

    isConnected(nodeId) {
        const node = this.nodes.get(nodeId);
        if (!node) return false;
        const startKey = this._cellKey(node.gridX, node.gridY);
        const visited = new Set([startKey]);
        const queue = [this.cells.get(startKey)];
        while (queue.length > 0) {
            const current = queue.shift();
            if (!current) continue;
            if (current.type === 'plant') return true;
            for (const nb of this._getNeighbors(current.gx, current.gy)) {
                if (nb.type === 'house' && nb.nodeId !== nodeId) continue;
                const nbKey = this._cellKey(nb.gx, nb.gy);
                if (!visited.has(nbKey)) { visited.add(nbKey); queue.push(nb); }
            }
        }
        return false;
    }

    getUnpoweredHouses() {
        return this.getAllNodes().filter(n => n.type === 'house' && n.receivedPower <= 0);
    }

    // ─── Visual Segments ─────────────────────────────────────────

    getVisualSegments() {
        const segments = [];
        const seen = new Set();

        for (const cell of this.cells.values()) {
            if (cell.type !== 'wire' || cell.failed) continue;
            const cx = cell.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            const cy = cell.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
            const key = this._cellKey(cell.gx, cell.gy);

            // Wire-to-wire: explicit connections
            if (cell.connections) {
                for (const connKey of cell.connections) {
                    const pairId = key < connKey ? `${key}|${connKey}` : `${connKey}|${key}`;
                    if (seen.has(pairId)) continue;
                    seen.add(pairId);
                    const nb = this.cells.get(connKey);
                    if (!nb || nb.failed) continue;

                    const forwardFlow = this.flowVectors.get(`${cell.gx},${cell.gy}|${nb.gx},${nb.gy}`) || 0;
                    const backwardFlow = this.flowVectors.get(`${nb.gx},${nb.gy}|${cell.gx},${cell.gy}`) || 0;
                    const netFlow = forwardFlow - backwardFlow;

                    const flowFromAToB = netFlow >= 0;
                    const startX = flowFromAToB ? cx : nb.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
                    const startY = flowFromAToB ? cy : nb.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
                    const endX = flowFromAToB ? nb.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2 : cx;
                    const endY = flowFromAToB ? nb.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2 : cy;

                    segments.push({
                        id: pairId,
                        startX, startY, endX, endY,
                        thermal: cell.thermal,
                        flow: Math.abs(netFlow),
                    });
                }
            }

            // Wire-to-node: spatial 4-way adjacency
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
                    const nKey = this._cellKey(cell.gx + dx, cell.gy + dy);
                    const nb = this.cells.get(nKey);
                    if (!nb || nb.failed) continue;
                    if (nb.type !== 'plant' && nb.type !== 'house') continue;
                    const pairId = key < nKey ? `${key}|${nKey}` : `${nKey}|${key}`;
                    if (seen.has(pairId)) continue;
                    seen.add(pairId);

                    const forwardFlow = this.flowVectors.get(`${cell.gx},${cell.gy}|${nb.gx},${nb.gy}`) || 0;
                    const backwardFlow = this.flowVectors.get(`${nb.gx},${nb.gy}|${cell.gx},${cell.gy}`) || 0;
                    const netFlow = forwardFlow - backwardFlow;

                    const flowFromAToB = netFlow >= 0;
                    const startX = flowFromAToB ? cx : nb.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
                    const startY = flowFromAToB ? cy : nb.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2;
                    const endX = flowFromAToB ? nb.gx * GRID.CELL_SIZE + GRID.CELL_SIZE / 2 : cx;
                    const endY = flowFromAToB ? nb.gy * GRID.CELL_SIZE + GRID.CELL_SIZE / 2 : cy;

                    segments.push({
                        id: pairId,
                        startX, startY, endX, endY,
                        thermal: cell.thermal,
                        flow: Math.abs(netFlow),
                    });
                }
            }
        }
        return segments;
    }
}
