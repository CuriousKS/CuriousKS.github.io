/**
 * Matopeli Classic — dependency-free retro sound.
 *
 * The Web Audio graph is created lazily inside the first real user gesture so
 * autoplay-restricted browsers never log errors. Every sound is a short
 * oscillator envelope routed through a soft low-pass filter and a master gain
 * that the mute toggle controls.
 */
(function (global) {
  'use strict';

  const Matopeli = global.Matopeli;
  const C = Matopeli.Config;

  const STORAGE_KEY = C.MUTE_STORAGE_KEY || 'matopeli-classic.muted';
  const AUDIO = C.AUDIO || {};
  const MASTER_GAIN = Number.isFinite(AUDIO.MASTER_GAIN) ? AUDIO.MASTER_GAIN : 0.55;
  const MIN_GAP_MS = Number.isFinite(AUDIO.MIN_GAP_MS) ? AUDIO.MIN_GAP_MS : 35;
  const LOWPASS_HZ = Number.isFinite(AUDIO.LOWPASS_HZ) ? AUDIO.LOWPASS_HZ : 3400;

  const GESTURE_EVENTS = ['pointerdown', 'keydown', 'touchstart'];
  const SOUND_GAPS = Object.freeze({
    turn: 90,
    eat: 45,
    start: 250,
    pause: 200,
    gameover: 500,
    win: 500,
  });

  class AudioEngine {
    constructor(options = {}) {
      const Context = global.AudioContext || global.webkitAudioContext;
      this.supported = typeof Context === 'function';
      this._Context = Context || null;
      this.ctx = null;
      this.master = null;
      this.filter = null;
      this.muted = typeof options.muted === 'boolean' ? options.muted : this._readMuted();
      this._lastPlay = Object.create(null);
      this._onGesture = null;

      if (this.supported) this._listenForGesture();
    }

    _readMuted() {
      try {
        return global.localStorage.getItem(STORAGE_KEY) === '1';
      } catch (error) {
        // Storage can be unavailable (private mode, blocked file:// origin).
        return false;
      }
    }

    _writeMuted() {
      try {
        global.localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
      } catch (error) {
        // Persistence is optional; the in-memory mute toggle still works.
      }
    }

    _listenForGesture() {
      if (this._onGesture) return;
      this._onGesture = () => {
        this.unlock();
        this._removeGestureListeners();
      };
      for (const type of GESTURE_EVENTS) {
        global.addEventListener(type, this._onGesture, { passive: true });
      }
    }

    _removeGestureListeners() {
      if (!this._onGesture) return;
      for (const type of GESTURE_EVENTS) {
        global.removeEventListener(type, this._onGesture);
      }
      this._onGesture = null;
    }

    /** Create/resume the context. Call from a user gesture when possible. */
    unlock() {
      if (!this.supported) return false;

      if (!this.ctx) {
        try {
          this.ctx = new this._Context();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0 : MASTER_GAIN;

          // Tame the square-wave edges so the beeps read "retro", not harsh.
          this.filter = this.ctx.createBiquadFilter();
          this.filter.type = 'lowpass';
          this.filter.frequency.value = LOWPASS_HZ;
          this.filter.Q.value = 0.7;

          this.master.connect(this.filter);
          this.filter.connect(this.ctx.destination);
        } catch (error) {
          this.supported = false;
          this.ctx = null;
          this.master = null;
          this.filter = null;
          return false;
        }
      }

      if (this.ctx.state !== 'running') {
        const resumed = this.ctx.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
      }

      return true;
    }

    isMuted() {
      return this.muted;
    }

    /** Mute/unmute and persist the choice. Returns the new muted state. */
    setMuted(muted, persist = true) {
      this.muted = Boolean(muted);

      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, now, 0.015);
      }

      if (persist) this._writeMuted();
      return this.muted;
    }

    toggleMute() {
      this.unlock();
      return this.setMuted(!this.muted);
    }

    /** Play a named synth cue. Returns false when it was skipped. */
    play(name) {
      if (!this.supported || this.muted || !this.ctx || !this.master) return false;

      const now = this.ctx.currentTime;
      const gap = (SOUND_GAPS[name] || MIN_GAP_MS) / 1000;
      const last = this._lastPlay[name];
      if (last !== undefined && now - last < gap) return false;
      this._lastPlay[name] = now;

      if (this.ctx.state !== 'running') this.unlock();

      switch (name) {
        case 'turn':
          this._tone(660, now, 0.035, 'triangle', 0.045);
          break;
        case 'eat':
          this._tone(880, now, 0.05, 'square', 0.09);
          this._tone(1318.51, now + 0.055, 0.075, 'square', 0.08);
          break;
        case 'start':
          this._tone(523.25, now, 0.07, 'square', 0.08);
          this._tone(659.25, now + 0.07, 0.07, 'square', 0.08);
          this._tone(783.99, now + 0.14, 0.1, 'square', 0.08);
          break;
        case 'pause':
          this._tone(392, now, 0.08, 'triangle', 0.07);
          this._tone(261.63, now + 0.075, 0.11, 'triangle', 0.07);
          break;
        case 'gameover':
          this._tone(392, now, 0.13, 'triangle', 0.1);
          this._tone(311.13, now + 0.12, 0.13, 'triangle', 0.1);
          this._tone(246.94, now + 0.24, 0.14, 'triangle', 0.1);
          this._tone(196, now + 0.37, 0.22, 'triangle', 0.09);
          break;
        case 'win':
          this._tone(523.25, now, 0.09, 'square', 0.085);
          this._tone(659.25, now + 0.09, 0.09, 'square', 0.085);
          this._tone(783.99, now + 0.18, 0.09, 'square', 0.085);
          this._tone(1046.5, now + 0.27, 0.16, 'square', 0.08);
          break;
        default:
          return false;
      }

      return true;
    }

    _tone(frequency, when, duration, type, peak) {
      const ctx = this.ctx;
      if (!ctx || !this.master) return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const attack = when + Math.min(0.012, duration * 0.35);

      osc.type = type || 'square';
      osc.frequency.setValueAtTime(frequency, when);

      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(when);
      osc.stop(when + duration + 0.03);
    }
  }

  Matopeli.Audio = AudioEngine;
})(window);
