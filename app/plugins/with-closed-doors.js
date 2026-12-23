// Doors Kozu does not use are taken out of the app:
// - Firebase's push receiver and service (they come with expo-notifications). Kozu only shows reminders it makes itself
//   on the phone, so nothing from the internet may be able to wake it or post a message through it.
// - Android's random memory checker (GWP-ASan): it can crash inside the JavaScript engine a second after opening.
const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

const GONE = {
  receiver: ["com.google.firebase.iid.FirebaseInstanceIdReceiver"],
  service: ["expo.modules.notifications.service.ExpoFirebaseMessagingService", "com.google.firebase.messaging.FirebaseMessagingService"],
};

module.exports = function withClosedDoors(config) {
  return withAndroidManifest(config, (c) => {
    const m = AndroidConfig.Manifest.ensureToolsAvailable(c.modResults).manifest;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$["android:gwpAsanMode"] = "never";
    for (const [tag, names] of Object.entries(GONE)) {
      app[tag] = (app[tag] || []).filter((x) => !names.includes(x.$["android:name"]));
      for (const name of names) app[tag].push({ $: { "android:name": name, "tools:node": "remove" } });
    }
    const push = "com.google.android.c2dm.permission.RECEIVE";
    m["uses-permission"] = (m["uses-permission"] || []).filter((x) => x.$["android:name"] !== push);
    m["uses-permission"].push({ $: { "android:name": push, "tools:node": "remove" } });
    return c;
  });
};
