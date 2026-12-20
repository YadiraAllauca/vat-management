// Runs on Lila's pages: passes the SRI settings Lila publishes (ninth digit,
// how VAT is filed, notice days, what is already filed) to the extension.
declare const chrome: any;

const send = (data: unknown) =>
  chrome.runtime.sendMessage({ type: "lila-sri", data, url: location.origin });

// Tell Lila the extension is installed (the DOM is shared with the page).
document.documentElement.dataset.lilaExtension = "on";
document.dispatchEvent(new CustomEvent("lila-extension"));

const saved = localStorage.getItem("lila-sri");
if (saved) send(JSON.parse(saved));

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (event.data?.source === "lila" && event.data.type === "sri-settings") send(event.data.data);
});
