// Every link that opens Kozu from outside (kosh://..., another app, a notification's open intent) passes here
// first. Only the home page, the bank-message inbox and the card bills can be opened this way; see lib/deeplink.
import { safeSystemPath } from "../lib/deeplink";

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    // Debug builds: the dev client opens the app with its own URLs.
    if (__DEV__) return path;
    return safeSystemPath(path, initial);
  } catch {
    return initial ? "/" : null;
  }
}
