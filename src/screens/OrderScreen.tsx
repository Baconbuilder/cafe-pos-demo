import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import type { OrderDraft, Route } from "../App";
import { CheckoutDialog } from "../components/CheckoutDialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Keypad } from "../components/Keypad";
import { Modal } from "../components/Modal";
import { VoidDialog } from "../components/VoidDialog";
import { cancelTableGroup, createOrder, db, getConfig, payPart, saveConfig, unmergeTables, updateOrder, voidIfEmpty } from "../lib/db";
import { useConfig, useNow } from "../lib/hooks";
import { money } from "../lib/money";
import { addCustom, addItem, itemCount, itemPrice, lineTotal, optionsLabel, orderTotal, setLinePrice, setNote, setQty } from "../lib/order";
import { splitLines, tablesLabel } from "../lib/tables";
import { minutesSince } from "../lib/time";
import { DEFAULT_DISCOUNT, type ChosenOption, type Menu, type MenuItem, type Order, type OrderLine, type OrderType, type Payment } from "../lib/types";

interface Props {
  orderId: string | null;
  draft?: OrderDraft;
  go: (r: Route) => void;
}

const PINNED_TAB = "__pinned";

export function OrderScreen({ orderId, draft, go }: Props) {
  const menu = useConfig("menu");
  const now = useNow(30_000);
  const [currentId, setCurrentId] = useState<string | null>(orderId);
  const [draftLines, setDraftLines] = useState<OrderLine[]>([]);
  const order = useLiveQuery(() => (currentId ? db.orders.get(currentId) : undefined), [currentId]);

  const hasPinned = menu.items.some((i) => i.pinned);
  const [tab, setTab] = useState<string>(hasPinned ? PINNED_TAB : menu.categories[0]?.id ?? "");
  const [soldOutMode, setSoldOutMode] = useState(false);
  const [optionItem, setOptionItem] = useState<MenuItem | null>(null);
  const [noteLine, setNoteLine] = useState<OrderLine | null>(null);
  const [priceLine, setPriceLine] = useState<OrderLine | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  const [splitPicks, setSplitPicks] = useState<Record<string, number> | null>(null);
  const [showVoid, setShowVoid] = useState(false);
  const [unmergeAsk, setUnmergeAsk] = useState(false);

  // Changes are applied one at a time, so fast taps never overwrite each other.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const idRef = useRef<string | null>(orderId);
  const draftRef = useRef<OrderLine[]>([]);

  // Leaving an order whose items were all removed frees the table instead of keeping a $0 order open.
  useEffect(
    () => () => {
      void queue.current.then(() => (idRef.current ? voidIfEmpty(idRef.current) : undefined));
    },
    [],
  );

  const loading = orderId !== null && order === undefined;
  // On a phone only a few lines fit: when a new line is added, scroll it into view.
  const linesRef = useRef<HTMLDivElement>(null);
  const lineCount = useRef(0);
  const lines = currentId ? order?.lines ?? draftLines : draftLines;
  const total = orderTotal(lines);
  useEffect(() => {
    const el = linesRef.current;
    if (el && lines.length > lineCount.current && lineCount.current > 0) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    lineCount.current = lines.length;
  }, [lines.length]);
  const ctx = order ?? draft;
  const orderType: OrderType = ctx?.type ?? "dine_in";
  const readOnly = Boolean(order && order.status !== "open");

  function change(fn: (lines: OrderLine[]) => OrderLine[]) {
    if (readOnly) return;
    queue.current = queue.current.then(async () => {
      if (idRef.current) {
        await updateOrder(idRef.current, (o) => ({ ...o, lines: fn(o.lines) }));
        return;
      }
      const next = fn(draftRef.current);
      draftRef.current = next;
      setDraftLines(next);
      if (next.length > 0 && draft) {
        const { joined, ...rest } = draft;
        const created = await createOrder({ ...rest, lines: next, mergedTables: joined });
        idRef.current = created.id;
        setCurrentId(created.id);
      }
    });
  }

  async function pay(payment: Payment) {
    await queue.current;
    if (!idRef.current) return;
    const at = Date.now();
    await updateOrder(idRef.current, (o) => ({
      ...o,
      status: "paid",
      payment,
      paidAt: at,
      // Guests pay as they leave, so paying frees the table.
      clearedAt: at,
    }));
    go({ name: "floor" });
  }

  /** 拆帳: pay for the picked items now; the rest stays open on the table. */
  async function payPicked(payment: Payment) {
    await queue.current;
    if (!idRef.current || !splitPicks) return;
    await payPart(idRef.current, splitPicks, payment);
    setSplitPicks(null);
  }

  async function unmerge() {
    await queue.current;
    setUnmergeAsk(false);
    if (!idRef.current) {
      // Joined before anyone ordered: just break up the group.
      if (draft?.tableId) {
        await cancelTableGroup(draft.tableId);
        go({ name: "floor" });
      }
      return;
    }
    await unmergeTables(idRef.current);
  }

  async function voidOrder(reason: string) {
    await queue.current;
    if (idRef.current) {
      await updateOrder(idRef.current, (o) => ({
        ...o,
        status: "void",
        voidReason: reason,
        voidedAt: Date.now(),
        clearedAt: Date.now(),
      }));
    }
    go({ name: "floor" });
  }

  function tapItem(item: MenuItem) {
    if (soldOutMode) {
      void toggleSoldOut(item.id);
      return;
    }
    if (item.soldOut || readOnly) return;
    if (item.optionGroupIds.length > 0) setOptionItem(item);
    else change((ls) => addItem(ls, item, [], orderType));
  }

  // The first render uses the built-in menu while the saved one loads, so the starting tab
  // may not exist in the saved menu (e.g. nothing pinned any more). Fall back to a real one.
  const tabExists = tab === PINNED_TAB ? hasPinned : menu.categories.some((c) => c.id === tab);
  const currentTab = tabExists ? tab : hasPinned ? PINNED_TAB : menu.categories[0]?.id ?? "";

  const visibleItems =
    currentTab === PINNED_TAB ? menu.items.filter((i) => i.pinned) : menu.items.filter((i) => i.categoryId === currentTab);

  const title = ctx
    ? ctx.type === "takeout"
      ? "外帶"
      : `${order ? tablesLabel(order) : [ctx.tableName, ...(draft?.joined ?? []).map((t) => t.name)].join("+")} 內用`
    : "";

  if (loading) return <div className="center muted">載入中…</div>;

  return (
    <div className="order-screen">
      <section className="ticket">
        <header className="ticket-head">
          <button className="btn btn-ghost" onClick={() => go({ name: "floor" })}>
            ‹ 座位
          </button>
          <div className="ticket-title">
            <strong>{title}</strong>
            <span className="muted">
              {order ? `#${String(order.number).padStart(3, "0")}・${minutesSince(order.openedAt, now)} 分鐘・${itemCount(lines)} 份` : "新單"}
            </span>
          </div>
          {!readOnly && (order ? order.mergedTables?.length : draft?.joined?.length) ? (
            <button className="btn btn-small unmerge-btn" onClick={() => setUnmergeAsk(true)}>
              取消併桌
            </button>
          ) : null}
        </header>

        {readOnly && (
          <div className={`banner ${order?.status === "void" ? "bad" : ""}`}>
            {order?.status === "void" ? `已作廢：${order.voidReason ?? ""}` : order?.status === "merged" ? "已併桌到其他桌" : "已結帳"}
          </div>
        )}

        <div className="ticket-lines" ref={linesRef}>
          {lines.length === 0 && <p className="muted center pad">點選品項開始點單</p>}
          {lines.map((l) => {
            // After 併桌, show which table ordered it, to help with 拆帳.
            const from = l.fromOrderId ? order?.mergedTables?.find((m) => m.orderId === l.fromOrderId)?.name : undefined;
            const sub = [from && `${from} 點的`, optionsLabel(l.options), l.note].filter(Boolean).join("・");
            return (
            <div key={l.id} className="line">
              <button className="line-main" onClick={() => !readOnly && setNoteLine(l)}>
                <span className="line-name">{l.name}</span>
                {sub && <span className="line-sub">{sub}</span>}
              </button>
              <div className="qty">
                <button className="qty-btn" disabled={readOnly} onClick={() => change((ls) => setQty(ls, l.id, l.qty - 1))}>
                  −
                </button>
                <span className="qty-n">{l.qty}</span>
                <button className="qty-btn" disabled={readOnly} onClick={() => change((ls) => setQty(ls, l.id, l.qty + 1))}>
                  ＋
                </button>
              </div>
              <button className="line-total" disabled={readOnly} onClick={() => setPriceLine(l)} aria-label="改價">
                {l.listPrice != null && <s className="line-was">{money(l.listPrice * l.qty)}</s>}
                <span className={l.listPrice != null ? "line-changed" : ""}>{money(lineTotal(l))}</span>
              </button>
            </div>
            );
          })}
        </div>

        <footer className="ticket-foot">
          <div className="ticket-total">
            <span>合計</span>
            <strong>{money(total)}</strong>
          </div>
          {!readOnly && (
            <div className="ticket-actions">
              <button className="btn btn-danger-ghost" disabled={!currentId} onClick={() => setShowVoid(true)}>
                作廢
              </button>
              <button className="btn" disabled={!currentId || itemCount(lines) < 2} onClick={() => setShowSplit(true)}>
                拆帳
              </button>
              <button className="btn btn-primary btn-lg" disabled={lines.length === 0} onClick={() => setShowCheckout(true)}>
                結帳
              </button>
            </div>
          )}
        </footer>
      </section>

      <section className="menu-panel">
        <div className="tabs">
          {hasPinned && (
            <button className={`tab ${currentTab === PINNED_TAB ? "active" : ""}`} onClick={() => setTab(PINNED_TAB)}>
              常用
            </button>
          )}
          {menu.categories.map((c) => (
            <button key={c.id} className={`tab ${currentTab === c.id ? "active" : ""}`} onClick={() => setTab(c.id)}>
              {c.name}
            </button>
          ))}
        </div>

        {soldOutMode && <div className="banner warn">售完設定中：點品項切換「售完」，完成後按「完成」。</div>}

        <div className="item-grid">
          {visibleItems.length === 0 && <p className="muted pad">這個分類還沒有品項，可到「設定 → 菜單」新增。</p>}
          {visibleItems.map((item) => (
            <button
              key={item.id}
              className={`item-btn ${item.soldOut ? "sold-out" : ""} ${soldOutMode ? "edit" : ""}`}
              onClick={() => tapItem(item)}
            >
              <span className="item-name">{item.name}</span>
              <span className="item-price">{item.soldOut ? "售完" : money(itemPrice(item, orderType))}</span>
              {item.optionGroupIds.length > 0 && !item.soldOut && <span className="item-dot" title="有選項" />}
            </button>
          ))}
        </div>

        <div className="menu-tools">
          <button className="btn" disabled={readOnly} onClick={() => setShowCustom(true)}>
            ＋ 自訂品項
          </button>
          <button className={`btn ${soldOutMode ? "btn-primary" : ""}`} onClick={() => setSoldOutMode((v) => !v)}>
            {soldOutMode ? "完成" : "售完設定"}
          </button>
        </div>
      </section>

      {optionItem && (
        <OptionSheet
          item={optionItem}
          menu={menu}
          basePrice={itemPrice(optionItem, orderType)}
          onClose={() => setOptionItem(null)}
          onAdd={(opts) => {
            change((ls) => addItem(ls, optionItem, opts, orderType));
            setOptionItem(null);
          }}
        />
      )}
      {noteLine && (
        <NoteDialog
          line={noteLine}
          onClose={() => setNoteLine(null)}
          onSave={(note) => {
            change((ls) => setNote(ls, noteLine.id, note));
            setNoteLine(null);
          }}
        />
      )}
      {priceLine && (
        <PriceDialog
          line={priceLine}
          discount={menu.discount ?? DEFAULT_DISCOUNT}
          onClose={() => setPriceLine(null)}
          onSave={(price, onlyOne) => {
            change((ls) => setLinePrice(ls, priceLine.id, price, onlyOne));
            setPriceLine(null);
          }}
        />
      )}
      {showCustom && (
        <CustomItemDialog
          onClose={() => setShowCustom(false)}
          onAdd={(name, price) => {
            change((ls) => addCustom(ls, name, price));
            setShowCustom(false);
          }}
        />
      )}
      {showCheckout && <CheckoutDialog total={total} onClose={() => setShowCheckout(false)} onPay={pay} />}
      {showSplit && (
        <SplitDialog
          lines={lines}
          onClose={() => setShowSplit(false)}
          onNext={(picks, all) => {
            setShowSplit(false);
            if (all) setShowCheckout(true);
            else setSplitPicks(picks);
          }}
        />
      )}
      {splitPicks && (
        <CheckoutDialog
          title="拆帳結帳"
          total={orderTotal(splitLines(lines, splitPicks).taken)}
          onClose={() => setSplitPicks(null)}
          onPay={payPicked}
        />
      )}
      {showVoid && <VoidDialog paid={false} onClose={() => setShowVoid(false)} onConfirm={voidOrder} />}
      {unmergeAsk && <UnmergeDialog order={order} draft={draft} onClose={() => setUnmergeAsk(false)} onConfirm={unmerge} />}
    </div>
  );
}

/** 取消併桌, worded like the 併桌 question: 把 A1 從 A2 分開？ */
function UnmergeDialog(props: { order: Order | undefined; draft?: OrderDraft; onClose: () => void; onConfirm: () => unknown }) {
  const { order, draft, onClose, onConfirm } = props;
  const main = (order ?? draft)?.tableName ?? "";
  const joined = order ? order.mergedTables ?? [] : draft?.joined ?? [];
  const names = (list: { name: string }[]) => list.map((t) => t.name).join("、");
  const sentBack = order ? joined.filter((m) => "orderId" in m && m.orderId) : [];
  const freed = joined.filter((m) => !sentBack.includes(m));
  const note = !order
    ? `還沒點單，${names([{ name: main }, ...joined])} 都會變回空桌。`
    : sentBack.length
      ? `${names(sentBack)} 點的品項會回到原本的桌${freed.length ? `，${names(freed)} 會變回空桌` : ""}。`
      : `${names(freed)} 會變回空桌，已點的品項都留在 ${main}。`;
  return (
    <ConfirmDialog title="取消併桌" confirmLabel="取消併桌" cancelLabel="返回" note={note} onClose={onClose} onConfirm={onConfirm}>
      把 <strong>{names(joined)}</strong> 從 <strong>{main}</strong> 分開？
    </ConfirmDialog>
  );
}

async function toggleSoldOut(itemId: string) {
  const menu = await getConfig("menu");
  await saveConfig("menu", {
    ...menu,
    items: menu.items.map((i) => (i.id === itemId ? { ...i, soldOut: !i.soldOut } : i)),
  });
}

function OptionSheet(props: {
  item: MenuItem;
  menu: Menu;
  basePrice: number;
  onClose: () => void;
  onAdd: (o: ChosenOption[]) => void;
}) {
  const { item, menu, basePrice, onClose, onAdd } = props;
  const groups = item.optionGroupIds
    .map((id) => menu.optionGroups.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));
  const [picked, setPicked] = useState<Record<string, string>>({});
  const missing = groups.some((g) => g.required && !picked[g.id]);
  const chosen: ChosenOption[] = groups.flatMap((g) => {
    const c = g.choices.find((x) => x.id === picked[g.id]);
    return c ? [{ groupName: g.name, choiceName: c.name, delta: c.delta }] : [];
  });
  const price = basePrice + chosen.reduce((s, c) => s + c.delta, 0);
  // With a single required choice (e.g. only 冰／熱), one tap is the whole decision: add right away.
  const oneTap = groups.length === 1 && groups[0].required;

  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          {!oneTap && (
            <button className="btn btn-primary btn-lg" disabled={missing} onClick={() => onAdd(chosen)}>
              加入 {money(price)}
            </button>
          )}
        </>
      }
    >
      {groups.map((g) => (
        <div key={g.id} className="option-group">
          <h4>
            {g.name} {g.required ? <span className="req">必選</span> : <span className="muted small">可不選</span>}
            {oneTap && <span className="muted small">　點選即加入 {money(basePrice)}</span>}
          </h4>
          <div className={`chips ${oneTap ? "chips-one-tap" : ""}`}>
            {g.choices.map((c) => (
              <button
                key={c.id}
                className={`chip chip-lg ${picked[g.id] === c.id ? "active" : ""}`}
                onClick={() =>
                  oneTap
                    ? onAdd([{ groupName: g.name, choiceName: c.name, delta: c.delta }])
                    : setPicked((p) => ({ ...p, [g.id]: p[g.id] === c.id && !g.required ? "" : c.id }))
                }
              >
                {c.name}
                {c.delta ? ` +${c.delta}` : ""}
              </button>
            ))}
          </div>
        </div>
      ))}
    </Modal>
  );
}

const QUICK_NOTES = ["少冰", "去冰", "溫", "少糖", "無糖", "分開裝", "先上"];

function NoteDialog({ line, onClose, onSave }: { line: OrderLine; onClose: () => void; onSave: (n: string) => void }) {
  const [note, setNoteText] = useState(line.note ?? "");
  return (
    <Modal
      title={`備註：${line.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => onSave("")}>
            清除
          </button>
          <button className="btn btn-primary" onClick={() => onSave(note)}>
            儲存
          </button>
        </>
      }
    >
      <div className="chips">
        {QUICK_NOTES.map((q) => (
          <button key={q} className="chip" onClick={() => setNoteText((n) => (n ? `${n}、${q}` : q))}>
            {q}
          </button>
        ))}
      </div>
      <input className="input" value={note} onChange={(e) => setNoteText(e.target.value)} placeholder="輸入備註" />
    </Modal>
  );
}

function CustomItemDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, price: number) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const ok = name.trim() && price !== "" && Number(price) >= 0;
  return (
    <Modal
      title="自訂品項"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" disabled={!ok} onClick={() => onAdd(name.trim(), Math.round(Number(price)))}>
            加入
          </button>
        </>
      }
    >
      <label className="field">
        <span>名稱</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：啤酒" />
      </label>
      <label className="field">
        <span>價格</span>
        <input
          className="input"
          inputMode="numeric"
          value={price}
          onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
          placeholder="0"
        />
      </label>
    </Modal>
  );
}

/** Change what one unit of a line costs, e.g. for a second-cup or takeout discount. */
function PriceDialog(props: {
  line: OrderLine;
  /** The 折扣 button's amount off one unit (set in 設定 → 菜單); 0 hides it. */
  discount: number;
  onClose: () => void;
  onSave: (price: number, onlyOne: boolean) => void;
}) {
  const { line, discount, onClose, onSave } = props;
  const original = line.listPrice ?? line.unitPrice;
  const [value, setValue] = useState(String(line.unitPrice));
  const [onlyOne, setOnlyOne] = useState(line.qty > 1);
  const price = value === "" ? null : Number(value);
  const qty = onlyOne ? 1 : line.qty;
  const discounted = Math.max(0, original - discount);
  return (
    <Modal
      title={`改價：${line.name}`}
      onClose={onClose}
      footer={
        <>
          {line.listPrice != null && (
            <button className="btn" onClick={() => onSave(original, false)}>
              恢復原價
            </button>
          )}
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary btn-lg" disabled={price === null} onClick={() => price !== null && onSave(price, onlyOne)}>
            確定
          </button>
        </>
      }
    >
      <div className="price-edit">
        <div className="stat-line">
          <span>原價（每份）</span>
          <span>{money(original)}</span>
        </div>
        <div className="stat-line big">
          <span>新價格（每份）</span>
          <strong>{price === null ? "—" : money(price)}</strong>
        </div>
        {line.qty > 1 && (
          <div className="seg">
            <button className={`seg-btn ${onlyOne ? "active" : ""}`} onClick={() => setOnlyOne(true)}>
              只改 1 份
            </button>
            <button className={`seg-btn ${!onlyOne ? "active" : ""}`} onClick={() => setOnlyOne(false)}>
              全部 {line.qty} 份
            </button>
          </div>
        )}
        {price !== null && price !== original && (
          <p className="muted">
            {price < original ? `折扣 ${money((original - price) * qty)}` : `加價 ${money((price - original) * qty)}`}
          </p>
        )}
        {discount > 0 && (
          <button
            className={`btn btn-lg discount-btn ${price === discounted ? "active" : ""}`}
            onClick={() => setValue(String(discounted))}
          >
            折扣 −{money(discount)}（{money(discounted)}）
          </button>
        )}
        <Keypad value={value} onChange={setValue} />
      </div>
    </Modal>
  );
}

/** 拆帳: choose what this guest pays for. Tap a line to add one unit; − takes it back. */
function SplitDialog(props: {
  lines: OrderLine[];
  onClose: () => void;
  onNext: (picks: Record<string, number>, all: boolean) => void;
}) {
  const { lines, onClose, onNext } = props;
  const [picks, setPicks] = useState<Record<string, number>>({});
  const set = (id: string, n: number, max: number) => setPicks((p) => ({ ...p, [id]: Math.max(0, Math.min(max, n)) }));
  const { taken } = splitLines(lines, picks);
  const amount = orderTotal(taken);
  const count = itemCount(taken);
  const all = lines.every((l) => (picks[l.id] ?? 0) === l.qty);
  return (
    <Modal
      title="拆帳：選這位客人要付的品項"
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary btn-lg" disabled={count === 0} onClick={() => onNext(picks, all)}>
            {count === 0 ? "請選品項" : `結帳這 ${count} 份 ${money(amount)}`}
          </button>
        </>
      }
    >
      <div className="split-list">
        {lines.map((l) => {
          const n = picks[l.id] ?? 0;
          return (
            <div key={l.id} className={`split-row ${n > 0 ? "picked" : ""}`}>
              <button className="split-main" onClick={() => set(l.id, n + 1, l.qty)}>
                <span className="line-name">{l.name}</span>
                <span className="line-sub">
                  {[optionsLabel(l.options), l.note, `${money(l.unitPrice)} × ${l.qty}`].filter(Boolean).join("・")}
                </span>
              </button>
              <div className="qty">
                <button className="qty-btn" disabled={n === 0} onClick={() => set(l.id, n - 1, l.qty)}>
                  −
                </button>
                <span className="qty-n">
                  {n}/{l.qty}
                </span>
                <button className="qty-btn" disabled={n === l.qty} onClick={() => set(l.id, n + 1, l.qty)}>
                  ＋
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small">沒選到的品項會留在桌上，之後再結帳。</p>
    </Modal>
  );
}
