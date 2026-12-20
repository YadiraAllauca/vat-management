// Notifies the SRI deadlines that are close. When the browser starts and on
// clicking the extension icon it always notifies; the check every six hours
// notifies each deadline at most once a day.
// Clicking a notification opens Lila.
import { alertsForDigit, asSynced, longDate } from "../src/deadlines.ts";
import { todayISO } from "../src/reminders.ts";

declare const chrome: any;

const when = (left: number) =>
  left < 0
    ? `Venció hace ${-left} ${left === -1 ? "día" : "días"}`
    : left === 0
      ? "Vence hoy"
      : left === 1
        ? "Vence mañana"
        : `Vence en ${left} días`;

function notify(id: string, title: string, message: string, sticky = false) {
  chrome.notifications.create(id, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icon-128.png"),
    title,
    message,
    priority: 2,
    requireInteraction: sticky,
  });
}

// "open": the browser started; "alarm": the periodic check; "icon": the
// user clicked the extension.
type Reason = "open" | "alarm" | "icon";

async function check(reason: Reason) {
  const manual = reason === "icon";
  const { settings, notified = {} } = await chrome.storage.local.get(["settings", "notified"]);
  const synced = asSynced(settings);
  if (!synced) {
    if (manual)
      notify("lila-setup", "Abre Lila una vez", "Así la extensión conoce tus plazos del SRI.");
    return;
  }
  const today = todayISO();
  const due = alertsForDigit(synced, today);
  if (manual && !due.length)
    notify("lila-none", "Sin plazos cerca", `Nada vence en los próximos ${synced.notice} días.`);
  for (const d of due) {
    if (reason === "alarm" && notified[d.key] === today) continue;
    notify(d.key, d.title, `${when(d.left)}: ${longDate(d.due)}.`, d.left <= 2);
    notified[d.key] = today;
  }
  await chrome.storage.local.set({ notified });
}

function schedule() {
  chrome.alarms.create("revisar", { periodInMinutes: 360 });
}

chrome.runtime.onInstalled.addListener(() => {
  schedule();
  void check("open");
});
chrome.runtime.onStartup.addListener(() => {
  schedule();
  void check("open");
});
chrome.alarms.onAlarm.addListener(() => void check("alarm"));
chrome.action.onClicked.addListener(() => void check("icon"));
// For testing from the extension's service worker console.
(globalThis as any).lilaCheck = check;

chrome.runtime.onMessage.addListener((message: any) => {
  if (message?.type !== "lila-sri") return;
  const settings = asSynced(message.data);
  void chrome.storage.local.set({ settings, url: message.url });
});

chrome.notifications.onClicked.addListener(async (id: string) => {
  const { url } = await chrome.storage.local.get("url");
  if (url) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});
