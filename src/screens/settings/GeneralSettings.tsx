import { useEffect, useState } from "react";
import { saveConfig } from "../../lib/db";
import { useConfig } from "../../lib/hooks";
import { DemoData } from "./DemoData";

export function GeneralSettings() {
  const saved = useConfig("settings");
  const [name, setName] = useState(saved.shopName);
  const [cutoff, setCutoff] = useState(saved.dayCutoffHour);
  // Follow the saved values only when they actually change (e.g. edited on another
  // device). The settings row is re-read after every sync, and resetting on each
  // re-read would wipe what staff are typing.
  useEffect(() => {
    setName(saved.shopName);
    setCutoff(saved.dayCutoffHour);
  }, [saved.shopName, saved.dayCutoffHour]);
  const dirty = name !== saved.shopName || cutoff !== saved.dayCutoffHour;

  return (
    <div className="settings-grid">
      <section className="panel">
        <label className="field">
          <span>店名</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>營業日換日時間</span>
          <select className="input" value={cutoff} onChange={(e) => setCutoff(Number(e.target.value))}>
            {Array.from({ length: 9 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">在這個時間之前開的單，算前一天的營業額（適合營業到半夜）。</p>
        <button
          className="btn btn-primary"
          disabled={!dirty}
          onClick={() => void saveConfig("settings", { shopName: name.trim() || saved.shopName, dayCutoffHour: cutoff })}
        >
          儲存
        </button>
      </section>
      <DemoData />
    </div>
  );
}
