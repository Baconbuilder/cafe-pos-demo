import { useState } from "react";
import { money } from "../lib/money";
import type { Payment, PaymentMethod } from "../lib/types";
import { Keypad } from "./Keypad";
import { Modal } from "./Modal";

interface Props {
  title?: string;
  total: number;
  onClose: () => void;
  onPay: (payment: Payment) => void;
}

export function CheckoutDialog({ title = "結帳", total, onClose, onPay }: Props) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [received, setReceived] = useState("");
  const receivedNum = received ? Number(received) : null;
  const change = receivedNum !== null ? receivedNum - total : null;
  const short = change !== null && change < 0;
  const quick = [...new Set([total, ...[100, 500, 1000].filter((n) => n > total)])];

  function confirm() {
    if (method === "cash") onPay({ method, ...(receivedNum !== null ? { received: receivedNum } : {}) });
    else onPay({ method });
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary btn-lg" disabled={method === "cash" && short} onClick={confirm}>
            完成結帳 {money(total)}
          </button>
        </>
      }
    >
      <div className="checkout">
        <div className="checkout-left">
          <div className="checkout-total">
            <span>應收</span>
            <strong>{money(total)}</strong>
          </div>
          <div className="seg">
            <button className={`seg-btn ${method === "cash" ? "active" : ""}`} onClick={() => setMethod("cash")}>
              現金
            </button>
            <button className={`seg-btn ${method === "linepay" ? "active" : ""}`} onClick={() => setMethod("linepay")}>
              LINE Pay
            </button>
          </div>
          {method === "cash" ? (
            <>
              <div className="quick-cash">
                {quick.map((n) => (
                  <button key={n} className="chip" onClick={() => setReceived(String(n))}>
                    {n === total ? "剛好" : money(n)}
                  </button>
                ))}
              </div>
              <div className="cash-lines">
                <div className="stat-line">
                  <span>收現</span>
                  <span className="strong">{receivedNum !== null ? money(receivedNum) : "（可不填）"}</span>
                </div>
                <div className={`stat-line big ${short ? "bad" : ""}`}>
                  <span>{short ? "不足" : "找零"}</span>
                  <span className="strong">{change !== null ? money(Math.abs(change)) : "—"}</span>
                </div>
              </div>
            </>
          ) : (
            <p className="muted">請客人掃櫃台的 LINE Pay QR code，確認收款後按「完成結帳」。</p>
          )}
        </div>
        {method === "cash" && (
          <div className="checkout-right">
            <Keypad value={received} onChange={setReceived} />
          </div>
        )}
      </div>
    </Modal>
  );
}
