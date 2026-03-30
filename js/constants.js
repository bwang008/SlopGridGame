/**
 * constants.js — Shared configuration for the Neon Grid game.
 * All agents/modules should import values from here rather than hard-coding.
 * 
 * THERMAL SCALE: 0 (cool) to 100 (meltdown)
 *   0-40  → Cool (cyan/blue)
 *  40-70  → Warm (yellow-orange)
 *  70-90  → Hot  (red)
 *  90-100 → Critical (dark red, flashing)
 */

const GRID = {
    CELL_SIZE: 40,            // pixels per grid cell
    LINE_COLOR: 0x1a2a3a,     // subtle blue-grey
    LINE_ALPHA: 0.5,          // semi-transparent
    LINE_WIDTH: 1,
};

const COLORS = {
    // Node colors
    PLANT_CORE: 0x00d4ff,     // neon cyan-blue (power plant center)
    PLANT_GLOW: 0x00d4ff,     // glow halo around plant
    HOUSE_CORE: 0xffe066,     // neon warm yellow (house center)
    HOUSE_GLOW: 0xffe066,     // glow halo around house

    // Wire thermal gradient (mapped to thermal 0-100)
    WIRE_COOL:     0x00e5ff,  // 0-40   bright cyan
    WIRE_WARM:     0xffaa00,  // 40-70  amber/orange
    WIRE_HOT:      0xff2d2d,  // 70-90  red
    WIRE_CRITICAL:  0xcc0000, // 90-100 dark red (+ flash)

    // Background
    BG: 0x0a0f18,
};

const THERMAL = {
    COOL_MAX: 40,             // thermal values 0-40 are "cool"
    WARM_MAX: 70,             // 41-70 are "warm"
    HOT_MAX: 90,              // 71-90 are "hot"
    // 91-100 are "critical" (flashing)

    FLASH_SPEED: 8,           // how fast the critical wire flashes (higher = faster)
};

const NODE = {
    PLANT_RADIUS: 18,         // radius of the power plant circle
    HOUSE_SIZE: 30,           // side length of the house square
    GLOW_RADIUS: 32,          // radius of the outer glow halo
    GLOW_ALPHA: 0.15,         // opacity of the glow halo
    PULSE_SPEED: 0.003,       // how fast nodes pulse (radians per ms)
    PULSE_AMPLITUDE: 0.08,    // how much nodes scale during pulse (±8%)
};

const WIRE = {
    WIDTH: 3,                 // base wire thickness in pixels
    GLOW_WIDTH: 8,            // width of the glow layer behind the wire
    GLOW_ALPHA: 0.25,         // opacity of the wire glow
    PARTICLE_SPEED: 0.4,      // particle travel speed (0-1 per second along wire)
    PARTICLE_RADIUS: 2.5,     // radius of the current-flow particle dots
    PARTICLE_COUNT: 3,        // number of particles per wire
};

const GAMEPLAY = {
    DEFAULT_SUPPLY: 200,      // default power output per plant
    DEFAULT_DEMAND: 10,       // default power draw per house
    DEFAULT_CAPACITY: 50,     // default wire capacity (max safe current)
    THERMAL_HEAT_RATE: 2,     // thermal increase per tick when overloaded
    THERMAL_COOL_RATE: 3,     // thermal decrease per tick when underloaded
    THERMAL_LOAD_THRESHOLD: 0.5,  // fraction of capacity above which wire heats

    // Phase 4 — Game Loop
    STARVATION_LIMIT: 60,           // ticks before unpowered house = game over
    SPAWN_INTERVAL_INITIAL: 25,     // ticks between house spawns at start
    SPAWN_INTERVAL_MIN: 5,          // minimum spawn interval (max difficulty)
    SPAWN_ACCELERATION: 0.95,       // multiplier applied to spawn interval each spawn
    TICK_INTERVAL_NORMAL: 1000,     // ms per tick at speed 1
    MIN_SPAWN_DISTANCE: 3,          // minimum grid cells between new house and existing nodes
};
