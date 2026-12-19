// How much of the bottom of the window the keyboard covers.
//
// Android with edge-to-edge (Expo SDK 54 and later) no longer shrinks the window when the
// keyboard opens, so the screens have to make room themselves. React Native reports the
// keyboard two ways in a keyboard event: its height above the navigation bar, and the last
// y where the window is still visible. Either can be the truer number depending on the
// device, so the larger one wins: overestimating leaves a gap, underestimating hides the
// field being typed in.
//
// Input is the plain numbers from the event, so this stays testable without a device.
export function coveredHeight(event, frame) {
  const { height = 0, screenY = 0 } = event || {};
  const { screen = 0, window = 0, safeBottom = 0, platform = 'android' } = frame || {};
  const keyboard = Math.max(0, Number(height) || 0);
  const visible = Number(screenY) || 0;
  const screenHeight = Math.max(0, Number(screen) || 0);
  const windowHeight = Math.max(0, Number(window) || 0);

  // A visible-frame edge is only usable when it falls inside the window. Outside it means a
  // floating or split-screen window, where the screen coordinate says nothing about this window.
  const fromScreen = visible > 0 && screenHeight > 0 && screenHeight - visible < windowHeight
    ? screenHeight - visible
    : 0;

  const measured = Math.max(keyboard, fromScreen);
  // No keyboard, no room taken: a closed keyboard must not leave the navigation bar's height
  // sitting empty under the content.
  if (measured <= 0) return 0;
  // Android measures the keyboard above the navigation bar; the window itself reaches under it.
  const covered = platform === 'android' ? measured + Math.max(0, Number(safeBottom) || 0) : measured;

  // Never take more than the window itself: a nonsense event must not blank the screen.
  const ceiling = windowHeight > 0 ? windowHeight * 0.7 : covered;
  return Math.max(0, Math.round(Math.min(covered, ceiling)));
}
