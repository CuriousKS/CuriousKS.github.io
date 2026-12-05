/**
 * Matopeli Classic — bootstrap and fixed-timestep game loop.
 *
 * The simulation advances in discrete ticks while requestAnimationFrame keeps
 * the LCD redrawn smoothly (food blink, overlay pulse, resizing).
 */
(function (global) {
  'use strict';

  const Matopeli = global.Matopeli;
  const C = Matopeli.Config;
  const STATE = Matopeli.STATE;
  const Util = Matopeli.Util;

  const elements = {
    canvas: document.getElementById('game'),
    screen: document.getElementById('screen'),
    console: document.querySelector('.console'),
    score: document.getElementById('score'),
    highScore: document.getElementById('high-score'),
    newHighScore: document.getElementById('new-high-score'),
    status: document.getElementById('status'),
    start: document.getElementById('start-game'),
    pause: document.getElementById('pause-game'),
    restart: document.getElementById('restart-game'),
    modeSelect: document.getElementById('mode-select'),
    speedSelect: document.getElementById('speed-select'),
    soundToggle: document.getElementById('sound-toggle'),
    soundToggleText: document.getElementById('sound-toggle-text'),
    dpadUp: document.getElementById('dpad-up'),
    dpadDown: document.getElementById('dpad-down'),
    dpadLeft: document.getElementById('dpad-left'),
    dpadRight: document.getElementById('dpad-right'),
  };

  const game = new Matopeli.Game();
  const renderer = new Matopeli.Renderer(elements.canvas);
  const audio = (function createAudio() {
    if (!Matopeli.Audio) return null;
    try {
      return new Matopeli.Audio();
    } catch (error) {
      return null;
    }
  })();

  let highScore = loadHighScore();
  game.setBestScore(highScore);
  let accumulator = 0;
  let lastFrameTime = performance.now();
  let lastScore = game.score;
  let lastState = game.state;

  function selectedMode() {
    const value = elements.modeSelect ? elements.modeSelect.value : C.DEFAULT_MODE;
    return C.MODES[value] ? value : C.DEFAULT_MODE;
  }

  function selectedSpeed() {
    const value = elements.speedSelect ? elements.speedSelect.value : C.DEFAULT_SPEED;
    return C.SPEEDS[value] ? value : C.DEFAULT_SPEED;
  }

  function applySettings() {
    game.configure({ mode: selectedMode(), speed: selectedSpeed() });
  }

  // Apply default UI settings to the initial idle board.
  applySettings();
  game.reset();

  const STATUS_TEXT = Object.freeze({
    [STATE.IDLE]: 'Ready',
    [STATE.PLAYING]: 'Playing',
    [STATE.PAUSED]: 'Paused',
    [STATE.GAMEOVER]: 'Game over',
  });

  const KEY_TO_DIRECTION = Object.freeze({
    arrowup: 'up',
    arrowdown: 'down',
    arrowleft: 'left',
    arrowright: 'right',
    w: 'up',
    a: 'left',
    s: 'down',
    d: 'right',
  });

  // ---------------------------------------------------------------- helpers

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function statusLabel() {
    if (game.state === STATE.GAMEOVER && game.won) return 'You win';
    return STATUS_TEXT[game.state] || 'Ready';
  }

  function loadHighScore() {
    try {
      const raw = global.localStorage.getItem(C.STORAGE_KEY);
      if (raw === null || raw === '') return 0;

      // Strict parse: rejects stray text, NaN, Infinity and negative values
      // that a corrupted or tampered storage entry might contain.
      const stored = Number(raw);
      if (!Number.isFinite(stored) || stored <= 0) return 0;

      // No real run can score above a completely full board; clamp absurd
      // values so a tampered entry cannot break the HUD layout.
      const maxFoods = Math.max(
        0,
        C.GRID.COLS * C.GRID.ROWS - C.SCORING.START_LENGTH
      );
      const ceiling = maxFoods * C.SCORING.FOOD;
      return Math.min(Math.floor(stored), ceiling);
    } catch (error) {
      // Storage can be unavailable (private mode, blocked file:// origin).
      return 0;
    }
  }

  function saveHighScore(value) {
    try {
      global.localStorage.setItem(C.STORAGE_KEY, String(value));
    } catch (error) {
      // Persistence is optional; the in-memory high score still works.
    }
  }

  function commitHighScore() {
    if (game.bestScore > highScore) {
      highScore = game.bestScore;
      saveHighScore(highScore);
    }
  }

  // ------------------------------------------------------- audio + feedback

  function playSound(name) {
    if (audio) audio.play(name);
  }

  function syncSoundToggle() {
    const button = elements.soundToggle;
    if (!button) return;

    if (!audio || !audio.supported) {
      button.disabled = true;
      button.classList.remove('is-muted');
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', 'Sound unavailable');
      button.title = 'Audio is not supported in this browser';
      if (elements.soundToggleText) setText(elements.soundToggleText, 'N/A');
      return;
    }

    const muted = audio.isMuted();
    button.disabled = false;
    button.setAttribute('aria-pressed', muted ? 'false' : 'true');
    button.setAttribute('aria-label', 'Sound');
    button.title = muted ? 'Unmute sound' : 'Mute sound';
    button.classList.toggle('is-muted', muted);
    if (elements.soundToggleText) setText(elements.soundToggleText, muted ? 'Off' : 'On');
  }

  function toggleSound() {
    if (!audio || !audio.supported) return;

    const muted = audio.toggleMute();
    syncSoundToggle();

    // Audible confirmation when sound is turned back on.
    if (!muted) playSound('turn');
  }

  const pulseTimers = new WeakMap();

  /** Add a one-shot CSS animation class without blocking the game loop. */
  function pulseElement(element, className, duration) {
    if (!element || Util.prefersReducedMotion()) return;

    element.classList.remove(className);
    void element.offsetWidth; // Restart the animation on a repeated pulse.
    element.classList.add(className);

    const previous = pulseTimers.get(element);
    if (previous !== undefined) global.clearTimeout(previous);

    const timer = global.setTimeout(() => {
      element.classList.remove(className);
      pulseTimers.delete(element);
    }, duration);

    pulseTimers.set(element, timer);
  }

  function popScore() {
    pulseElement(elements.score, 'is-popping', 360);
  }

  function flashGameOver() {
    pulseElement(elements.screen, 'is-flashing', 560);
  }

  function isTypingTarget(target) {
    if (!target || typeof target.tagName !== 'string') return false;

    const tag = target.tagName.toLowerCase();
    return (
      tag === 'select' ||
      tag === 'input' ||
      tag === 'textarea' ||
      target.isContentEditable === true
    );
  }

  function isButtonOrLink(target) {
    if (!target || typeof target.tagName !== 'string') return false;

    const tag = target.tagName.toLowerCase();
    return tag === 'button' || tag === 'a';
  }

  // ------------------------------------------------------------------ UI sync

  function syncUI() {
    setText(elements.score, Util.padScore(game.score));
    setText(elements.highScore, Util.padScore(highScore));

    // Decorative feedback only fires on a real state/score change.
    if (game.score > lastScore) popScore();
    lastScore = game.score;

    if (game.state === STATE.GAMEOVER && lastState !== STATE.GAMEOVER) flashGameOver();
    lastState = game.state;

    const label = statusLabel();
    setText(elements.status, label);
    elements.canvas.setAttribute('aria-label', 'Matopeli playfield — ' + label);

    if (elements.newHighScore) {
      elements.newHighScore.hidden = !game.newHighScore;
    }

    const playing = game.state === STATE.PLAYING;
    const paused = game.state === STATE.PAUSED;
    const activeRun = playing || paused;

    elements.start.disabled = playing || paused;
    elements.pause.disabled = !(playing || paused);
    elements.start.textContent = game.state === STATE.GAMEOVER ? 'Play again' : 'Start';
    elements.pause.textContent = paused ? 'Resume' : 'Pause';
    elements.start.setAttribute(
      'aria-label',
      game.state === STATE.GAMEOVER ? 'Play again' : 'Start game'
    );
    elements.pause.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');

    // Settings are selectable before starting a run.
    if (elements.modeSelect) elements.modeSelect.disabled = activeRun;
    if (elements.speedSelect) elements.speedSelect.disabled = activeRun;

    if (elements.console) {
      elements.console.classList.toggle('is-playing', playing);
    }
    document.body.classList.toggle('is-playing', playing);

    syncSoundToggle();
  }

  // --------------------------------------------------------------- commands

  /** Apply the selected settings and begin a fresh round. */
  function beginRun() {
    applySettings();
    game.restart();
    accumulator = 0;
    playSound('start');
    syncUI();
  }

  function startGame() {
    if (audio) audio.unlock();
    // Start is disabled during a run; keep the command safe if it is called.
    if (game.state === STATE.PLAYING || game.state === STATE.PAUSED) return;
    beginRun();
  }

  function togglePause() {
    if (audio) audio.unlock();

    if (game.state === STATE.IDLE) {
      beginRun();
      return;
    }

    if (game.state === STATE.PLAYING) {
      game.pause();
      accumulator = 0;
      playSound('pause');
    } else if (game.state === STATE.PAUSED) {
      game.resume();
      accumulator = 0;
      playSound('start');
    } else {
      return; // Game over requires an explicit restart.
    }

    syncUI();
  }

  function restartGame() {
    if (audio) audio.unlock();
    beginRun();
  }

  function steer(direction) {
    if (audio) audio.unlock();

    if (game.state === STATE.IDLE) {
      beginRun();
      game.queueDirection(direction);
      return;
    }

    if (game.state === STATE.PLAYING && game.queueDirection(direction)) {
      playSound('turn');
    }
  }

  // ---------------------------------------------------------------- controls

  function bindButton(element, action) {
    element.addEventListener('click', (event) => {
      action();
      // Return focus to the page so Space/P/Enter shortcuts keep working.
      event.currentTarget.blur();
    });
  }

  bindButton(elements.start, startGame);
  bindButton(elements.pause, togglePause);
  bindButton(elements.restart, restartGame);
  if (elements.soundToggle) bindButton(elements.soundToggle, toggleSound);
  bindButton(elements.dpadUp, () => steer('up'));
  bindButton(elements.dpadDown, () => steer('down'));
  bindButton(elements.dpadLeft, () => steer('left'));
  bindButton(elements.dpadRight, () => steer('right'));

  function handleSettingChange() {
    if (game.state === STATE.PLAYING || game.state === STATE.PAUSED) return;
    applySettings();
    if (game.state === STATE.IDLE) {
      game.reset();
    }
    // For gameover, keep the board/score visible; settings apply on next restart.
    syncUI();
  }

  if (elements.modeSelect) elements.modeSelect.addEventListener('change', handleSettingChange);
  if (elements.speedSelect) elements.speedSelect.addEventListener('change', handleSettingChange);

  // --------------------------------------------------------- touch / swipe
  (function bindTouchControls() {
    const target = elements.screen || elements.canvas;
    if (!target) return;

    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let trackingTouch = false;

    function onTouchStart(event) {
      if (event.touches.length !== 1) {
        trackingTouch = false;
        return;
      }
      const t = event.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchStartTime = performance.now();
      trackingTouch = true;
    }

    function onTouchMove(event) {
      if (!trackingTouch) return;
      // Prevent accidental page scrolling while playing.
      if (game.state === STATE.PLAYING) {
        event.preventDefault();
      }
    }

    function onTouchEnd(event) {
      if (!trackingTouch) return;
      trackingTouch = false;
      const changed = event.changedTouches && event.changedTouches[0];
      if (!changed) return;

      const dx = changed.clientX - touchStartX;
      const dy = changed.clientY - touchStartY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const elapsed = performance.now() - touchStartTime;
      const swipeThreshold = 24;

      if (absX < swipeThreshold && absY < swipeThreshold) {
        // Tap: start/pause/resume/restart depending on state.
        if (game.state === STATE.IDLE) {
          startGame();
        } else if (game.state === STATE.PLAYING || game.state === STATE.PAUSED) {
          togglePause();
        } else if (game.state === STATE.GAMEOVER) {
          restartGame();
        }
        return;
      }

      // Ignore very slow drags that are unlikely to be intentional swipes.
      if (elapsed > 800) return;

      if (absX > absY) {
        steer(dx > 0 ? 'right' : 'left');
      } else {
        steer(dy > 0 ? 'down' : 'up');
      }
    }

    function onTouchCancel() {
      trackingTouch = false;
    }

    target.addEventListener('touchstart', onTouchStart, { passive: true });
    target.addEventListener('touchmove', onTouchMove, { passive: false });
    target.addEventListener('touchend', onTouchEnd, { passive: true });
    target.addEventListener('touchcancel', onTouchCancel, { passive: true });
  })();

  document.addEventListener('keydown', (event) => {
    // Never steal browser/OS shortcuts.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    // Typing in a select/input must win; arrows also drive native selects.
    if (isTypingTarget(event.target)) return;

    const key = event.key.toLowerCase();

    // Let a focused button/link activate itself with Space or Enter.
    if (isButtonOrLink(event.target) && (key === ' ' || key === 'spacebar' || key === 'enter')) {
      return;
    }

    const direction = KEY_TO_DIRECTION[key];

    if (direction) {
      event.preventDefault();
      steer(direction);
      return;
    }

    if (key === ' ' || key === 'spacebar' || key === 'p') {
      event.preventDefault();
      // Ignore auto-repeat so holding a key cannot rapidly pause/resume.
      if (!event.repeat) togglePause();
      return;
    }

    if (key === 'enter' || key === 'r') {
      event.preventDefault();
      // Ignore auto-repeat so holding a key cannot restart on every repeat.
      if (!event.repeat) restartGame();
    }
  });

  function pauseForFocusLoss() {
    if (game.state !== STATE.PLAYING) return;
    game.pause();
    accumulator = 0;
    syncUI();
  }

  // Pause automatically when the tab is hidden or the window loses focus.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pauseForFocusLoss();
    } else {
      // The pixel ratio may have changed while the tab was hidden.
      renderer.resize();
    }
  });
  global.addEventListener('blur', pauseForFocusLoss);

  // ------------------------------------------------------------- game loop

  function frame(now) {
    // Clamp long gaps so returning to a tab never fast-forwards many ticks.
    const delta = Math.min(Math.max(0, now - lastFrameTime), C.TIMING.MAX_FRAME_MS);
    lastFrameTime = now;

    if (game.state === STATE.PLAYING) {
      accumulator += delta;
      let steps = 0;

      while (game.state === STATE.PLAYING && accumulator >= game.tickMs && steps < 10) {
        const tickMs = game.tickMs; // May shorten after eating.
        const result = game.update();
        accumulator -= tickMs;
        steps += 1;

        if (result.ate) playSound(result.won ? 'win' : 'eat');

        if (result.ended || game.state !== STATE.PLAYING) {
          accumulator = 0;
          if (result.ended && !result.won) playSound('gameover');
          commitHighScore();
          syncUI();
          break;
        }

        if (result.ate) {
          commitHighScore();
          syncUI();
        }
      }
    } else {
      accumulator = 0;
    }

    renderer.draw(game, now);
    global.requestAnimationFrame(frame);
  }

  // Initial paint, then let requestAnimationFrame drive everything.
  syncUI();
  renderer.draw(game, performance.now());
  global.requestAnimationFrame(frame);
})(window);
