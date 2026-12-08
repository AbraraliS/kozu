// When a screen breaks: a calm page with "Try again" instead of a crash. Used as expo-router's ErrorBoundary
// (export it from a route file) and as <Boundary> around each home tab, so one broken tab leaves the rest working.
import { Component, type ReactNode } from "react";
import { View } from "react-native";
import { Icon } from "./Icon";
import { Button, T } from "./kit";
import { space, useTheme } from "./theme";

export function ErrorScreen({ retry, full = true }: { error?: Error; retry: () => void | Promise<void>; full?: boolean }) {
  const t = useTheme();
  return (
    <View testID="error-screen" style={{ flex: full ? 1 : undefined, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.m, minHeight: 320 }}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" }}>
        <Icon name="warn" size={28} color={t.orange} />
      </View>
      <T v="headline" center>This page did not open</T>
      <T v="footnote" c="label2" center>Your data is safe. Try again.</T>
      <Button testID="error-retry" title="Try again" onPress={() => { retry(); }} />
    </View>
  );
}

/** Catches a render error below it and shows ErrorScreen; "Try again" draws the children again. */
export class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    if (__DEV__) console.warn("Screen error", error);
  }
  render() {
    return this.state.error ? <ErrorScreen error={this.state.error} retry={() => this.setState({ error: undefined })} /> : this.props.children;
  }
}
