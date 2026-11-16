import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { db } from "./db";
import { seedFloor, seedMenu, seedSettings } from "./seed";
import { getSyncStatus, subscribeSync, type SyncStatus } from "./sync";
import type { ConfigKey, ConfigValueMap } from "./types";

const fallbacks: ConfigValueMap = { menu: seedMenu, floor: seedFloor, settings: seedSettings };

/** Live view of the menu, floor plan or settings. */
export function useConfig<K extends ConfigKey>(key: K): ConfigValueMap[K] {
  const row = useLiveQuery(() => db.config.get(key), [key]);
  return (row?.value as ConfigValueMap[K] | undefined) ?? fallbacks[key];
}

/** Current time, refreshed every `intervalMs` (for table timers and the clock). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function useSyncStatus(): SyncStatus {
  const [s, setS] = useState(getSyncStatus);
  useEffect(() => subscribeSync(setS), []);
  return s;
}
