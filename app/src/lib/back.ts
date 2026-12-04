// The phone's Back button closes whatever is open on top (a menu, a drawer, a step) before it leaves the screen.
// The newest handler runs first, so a popup opened over a screen gets Back before the screen does.
import { useEffect, useRef } from "react";
import { BackHandler } from "react-native";

export function useBackClose(active: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { latest.current(); return true; });
    return () => sub.remove();
  }, [active]);
}
