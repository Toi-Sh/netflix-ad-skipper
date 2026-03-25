/**
 * Background service worker: fetches and caches remote ad-selector config.
 * Re-fetches every 12 hours via chrome.alarms.
 */

const CONFIG_URL = "https://chilltown.co/ad-selectors.json";
const CONFIG_STORAGE_KEY = "adConfig";
const CONFIG_ALARM_NAME = "refreshAdConfig";
const ALARM_PERIOD_MINUTES = 12 * 60; // 12 hours
const DEFAULT_AD_CONFIG: AdConfig = {
  adContainers: [
    "[data-uia='player-ad-overlay']",
    "[data-uia='ad-badge']",
    "[data-uia='watch-video--ad-label']",
    ".ad-container",
  ],
  skipButtons: []
};

export interface AdConfig {
  adContainers: string[];
  skipButtons: string[];
}

async function fetchAndCacheConfig(): Promise<void> {
  try {
    const res = await fetch(CONFIG_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as AdConfig;
    if (!data.adContainers || !Array.isArray(data.adContainers)) {
      throw new Error("Invalid config: missing adContainers array");
    }
    const payload = {
      ...data,
      skipButtons: Array.isArray(data.skipButtons) ? data.skipButtons : [],
      lastUpdated: Date.now(),
    };
    await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: payload });
    console.log("[Ad Bypass] Config updated at", new Date(payload.lastUpdated).toISOString());
  } catch (err) {
    console.warn("[Ad Bypass] Failed to fetch config:", err);
    const existing = await chrome.storage.local.get([CONFIG_STORAGE_KEY]);
    if (!existing[CONFIG_STORAGE_KEY]) {
      await chrome.storage.local.set({
        [CONFIG_STORAGE_KEY]: {
          ...DEFAULT_AD_CONFIG,
          lastUpdated: Date.now(),
          source: "default-fallback"
        }
      });
      console.log("[Ad Bypass] Using built-in fallback config");
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  fetchAndCacheConfig();
  chrome.alarms.create(CONFIG_ALARM_NAME, {
    periodInMinutes: ALARM_PERIOD_MINUTES,
  });
});

chrome.runtime.onStartup.addListener(() => {
  fetchAndCacheConfig();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CONFIG_ALARM_NAME) {
    fetchAndCacheConfig();
  }
});
