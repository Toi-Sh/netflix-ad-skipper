import React, { useEffect, useState } from "react"

const CONFIG_STORAGE_KEY = "adConfig"

function Popup() {
  const [enabled, setEnabled] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)

  useEffect(() => {
    chrome.storage.local.get(["adBypassEnabled", CONFIG_STORAGE_KEY], (result) => {
      setEnabled(result.adBypassEnabled !== false)
      const config = result[CONFIG_STORAGE_KEY]
      if (config?.lastUpdated) {
        setLastUpdated(config.lastUpdated)
      }
    })
  }, [])

  const onToggle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.checked
    setEnabled(value)
    chrome.storage.local.set({ adBypassEnabled: value })
  }

  const lastUpdatedText =
    lastUpdated != null
      ? new Date(lastUpdated).toLocaleString(undefined, {
          dateStyle: "short",
          timeStyle: "short",
        })
      : "—"

  return (
    <div style={{ width: 280, padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h2 style={{ margin: "0 0 12px", fontSize: 16 }}>Streaming Ad Bypass</h2>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={enabled}
          onChange={onToggle}
        />
        <span>Enable ad bypass</span>
      </label>
      <p style={{ margin: 0, fontSize: 12, color: "#666" }}>
        Config last updated: {lastUpdatedText}
      </p>
    </div>
  )
}

export default Popup
