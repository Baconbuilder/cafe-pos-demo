import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { db, pruneTableGroups, saveConfig } from "../../lib/db";
import { FloorSwitch, useCurrentFloor } from "../../components/FloorSwitch";
import { useUnsavedFlag } from "../../lib/unsaved";
import { useConfig } from "../../lib/hooks";
import { newId } from "../../lib/id";
import { isActiveOnTable } from "../../lib/order";
import { floorOf, floorsOf, orderTables } from "../../lib/tables";
import type { FloorPlan, TableDef } from "../../lib/types";

/** Drag tables to match the room; tap one to rename it or change its seats. */
export function FloorEditor() {
  const saved = useConfig("floor");
  const [floor, setFloor] = useState<FloorPlan>(saved);
  const [dirty, setDirty] = useState(false);
  useUnsavedFlag(dirty);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  // Tile size as % of the floor, measured on pointer-down (tiles are bigger on phones).
  // The settings sheet opens on a tap (pointer up without moving), not when a drag starts, so it
  // never covers the floor while a table is being moved.
  const drag = useRef<{ id: string; dx: number; dy: number; w: number; h: number; sx: number; sy: number; moved: boolean } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setFloor(saved);
  }, [saved, dirty]);

  const update = (id: string, patch: Partial<TableDef>) => {
    setFloor((f) => ({ ...f, tables: f.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    setDirty(true);
  };
  const floors = floorsOf(floor);
  const [currentFloor, setCurrentFloor] = useCurrentFloor(floors);
  const shownTables = floor.tables.filter((t) => floorOf(t, floors) === currentFloor);
  const shownFixtures = (floor.fixtures ?? []).filter((f) => floorOf(f, floors) === currentFloor);
  const selected = shownTables.find((t) => t.id === selectedId) ?? null;
  // Tables with guests can't be deleted, or their open order would vanish from the floor.
  const busy = useLiveQuery(async () => {
    const open = await db.orders.where("status").equals("open").toArray();
    return new Set(open.filter(isActiveOnTable).flatMap((o) => orderTables(o).map((t) => t.id)));
  }, []);
  const selectedBusy = selected ? busy?.has(selected.id) ?? true : false;

  function pct(e: React.PointerEvent) {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  }

  function onDown(e: React.PointerEvent, t: TableDef) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pct(e);
    const area = areaRef.current!.getBoundingClientRect();
    const tile = e.currentTarget.getBoundingClientRect();
    drag.current = {
      id: t.id, dx: p.x - t.x, dy: p.y - t.y,
      w: (tile.width / area.width) * 100, h: (tile.height / area.height) * 100,
      sx: e.clientX, sy: e.clientY, moved: false,
    };
    setDraggingId(t.id);
    if (selectedId !== t.id) setSelectedId(null);
  }

  function onUp() {
    const d = drag.current;
    drag.current = null;
    setDraggingId(null);
    if (d && !d.moved) setSelectedId(d.id);
  }

  function onMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const p = pct(e);
    const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max) * 2) / 2;
    const d = drag.current;
    // Ignore finger jitter so a tap doesn't nudge the table.
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      setSelectedId(null);
    }
    update(d.id, { x: clamp(p.x - d.dx, 100 - d.w), y: clamp(p.y - d.dy, 100 - d.h) });
  }

  function addTable() {
    const prefix = String.fromCharCode(65 + Math.max(0, floors.indexOf(currentFloor))); // 1F → A, 2F → B
    // The lowest free number, so deleting B3 and adding a table gives B3 again, not a second B8.
    const taken = new Set(floor.tables.map((x) => x.name));
    let n = 1;
    while (taken.has(`${prefix}${n}`)) n++;
    const t: TableDef = { id: newId(), name: `${prefix}${n}`, seats: 2, shape: "square", x: 40, y: 44, floor: currentFloor };
    setFloor((f) => ({ ...f, tables: [...f.tables, t] }));
    setDirty(true);
    setSelectedId(t.id);
  }

  async function save() {
    await saveConfig("floor", { ...floor, tables: floor.tables.map((t) => ({ ...t, name: t.name.trim() || "?" })) });
    await pruneTableGroups(floor.tables.map((t) => t.id));
    setDirty(false);
  }

  return (
    <div className="editor">
      <div className="save-bar">
        <span className={dirty ? "warn-text" : "muted"}>{dirty ? "有未儲存的變更" : "拖曳桌子調整位置，點一下修改"}</span>
        <button className="btn" onClick={addTable}>＋ 新增桌子</button>
        <button className="btn" disabled={!dirty} onClick={() => { setFloor(saved); setDirty(false); }}>放棄變更</button>
        <button className="btn btn-primary" disabled={!dirty} onClick={save}>儲存</button>
      </div>
      <div className="floor-editor">
        <div className="floor editing" ref={areaRef} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setDraggingId(null); }}>
          <FloorSwitch floors={floors} current={currentFloor} onChange={(f) => { setCurrentFloor(f); setSelectedId(null); }} />
          {shownFixtures.map((f) => (
            <div key={f.id} className="floor-fixture" style={{ left: `${f.x}%`, top: `${f.y}%`, width: `${f.w}%`, height: `${f.h}%` }}>
              {f.name}
            </div>
          ))}
          {shownTables.map((t) => (
            <div
              key={t.id}
              className={`table-tile ${t.shape} ${t.id === selectedId || t.id === draggingId ? "selected" : ""}`}
              style={{ left: `${t.x}%`, top: `${t.y}%` }}
              onPointerDown={(e) => onDown(e, t)}
            >
              <span className="table-name">{t.name}</span>
              <span className="table-seats">{t.seats}人</span>
            </div>
          ))}
        </div>
        <aside className={`panel table-props ${selected ? "has-selection" : ""}`}>
          {selected ? (
            <>
              <div className="table-props-head">
                <h2>{selected.name || "桌子"}</h2>
                <button className="btn btn-small" onClick={() => setSelectedId(null)}>完成</button>
              </div>
              <label className="field">
                <span>桌名</span>
                <input className="input" value={selected.name} onChange={(e) => update(selected.id, { name: e.target.value })} />
              </label>
              <div className="field">
                <span>座位數</span>
                <div className="qty">
                  <button className="qty-btn" onClick={() => update(selected.id, { seats: Math.max(1, selected.seats - 1) })}>−</button>
                  <span className="qty-n">{selected.seats}</span>
                  <button className="qty-btn" onClick={() => update(selected.id, { seats: selected.seats + 1 })}>＋</button>
                </div>
              </div>
              <div className="field">
                <span>形狀</span>
                <div className="seg">
                  <button className={`seg-btn ${selected.shape === "square" ? "active" : ""}`} onClick={() => update(selected.id, { shape: "square" })}>方桌</button>
                  <button className={`seg-btn ${selected.shape === "round" ? "active" : ""}`} onClick={() => update(selected.id, { shape: "round" })}>圓桌</button>
                </div>
              </div>
              <button
                className="btn btn-danger-ghost"
                disabled={selectedBusy}
                title={selectedBusy ? "這桌還有客人，請先結帳或換桌" : ""}
                onClick={() => {
                  setFloor((f) => ({ ...f, tables: f.tables.filter((t) => t.id !== selected.id) }));
                  setDirty(true);
                  setSelectedId(null);
                }}
              >
                刪除這張桌子
              </button>
              {selectedBusy && <p className="muted small">這桌還有客人，請先結帳或換桌後再刪除。</p>}
            </>
          ) : (
            <p className="muted">點一張桌子來修改名稱、座位數或形狀。</p>
          )}
        </aside>
      </div>
    </div>
  );
}
