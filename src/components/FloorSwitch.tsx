import { useEffect, useState } from "react";

const STORAGE_KEY = "pos.floor";

/** The floor being shown, remembered on this device so the screen reopens where staff left it. */
export function useCurrentFloor(floors: string[]): [string, (f: string) => void] {
  const [floor, setFloor] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? floors[0];
    } catch {
      return floors[0];
    }
  });
  const current = floors.includes(floor) ? floor : floors[0];
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, current);
    } catch {
      // Private mode: just don't remember it.
    }
  }, [current]);
  return [current, setFloor];
}

/**
 * 1F / 2F switch in the floor's top-right corner. A floor that isn't shown gets a dot with
 * its number of tables with guests, so nobody forgets a table upstairs.
 */
export function FloorSwitch(props: { floors: string[]; current: string; onChange: (f: string) => void; busy?: Record<string, number> }) {
  const { floors, current, onChange, busy = {} } = props;
  if (floors.length < 2) return null;
  return (
    <div className="floor-switch" role="tablist" aria-label="樓層">
      {floors.map((f) => (
        <button
          key={f}
          role="tab"
          aria-selected={f === current}
          className={`floor-switch-btn ${f === current ? "active" : ""}`}
          onClick={() => onChange(f)}
        >
          {f}
          {f !== current && (busy[f] ?? 0) > 0 && <span className="floor-switch-badge">{busy[f]}</span>}
        </button>
      ))}
    </div>
  );
}
