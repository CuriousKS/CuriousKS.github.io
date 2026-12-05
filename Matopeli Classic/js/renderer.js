/**
 * Matopeli Classic — canvas renderer.
 *
 * Draws the LCD playfield at a fixed internal resolution and lets CSS scale
 * the canvas responsively. The renderer never changes game state.
 */
(function (global) {
  'use strict';

  const Matopeli = global.Matopeli;
  const C = Matopeli.Config;
  const STATE = Matopeli.STATE;
  const Util = Matopeli.Util;

  class Renderer {
    /** @param {HTMLCanvasElement} canvas */
    constructor(canvas) {
      if (!canvas) throw new Error('Renderer requires a canvas element.');

      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      if (!this.ctx) throw new Error('Could not create a 2D canvas context.');

      this.cols = C.GRID.COLS;
      this.rows = C.GRID.ROWS;
      this.cell = C.GRID.CELL_PX;
      this.width = this.cols * this.cell;
      this.height = this.rows * this.cell;
      this.scale = 1;

      canvas.style.aspectRatio = this.cols + ' / ' + this.rows;
      canvas.width = this.width;
      canvas.height = this.height;

      // Track the element's real size so the backing store can match the
      // display's device pixels instead of being stretched by the browser.
      this._handleResize = () => this.resize();
      if (typeof global.ResizeObserver === 'function') {
        this._resizeObserver = new global.ResizeObserver(this._handleResize);
        this._resizeObserver.observe(canvas.parentElement || canvas);
      }
      global.addEventListener('resize', this._handleResize, { passive: true });

      this.resize();
    }

    /**
     * Match the canvas backing store to its CSS size × devicePixelRatio.
     * Drawing still happens in the fixed 640×640 logical grid, so the game
     * looks the same while remaining crisp on HiDPI/Retina screens.
     */
    resize() {
      const canvas = this.canvas;
      const rect = canvas.getBoundingClientRect();
      const cssWidth = rect.width > 0 ? rect.width : this.width;
      const dpr = Math.min(3, Math.max(1, global.devicePixelRatio || 1));
      const targetWidth = Math.max(1, Math.round(cssWidth * dpr));
      const targetHeight = Math.max(1, Math.round((targetWidth * this.height) / this.width));

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      this.scale = targetWidth / this.width;

      // Assigning canvas.width resets the context state, so restore it here.
      this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
    }

    _reducedMotion() {
      return Util.prefersReducedMotion();
    }

    /**
     * Paint one complete frame.
     * @param {object} game  Live game instance.
     * @param {number} now   requestAnimationFrame timestamp (ms).
     */
    draw(game, now = 0) {
      this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.ctx.globalAlpha = 1;
      this._drawBackground();
      this._drawFrame();
      this._drawFood(game, now);
      this._drawSnake(game);
      this._drawOverlay(game, now);
    }

    _drawBackground() {
      const ctx = this.ctx;

      ctx.fillStyle = C.COLORS.lcd;
      ctx.fillRect(0, 0, this.width, this.height);

      // Crisp cell grid so every playfield square reads at a glance.
      const lineWidth = Math.max(1, Math.round(this.cell * 0.05));
      const half = lineWidth / 2;
      ctx.strokeStyle = C.COLORS.grid;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let x = 1; x < this.cols; x += 1) {
        const px = Math.round(x * this.cell) + half;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, this.height);
      }
      for (let y = 1; y < this.rows; y += 1) {
        const py = Math.round(y * this.cell) + half;
        ctx.moveTo(0, py);
        ctx.lineTo(this.width, py);
      }
      ctx.stroke();
    }

    /** Inset bezel so the playfield reads as a framed LCD screen. */
    _drawFrame() {
      const border = Math.max(4, Math.round(this.cell * 0.18));
      this._strokePanel(0, 0, this.width, this.height, border, C.COLORS.frame);
    }

    /** Chunky outer border plus the thin inner keyline shared by both panels. */
    _strokePanel(x, y, w, h, border, borderColor) {
      const ctx = this.ctx;

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = border;
      ctx.strokeRect(x + border / 2, y + border / 2, w - border, h - border);

      const keyline = Math.max(1, Math.round(border * 0.35));
      const inset = border + Math.max(1, Math.round(border * 0.5));
      ctx.strokeStyle = C.COLORS.frameInner;
      ctx.lineWidth = keyline;
      ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    }

    _drawSnake(game) {
      const ctx = this.ctx;
      const size = this.cell;
      const inset = Math.max(2, Math.round(size * 0.12));
      const bodyRadius = Math.round(size * 0.18);
      const headRadius = Math.round(size * 0.22);

      // Tail first so the head ends up on top of the stack.
      for (let i = game.snake.length - 1; i >= 0; i -= 1) {
        const segment = game.snake[i];
        const isHead = i === 0;
        const pad = isHead ? Math.max(1, inset - 1) : inset;
        const x = segment.x * size + pad;
        const y = segment.y * size + pad;
        const side = size - pad * 2;

        ctx.fillStyle = isHead ? C.COLORS.head : C.COLORS.ink;
        this._roundedRect(x, y, side, side, isHead ? headRadius : bodyRadius);
        ctx.fill();

        // A small glint makes the head read differently from the body.
        if (isHead) {
          const glint = Math.max(2, Math.round(size * 0.08));
          ctx.fillStyle = C.COLORS.bodyShine;
          ctx.fillRect(
            Math.round(x + side * 0.2),
            Math.round(y + side * 0.2),
            Math.round(side * 0.34),
            glint
          );
        }
      }

      this._drawEyes(game);
    }

    _drawEyes(game) {
      const head = game.snake[0];
      if (!head) return;

      const ctx = this.ctx;
      const size = this.cell;
      const dir = game.direction;
      const eyeSize = Math.max(2, Math.round(size * 0.12));
      const centerX = head.x * size + size / 2;
      const centerY = head.y * size + size / 2;

      // Move slightly toward the nose, then offset to both sides.
      const noseX = centerX + dir.x * size * 0.17;
      const noseY = centerY + dir.y * size * 0.17;
      const side = size * 0.15;

      ctx.fillStyle = C.COLORS.lcd;
      for (const sign of [-1, 1]) {
        const x = Math.round(noseX + -dir.y * side * sign - eyeSize / 2);
        const y = Math.round(noseY + dir.x * side * sign - eyeSize / 2);
        ctx.fillRect(x, y, eyeSize, eyeSize);
      }
    }

    _drawFood(game, now) {
      if (!game.food) return;

      const ctx = this.ctx;
      const size = this.cell;
      const unit = size / 8;
      const centerX = game.food.x * size + size / 2;
      const centerY = game.food.y * size + size / 2;

      // Gentle pulse instead of a hard blink, so the food never disappears.
      const pulse = game.state === STATE.PLAYING && !this._reducedMotion()
        ? 0.8 + 0.2 * Math.abs(Math.sin((now / C.TIMING.FOOD_BLINK_MS) * Math.PI))
        : 1;
      ctx.globalAlpha = pulse;

      // Pixel stem, tucked just above the fruit.
      ctx.fillStyle = C.COLORS.ink;
      ctx.fillRect(
        Math.round(centerX - unit / 2),
        Math.round(centerY - 4 * unit),
        Math.ceil(unit),
        Math.round(unit * 1.5)
      );

      // 5x5 pixel diamond, centered on the cell.
      const pattern = [
        [2, 0],
        [1, 1], [2, 1], [3, 1],
        [0, 2], [1, 2], [2, 2], [3, 2], [4, 2],
        [1, 3], [2, 3], [3, 3],
        [2, 4],
      ];
      const originX = centerX - 2.5 * unit;
      const originY = centerY - 2.5 * unit;

      ctx.fillStyle = C.COLORS.food;
      for (const [px, py] of pattern) {
        ctx.fillRect(
          Math.round(originX + px * unit),
          Math.round(originY + py * unit),
          Math.ceil(unit),
          Math.ceil(unit)
        );
      }

      // Single highlight pixel to keep the sprite from looking flat.
      ctx.fillStyle = C.COLORS.foodShine;
      ctx.fillRect(
        Math.round(originX + unit),
        Math.round(originY + 2 * unit),
        Math.ceil(unit),
        Math.ceil(unit)
      );

      ctx.globalAlpha = 1;
    }

    _drawOverlay(game, now) {
      if (game.state === STATE.PLAYING) return;

      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const content = this._overlayContent(game);

      ctx.fillStyle = C.COLORS.overlay;
      ctx.fillRect(0, 0, w, h);

      const panelW = Math.round(w * 0.8);
      const panelH = Math.round(h * 0.46);
      const panelX = Math.round((w - panelW) / 2);
      const panelY = Math.round((h - panelH) / 2);
      const border = Math.max(4, Math.round(w * 0.007));

      // Drop shadow, solid LCD panel, then a chunky pixel border.
      ctx.fillStyle = C.COLORS.shadow;
      ctx.fillRect(panelX + border, panelY + border, panelW, panelH);

      ctx.fillStyle = C.COLORS.lcd;
      ctx.fillRect(panelX, panelY, panelW, panelH);
      this._strokePanel(panelX, panelY, panelW, panelH, border, C.COLORS.ink);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = C.COLORS.ink;

      const titleSize = Math.round(w * 0.092);
      ctx.font = 'bold ' + titleSize + 'px "Courier New", monospace';
      ctx.fillText(content.title, w / 2, panelY + panelH * 0.22);

      const lineSize = Math.round(w * 0.042);
      const lineStep = panelH * 0.14;
      const lineStart = panelY + panelH * 0.52 - ((content.lines.length - 1) * lineStep) / 2;

      content.lines.forEach((line, index) => {
        const y = lineStart + index * lineStep;
        ctx.font = 'bold ' + lineSize + 'px "Courier New", monospace';
        ctx.fillStyle = C.COLORS.ink;

        if (line.invert) {
          const textWidth = ctx.measureText(line.text).width;
          const padX = Math.round(lineSize * 0.55);
          const padY = Math.round(lineSize * 0.4);
          const boxW = Math.round(textWidth + padX * 2);
          const boxH = Math.round(lineSize + padY * 2);
          ctx.fillRect(w / 2 - boxW / 2, y - boxH / 2, boxW, boxH);
          ctx.fillStyle = C.COLORS.lcd;
          ctx.fillText(line.text, w / 2, y);
          ctx.fillStyle = C.COLORS.ink;
        } else {
          ctx.fillText(line.text, w / 2, y);
        }
      });

      if (content.hint) {
        // Subtle call-to-action pulse. Alpha only — no large luminance flash.
        ctx.globalAlpha = this._reducedMotion()
          ? 1
          : 0.62 + 0.38 * Math.abs(Math.sin(now / 700));
        ctx.font = 'bold ' + Math.round(w * 0.036) + 'px "Courier New", monospace';
        ctx.fillStyle = C.COLORS.ink;
        ctx.fillText(content.hint, w / 2, panelY + panelH * 0.86);
        ctx.globalAlpha = 1;
      }
    }

    /** Text content for each non-playing state. */
    _overlayContent(game) {
      const pad = Util.padScore;
      const modeLabel = game.mode === 'wrap' ? 'WRAP' : 'WALLS';
      const speed = C.SPEEDS[game.speed] || C.SPEEDS[C.DEFAULT_SPEED];
      const speedLabel = speed.label.toUpperCase();

      if (game.state === STATE.IDLE) {
        return {
          title: 'MATOPELI',
          lines: [
            { text: modeLabel + ' · ' + speedLabel },
            { text: 'BEST ' + pad(game.bestScore) },
          ],
          hint: 'ENTER / ARROWS / TAP',
        };
      }

      if (game.state === STATE.PAUSED) {
        return {
          title: 'PAUSED',
          lines: [
            { text: 'SCORE ' + pad(game.score) },
            { text: modeLabel + ' · ' + speedLabel },
          ],
          hint: 'P / SPACE / TAP TO RESUME',
        };
      }

      const lines = [{ text: 'SCORE ' + pad(game.score) }];
      if (game.newHighScore) {
        lines.push({ text: 'NEW HIGH SCORE!', invert: true });
      } else {
        lines.push({ text: 'BEST ' + pad(game.bestScore) });
      }

      return {
        title: game.won ? 'YOU WIN' : 'GAME OVER',
        lines,
        hint: 'ENTER / R / TAP TO PLAY',
      };
    }

    _roundedRect(x, y, w, h, radius) {
      const ctx = this.ctx;
      const r = Math.min(radius, w / 2, h / 2);

      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  Matopeli.Renderer = Renderer;
})(window);
