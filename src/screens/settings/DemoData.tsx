import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { addDemoOrders, countDemoOrders, deleteDemoOrders } from "../../lib/demo";
import { useConfig, useNow } from "../../lib/hooks";
import { businessDate } from "../../lib/time";

/** Load or remove a month of sample orders, to try the reports before real sales come in. */
export function DemoData() {
  const menu = useConfig("menu");
  const settings = useConfig("settings");
  const now = useNow(60_000);
  const count = useLiveQuery(() => countDemoOrders(), []) ?? 0;
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>示範資料</h2>
      {count > 0 ? (
        <>
          <p>這台裝置上有 <strong>{count}</strong> 筆示範訂單。</p>
          <button className="btn btn-danger-ghost" disabled={busy} onClick={() => setAsking(true)}>
            刪除示範訂單
          </button>
        </>
      ) : (
        <>
          <p className="muted">載入過去 9 週的假訂單，先看看報表長什麼樣子。</p>
          <button className="btn" disabled={busy} onClick={() => void run(() => addDemoOrders(menu, businessDate(now, settings.dayCutoffHour)))}>
            載入示範訂單
          </button>
        </>
      )}
      <p className="muted small">示範訂單只存在這台裝置，不會上傳到雲端，也不會影響今天的單號。刪除時只會刪掉示範訂單。</p>
      {asking && (
        <ConfirmDialog
          title="刪除示範訂單"
          note="真實的訂單不受影響。"
          confirmLabel="刪除"
          danger
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            await deleteDemoOrders();
            setAsking(false);
          }}
        >
          刪除這台裝置上的 <strong>{count}</strong> 筆示範訂單？
        </ConfirmDialog>
      )}
    </section>
  );
}
