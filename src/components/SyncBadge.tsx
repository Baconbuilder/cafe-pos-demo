import { useSyncStatus } from "../lib/hooks";
import { formatTime } from "../lib/time";

/** Small status pill in the top bar: synced / waiting / offline / not set up. */
export function SyncBadge({ onClick }: { onClick: () => void }) {
  const s = useSyncStatus();
  let tone = "ok";
  let label: string;
  if (!s.configured) {
    tone = "muted";
    label = "未設定同步";
  } else if (s.error) {
    tone = "bad";
    label = `同步失敗：${s.error}`;
  } else if (!s.online) {
    tone = "warn";
    label = s.pending ? `離線・${s.pending} 筆待上傳` : "離線";
  } else if (s.syncing) {
    tone = "muted";
    label = "同步中…";
  } else if (s.pending) {
    tone = "warn";
    label = `${s.pending} 筆待上傳`;
  } else {
    label = s.lastSyncAt ? `已同步 ${formatTime(s.lastSyncAt)}` : "已同步";
  }
  return (
    <button className={`sync-badge tone-${tone}`} onClick={onClick}>
      <span className="dot" />
      <span className="sync-label">{label}</span>
    </button>
  );
}
