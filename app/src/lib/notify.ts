// Local reminders only (nothing goes through a server): the nightly "close the book" nudge and
// card / ID expiry. Texts never contain numbers from the wallet.
import { away } from "./vault";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { expiries, typeOf } from "./cards";
import type { Card, Settings } from "./hooks";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

let lastKey = "";

export async function notifyAllowed(ask = false) {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted || !ask) return cur.granted;
  return (await away(() => Notifications.requestPermissionsAsync())).granted;
}

/** Re-plan every reminder. Cheap; skipped when nothing relevant changed. */
export async function planReminders(settings: Settings, cards: Card[]) {
  const key = JSON.stringify([settings.diaryRemind, settings.diaryAt, settings.remindClose, settings.closeAt, settings.remindExpiry, cards.map((c) => [c.id, ...expiries(c).map((e) => e.value)])]);
  if (key === lastKey) return;
  if (!(await notifyAllowed())) return;
  lastKey = key;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("reminders", { name: "Reminders", importance: Notifications.AndroidImportance.DEFAULT });
  }
  await Notifications.cancelAllScheduledNotificationsAsync();

  if (settings.remindClose !== false) {
    const [h, m] = (settings.closeAt || "21:00").split(":").map(Number);
    await Notifications.scheduleNotificationAsync({
      content: { title: "Close today's book", body: "Add what you spent and count the cash. Takes a minute.", data: { url: "/" } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: h, minute: m, channelId: "reminders" },
    });
  }

  // Diary: an evening nudge, off unless turned on (no streaks, no pressure).
  if (settings.diaryRemind) {
    const [h, m] = (settings.diaryAt || "21:30").split(":").map(Number);
    await Notifications.scheduleNotificationAsync({
      content: { title: "Write today?", body: "A few lines for your diary.", data: { url: "/diary/today" } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: h, minute: m, channelId: "reminders" },
    });
  }

  if (settings.remindExpiry !== false) {
    const now = Date.now();
    for (const c of cards) {
      const name = c.bank || c.title || c.store || c.insurer || typeOf(c.cardType).label;
      for (const e of expiries(c)) {
        for (const before of [30, 7]) {
          if (e.days < before) continue;
          const at = new Date(now + (e.days - before) * 86400_000);
          at.setHours(10, 0, 0, 0);
          if (at.getTime() <= now) continue;
          await Notifications.scheduleNotificationAsync({
            content: { title: `${name}: ${e.label.toLowerCase()} in ${before} days`, body: "Open Kozu to see the details.", data: { url: `/card/${c.id}` } },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: "reminders" },
          });
        }
      }
    }
  }
}
