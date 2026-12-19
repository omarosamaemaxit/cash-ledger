// The keyboard, and the screen that has to stay usable behind it.
//
// Every form in the app is a scrolling column, and every text input in it is a `Field`.
// On Android with edge-to-edge the window is not resized for the keyboard any more, so the
// column is left at full height and the keyboard covers whatever is at the bottom of it -
// including the field being typed in. `KeyboardForm` is the scrolling column for that:
// it makes room at the bottom for the keyboard, and when a field takes focus it scrolls that
// field into the part of the screen the keyboard has left.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { coveredHeight } from './keyboard-inset.mjs';

const RevealContext = createContext(null);

// The height the keyboard is covering at the bottom of the window right now.
export function useKeyboardInset() {
  const insets = useSafeAreaInsets();
  const safeBottom = insets?.bottom || 0;
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const frame = () => ({ screen: Dimensions.get('screen').height, window: Dimensions.get('window').height, safeBottom, platform: Platform.OS });
    const read = event => setInset(coveredHeight(event?.endCoordinates, frame()));
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', read);
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setInset(0));
    // A screen can open while the keyboard is already up: read what the keyboard last reported
    // rather than waiting for an event that has already happened.
    if (Keyboard.isVisible?.()) {
      const last = Keyboard.metrics?.();
      if (last?.height > 0) read({ endCoordinates: last });
    }
    return () => { show.remove(); hide.remove(); };
  }, [safeBottom]);

  return inset;
}

// Scrolls the field being typed in into view, and keeps it there when the keyboard changes
// size (a different keyboard, a rotation, a hardware keyboard switching in).
export function KeyboardForm({ style, contentContainerStyle, children, onScroll, revealMargin = 18, ...rest }) {
  const inset = useKeyboardInset();
  const scroll = useRef(null);
  const offset = useRef(0);
  const focused = useRef(null);
  const timers = useRef([]);

  const later = useCallback((fn, ms) => { timers.current.push(setTimeout(fn, ms)); }, []);

  const reveal = useCallback(node => {
    const view = scroll.current;
    if (!node || typeof node.measureInWindow !== 'function') return;
    if (!view || typeof view.measureInWindow !== 'function') return;
    node.measureInWindow((x, y, width, height) => {
      view.measureInWindow((vx, vy, vw, vh) => {
        const overflow = y + height + revealMargin - (vy + vh);
        if (overflow > 0) view.scrollTo({ y: Math.max(0, offset.current + overflow), animated: true });
      });
    });
  }, [revealMargin]);

  const register = useCallback(node => {
    focused.current = node;
    // The keyboard takes a moment to finish opening, so look again once it has settled.
    reveal(node);
    later(() => reveal(node), 90);
    later(() => reveal(node), 320);
  }, [reveal, later]);

  useEffect(() => {
    if (inset > 0 && focused.current) {
      const id = setTimeout(() => reveal(focused.current), 70);
      return () => clearTimeout(id);
    }
  }, [inset, reveal]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current = []; }, []);

  return <View style={{ flex: 1, paddingBottom: inset }}>
    <RevealContext.Provider value={register}>
      <ScrollView
        ref={scroll}
        style={[style, { flex: 1 }]}
        contentContainerStyle={contentContainerStyle}
        keyboardShouldPersistTaps="handled"
        onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; onScroll?.(event); }}
        scrollEventThrottle={16}
        {...rest}>
        {children}
      </ScrollView>
    </RevealContext.Provider>
  </View>;
}

export const useRevealField = () => useContext(RevealContext);
