/**
 * WhatsApp Blur — Background Service Worker (Manifest V3)
 * Handles default settings initialization, toolbar badge state,
 * and the global Alt+B keyboard shortcut command.
 */

const DEFAULT_SETTINGS = {
  enabled: true,
  blurMessages: true,
  blurContactNames: true,
  blurProfilePics: true,
  blurChatPreviews: true,
  blurMedia: true,
  blurGroupNames: true,
  blurOnlineStatus: true,
  blurMessagePreviews: true,
  hoverReveal: true,
  blurIntensity: "medium",
  showPrivacyLoader: true
};

const FEATURE_KEYS = [
  "blurMessages",
  "blurContactNames",
  "blurProfilePics",
  "blurChatPreviews",
  "blurMedia",
  "blurGroupNames",
  "blurOnlineStatus",
  "blurMessagePreviews"
];

/**
 * Retrieve stored settings merged with defaults.
 */
async function getSettings() {
  try {
    const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch (err) {
    console.error("[WhatsApp Blur] Failed to read storage:", err);
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Update the extension toolbar badge to reflect privacy status.
 */
async function updateBadge(settingsOverride) {
  try {
    const settings = settingsOverride || (await getSettings());
    const activeCount = FEATURE_KEYS.filter((key) => Boolean(settings[key])).length;

    if (!settings.enabled || activeCount === 0) {
      await chrome.action.setBadgeText({ text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ color: "#4A5568" });
      await chrome.action.setTitle({ title: "WhatsApp Blur — Paused (Alt+B)" });
    } else {
      await chrome.action.setBadgeText({ text: String(activeCount) });
      await chrome.action.setBadgeBackgroundColor({ color: "#25D366" });
      await chrome.action.setTitle({
        title: `WhatsApp Blur — ${activeCount}/8 shields active (Alt+B)`
      });
    }
  } catch (err) {
    console.error("[WhatsApp Blur] Badge update failed:", err);
  }
}

/**
 * Notify all open WhatsApp Web tabs with updated settings.
 */
async function broadcastSettingsToTabs(settings) {
  try {
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    await Promise.allSettled(
      tabs.map((tab) => {
        if (!tab.id) return Promise.resolve();
        return chrome.tabs.sendMessage(tab.id, {
          type: "SETTINGS_UPDATED",
          settings
        });
      })
    );
  } catch (err) {
    console.error("[WhatsApp Blur] Broadcast to tabs failed:", err);
  }
}

/**
 * Toggle the master blur state and persist to Chrome Storage.
 */
async function toggleMasterBlur() {
  try {
    const current = await getSettings();
    const updated = { ...current, enabled: !current.enabled };
    await chrome.storage.local.set({ enabled: updated.enabled });
    await updateBadge(updated);
    await broadcastSettingsToTabs(updated);
    return updated;
  } catch (err) {
    console.error("[WhatsApp Blur] Toggle master failed:", err);
    return null;
  }
}

// Initialize default preferences on install/update without overwriting existing user choices.
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const existing = await chrome.storage.local.get(null);
    const merged = { ...DEFAULT_SETTINGS, ...existing };
    await chrome.storage.local.set(merged);
    await updateBadge(merged);
  } catch (err) {
    console.error("[WhatsApp Blur] onInstalled error:", err);
  }
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
});

// Listen for Alt+B Chrome extension shortcut command.
chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-master-blur") {
    await toggleMasterBlur();
  }
});

// Sync toolbar badge whenever storage changes.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  updateBadge();
});

// Handle lightweight requests from content script / popup.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "GET_COMMAND_STATUS") {
    chrome.commands
      .getAll()
      .then((commands) => {
        const cmd = commands.find((c) => c.name === "toggle-master-blur");
        sendResponse({ hasShortcut: Boolean(cmd && cmd.shortcut) });
      })
      .catch(() => sendResponse({ hasShortcut: false }));
    return true;
  }

  if (message.type === "TOGGLE_MASTER") {
    toggleMasterBlur()
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
