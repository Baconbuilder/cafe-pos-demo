import { useState } from "react";
import { Modal } from "./Modal";

const REASONS = ["點錯單", "客人取消", "退款", "其他"];

export function VoidDialog({ onClose, onConfirm, paid }: { onClose: () => void; onConfirm: (reason: string) => void; paid: boolean }) {
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const full = [reason, detail.trim()].filter(Boolean).join("：");
  return (
    <Modal
      title="作廢這張單？"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-danger" disabled={!reason} onClick={() => onConfirm(full)}>
            確認作廢
          </button>
        </>
      }
    >
      <p className="muted">
        作廢的單會留在紀錄裡，但不計入營業額。{paid ? "已收的款項請記得退還。" : ""}
      </p>
      <div className="chips">
        {REASONS.map((r) => (
          <button key={r} className={`chip ${reason === r ? "active" : ""}`} onClick={() => setReason(r)}>
            {r}
          </button>
        ))}
      </div>
      <input
        className="input"
        placeholder="補充說明（可不填）"
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
      />
    </Modal>
  );
}
