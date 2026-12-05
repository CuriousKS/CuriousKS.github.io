/**
 * Matopeli Classic — shared configuration.
 *
 * All gameplay tuning lives here so the logic, renderer and UI stay in sync.
 * The values are frozen: nothing at runtime should mutate the configuration.
 */
(function (global) {
  'use strict';

  const Matopeli = (global.Matopeli = global.Matopeli || {});

  Matopeli.Config = Object.freeze({
    /** The playfield is a fixed grid; every game cell is the same size. */
    GRID: Object.freeze({
      COLS: 20,
      ROWS: 20,
      CELL_PX: 32, // Internal canvas resolution only; CSS scales the canvas down.
    }),

    /** Fixed-timestep tuning. One "tick" advances the snake by one cell. */
    TIMING: Object.freeze({
      START_TICK_MS: 140,
      MIN_TICK_MS: 70, // Speed cap: never tick faster than this.
      SPEED_CURVE_FOODS: 60, // Foods eaten to ease down to MIN_TICK_MS.
      MAX_FRAME_MS: 250, // Clamp huge frame gaps (background tab, debugger).
      FOOD_BLINK_MS: 320,
    }),

    /** Play modes selectable before a run. */
    MODES: Object.freeze({
      classic: Object.freeze({ id: 'classic', label: 'Classic (Walls)' }),
      wrap: Object.freeze({ id: 'wrap', label: 'Wrap-Around' }),
    }),
    DEFAULT_MODE: 'classic',

    /** Speed presets selectable before a run. */
    SPEEDS: Object.freeze({
      slow: Object.freeze({ id: 'slow', label: 'Slow', startTickMs: 190, minTickMs: 110 }),
      normal: Object.freeze({ id: 'normal', label: 'Normal', startTickMs: 140, minTickMs: 70 }),
      fast: Object.freeze({ id: 'fast', label: 'Fast', startTickMs: 95, minTickMs: 55 }),
    }),
    DEFAULT_SPEED: 'normal',

    SCORING: Object.freeze({
      FOOD: 10,
      START_LENGTH: 3,
    }),

    /** At most two turns may wait; exactly one is consumed per game tick. */
    INPUT: Object.freeze({
      MAX_QUEUE: 2,
    }),

    STORAGE_KEY: 'matopeli-classic.high-score',
    MUTE_STORAGE_KEY: 'matopeli-classic.muted',

    /** Retro synth tuning for js/audio.js. */
    AUDIO: Object.freeze({
      MASTER_GAIN: 0.55,
      MIN_GAP_MS: 35,
      LOWPASS_HZ: 3400,
    }),

    /** Unit vectors. The game only compares these; it never mutates them. */
    DIRECTIONS: Object.freeze({
      up: Object.freeze({ x: 0, y: -1 }),
      down: Object.freeze({ x: 0, y: 1 }),
      left: Object.freeze({ x: -1, y: 0 }),
      right: Object.freeze({ x: 1, y: 0 }),
    }),

    /** LCD palette shared by the renderer and the CSS screen. */
    COLORS: Object.freeze({
      lcd: '#adc47c',
      ink: '#17270e',
      head: '#0b1606',
      bodyShine: 'rgba(173, 196, 124, 0.16)',
      food: '#233a12',
      foodShine: 'rgba(173, 196, 124, 0.72)',
      grid: 'rgba(23, 39, 14, 0.10)',
      frame: 'rgba(23, 39, 14, 0.34)',
      frameInner: 'rgba(23, 39, 14, 0.16)',
      shadow: 'rgba(23, 39, 14, 0.22)',
      overlay: 'rgba(173, 196, 124, 0.90)',
    }),
  });

  const motionQuery = typeof global.matchMedia === 'function'
    ? global.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  /**
   * Small helpers shared by the renderer and the DOM UI. Keeping them here
   * avoids the same formatting/preference logic drifting apart in two files.
   */
  Matopeli.Util = Object.freeze({
    /** Zero-pad a score to the four digits used by the HUD and LCD overlay. */
    padScore(value) {
      const number = Number(value);
      const safe = Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
      return String(safe).padStart(4, '0');
    },

    /** Live check for the user's reduced-motion preference. */
    prefersReducedMotion() {
      return Boolean(motionQuery && motionQuery.matches);
    },
  });
})(window);
