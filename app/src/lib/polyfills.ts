// Random numbers for @noble and our ids: expo-crypto gives the platform CSPRNG.
import { getRandomValues } from "expo-crypto";

const g = globalThis as any;
if (!g.crypto) g.crypto = {};
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = getRandomValues;

