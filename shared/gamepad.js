// Reads a standard-mapping gamepad (Xbox, PlayStation and most others in the browser).
const MOVE_DEADZONE = 0.18;
const LOOK_DEADZONE = 0.16;
const TRIGGER_THRESHOLD = 0.35;

// A stick with a round deadzone, rescaled so it still reaches 1; curve > 1 gives finer aim near the centre.
function stick(axes, index, deadzone, curve = 1) {
  const x = axes[index] ?? 0, y = axes[index + 1] ?? 0;
  const length = Math.hypot(x, y);
  if (length <= deadzone) return [0, 0];
  const magnitude = ((Math.min(length, 1) - deadzone) / (1 - deadzone)) ** curve;
  return [x / length * magnitude, y / length * magnitude];
}

export function readGamepad(pads, preferredIndex) {
  const connected = Array.from(pads).filter((pad) => pad?.connected && pad.mapping === 'standard');
  const pad = connected.find((candidate) => candidate.index === preferredIndex) ?? connected[0];
  if (!pad) return null;
  const held = (index) => !!pad.buttons[index]?.pressed;
  const trigger = (index) => held(index) || (pad.buttons[index]?.value ?? 0) >= TRIGGER_THRESHOLD;
  const [moveX, moveY] = stick(pad.axes, 0, MOVE_DEADZONE);
  const [lookX, lookY] = stick(pad.axes, 2, LOOK_DEADZONE, 1.6);
  return {
    index: pad.index, moveX, moveY: -moveY, lookX, lookY,
    jump: held(0), crouch: held(1), sprint: held(10), // A / Cross, B / Circle, left stick click
    aim: trigger(6), fire: trigger(7), reload: held(2), menu: held(9), // LT, RT, X / Square, Start
  };
}

export const gamepadNeutral = (pad) => !pad.moveX && !pad.moveY && !pad.lookX && !pad.lookY &&
  !pad.jump && !pad.crouch && !pad.sprint && !pad.aim && !pad.fire && !pad.reload;

export function pollGamepad(navigator, preferredIndex) {
  try {
    return readGamepad(navigator.getGamepads?.() ?? [], preferredIndex);
  } catch (error) {
    if (error.name === 'SecurityError') return null; // an embedding page may block the Gamepad API
    throw error;
  }
}
