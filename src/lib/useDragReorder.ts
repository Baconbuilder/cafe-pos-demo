import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** Move `id` to position `index` (counted without it). Returns the same array if nothing moves. */
export function moveToIndex<T extends { id: string }>(list: T[], id: string, index: number): T[] {
  const from = list.findIndex((x) => x.id === id);
  if (from < 0 || from === index) return list;
  const rest = list.filter((x) => x.id !== id);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, list[from]);
  return rest;
}

/**
 * Hold the ≡ handle and drag a row up or down. Rows inside the container need
 * `data-drag-id`; `onMove(id, index)` is called with the new position (counted
 * without the dragged row) as the finger moves.
 */
export function useDragReorder(onMove: (id: string, index: number) => void) {
  const [dragId, setDragId] = useState<string | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  function start(id: string, e: ReactPointerEvent) {
    e.preventDefault();
    setDragId(id);
    const move = (ev: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      ev.preventDefault();
      let index = 0;
      for (const row of el.querySelectorAll<HTMLElement>("[data-drag-id]")) {
        if (row.dataset.dragId === id) continue;
        const box = row.getBoundingClientRect();
        if (ev.clientY > box.top + box.height / 2) index++;
      }
      onMoveRef.current(id, index);
      // Scroll the page when the finger nears the top or bottom edge.
      const scroller = el.closest<HTMLElement>(".page");
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        if (ev.clientY < box.top + 60) scroller.scrollBy(0, -16);
        else if (ev.clientY > box.bottom - 60) scroller.scrollBy(0, 16);
      }
    };
    const end = () => {
      setDragId(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  const handleProps = (id: string) => ({
    className: "drag-handle",
    "aria-label": "按住拖曳排序",
    onPointerDown: (e: ReactPointerEvent) => start(id, e),
  });

  return { containerRef, dragId, handleProps };
}
