import { useEffect, useState } from "react";
import { FloorEditor } from "./settings/FloorEditor";
import { MenuEditor } from "./settings/MenuEditor";
import { SyncSettings } from "./settings/SyncSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { useLeaveGuard } from "../lib/unsaved";

export type SettingsTab = "menu" | "floor" | "sync" | "general";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "menu", label: "菜單" },
  { id: "floor", label: "座位" },
  { id: "sync", label: "同步與備份" },
  { id: "general", label: "一般" },
];

export function SettingsScreen({ initialTab }: { initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? "menu");
  const { guard, dialog } = useLeaveGuard();
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  return (
    <div className="page">
      <div className="page-head">
        <h1>設定</h1>
        <div className="seg">
          {TABS.map((t) => (
            <button key={t.id} className={`seg-btn ${tab === t.id ? "active" : ""}`} onClick={() => t.id !== tab && guard(() => setTab(t.id))}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === "menu" && <MenuEditor />}
      {tab === "floor" && <FloorEditor />}
      {tab === "sync" && <SyncSettings />}
      {tab === "general" && <GeneralSettings />}
      {dialog}
    </div>
  );
}
