import { defineConfig } from "vitest/config";

// React Native's __DEV__ global, false in tests like a release build.
export default defineConfig({ define: { __DEV__: "false" } });
