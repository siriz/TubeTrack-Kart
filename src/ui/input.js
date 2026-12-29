// Keyboard (and gamepad) → what the race understands. Keys that act once (boost, item) are
// reported in the first frame after the press; the rest as long as they are held.

const HOLD = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'drift', ArrowDown: 'brake', KeyS: 'brake',
};
const TAP = {
  ShiftLeft: 'boost', ShiftRight: 'boost', ArrowUp: 'boost', KeyW: 'boost', KeyZ: 'item', ControlLeft: 'item', ControlRight: 'item', KeyX: 'item',
};

export class Input {
  /** @param onKey (code) => true when the key was a command of the page (pause, debug, …) */
  constructor(onKey) {
    this.onKey = onKey;
    this.held = { left: false, right: false, drift: false, brake: false };
    this.taps = { boost: false, item: false };
    this.state = { steer: 0, drift: false, boost: false, brake: false, item: false };
    this.pad = { boost: false, item: false };
    this.lit = { left: false, right: false, drift: false, brake: false, boost: false, item: false }; // for the picture of the keys
    this.pressed = { boost: false, item: false };
    this.device = 'keys'; // or 'pad': what was used last
    this.last = 0;
    addEventListener('keydown', this.#down);
    addEventListener('keyup', this.#up);
    addEventListener('blur', this.release);
  }

  #down = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.altKey || e.metaKey || (e.ctrlKey && !e.code.startsWith('Control'))) return;
    const hold = HOLD[e.code];
    const tap = TAP[e.code];
    if (hold || tap) this.device = 'keys';
    if (hold) {
      this.held[hold] = true;
      if (hold === 'left' || hold === 'right') this.last = hold === 'left' ? -1 : 1;
    } else if (tap) {
      if (!e.repeat) this.taps[tap] = this.pressed[tap] = true;
    } else if (e.repeat || !this.onKey(e.code)) return;
    e.preventDefault();
  };

  #up = (e) => {
    const hold = HOLD[e.code];
    const tap = TAP[e.code];
    if (hold) this.held[hold] = false;
    if (tap) this.pressed[tap] = false;
  };

  /** Everything up, e.g. when the window loses the focus. */
  release = () => {
    for (const k in this.held) this.held[k] = false;
    for (const k in this.taps) this.taps[k] = this.pressed[k] = false;
  };

  /** Call once per frame; the returned object is reused. */
  read() {
    const { held, taps, state } = this;
    // Both arrows down: the one pressed last wins.
    state.steer = held.left && held.right ? this.last : held.left ? -1 : held.right ? 1 : 0;
    state.drift = held.drift;
    state.brake = held.brake;
    state.boost = taps.boost;
    state.item = taps.item;
    taps.boost = taps.item = false;
    this.#gamepad(state);
    const { lit, pressed, pad } = this;
    lit.left = state.steer < 0;
    lit.right = state.steer > 0;
    lit.drift = state.drift;
    lit.brake = state.brake;
    lit.boost = pressed.boost || !!pad.boost;
    lit.item = pressed.item || !!pad.item;
    return state;
  }

  #gamepad(state) {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) {
      this.pad.boost = this.pad.item = false;
      return;
    }
    const b = (i) => pad.buttons[i]?.pressed;
    const x = Math.abs(pad.axes[0]) > 0.15 ? pad.axes[0] : (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    if (x || pad.buttons.some((q) => q.pressed)) this.device = 'pad';
    if (x) state.steer = Math.max(-1, Math.min(1, x * 1.15));
    state.drift ||= b(5) || b(7);
    state.brake ||= b(1);
    if (b(0) && !this.pad.boost) state.boost = true;
    if ((b(2) || b(4)) && !this.pad.item) state.item = true;
    this.pad.boost = b(0);
    this.pad.item = b(2) || b(4);
  }

  dispose() {
    removeEventListener('keydown', this.#down);
    removeEventListener('keyup', this.#up);
    removeEventListener('blur', this.release);
  }
}
