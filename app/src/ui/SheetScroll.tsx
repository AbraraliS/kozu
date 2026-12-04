// The scroll view for every bottom sheet. Two Android sheet problems in one place:
// - A field focused while the sheet is still sliding up looks hidden behind the coming keyboard, so the scroll
//   jumped down and the sheet opened half-way. The field is focused only once the sheet has settled, and the
//   sheet always starts at the top.
// - nestedScrollEnabled hands scrolling back from the sheet's drag to this list, so it scrolls up again.
import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentProps, type RefObject } from "react";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

const SETTLE_MS = 420; // the sheet's slide-up

type Props = ComponentProps<typeof KeyboardAwareScrollView> & {
  /** Focused once the sheet is open (instead of autoFocus on the field). */
  focus?: RefObject<any> | false;
};

export const SheetScroll = forwardRef<any, Props>(function SheetScroll({ focus, children, ...rest }, ref) {
  const inner = useRef<any>(null);
  useImperativeHandle(ref, () => inner.current);
  useEffect(() => {
    inner.current?.scrollTo?.({ y: 0, animated: false });
    const h = setTimeout(() => {
      inner.current?.scrollTo?.({ y: 0, animated: false });
      if (focus) focus.current?.focus();
    }, SETTLE_MS);
    return () => clearTimeout(h);
  }, []);
  return (
    <KeyboardAwareScrollView ref={inner} nestedScrollEnabled bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" {...rest}>
      {children}
    </KeyboardAwareScrollView>
  );
});
