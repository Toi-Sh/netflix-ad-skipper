/**
 * Content script: detects ads via duration heuristic + DOM selectors,
 * then mute/hide/fast-forward. Runs at document_idle on streaming sites.
 */

import type { PlasmoCSConfig } from "plasmo";

export const config: PlasmoCSConfig = {
  matches: ["*://*.netflix.com/*", "*://*.disneyplus.com/*"],
  run_at: "document_idle",
};

const AD_DURATION_THRESHOLD_SEC = 90;
const OBSERVER_DEBOUNCE_MS = 250;
const BYPASS_PLAYBACK_RATE = 16;
const OVERLAY_ID = "ad-bypass-overlay";
const VIDEO_CHECK_INTERVAL_MS = 1000;
const DEBUG = true;
const DEFAULT_AD_CONTAINERS = [
  "[data-uia='player-ad-overlay']",
  "[data-uia='ad-badge']",
  "[data-uia='watch-video--ad-label']",
  "[data-uia='ad-break-up-next']",
  "[data-testid='ad-overlay']",
  "[data-testid='adBadge']",
  "[data-testid='skip-ad-button']",
  "[class*='ad-overlay']",
  "[class*='adBreak']",
  ".ad-container"
];

interface AdConfig {
  adContainers: string[];
  skipButtons: string[];
  lastUpdated?: number;
}

let originalVolume = 1;
let wasMuted = false;
let originalPlaybackRate = 1;
let isAdPlaying = false;
let bypassTriggeredForCurrentAd = false;
let observerDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let attachedVideo: HTMLVideoElement | null = null;
let removeVideoListeners: (() => void) | null = null;
let videoWatchdog: ReturnType<typeof setInterval> | null = null;
let lastLoggedDurationBucket = -1;
let lastVideoPresentState: boolean | null = null;
let hasLoggedMissingConfig = false;

function logDebug(message: string, extra?: Record<string, unknown>): void {
  if (!DEBUG) return;
  if (extra) {
    console.log(`[Ad Bypass] ${message}`, extra);
    return;
  }
  console.log(`[Ad Bypass] ${message}`);
}

function getVideo(): HTMLVideoElement | null {
  return document.querySelector("video");
}

function evaluateAdState(video: HTMLVideoElement | null): void {
  if (!video) {
    if (lastVideoPresentState !== false) {
      logDebug("No active video element");
      lastVideoPresentState = false;
    }
    if (isAdPlaying) triggerRecovery(null);
    return;
  }
  if (lastVideoPresentState !== true) {
    logDebug("Active video element detected");
    lastVideoPresentState = true;
  }

  const duration = video.duration;
  if (!Number.isFinite(duration)) return;
  const durationBucket = Math.floor(duration);
  if (durationBucket !== lastLoggedDurationBucket) {
    lastLoggedDurationBucket = durationBucket;
    logDebug("Video state check", {
      duration,
      paused: video.paused,
      currentTime: video.currentTime,
      playbackRate: video.playbackRate,
      muted: video.muted,
      isAdPlaying
    });
  }

  if (duration > 0 && duration < AD_DURATION_THRESHOLD_SEC) {
    isAdPlaying = true;
    logDebug("Ad detected by duration heuristic", { duration });
    void triggerAdBypass(video);
    return;
  }

  if (duration >= AD_DURATION_THRESHOLD_SEC && isAdPlaying) {
    logDebug("Recovering from ad state via duration heuristic", { duration });
    triggerRecovery(video);
  }
}

function getExtensionEnabled(): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.storage.local.get(["adBypassEnabled"], (result) => {
      resolve(result.adBypassEnabled !== false);
    });
  });
}

function createOverlay(): HTMLDivElement | null {
  if (document.getElementById(OVERLAY_ID)) return null;
  const div = document.createElement("div");
  div.id = OVERLAY_ID;
  div.textContent = "Bypassing Ad...";
  div.style.cssText = `
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 2147483647;
    background: rgba(0,0,0,0.85);
    color: #fff;
    padding: 12px 24px;
    border-radius: 8px;
    font-family: system-ui, sans-serif;
    font-size: 16px;
    pointer-events: none;
  `;
  document.body.appendChild(div);
  return div;
}

function removeOverlay(): void {
  const el = document.getElementById(OVERLAY_ID);
  if (el) el.remove();
}

async function triggerAdBypass(videoElement: HTMLVideoElement): Promise<void> {
  if (bypassTriggeredForCurrentAd) {
    logDebug("Bypass skipped (already triggered for current ad)");
    return;
  }
  const enabled = await getExtensionEnabled();
  if (!enabled) {
    logDebug("Bypass skipped (extension disabled)");
    return;
  }

  try {
    bypassTriggeredForCurrentAd = true;
    originalVolume = videoElement.volume;
    wasMuted = videoElement.muted;
    originalPlaybackRate = videoElement.playbackRate;

    videoElement.muted = true;
    videoElement.style.opacity = "0";
    videoElement.playbackRate = BYPASS_PLAYBACK_RATE;
    createOverlay();
    logDebug("Bypass applied", {
      originalVolume,
      wasMuted,
      originalPlaybackRate,
      newPlaybackRate: videoElement.playbackRate
    });
  } catch (e) {
    console.warn("[Ad Bypass] Bypass error:", e);
    bypassTriggeredForCurrentAd = false;
  }
}

function triggerRecovery(videoElement: HTMLVideoElement | null): void {
  if (!isAdPlaying) return;
  if (!videoElement) {
    logDebug("Recovery without video element");
    removeOverlay();
    isAdPlaying = false;
    bypassTriggeredForCurrentAd = false;
    return;
  }

  try {
    videoElement.style.opacity = "1";
    videoElement.muted = wasMuted;
    videoElement.volume = originalVolume;
    videoElement.playbackRate = originalPlaybackRate;
    removeOverlay();
    logDebug("Recovery applied", {
      restoredMuted: videoElement.muted,
      restoredVolume: videoElement.volume,
      restoredPlaybackRate: videoElement.playbackRate
    });
  } catch (e) {
    console.warn("[Ad Bypass] Recovery error:", e);
  }
  isAdPlaying = false;
  bypassTriggeredForCurrentAd = false;
}

function setupDurationHeuristic(video: HTMLVideoElement): void {
  if (attachedVideo === video) return;

  removeVideoListeners?.();
  logDebug("Attaching listeners to video element");

  const handler = (): void => {
    evaluateAdState(video);
  };

  video.addEventListener("durationchange", handler);
  video.addEventListener("loadedmetadata", handler);
  video.addEventListener("timeupdate", handler);

  attachedVideo = video;
  removeVideoListeners = () => {
    video.removeEventListener("durationchange", handler);
    video.removeEventListener("loadedmetadata", handler);
    video.removeEventListener("timeupdate", handler);
    if (attachedVideo === video) attachedVideo = null;
  };

  evaluateAdState(video);
}

function checkAdContainers(adContainers: string[]): boolean {
  for (const selector of adContainers) {
    try {
      if (document.querySelector(selector)) return true;
    } catch {
      // invalid selector, skip
    }
  }
  return false;
}

function isLikelyVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (!htmlEl.offsetParent && getComputedStyle(htmlEl).position !== "fixed") return false;
  const style = getComputedStyle(htmlEl);
  return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
}

function checkStreamingAdUiMarkers(): boolean {
  const adUiSelectors = [
    // Netflix
    "[data-uia='player-ad-overlay']",
    "[data-uia='watch-video--ad-label']",
    "[data-uia='ad-badge']",
    "[data-uia='ad-break-up-next']",
    // Disney+
    "[data-testid='ad-overlay']",
    "[data-testid='adBadge']",
    "[data-testid='skip-ad-button']",
    "button[aria-label*='skip ad' i]",
    "[aria-label*='advertisement' i]",
    "[class*='ad-overlay']",
    "[class*='adBreak']"
  ];

  for (const selector of adUiSelectors) {
    const hit = document.querySelector(selector);
    if (hit && isLikelyVisible(hit)) return true;
  }

  // Fallback: look for short, visible text labels commonly shown in ad overlays.
  const textPattern =
    /\b(ad\s*\d+\s*of\s*\d+|ad\b|ads\b|advertisement|your video will resume after ad|your video will resume shortly|program will resume after ad|skip ads?)\b/i;
  const playerRoot =
    document.querySelector("[data-uia='player']") ??
    document.querySelector("[data-testid='video-player']") ??
    document.querySelector(".watch-video, .btm-media-player, [class*='player']") ??
    document.body;
  const candidates = playerRoot.querySelectorAll("div, span, button");

  let scanned = 0;
  for (const node of candidates) {
    if (scanned > 150) break;
    scanned += 1;
    if (!isLikelyVisible(node)) continue;
    const text = (node.textContent || "").trim();
    if (!text || text.length > 120) continue;
    if (textPattern.test(text)) return true;
  }

  return false;
}

function runObserverCallback(): void {
  observerDebounceTimer = null;
  chrome.storage.local.get(["adConfig", "adBypassEnabled"], (result) => {
    if (result.adBypassEnabled === false) return;
    const config = result.adConfig as AdConfig | undefined;
    const adContainers =
      config?.adContainers?.length ? config.adContainers : DEFAULT_AD_CONTAINERS;

    if (!config?.adContainers?.length && !hasLoggedMissingConfig) {
      hasLoggedMissingConfig = true;
      logDebug("No adConfig in storage, using default selectors");
    }

    if (checkAdContainers(adContainers)) {
      logDebug("Ad detected by selector fallback");
      const video = getVideo();
      if (video) {
        isAdPlaying = true;
        void triggerAdBypass(video);
      }
      return;
    }

    if (checkStreamingAdUiMarkers()) {
      logDebug("Ad detected by streaming UI markers");
      const video = getVideo();
      if (video) {
        isAdPlaying = true;
        void triggerAdBypass(video);
      }
      return;
    }

    evaluateAdState(getVideo());
  });
}

function setupMutationObserver(): void {
  const observer = new MutationObserver(() => {
    if (observerDebounceTimer) return;
    observerDebounceTimer = setTimeout(runObserverCallback, OBSERVER_DEBOUNCE_MS);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

function attachToVideo(): void {
  const video = getVideo();
  if (!video) return;
  setupDurationHeuristic(video);
}

function startVideoWatchdog(): void {
  if (videoWatchdog) return;
  videoWatchdog = setInterval(() => {
    const video = getVideo();
    if (!video) {
      evaluateAdState(null);
      return;
    }

    setupDurationHeuristic(video);
    evaluateAdState(video);
  }, VIDEO_CHECK_INTERVAL_MS);
}

function init(): void {
  if (window.top !== window) return;
  logDebug("Content script initialized");
  attachToVideo();
  setupMutationObserver();
  startVideoWatchdog();

  const bodyObserver = new MutationObserver(() => {
    const video = getVideo();
    if (video) {
      setupDurationHeuristic(video);
      evaluateAdState(video);
    }
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
