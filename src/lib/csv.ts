import { lineTotal, optionsLabel } from "./order";
import { formatTime, taipeiDate } from "./time";
import type { Order } from "./types";

const STATUS: Record<Order["status"], string> = { open: "未結帳", paid: "已結帳", void: "作廢", merged: "已併桌" };
const METHOD: Record<string, string> = { cash: "現金", linepay: "LINE Pay" };
const TYPE: Record<Order["type"], string> = { dine_in: "內用", takeout: "外帶" };

function cell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function dateTime(ms: number | null | undefined): string {
  return ms ? `${taipeiDate(ms)} ${formatTime(ms)}` : "";
}

export const CSV_HEADER = [
  "營業日", "單號", "類型", "桌號", "開單時間", "結帳時間", "狀態", "付款方式",
  "品項", "選項", "備註", "單價", "原價", "數量", "小計", "訂單總額", "作廢原因",
];

/** One row per order line, with the order's details repeated on each row. */
export function ordersToCsv(orders: Order[]): string {
  const rows: string[] = [CSV_HEADER.join(",")];
  const sorted = [...orders].sort((a, b) =>
    a.businessDate === b.businessDate ? a.number - b.number : a.businessDate.localeCompare(b.businessDate),
  );
  for (const o of sorted) {
    const common = [
      o.businessDate,
      o.number,
      TYPE[o.type],
      o.tableName ?? "",
      dateTime(o.openedAt),
      dateTime(o.paidAt),
      STATUS[o.status],
      o.payment ? METHOD[o.payment.method] ?? o.payment.method : "",
    ];
    const lines = o.lines.length ? o.lines : [null];
    for (const l of lines) {
      rows.push(
        [
          ...common,
          l?.name ?? "",
          l ? optionsLabel(l.options) : "",
          l?.note ?? "",
          l?.unitPrice ?? "",
          l?.listPrice ?? "",
          l?.qty ?? "",
          l ? lineTotal(l) : "",
          o.total,
          o.voidReason ?? "",
        ]
          .map(cell)
          .join(","),
      );
    }
  }
  // Leading BOM so Excel opens the Chinese text as UTF-8.
  return "﻿" + rows.join("\r\n") + "\r\n";
}
