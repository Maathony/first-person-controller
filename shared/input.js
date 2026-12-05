// Keyboard state shared by the controllers. Uses e.code, so WASD is the same physical keys on any layout.

// true while a text box has focus, so typing doesn't also move the player
export const isTyping = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') ||
  !!document.activeElement?.isContentEditable;

// Tracks which keys are held. Never leaves a key "stuck" when the window loses focus.
export function trackKeys() {
  const down = new Set();
  const clear = () => down.clear();
  const onDown = (e) => { if (!isTyping()) down.add(e.code); };
  const onUp = (e) => down.delete(e.code);
  const onVisibility = () => { if (document.hidden) clear(); };
  addEventListener('keydown', onDown);
  addEventListener('keyup', onUp);
  addEventListener('blur', clear);
  document.addEventListener('visibilitychange', onVisibility);
  return {
    down,
    clear,
    dispose() {
      removeEventListener('keydown', onDown);
      removeEventListener('keyup', onUp);
      removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
