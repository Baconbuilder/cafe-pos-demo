import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { db, pruneTableGroups, saveConfig } from "../../lib/db";
import { useConfig } from "../../lib/hooks";
import { newId } from "../../lib/id";
import { isActiveOnTable } from "../../lib/order";
import { orderTables } from "../../lib/tables";
import type { FloorPlan, TableDef } from "../../lib/types";

// Table tiles are 10.5% wide and 12% tall of the floor area (see styles.css).
const TILE_W = 10.5;
const TILE_H = 12;

/** Drag tables to match the room; tap one to rename it or change its seats. */
export function FloorEditor() {
  const saved = useConfig("floor");
  const [floor, setFloor] = useState<FloorPlan>(saved);
  const [dirty, setDirty] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);

  useEffect(() => {
    if (!dirty) setFloor(saved);
  }, [saved, dirty]);

  const update = (id: string, patch: Partial<TableDef>) => {
    setFloor((f) => ({ tables: f.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    setDirty(true);
  };
  const selected = floor.tables.find((t) => t.id === selectedId) ?? null;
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
    drag.current = { id: t.id, dx: p.x - t.x, dy: p.y - t.y };
    setSelectedId(t.id);
  }

  function onMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const p = pct(e);
    const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max) * 2) / 2;
    update(drag.current.id, { x: clamp(p.x - drag.current.dx, 100 - TILE_W), y: clamp(p.y - drag.current.dy, 100 - TILE_H) });
  }

  function addTable() {
    const t: TableDef = { id: newId(), name: `T${floor.tables.length + 1}`, seats: 2, shape: "square", x: 45, y: 44 };
    setFloor((f) => ({ tables: [...f.tables, t] }));
    setDirty(true);
    setSelectedId(t.id);
  }

  async function save() {
    await saveConfig("floor", { tables: floor.tables.map((t) => ({ ...t, name: t.name.trim() || "?" })) });
    await pruneTableGroups(floor.tables.map((t) => t.id));
    setDirty(false);
  }

  return (
    <div className="editor">
      <div className="save-bar">
        <span className={dirty ? "warn-text" : "muted"}>{dirty ? "有未儲存的變更" : "拖曳桌子調整位置"}</span>
        <button className="btn" onClick={addTable}>＋ 新增桌子</button>
        <button className="btn" disabled={!dirty} onClick={() => { setFloor(saved); setDirty(false); }}>放棄變更</button>
        <button className="btn btn-primary" disabled={!dirty} onClick={save}>儲存</button>
      </div>
      <div className="floor-editor">
        <div className="floor editing" ref={areaRef} onPointerMove={onMove} onPointerUp={() => (drag.current = null)}>
          {floor.tables.map((t) => (
            <div
              key={t.id}
              className={`table-tile ${t.shape} ${t.id === selectedId ? "selected" : ""}`}
              style={{ left: `${t.x}%`, top: `${t.y}%` }}
              onPointerDown={(e) => onDown(e, t)}
            >
              <span className="table-name">{t.name}</span>
              <span className="table-seats">{t.seats}人</span>
            </div>
          ))}
        </div>
        <aside className="panel table-props">
          {selected ? (
            <>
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
                  setFloor((f) => ({ tables: f.tables.filter((t) => t.id !== selected.id) }));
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
