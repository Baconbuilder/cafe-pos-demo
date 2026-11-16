import { useState, type ReactNode } from "react";
import { Modal } from "./Modal";

interface Props {
  title: string;
  /** The question, e.g. 把 <strong>A1</strong> 從 <strong>A2</strong> 分開？ */
  children: ReactNode;
  /** A smaller grey line under the question saying what will happen. */
  note?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onClose: () => void;
  /** May be async; the buttons stay disabled until it finishes. */
  onConfirm: () => unknown;
}

/** The app's own yes/no dialog, used instead of the browser's confirm() pop-up. */
export function ConfirmDialog({ title, children, note, confirmLabel, cancelLabel = "取消", danger, onClose, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>
            {cancelLabel}
          </button>
          <button className={`btn btn-lg ${danger ? "btn-danger" : "btn-primary"}`} disabled={busy} onClick={() => void confirm()}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p>{children}</p>
      {note && <p className="muted small">{note}</p>}
    </Modal>
  );
}
