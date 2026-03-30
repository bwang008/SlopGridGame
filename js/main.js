/**
 * main.js — Phaser 3 engine initialization for Neon Grid.
 * 
 * Uses WebGL rendering with auto-resize to fill the browser window.
 * Registers PlayScene as the only active scene.
 */

const config = {
    type: Phaser.WEBGL,
    backgroundColor: COLORS.BG,

    scale: {
        mode: Phaser.Scale.RESIZE,   // canvas resizes with the browser window
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: window.innerWidth,
        height: window.innerHeight,
    },

    // Anti-aliased rendering (no pixel-art crunchiness)
    render: {
        antialias: true,
        antialiasGL: true,
        pixelArt: false,
    },

    scene: [PlayScene],
};

const game = new Phaser.Game(config);
