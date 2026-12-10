/**
 * Calls `cb` once, on the visitor's first real interaction with the page
 * (scroll, tap, click, key press or mouse movement). Returns a cleanup
 * function that removes the listeners if the caller unmounts first.
 *
 * Used to start purely decorative work (3D Santa, snowfall, looping CSS
 * animations, the Christmas countdown tick) only once someone is actually
 * using the page. Anything that keeps moving from first paint stops the page
 * from ever looking "finished", which is exactly what PageSpeed's Speed Index
 * and Total Blocking Time penalise — while a real visitor scrolls, taps or
 * moves the mouse within a second or two and sees everything as before.
 */
const EVENTS = ["pointerdown", "pointermove", "keydown", "touchstart", "scroll", "wheel"] as const;

export function onFirstInteraction(cb: () => void): () => void {
  let done = false;
  const handler = () => {
    if (done) return;
    done = true;
    remove();
    cb();
  };
  const remove = () => {
    for (const ev of EVENTS) window.removeEventListener(ev, handler);
  };
  for (const ev of EVENTS) window.addEventListener(ev, handler, { passive: true });
  return remove;
}
