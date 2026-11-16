import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { db } from "../../lib/db";
import { clearDevice, getSyncKey, getSyncStatus, restoreFromServer, setSyncKey, syncNow } from "../../lib/sync";
import { useSyncStatus } from "../../lib/hooks";
import { formatTime, taipeiDate } from "../../lib/time";

export function SyncSettings() {
  const status = useSyncStatus();
  const [key, setKey] = useState("");
  const [savedKey, setSavedKey] = useState("");
  const [clearing, setClearing] = useState(false);
  const [restoreAsk, setRestoreAsk] = useState(false);
  const [restoreResult, setRestoreResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [storage, setStorage] = useState<{ persisted: boolean | null; usedMb: number | null }>({ persisted: null, usedMb: null });

  useEffect(() => {
    void getSyncKey().then((k) => {
      setKey(k);
      setSavedKey(k);
    });
    void (async () => {
      const persisted = (await navigator.storage?.persisted?.()) ?? null;
      const est = await navigator.storage?.estimate?.();
      setStorage({ persisted, usedMb: est?.usage != null ? est.usage / 1_048_576 : null });
    })();
  }, []);

  async function saveKey() {
    await setSyncKey(key);
    setSavedKey(key.trim());
  }

  async function restore() {
    setRestoreResult(null);
    const started = Date.now();
    await restoreFromServer();
    const after = getSyncStatus();
    setRestoreAsk(false);
    if ((after.lastSyncAt ?? 0) >= started) setRestoreResult({ ok: true, text: "下載完成。" });
    else setRestoreResult({ ok: false, text: after.error ? `下載失敗：${after.error}。` : "下載失敗：目前沒有網路，請連上網路後再試一次。" });
  }

  return (
    <div className="settings-grid">
      <section className="panel">
        <h2>同步密鑰</h2>
        <p className="muted">
          輸入後，iPad 上的每筆訂單會自動備份到雲端。密鑰和伺服器上設定的 POS_KEY 相同（設定方式見 README）。
        </p>
        <div className="row">
          <input
            className="input"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="同步密鑰"
          />
          <button className="btn btn-primary" disabled={key.trim() === savedKey} onClick={saveKey}>
            儲存
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>狀態</h2>
        <dl className="kv">
          <dt>網路</dt>
          <dd>{status.online ? "連線中" : "離線（訂單會先存在 iPad）"}</dd>
          <dt>待上傳</dt>
          <dd>{status.pending} 筆</dd>
          <dt>上次同步</dt>
          <dd>{status.lastSyncAt ? `${taipeiDate(status.lastSyncAt)} ${formatTime(status.lastSyncAt)}` : "尚未同步"}</dd>
          {status.error && (
            <>
              <dt>錯誤</dt>
              <dd className="bad-text">{status.error}</dd>
            </>
          )}
          <dt>iPad 儲存</dt>
          <dd>
            {storage.usedMb != null ? `${storage.usedMb.toFixed(1)} MB` : "—"}
            {storage.persisted === false && "（建議先「加入主畫面」再使用）"}
          </dd>
        </dl>
        <div className="row">
          <button className="btn" disabled={!status.configured || status.syncing} onClick={() => void syncNow()}>
            立即同步
          </button>
          <button className="btn" disabled={!status.configured || status.syncing} onClick={() => setRestoreAsk(true)}>
            從雲端下載全部資料
          </button>
        </div>
        {restoreResult && <div className={`banner ${restoreResult.ok ? "" : "bad"}`}>{restoreResult.text}</div>}
        <p className="muted small">換新 iPad 或資料不見時：輸入同一組密鑰，再按「從雲端下載全部資料」。</p>
      </section>

      <section className="panel danger-zone">
        <h2>清除這台裝置的資料</h2>
        <p className="muted">
          刪除這台裝置上的訂單、菜單、座位、設定和同步密鑰，回到剛安裝的狀態。雲端備份不會被刪除。
        </p>
        <button className="btn btn-danger-ghost" onClick={() => setClearing(true)}>
          清除這台裝置的資料…
        </button>
      </section>

      {restoreAsk && (
        <ConfirmDialog
          title="從雲端下載全部資料"
          confirmLabel="下載"
          note="iPad 上還沒上傳的變更會保留。"
          onClose={() => setRestoreAsk(false)}
          onConfirm={restore}
        >
          把雲端的訂單、菜單與座位全部下載到這台 iPad？
        </ConfirmDialog>
      )}
      {clearing && <ClearDeviceDialog backedUp={Boolean(savedKey)} onClose={() => setClearing(false)} />}
    </div>
  );
}

const CONFIRM_WORD = "清除";

function ClearDeviceDialog({ backedUp, onClose }: { backedUp: boolean; onClose: () => void }) {
  const orderCount = useLiveQuery(() => db.orders.count(), []) ?? 0;
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmClear() {
    setBusy(true);
    setError(null);
    try {
      await clearDevice();
      // Start over from a clean page so no screen keeps old data in memory.
      location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="清除這台裝置的資料"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button className="btn btn-danger" disabled={busy || typed.trim() !== CONFIRM_WORD} onClick={confirmClear}>
            {busy ? "清除中…" : "清除"}
          </button>
        </>
      }
    >
      {backedUp ? (
        <div className="banner">
          雲端備份會保留。之後輸入同一組密鑰，按「從雲端下載全部資料」即可還原。尚未上傳的變更會先上傳。
        </div>
      ) : (
        <div className="banner bad">
          這台裝置沒有設定同步密鑰，資料沒有備份。清除後無法復原。
        </div>
      )}
      <p>
        這台裝置上有 <strong>{orderCount}</strong> 筆訂單，以及菜單、座位和設定，全部會被刪除。
      </p>
      <label className="field">
        <span>請輸入「{CONFIRM_WORD}」確認</span>
        <input
          className="input"
          value={typed}
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          placeholder={CONFIRM_WORD}
        />
      </label>
      {error && <div className="banner bad">{error}</div>}
    </Modal>
  );
}
