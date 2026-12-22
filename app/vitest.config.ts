import { defineConfig } from "vitest/config";

// React Native's __DEV__ global, false in tests like a release build.
// Vault tests run the real Argon2id in plain JS (seconds each); give them room when the PC is busy.
export default defineConfig({ define: { __DEV__: "false" }, test: { testTimeout: 30_000, hookTimeout: 30_000 } });
