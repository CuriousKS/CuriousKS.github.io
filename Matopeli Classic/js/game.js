/**
 * Matopeli Classic — game rules.
 *
 * The simulation is deliberately renderer-agnostic: it owns only a grid,
 * a snake, food and a small input queue. Coordinates are always integers.
 */
(function (global) {
  'use strict';

  const Matopeli = global.Matopeli;
  const C = Matopeli.Config;

  /** Finite state machine values exposed for the renderer and UI. */
  const STATE = Object.freeze({
    IDLE: 'idle',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAMEOVER: 'gameover',
  });

  function sameCell(a, b) {
    return a.x === b.x && a.y === b.y;
  }

  function isOpposite(a, b) {
    return a.x === -b.x && a.y === -b.y;
  }

  class Game {
    /**
     * @param {object} [options]
     * @param {number} [options.cols]   Grid width, defaults to config.
     * @param {number} [options.rows]   Grid height, defaults to config.
     * @param {() => number} [options.random] Injectable RNG for deterministic tests.
     * @param {string} [options.mode]   'classic' or 'wrap'.
     * @param {string} [options.speed]  Speed preset id: 'slow', 'normal', 'fast'.
     */
    constructor(options = {}) {
      const cols = Number.isFinite(options.cols) ? Math.floor(options.cols) : C.GRID.COLS;
      const rows = Number.isFinite(options.rows) ? Math.floor(options.rows) : C.GRID.ROWS;
      this.cols = Math.max(1, cols);
      this.rows = Math.max(1, rows);
      this.random = options.random || Math.random;
      this.bestScore = 0; // Survives reset(); seeded from storage by the UI.
      this.newHighScore = false;
      this.mode = C.MODES[options.mode] ? options.mode : C.DEFAULT_MODE;
      this.speed = C.SPEEDS[options.speed] ? options.speed : C.DEFAULT_SPEED;
      this.reset();
    }

    /** Apply run settings. Takes effect on the next reset/start of a fresh run. */
    configure(options = {}) {
      if (options.mode && C.MODES[options.mode]) this.mode = options.mode;
      if (options.speed && C.SPEEDS[options.speed]) this.speed = options.speed;
      return this;
    }

    _speedSettings() {
      return C.SPEEDS[this.speed] || C.SPEEDS[C.DEFAULT_SPEED];
    }

    /** Return to a fresh, idle board. */
    reset() {
      this.state = STATE.IDLE;
      this.snake = this._createSnake(); // Head is always index 0.
      this.direction = C.DIRECTIONS.right;
      this.queue = [];
      this.food = null;
      this.score = 0;
      this.foodsEaten = 0;
      this.tickMs = this._speedSettings().startTickMs;
      this.won = false;
      this.newHighScore = false;

      // Normally there is room for food; a degenerate tiny board can already
      // be full, in which case the round starts finished as a win.
      if (!this._spawnFood()) {
        this.won = true;
        this.state = STATE.GAMEOVER;
      }
      return this;
    }

    /**
     * Seed the best score from persistent storage. Only ever raises the value,
     * so a lower (or corrupt) stored score cannot erase the current best.
     */
    setBestScore(value) {
      const next = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
      if (next > this.bestScore) this.bestScore = next;
      return this.bestScore;
    }

    _createSnake() {
      const y = Math.floor(this.rows / 2);
      // Clamp so a tiny custom grid still produces a valid horizontal snake.
      const length = Math.max(1, Math.min(C.SCORING.START_LENGTH, this.cols));
      const headX = Math.max(Math.floor(this.cols / 2), length - 1);
      const segments = [];

      for (let i = 0; i < length; i += 1) {
        segments.push({ x: headX - i, y });
      }
      return segments;
    }

    /** Begin a round. A finished round is restarted automatically. */
    start() {
      if (this.state === STATE.GAMEOVER) return this.restart();
      if (this.state === STATE.IDLE) this.state = STATE.PLAYING;
      return this.state;
    }

    /** Reset the board and immediately begin a new round. */
    restart() {
      this.reset();
      // A degenerate board may already be full; keep its victory state.
      if (this.state !== STATE.GAMEOVER) this.state = STATE.PLAYING;
      return this.state;
    }

    pause() {
      if (this.state === STATE.PLAYING) this.state = STATE.PAUSED;
      return this.state;
    }

    resume() {
      if (this.state === STATE.PAUSED) this.state = STATE.PLAYING;
      return this.state;
    }

    /**
     * Buffer a turn. Returns true when the direction was accepted.
     *
     * Turns are validated against the last buffered turn (or the current
     * heading when the queue is empty). This rejects 180° reversals even when
     * two keys arrive within a single tick. Only one turn is consumed per
     * tick, so rapid double-taps cannot fold the snake into itself.
     */
    queueDirection(name) {
      const next = C.DIRECTIONS[name];
      if (!next) return false;
      if (this.queue.length >= C.INPUT.MAX_QUEUE) return false;

      const reference = this.queue.length > 0
        ? this.queue[this.queue.length - 1]
        : this.direction;

      if (sameCell(next, reference) || isOpposite(next, reference)) return false;

      this.queue.push(next);
      return true;
    }

    /**
     * Advance the simulation by exactly one grid cell.
     * @returns {{moved: boolean, ate: boolean, ended: boolean, won: boolean, reason: string|null}}
     */
    update() {
      const event = { moved: false, ate: false, ended: false, won: false, reason: null };
      if (this.state !== STATE.PLAYING) return event;

      // Consume at most one queued turn. Re-validate defensively in case the
      // queue was populated through a non-standard path.
      const queued = this.queue.shift();
      if (queued && !isOpposite(queued, this.direction)) {
        this.direction = queued;
      }

      const head = this.snake[0];
      const nextHead = {
        x: head.x + this.direction.x,
        y: head.y + this.direction.y,
      };

      if (this.mode === 'wrap') {
        // Tunnel through edges to the opposite side.
        if (nextHead.x < 0) nextHead.x = this.cols - 1;
        else if (nextHead.x >= this.cols) nextHead.x = 0;
        if (nextHead.y < 0) nextHead.y = this.rows - 1;
        else if (nextHead.y >= this.rows) nextHead.y = 0;
      } else if (
        nextHead.x < 0 || nextHead.x >= this.cols ||
        nextHead.y < 0 || nextHead.y >= this.rows
      ) {
        // Walls end the round immediately; the snake does not move.
        return this._end(event, 'wall');
      }

      const willEat = this.food !== null && sameCell(nextHead, this.food);

      // The tail cell is safe to enter unless the snake is growing, because
      // the tail vacates it on the same tick.
      const collisionBody = willEat ? this.snake : this.snake.slice(0, -1);
      if (collisionBody.some((segment) => sameCell(segment, nextHead))) {
        return this._end(event, 'self');
      }

      this.snake.unshift(nextHead);
      event.moved = true;

      if (willEat) {
        event.ate = true;
        this.score += C.SCORING.FOOD;
        this.foodsEaten += 1;
        this._noteScore();
        this._updateTickSpeed();

        // Filling the entire board is a win, not a crash: there is no free
        // cell left to place food on, so the run ends in the victory state.
        if (!this._spawnFood()) {
          return this._finishBoardFill(event);
        }
      } else {
        this.snake.pop();
      }

      return event;
    }

    _end(event, reason) {
      this.state = STATE.GAMEOVER;
      event.ended = true;
      event.reason = reason;
      return event;
    }

    _finishBoardFill(event) {
      this.food = null;
      this.won = true;
      this.state = STATE.GAMEOVER;
      event.ended = true;
      event.won = true;
      event.reason = 'board-full';
      return event;
    }

    /** Track the best score for this session (persistence lives in the UI). */
    _noteScore() {
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        this.newHighScore = true;
      }
    }

    /**
     * Smooth speed curve: each food nudges the tick toward the cap using
     * smoothstep, so the pace builds gradually and then levels off instead of
     * jumping in discrete lumps. The floor keeps the game playable.
     */
    _updateTickSpeed() {
      const { startTickMs, minTickMs } = this._speedSettings();
      const { SPEED_CURVE_FOODS } = C.TIMING;
      const t = Math.min(1, this.foodsEaten / SPEED_CURVE_FOODS);
      const eased = t * t * (3 - 2 * t);
      this.tickMs = Math.round(startTickMs + (minTickMs - startTickMs) * eased);
    }

    /**
     * Place food uniformly on a random unoccupied cell.
     * @returns {boolean} false when the board is completely full.
     */
    _spawnFood() {
      const occupied = new Set();
      for (const segment of this.snake) {
        occupied.add(segment.x + ',' + segment.y);
      }

      const free = [];
      for (let y = 0; y < this.rows; y += 1) {
        for (let x = 0; x < this.cols; x += 1) {
          if (!occupied.has(x + ',' + y)) free.push({ x, y });
        }
      }

      if (free.length === 0) {
        this.food = null;
        return false;
      }

      // Normalise the injected RNG so a value of 1 (or a bad value) can never
      // index past the end of the free-cell list.
      const sample = Number(this.random());
      const roll = Number.isFinite(sample) ? Math.min(0.999999, Math.max(0, sample)) : 0;
      const index = Math.min(free.length - 1, Math.floor(roll * free.length));
      this.food = free[index];
      return true;
    }

    /** Deep, renderer-friendly copy of the mutable grid state (useful in tests). */
    getSnapshot() {
      return {
        state: this.state,
        snake: this.snake.map((segment) => ({ x: segment.x, y: segment.y })),
        food: this.food ? { x: this.food.x, y: this.food.y } : null,
        direction: { x: this.direction.x, y: this.direction.y },
        score: this.score,
        foodsEaten: this.foodsEaten,
        tickMs: this.tickMs,
        won: this.won,
        bestScore: this.bestScore,
        newHighScore: this.newHighScore,
        mode: this.mode,
        speed: this.speed,
      };
    }
  }

  Matopeli.Game = Game;
  Matopeli.STATE = STATE;
})(window);
