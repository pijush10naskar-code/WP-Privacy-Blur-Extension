/**
 * WhatsApp Blur — Content Script
 * Runs at document_start so privacy blur is applied before WhatsApp Web paints.
 * Uses MutationObserver to adapt to dynamically loaded chats, messages, and groups,
 * and displays the non-blocking Funny Privacy Loader animation during initialization.
 */

(() => {
  "use strict";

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

  const CLASS_MAP = {
    enabled: "wa-blur-enabled",
    hoverReveal: "wa-blur-hover",
    blurMessages: "wa-blur-messages",
    blurContactNames: "wa-blur-contact-names",
    blurProfilePics: "wa-blur-profile-pics",
    blurChatPreviews: "wa-blur-chat-previews",
    blurMedia: "wa-blur-media",
    blurGroupNames: "wa-blur-group-names",
    blurOnlineStatus: "wa-blur-online-status",
    blurMessagePreviews: "wa-blur-message-previews"
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let settingsLoaded = false;
  let domObserver = null;
  let tagRafId = null;
  let loaderStarted = false;
  let loaderDismissed = false;
  let shortcutToastTimer = null;
  let commandShortcutBound = false;

  /**
   * Apply current settings as CSS classes on <html> immediately.
   */
  function applyBlurClasses(settings) {
    const root = document.documentElement;
    if (!root) return;

    currentSettings = { ...DEFAULT_SETTINGS, ...settings };

    for (const [key, className] of Object.entries(CLASS_MAP)) {
      root.classList.toggle(className, Boolean(currentSettings[key]));
    }

    root.classList.remove(
      "wa-blur-intensity-light",
      "wa-blur-intensity-medium",
      "wa-blur-intensity-heavy"
    );
    const intensity = ["light", "medium", "heavy"].includes(currentSettings.blurIntensity)
      ? currentSettings.blurIntensity
      : "medium";
    root.classList.add(`wa-blur-intensity-${intensity}`);
  }

  /**
   * Apply protective classes optimistically at document_start so chats never flash unblurred,
   * then reconcile with Chrome Storage as soon as the async read resolves.
   */
  applyBlurClasses(DEFAULT_SETTINGS);

  /**
   * Determine if a sidebar chat list row represents a group chat.
   */
  function isSidebarGroupRow(row) {
    if (!row) return false;
    if (
      row.querySelector(
        '[data-icon*="group"], [data-testid*="group"], [data-icon="default-group-refreshed"]'
      )
    ) {
      return true;
    }

    // Group last-message previews typically include "SenderName: message"
    const secondary = row.querySelector('[data-testid="cell-frame-secondary"]');
    if (secondary) {
      const text = secondary.textContent || "";
      if (/^[^:\n]{1,36}:\s/.test(text.trim())) {
        return true;
      }
    }
    return false;
  }

  /**
   * Tag dynamic WhatsApp Web DOM elements with resilient data-wa-blur-role attributes.
   * This distinguishes Group Names vs Contact Names and catches structural fallbacks.
   */
  function tagWhatsAppDom() {
    tagRafId = null;

    try {
      // 1. Tag sidebar chat rows (#pane-side)
      const paneSide = document.getElementById("pane-side");
      if (paneSide) {
        const rows = paneSide.querySelectorAll(
          '[role="listitem"], [role="row"], [data-testid="cell-frame-container"]'
        );

        rows.forEach((row) => {
          const isGroup = isSidebarGroupRow(row);
          const titleEl =
            row.querySelector('[data-testid="cell-frame-title"]') ||
            row.querySelector("span[title][dir='auto']");

          if (titleEl) {
            titleEl.setAttribute("data-wa-blur-role", isGroup ? "group-name" : "contact-name");
          }

          // Fallback chat preview tagging if cell-frame-secondary testid is absent
          if (!row.querySelector('[data-testid="cell-frame-secondary"]')) {
            const gridCells = row.querySelectorAll('[role="gridcell"], div > div > span[title]');
            if (gridCells.length >= 2) {
              const candidate = gridCells[gridCells.length - 1];
              if (candidate && candidate !== titleEl) {
                candidate.setAttribute("data-wa-blur-role", "chat-preview");
              }
            }
          }

          // Avatar fallback inside sidebar row
          const avatarImg = row.querySelector("img");
          if (avatarImg) {
            avatarImg.setAttribute("data-wa-blur-role", "profile-pic");
          }
        });
      }

      // 2. Tag active conversation header (#main header)
      const mainHeader = document.querySelector("#main header");
      if (mainHeader) {
        const isGroupHeader = Boolean(
          mainHeader.querySelector(
            '[data-icon*="group"], [data-testid*="group"], [data-icon="default-group-refreshed"]'
          )
        );
        const headerSubtitle = mainHeader.querySelector(
          '[data-testid="conversation-info-header-chat-subtitle"]'
        );
        const subtitleText = (headerSubtitle?.textContent || "").toLowerCase();
        const looksLikeGroupParticipants =
          subtitleText.includes(",") ||
          subtitleText.includes("group info") ||
          subtitleText.includes("tap here for group");

        const headerTitle =
          mainHeader.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
          mainHeader.querySelector("span[title][dir='auto']");

        if (headerTitle) {
          headerTitle.setAttribute(
            "data-wa-blur-role",
            isGroupHeader || looksLikeGroupParticipants ? "group-name" : "contact-name"
          );
        }

        // Tag online / last-seen / typing subtitle in 1:1 chats or matching status keywords
        if (headerSubtitle) {
          const isStatusText =
            !looksLikeGroupParticipants ||
            /(online|last seen|typing|recording|click here for contact)/i.test(subtitleText);
          if (isStatusText) {
            headerSubtitle.setAttribute("data-wa-blur-role", "online-status");
          } else {
            headerSubtitle.removeAttribute("data-wa-blur-role");
          }
        }
      }

      // 3. Tag message bubbles & media inside #main
      const mainPanel = document.getElementById("main");
      if (mainPanel) {
        mainPanel.querySelectorAll("img").forEach((img) => {
          const isEmoji =
            img.classList.contains("emoji") ||
            img.hasAttribute("data-plain-text") ||
            (img.width > 0 && img.width <= 28 && img.height <= 28);
          if (!isEmoji && !img.closest("header")) {
            img.setAttribute("data-wa-blur-role", "media");
          }
        });
      }
    } catch (err) {
      console.warn("[WhatsApp Blur] DOM tagging warning:", err);
    }
  }

  function scheduleDomTagging() {
    if (tagRafId !== null) return;
    tagRafId = requestAnimationFrame(tagWhatsAppDom);
  }

  /**
   * Check whether WhatsApp Web's primary UI has hydrated.
   */
  function isWhatsAppInitialized() {
    return Boolean(
      document.getElementById("pane-side") ||
        document.querySelector('[data-testid="qrcode"]') ||
        document.querySelector("#app [data-testid='intro-md-beta-logo-dark']") ||
        document.querySelector("#app main, #app header")
    );
  }

  /**
   * Show the playful Funny Privacy Loader overlay without ever delaying blur protection.
   */
  function startPrivacyLoader() {
    if (!settingsLoaded || loaderStarted || loaderDismissed) return;
    if (!currentSettings.enabled || !currentSettings.showPrivacyLoader) return;
    if (!document.body) return;

    loaderStarted = true;

    const overlay = document.createElement("div");
    overlay.id = "wa-blur-loader-overlay";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");

    const card = document.createElement("div");
    card.className = "wa-blur-loader-card";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wa-blur-loader-close";
    closeBtn.setAttribute("aria-label", "Dismiss privacy loader");
    closeBtn.title = "Dismiss";
    closeBtn.textContent = "✕";

    const particles = document.createElement("div");
    particles.className = "wa-blur-particles";
    particles.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 5; i += 1) {
      const p = document.createElement("span");
      p.className = "wa-blur-particle";
      particles.appendChild(p);
    }

    const visualEl = document.createElement("div");
    visualEl.className = "wa-blur-stage-visual";
    visualEl.id = "wa-blur-loader-visual";

    const initialEmoji = document.createElement("span");
    initialEmoji.className = "wa-blur-emoji is-bouncing";
    initialEmoji.setAttribute("aria-hidden", "true");
    initialEmoji.textContent = "🙈";
    visualEl.appendChild(initialEmoji);

    const msgEl = document.createElement("div");
    msgEl.className = "wa-blur-loader-msg";
    msgEl.id = "wa-blur-loader-msg";
    msgEl.textContent = "Oops! Close your eyes 😂";

    const subEl = document.createElement("div");
    subEl.className = "wa-blur-loader-sub";
    subEl.id = "wa-blur-loader-sub";
    subEl.textContent = "WhatsApp Blur is guarding your screen";

    const dotsWrap = document.createElement("div");
    dotsWrap.className = "wa-blur-loader-dots";
    dotsWrap.setAttribute("aria-hidden", "true");
    const dots = [];
    for (let i = 0; i < 3; i += 1) {
      const dot = document.createElement("span");
      dot.className = i === 0 ? "wa-blur-loader-dot is-active" : "wa-blur-loader-dot";
      dot.dataset.step = String(i);
      dots.push(dot);
      dotsWrap.appendChild(dot);
    }

    card.append(closeBtn, particles, visualEl, msgEl, subEl, dotsWrap);
    overlay.appendChild(card);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add("is-visible"));

    let stage = 0;
    let peekSwapTimer = null;
    let stage2Done = false;

    const dismissOverlay = () => {
      if (loaderDismissed) return;
      loaderDismissed = true;
      clearInterval(peekSwapTimer);
      overlay.classList.remove("is-visible");
      overlay.classList.add("is-leaving");
      setTimeout(() => {
        overlay.remove();
      }, 380);
    };

    closeBtn.addEventListener("click", dismissOverlay);

    const setDot = (activeIndex) => {
      dots.forEach((dot, idx) => {
        dot.classList.toggle("is-active", idx === activeIndex);
      });
    };

    const enterStage2 = () => {
      if (loaderDismissed || stage >= 1) return;
      stage = 1;
      setDot(1);
      const peekEmoji = document.createElement("span");
      peekEmoji.className = "wa-blur-emoji is-peeking";
      peekEmoji.id = "wa-blur-peek-emoji";
      peekEmoji.setAttribute("aria-hidden", "true");
      peekEmoji.textContent = "🫣";
      visualEl.replaceChildren(peekEmoji);

      msgEl.textContent = "Protecting your secrets... 🤫";
      subEl.textContent = "Applying your saved blur preferences";

      // Alternate between 🫣 (peeking) and 🙈 (covering eyes) for a playful peek effect
      let peeking = true;
      peekSwapTimer = setInterval(() => {
        peeking = !peeking;
        peekEmoji.textContent = peeking ? "🫣" : "🙈";
      }, 360);

      setTimeout(() => {
        stage2Done = true;
        if (isWhatsAppInitialized()) {
          enterStage3();
        }
      }, 750);
    };

    const enterStage3 = () => {
      if (loaderDismissed || stage >= 2) return;
      stage = 2;
      clearInterval(peekSwapTimer);
      setDot(2);

      const shieldWrap = document.createElement("div");
      shieldWrap.className = "wa-blur-shield-wrap";
      shieldWrap.setAttribute("aria-hidden", "true");

      const ring = document.createElement("div");
      ring.className = "wa-blur-shield-ring";

      const svgNs = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNs, "svg");
      svg.setAttribute("viewBox", "0 0 48 48");
      svg.setAttribute("fill", "none");

      const shieldPath = document.createElementNS(svgNs, "path");
      shieldPath.setAttribute(
        "d",
        "M24 5L40 11.5V24.2C40 33.4 33.1 40.9 24 43.8C14.9 40.9 8 33.4 8 24.2V11.5L24 5Z"
      );
      shieldPath.setAttribute("fill", "rgba(37, 211, 102, 0.2)");
      shieldPath.setAttribute("stroke", "#25D366");
      shieldPath.setAttribute("stroke-width", "2.6");
      shieldPath.setAttribute("stroke-linejoin", "round");

      const checkPath = document.createElementNS(svgNs, "path");
      checkPath.setAttribute("d", "M17.5 24.5L22 29L31 19.5");
      checkPath.setAttribute("stroke", "#5EF293");
      checkPath.setAttribute("stroke-width", "3");
      checkPath.setAttribute("stroke-linecap", "round");
      checkPath.setAttribute("stroke-linejoin", "round");

      svg.append(shieldPath, checkPath);
      shieldWrap.append(ring, svg);
      visualEl.replaceChildren(shieldWrap);

      msgEl.textContent = "Your chats are safe! 🔒";
      subEl.textContent = "Hover any element to peek • Alt+B to toggle";

      // Remove overlay cleanly shortly after final shield confirmation
      setTimeout(dismissOverlay, 850);
    };

    // Advance Stage 1 -> Stage 2 naturally as page loads
    setTimeout(enterStage2, 700);

    // Watch for WhatsApp Web initialization so Stage 3 triggers immediately once ready
    const readyWatcher = setInterval(() => {
      if (loaderDismissed) {
        clearInterval(readyWatcher);
        return;
      }
      if (stage2Done && isWhatsAppInitialized()) {
        clearInterval(readyWatcher);
        enterStage3();
      }
    }, 120);

    // Safety auto-dismiss in case WhatsApp Web stays on a slow network screen
    setTimeout(() => {
      clearInterval(readyWatcher);
      if (!loaderDismissed) {
        enterStage3();
      }
    }, 3600);
  }

  /**
   * Show a lightweight non-blocking toast when toggling via Alt+B.
   */
  function showShortcutToast(enabled) {
    if (!document.body) return;
    let toast = document.getElementById("wa-blur-shortcut-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "wa-blur-shortcut-toast";
      document.body.appendChild(toast);
    }

    toast.textContent = enabled ? "🔒 Privacy Blur: ON" : "👁️ Privacy Blur: OFF";
    toast.classList.add("is-visible");

    clearTimeout(shortcutToastTimer);
    shortcutToastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 1350);
  }

  /**
   * Start MutationObserver to handle dynamically loaded WhatsApp Web chats/messages.
   */
  function startObserver() {
    if (domObserver) return;
    const target = document.documentElement || document.body;
    if (!target) return;

    domObserver = new MutationObserver(() => {
      scheduleDomTagging();
      if (!loaderStarted && document.body && currentSettings.enabled && currentSettings.showPrivacyLoader) {
        startPrivacyLoader();
      }
    });

    domObserver.observe(target, {
      childList: true,
      subtree: true
    });
  }

  /**
   * Initialize settings from Chrome Storage and wire listeners.
   */
  async function init() {
    startObserver();

    try {
      const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
      settingsLoaded = true;
      applyBlurClasses(stored);
      tagWhatsAppDom();
    } catch (err) {
      settingsLoaded = true;
      console.error("[WhatsApp Blur] Storage load failed:", err);
    }

    if (document.body) {
      startPrivacyLoader();
    } else {
      window.addEventListener("DOMContentLoaded", () => {
        tagWhatsAppDom();
        startPrivacyLoader();
      }, { once: true });
    }

    // Check if Chrome commands API bound Alt+B globally; if not, enable in-page fallback
    try {
      chrome.runtime.sendMessage({ type: "GET_COMMAND_STATUS" }, (res) => {
        if (chrome.runtime.lastError) return;
        commandShortcutBound = Boolean(res && res.hasShortcut);
      });
    } catch {
      commandShortcutBound = false;
    }

    // Listen for live updates from popup or background service worker
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || !message.type) return false;

      if (message.type === "PING") {
        sendResponse({ ok: true, initialized: isWhatsAppInitialized() });
        return false;
      }

      if (message.type === "SETTINGS_UPDATED" && message.settings) {
        applyBlurClasses(message.settings);
        scheduleDomTagging();
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });

    // Listen to Chrome Storage changes across tabs / Alt+B command
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      const next = { ...currentSettings };
      let changed = false;
      let enabledChanged = false;

      for (const [key, change] of Object.entries(changes)) {
        if (key in DEFAULT_SETTINGS) {
          next[key] = change.newValue;
          changed = true;
          if (key === "enabled") enabledChanged = true;
        }
      }

      if (changed) {
        applyBlurClasses(next);
        scheduleDomTagging();
        if (enabledChanged) {
          showShortcutToast(Boolean(next.enabled));
        }
      }
    });

    // Fallback in-page Alt+B shortcut if Chrome's global command slot was unavailable
    window.addEventListener("keydown", (e) => {
      if (commandShortcutBound) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyB") {
        e.preventDefault();
        chrome.runtime.sendMessage({ type: "TOGGLE_MASTER" });
      }
    });
  }

  init();
})();
