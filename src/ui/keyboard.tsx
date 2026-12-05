import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  HostInstance,
  Keyboard,
  KeyboardEvent,
  LayoutAnimation,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  ScrollViewInstance,
  ScrollViewProps,
  View,
} from 'react-native';

import { createStore } from '@/state/store';

/*
 * Keeps text fields clear of the on-screen keyboard on every page.
 *
 * Android now draws apps edge to edge, so the old "adjustResize" no longer
 * shrinks the page when the keyboard opens, and React Native's
 * KeyboardAvoidingView does nothing there without a behaviour. Instead:
 *
 *  - the keyboard's height comes from the keyboard events (iOS "will", Android "did");
 *  - Scaffold, sheets and dialogs pad their bottom by the part of them the
 *    keyboard covers (useKeyboardOverlap), measured against the app's root view;
 *  - scroll views made with KeyboardScroll (RefreshScroll and FormDialog use it)
 *    scroll the focused TextField into the space that is left.
 *
 *
 * If a phone still resizes the window for the keyboard, the root view shrinks
 * and that part of the keyboard is not counted twice. The web needs none of it.
 */

const native = Platform.OS === 'ios' || Platform.OS === 'android';

type KeyboardState = {
  /** Height of the keyboard on screen (0 when closed). */
  raw: number;
  duration: number;
  /** The root view's height now, and with the keyboard closed. */
  rootHeight: number;
  rootWidth: number;
  restingHeight: number;
};
const keyboard = createStore<KeyboardState>({ raw: 0, duration: 0, rootHeight: 0, rootWidth: 0, restingHeight: 0 });

/** The keyboard height the page itself has to make room for. */
function effectiveHeight(k: KeyboardState) {
  if (!k.raw) return 0;
  const shrunk = k.restingHeight && k.rootHeight ? Math.max(0, k.restingHeight - k.rootHeight) : 0;
  return Math.max(0, k.raw - shrunk);
}

let listening = false;
function listen() {
  if (listening || !native) return;
  listening = true;
  const ios = Platform.OS === 'ios';
  const shown = (e: KeyboardEvent) => {
    if (ios && e.duration) LayoutAnimation.configureNext(LayoutAnimation.create(e.duration, LayoutAnimation.Types.keyboard, 'opacity'));
    keyboard.set((k) => ({ ...k, raw: Math.max(0, e.endCoordinates.height), duration: e.duration ?? 0 }));
    revealSoon();
  };
  const hidden = (e?: KeyboardEvent) => {
    if (ios && e?.duration) LayoutAnimation.configureNext(LayoutAnimation.create(e.duration, LayoutAnimation.Types.keyboard, 'opacity'));
    keyboard.set((k) => ({ ...k, raw: 0, duration: e?.duration ?? 0 }));
  };
  Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', shown);
  Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', hidden);
  if (ios) {
    // The suggestion bar or a different keyboard changes the height while open.
    Keyboard.addListener('keyboardWillChangeFrame', (e) => {
      if (keyboard.get().raw > 0 && e.endCoordinates.height > 0) shown(e);
    });
  }
}

/** Put around the whole app once: the view everything else is measured against. */
export function KeyboardRoot({ children }: { children: React.ReactNode }) {
  useEffect(listen, []);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    // The tallest the root has been at this width is its height without a keyboard
    // (a phone that resizes for the keyboard may do so before the keyboard event).
    keyboard.set((k) => ({ ...k, rootHeight: h, rootWidth: w, restingHeight: w !== k.rootWidth ? h : Math.max(k.restingHeight, h) }));
  };
  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      {children}
    </View>
  );
}

/** The keyboard height the page has to make room for (0 when closed, and always on the web). */
export function useKeyboardHeight() {
  const k = keyboard.use();
  return effectiveHeight(k);
}

/**
 * How much of a view the keyboard covers: pad the view's bottom by it.
 * Attach `ref` and `onLayout` to the view.
 */
export function useKeyboardOverlap() {
  const height = useKeyboardHeight();
  const rootHeight = keyboard.use().rootHeight;
  const ref = useRef<HostInstance>(null);
  const [below, setBelow] = useState(0);
  const measure = useCallback(() => {
    if (!native) return;
    ref.current?.measureInWindow((_x, y, _w, h) => {
      const root = keyboard.get().rootHeight;
      if (root > 0 && h > 0) setBelow(Math.max(0, root - (y + h)));
    });
  }, []);
  useEffect(() => {
    if (height > 0) measure();
  }, [height, rootHeight, measure]);
  return { ref, onLayout: measure, overlap: Math.max(0, height - below) };
}

// ---------------------------------------------------------------- scrolling the focused field into view

type Scroller = {
  view: React.RefObject<ScrollViewInstance | null>;
  offset: React.MutableRefObject<number>;
};
const ScrollerContext = createContext<Scroller | null>(null);

type Focused = { field: React.RefObject<HostInstance | null>; scroller: Scroller | null };
let focused: Focused | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function revealSoon(delay = 140) {
  if (!native) return;
  if (timer) clearTimeout(timer);
  // After the pages have padded themselves for the keyboard.
  timer = setTimeout(reveal, delay);
}

function reveal() {
  const target = focused;
  const k = keyboard.get();
  const kb = effectiveHeight(k);
  if (!target?.scroller || !kb) return;
  const { scroller, field } = target;
  const scrollView = scroller.view.current as unknown as HostInstance | null;
  if (!field.current || !scrollView) return;
  field.current.measureInWindow((_fx, fy, _fw, fh) => {
    scrollView.measureInWindow((_sx, sy, _sw, sh) => {
      const keyboardTop = k.rootHeight - kb;
      const visibleBottom = Math.min(sy + sh, keyboardTop) - 16;
      const visibleTop = sy + 8;
      let delta = 0;
      if (fy + fh > visibleBottom) delta = fy + fh - visibleBottom;
      if (fy - delta < visibleTop) delta = fy - visibleTop; // a tall field: keep its top (label) in view
      if (Math.abs(delta) > 1) {
        scroller.view.current?.scrollTo({ y: Math.max(0, scroller.offset.current + delta), animated: true });
      }
    });
  });
}

/**
 * For TextField: call `onFocus` when the field gets focus and `onBlur` when it
 * loses it; attach `ref` to the field's outer view.
 */
export function useRevealOnFocus() {
  const scroller = useContext(ScrollerContext);
  const field = useRef<HostInstance>(null);
  const onFocus = useCallback(() => {
    focused = { field, scroller };
    if (effectiveHeight(keyboard.get()) > 0) revealSoon(60);
  }, [scroller]);
  const onBlur = useCallback(() => {
    if (focused?.field === field) focused = null;
  }, []);
  return { ref: field, onFocus, onBlur };
}

/**
 * A ScrollView that scrolls the focused TextField above the keyboard, keeps
 * taps on buttons while the keyboard is open, and can be dragged to close it.
 */
export const KeyboardScroll = React.forwardRef<ScrollViewInstance, ScrollViewProps>(function KeyboardScroll(
  { onScroll, children, keyboardShouldPersistTaps = 'handled', keyboardDismissMode, ...rest },
  forwarded,
) {
  const view = useRef<ScrollViewInstance | null>(null);
  const offset = useRef(0);
  const scroller = useRef<Scroller>({ view, offset }).current;
  const setRef = (node: ScrollViewInstance | null) => {
    view.current = node;
    if (typeof forwarded === 'function') forwarded(node);
    else if (forwarded) forwarded.current = node;
  };
  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
    onScroll?.(e);
  };
  return (
    <ScrollerContext.Provider value={scroller}>
      <ScrollView
        {...rest}
        ref={setRef}
        onScroll={handleScroll}
        scrollEventThrottle={rest.scrollEventThrottle ?? 16}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode={keyboardDismissMode ?? (Platform.OS === 'ios' ? 'interactive' : 'none')}
      >
        {children}
      </ScrollView>
    </ScrollerContext.Provider>
  );
});
