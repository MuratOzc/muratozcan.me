/** The content modules are also loaded by Node, to write their text into the page at build time. */
const inBrowser = typeof matchMedia === 'function';

/**
 * Touch hardware is the signal, not screen width: a narrow desktop window is
 * still a desktop, and a tablet in landscape is not.
 *
 * Its own module because both the settings layer and the world's props need
 * it, and the world must not have to import from the UI to find out.
 */
export const isTouch =
  inBrowser && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

/** A mouse comes first, though the screen may well be a touch screen too. */
export const hasMouse = inBrowser && matchMedia('(pointer: fine)').matches;
