import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";

// The menu and seat editors only save when 儲存 is pressed. This remembers whether one of
// them has unsaved edits, so leaving the screen asks first instead of silently dropping them.

let unsaved = false;

/** Editors call this with their dirty flag; it clears itself when the editor closes. */
export function useUnsavedFlag(dirty: boolean) {
  useEffect(() => {
    unsaved = dirty;
    return () => {
      unsaved = false;
    };
  }, [dirty]);
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (unsaved) e.preventDefault();
  });
}

/** Wrap navigation: runs it right away, or asks first when an editor has unsaved edits. */
export function useLeaveGuard() {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const guard = (leave: () => void) => {
    if (unsaved) setPending(() => leave);
    else leave();
  };
  const dialog = pending ? (
    <ConfirmDialog
      title="有未儲存的變更"
      confirmLabel="放棄變更"
      cancelLabel="留在這裡"
      danger
      onClose={() => setPending(null)}
      onConfirm={() => {
        unsaved = false;
        setPending(null);
        pending();
      }}
    >
      離開會放棄還沒儲存的變更。
    </ConfirmDialog>
  ) : null;
  return { guard, dialog };
}
