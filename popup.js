/**
 * WhatsApp Blur — Popup Controller
 * Manages extension preferences, live WhatsApp Web tab communication,
 * status indicators, quick actions, and settings reset.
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

let currentSettings = { ...DEFAULT_SETTINGS };
let toastTimer = null;

/**
 * Show a brief confirmation message in the footer.
 */
function showToast(message) {
  const toastEl = document.getElementById("toastFeedback");
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("is-visible");
  }, 1800);
}

/**
 * Load settings from Chrome Storage API.
 */
async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch (err) {
    console.error("[WhatsApp Blur] Failed to load settings:", err);
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Save settings to Chrome Storage and broadcast immediately to WhatsApp Web tabs.
 */
async function saveAndBroadcast(nextSettings) {
  currentSettings = { ...DEFAULT_SETTINGS, ...nextSettings };
  try {
    await chrome.storage.local.set(currentSettings);
  } catch (err) {
    console.error("[WhatsApp Blur] Failed to save settings:", err);
    showToast("Save error");
    return;
  }

  try {
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    await Promise.allSettled(
      tabs.map((tab) => {
        if (!tab.id) return Promise.resolve();
        return chrome.tabs.sendMessage(tab.id, {
          type: "SETTINGS_UPDATED",
          settings: currentSettings
        });
      })
    );
  } catch (err) {
    console.warn("[WhatsApp Blur] Could not reach WhatsApp tab directly:", err);
  }
}

/**
 * Check if a WhatsApp Web tab is currently open and responsive.
 */
async function checkWhatsAppTabStatus() {
  const dotEl = document.getElementById("tabStatusDot");
  const textEl = document.getElementById("tabStatusText");
  if (!dotEl || !textEl) return;

  try {
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    if (!tabs.length) {
      dotEl.classList.remove("is-online");
      textEl.textContent = "Open web.whatsapp.com to protect chats";
      return;
    }

    // Ping the active WhatsApp tab (or first matching tab)
    const targetTab = tabs.find((t) => t.active) || tabs[0];
    try {
      const response = await chrome.tabs.sendMessage(targetTab.id, { type: "PING" });
      if (response && response.ok) {
        dotEl.classList.add("is-online");
        textEl.textContent =
          tabs.length > 1
            ? `Connected to ${tabs.length} WhatsApp Web tabs`
            : "Connected to WhatsApp Web";
        return;
      }
    } catch {
      // Content script might still be initializing or tab was opened prior to reload
    }

    dotEl.classList.remove("is-online");
    textEl.textContent = "WhatsApp Web open (reload tab if newly installed)";
  } catch (err) {
    console.error("[WhatsApp Blur] Tab query failed:", err);
    dotEl.classList.remove("is-online");
    textEl.textContent = "Ready for WhatsApp Web";
  }
}

/**
 * Render UI controls, status pill, and visual states from currentSettings.
 */
function renderUI(settings) {
  // Update checkboxes bound to data-key
  const toggles = document.querySelectorAll("input[type='checkbox'][data-key]");
  toggles.forEach((input) => {
    const key = input.dataset.key;
    if (key in settings) {
      input.checked = Boolean(settings[key]);
    }
  });

  // Update individual feature row highlight states
  FEATURE_KEYS.forEach((key) => {
    const row = document.querySelector(`[data-feature-row="${key}"]`);
    if (row) {
      row.classList.toggle("is-enabled", Boolean(settings[key]) && Boolean(settings.enabled));
    }
  });

  // Update blur intensity buttons
  document.querySelectorAll(".seg-btn[data-intensity]").forEach((btn) => {
    btn.classList.toggle("is-selected", btn.dataset.intensity === settings.blurIntensity);
  });

  // Master & status badge computation
  const activeCount = FEATURE_KEYS.filter((key) => Boolean(settings[key])).length;
  const masterCard = document.getElementById("masterCard");
  const featuresGrid = document.getElementById("featuresGrid");
  const statusBadge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  const countPill = document.getElementById("activeCountPill");
  const masterDesc = document.getElementById("masterDesc");

  const isMasterOn = Boolean(settings.enabled);
  if (masterCard) masterCard.classList.toggle("is-active", isMasterOn && activeCount > 0);
  if (featuresGrid) featuresGrid.classList.toggle("is-master-off", !isMasterOn);
  if (countPill) countPill.textContent = `${activeCount}/${FEATURE_KEYS.length} active`;

  if (statusBadge && statusText && masterDesc) {
    statusBadge.classList.remove("is-active", "is-partial", "is-paused");

    if (!isMasterOn || activeCount === 0) {
      statusBadge.classList.add("is-paused");
      statusText.textContent = "Paused";
      masterDesc.textContent = isMasterOn
        ? "All filters off — enable a filter below"
        : "Privacy blur is paused (press Alt+B to resume)";
    } else if (activeCount === FEATURE_KEYS.length) {
      statusBadge.classList.add("is-active");
      statusText.textContent = "Protected";
      masterDesc.textContent = "All 8 privacy shields are active";
    } else {
      statusBadge.classList.add("is-partial");
      statusText.textContent = "Partial";
      masterDesc.textContent = `${activeCount} of ${FEATURE_KEYS.length} privacy shields active`;
    }
  }
}

/**
 * Bind all interactive listeners in the popup.
 */
function bindEvents() {
  // Checkbox toggles (Master, 8 features, Quick toggles)
  document.querySelectorAll("input[type='checkbox'][data-key]").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const key = e.target.dataset.key;
      const next = { ...currentSettings, [key]: e.target.checked };
      renderUI(next);
      await saveAndBroadcast(next);
    });
  });

  // Blur All quick button
  document.getElementById("btnEnableAll")?.addEventListener("click", async () => {
    const next = { ...currentSettings, enabled: true };
    FEATURE_KEYS.forEach((key) => {
      next[key] = true;
    });
    renderUI(next);
    await saveAndBroadcast(next);
    showToast("All shields enabled");
  });

  // Clear All quick button (turns off all 8 individual filters)
  document.getElementById("btnDisableAll")?.addEventListener("click", async () => {
    const next = { ...currentSettings };
    FEATURE_KEYS.forEach((key) => {
      next[key] = false;
    });
    renderUI(next);
    await saveAndBroadcast(next);
    showToast("All filters cleared");
  });

  // Blur intensity segmented selector
  document.querySelectorAll(".seg-btn[data-intensity]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const intensity = btn.dataset.intensity;
      if (!intensity || intensity === currentSettings.blurIntensity) return;
      const next = { ...currentSettings, blurIntensity: intensity };
      renderUI(next);
      await saveAndBroadcast(next);
      showToast(`Blur: ${intensity}`);
    });
  });

  // Reset Settings button
  document.getElementById("btnReset")?.addEventListener("click", async () => {
    const next = { ...DEFAULT_SETTINGS };
    renderUI(next);
    await saveAndBroadcast(next);
    showToast("Defaults restored");
  });

  // Keep popup in sync if Alt+B is pressed while popup is open
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    let updated = false;
    const next = { ...currentSettings };
    for (const [key, change] of Object.entries(changes)) {
      if (key in DEFAULT_SETTINGS) {
        next[key] = change.newValue;
        updated = true;
      }
    }
    if (updated) {
      currentSettings = next;
      renderUI(currentSettings);
    }
  });
}

/**
 * Initialize popup on DOMContentLoaded.
 */
async function initPopup() {
  // Display manifest version dynamically
  try {
    const manifest = chrome.runtime.getManifest();
    const versionEl = document.getElementById("versionLabel");
    if (versionEl && manifest?.version) {
      versionEl.textContent = `v${manifest.version}`;
    }
  } catch (err) {
    console.warn("[WhatsApp Blur] Could not read manifest version:", err);
  }

  currentSettings = await loadSettings();
  renderUI(currentSettings);
  bindEvents();
  checkWhatsAppTabStatus();
}

document.addEventListener("DOMContentLoaded", initPopup);
