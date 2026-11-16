import { useRegisterSW } from "virtual:pwa-register/react";

/** Shows a bar when a new version has been downloaded; tap it between orders. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new version every 30 minutes while the app is open.
      if (reg) setInterval(() => void reg.update(), 30 * 60_000);
    },
  });
  if (!needRefresh) return null;
  return (
    <button className="update-bar" onClick={() => void updateServiceWorker(true)}>
      有新版本，點這裡更新（不會遺失資料）
    </button>
  );
}
