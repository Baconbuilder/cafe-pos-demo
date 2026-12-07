import { useState } from "react";
import { SyncBadge } from "./components/SyncBadge";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { useConfig, useNow } from "./lib/hooks";
import { formatTime } from "./lib/time";
import { useLeaveGuard } from "./lib/unsaved";
import type { OrderType } from "./lib/types";
import { FloorScreen } from "./screens/FloorScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { OrderScreen } from "./screens/OrderScreen";
import { ReportScreen } from "./screens/ReportScreen";
import { SettingsScreen, type SettingsTab } from "./screens/SettingsScreen";

export interface OrderDraft {
  type: OrderType;
  tableId: string | null;
  tableName: string | null;
  /** Empty tables joined to this one before ordering (併桌). */
  joined?: { id: string; name: string }[];
}

export type Route =
  | { name: "floor" }
  | { name: "order"; orderId: string | null; draft?: OrderDraft }
  | { name: "report" }
  | { name: "history" }
  | { name: "settings"; tab?: SettingsTab };

const NAV: { name: Route["name"]; label: string }[] = [
  { name: "floor", label: "座位" },
  { name: "report", label: "報表" },
  { name: "history", label: "訂單紀錄" },
  { name: "settings", label: "設定" },
];

export function App() {
  const [route, setRoute] = useState<Route>({ name: "floor" });
  const settings = useConfig("settings");
  const now = useNow(15_000);
  const { guard, dialog } = useLeaveGuard();
  const go = (r: Route) => guard(() => setRoute(r));
  const active = route.name === "order" ? "floor" : route.name;

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go({ name: "floor" })}>
          {settings.shopName}
        </button>
        <nav className="nav">
          {NAV.map((n) => (
            <button
              key={n.name}
              className={`nav-btn ${active === n.name ? "active" : ""}`}
              onClick={() => go({ name: n.name } as Route)}
            >
              {n.label}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <SyncBadge onClick={() => go({ name: "settings", tab: "sync" })} />
          <span className="clock">{formatTime(now)}</span>
        </div>
      </header>
      <UpdatePrompt />
      {dialog}
      <main className="main">
        {route.name === "floor" && <FloorScreen go={go} />}
        {route.name === "order" && (
          <OrderScreen
            key={route.orderId ?? "draft"}
            orderId={route.orderId}
            draft={route.draft}
            go={go}
          />
        )}
        {route.name === "report" && <ReportScreen />}
        {route.name === "history" && <HistoryScreen go={go} />}
        {route.name === "settings" && <SettingsScreen initialTab={route.tab} />}
      </main>
    </div>
  );
}
