import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { saveConfig } from "../../lib/db";
import { useUnsavedFlag } from "../../lib/unsaved";
import { useConfig } from "../../lib/hooks";
import { newId } from "../../lib/id";
import { moveToIndex, useDragReorder } from "../../lib/useDragReorder";
import { DEFAULT_DISCOUNT, type Menu, type MenuItem, type OptionGroup } from "../../lib/types";

/** Edit categories, items and option groups. Changes apply when you press 儲存. */
export function MenuEditor() {
  const saved = useConfig("menu");
  const [menu, setMenu] = useState<Menu>(saved);
  const [dirty, setDirty] = useState(false);
  useUnsavedFlag(dirty);
  const [pickedCat, setCatId] = useState(saved.categories[0]?.id ?? "");
  const [optionsFor, setOptionsFor] = useState<MenuItem | null>(null);
  const [editGroups, setEditGroups] = useState(false);
  const [addingCat, setAddingCat] = useState(false);
  const [deleting, setDeleting] = useState<MenuItem | null>(null);

  // Follow outside changes (e.g. sold-out toggles) while there are no unsaved edits.
  useEffect(() => {
    if (!dirty) setMenu(saved);
  }, [saved, dirty]);

  const edit = (fn: (m: Menu) => Menu) => {
    setMenu((m) => fn(m));
    setDirty(true);
  };
  const updateItem = (id: string, patch: Partial<MenuItem>) =>
    edit((m) => ({ ...m, items: m.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  // The saved menu loads after the first render, so the first pick may not exist in it.
  const catId = menu.categories.some((c) => c.id === pickedCat) ? pickedCat : menu.categories[0]?.id ?? "";
  const items = menu.items.filter((i) => i.categoryId === catId);
  const cat = menu.categories.find((c) => c.id === catId);

  async function save() {
    const clean: Menu = {
      ...menu,
      categories: menu.categories.map((c) => ({ ...c, name: c.name.trim() || "未命名" })),
      items: menu.items.map((i) => ({
        ...i,
        name: i.name.trim() || "未命名",
        price: Math.max(0, Math.round(i.price || 0)),
        takeoutPrice: i.takeoutPrice == null ? null : Math.max(0, Math.round(i.takeoutPrice)),
      })),
    };
    await saveConfig("menu", clean);
    setDirty(false);
  }

  function addCategory(name: string) {
    const id = newId();
    edit((m) => ({ ...m, categories: [...m.categories, { id, name: name.trim() }] }));
    setCatId(id);
  }

  function addItem() {
    if (!catId) return;
    const item: MenuItem = { id: newId(), categoryId: catId, name: "", price: 0, soldOut: false, pinned: false, optionGroupIds: [] };
    edit((m) => ({ ...m, items: [...m.items, item] }));
  }

  const catDrag = useDragReorder((id, index) => {
    const next = moveToIndex(menu.categories, id, index);
    if (next !== menu.categories) edit((m) => ({ ...m, categories: moveToIndex(m.categories, id, index) }));
  });

  const itemDrag = useDragReorder((id, index) => {
    const inCat = menu.items.filter((i) => i.categoryId === catId);
    if (moveToIndex(inCat, id, index) === inCat) return;
    edit((m) => {
      const others = m.items.filter((i) => i.categoryId !== catId);
      return { ...m, items: [...others, ...moveToIndex(m.items.filter((i) => i.categoryId === catId), id, index)] };
    });
  });

  return (
    <div className="editor">
      <div className="save-bar">
        <span className={dirty ? "warn-text" : "muted"}>{dirty ? "有未儲存的變更" : "所有變更已儲存"}</span>
        <button className="btn" onClick={() => setEditGroups(true)}>
          編輯選項（冰熱、口味…）
        </button>
        <button className="btn" disabled={!dirty} onClick={() => { setMenu(saved); setDirty(false); }}>
          放棄變更
        </button>
        <button className="btn btn-primary" disabled={!dirty} onClick={save}>
          儲存
        </button>
      </div>

      <label className="panel discount-setting">
        <span>
          改價的「折扣」按鈕
          <span className="muted small">每份折多少，0＝不顯示</span>
        </span>
        <span className="discount-input">
          折 $
          <input
            className="input input-price"
            inputMode="numeric"
            value={String(menu.discount ?? DEFAULT_DISCOUNT)}
            onChange={(e) => edit((m) => ({ ...m, discount: Number(e.target.value.replace(/\D/g, "")) || 0 }))}
          />
        </span>
      </label>

      <div className="editor-cols">
        <aside className="panel cat-list" ref={(el) => { catDrag.containerRef.current = el; }}>
          {menu.categories.map((c) => (
            <div
              key={c.id}
              data-drag-id={c.id}
              className={`cat-row ${c.id === catId ? "active" : ""} ${catDrag.dragId === c.id ? "dragging" : ""}`}
            >
              <button className="cat-name" onClick={() => setCatId(c.id)}>
                {c.name}
                <span className="muted small"> {menu.items.filter((x) => x.categoryId === c.id).length}</span>
              </button>
              <span {...catDrag.handleProps(c.id)}>≡</span>
            </div>
          ))}
          <button className="btn btn-ghost" onClick={() => setAddingCat(true)}>＋ 新增分類</button>
        </aside>

        <section className="panel">
          {cat && (
            <div className="cat-head">
              <input
                className="input input-title"
                value={cat.name}
                onChange={(e) => edit((m) => ({ ...m, categories: m.categories.map((c) => (c.id === catId ? { ...c, name: e.target.value } : c)) }))}
              />
              <button
                className="btn btn-danger-ghost"
                disabled={items.length > 0}
                title={items.length > 0 ? "請先刪除或移走分類內的品項" : ""}
                onClick={() => {
                  edit((m) => ({ ...m, categories: m.categories.filter((c) => c.id !== catId) }));
                  setCatId(menu.categories.find((c) => c.id !== catId)?.id ?? "");
                }}
              >
                刪除分類
              </button>
            </div>
          )}
          <table className="table item-table">
            <thead>
              <tr>
                <th />
                <th>名稱</th>
                <th className="num">內用價</th>
                <th className="num">外帶價</th>
                <th>售完</th>
                <th>常用</th>
                <th>選項</th>
                <th />
              </tr>
            </thead>
            <tbody ref={(el) => { itemDrag.containerRef.current = el; }}>
              {items.map((item) => (
                <tr key={item.id} data-drag-id={item.id} className={itemDrag.dragId === item.id ? "dragging" : ""}>
                  <td className="handle-cell">
                    <span {...itemDrag.handleProps(item.id)}>≡</span>
                  </td>
                  <td>
                    <input className="input" value={item.name} placeholder="品項名稱" onChange={(e) => updateItem(item.id, { name: e.target.value })} />
                  </td>
                  <td className="num">
                    <input
                      className="input input-price"
                      inputMode="numeric"
                      value={String(item.price)}
                      onChange={(e) => updateItem(item.id, { price: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                    />
                  </td>
                  <td className="num">
                    <input
                      className="input input-price"
                      inputMode="numeric"
                      value={item.takeoutPrice == null ? "" : String(item.takeoutPrice)}
                      placeholder={String(item.price)}
                      aria-label="外帶價（空白＝同內用價）"
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "");
                        updateItem(item.id, { takeoutPrice: digits === "" ? null : Number(digits) });
                      }}
                    />
                  </td>
                  <td>
                    <input type="checkbox" className="check" checked={item.soldOut} onChange={(e) => updateItem(item.id, { soldOut: e.target.checked })} />
                  </td>
                  <td>
                    <input type="checkbox" className="check" checked={item.pinned} onChange={(e) => updateItem(item.id, { pinned: e.target.checked })} />
                  </td>
                  <td>
                    <button className="btn btn-small" onClick={() => setOptionsFor(item)}>
                      {item.optionGroupIds.length
                        ? item.optionGroupIds.map((g) => menu.optionGroups.find((x) => x.id === g)?.name ?? "").join("、")
                        : "無"}
                    </button>
                  </td>
                  <td className="row-actions">
                    <select
                      className="input input-small"
                      value={item.categoryId}
                      onChange={(e) => updateItem(item.id, { categoryId: e.target.value })}
                      aria-label="移到分類"
                    >
                      {menu.categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <button
                      className="icon-btn danger"
                      aria-label="刪除"
                      onClick={() => setDeleting(item)}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">外帶價空白時，外帶單使用內用價。按住 ≡ 上下拖曳可調整順序。</p>
          <button className="btn" onClick={addItem} disabled={!catId}>＋ 新增品項</button>
        </section>
      </div>

      {addingCat && <AddCategoryDialog onClose={() => setAddingCat(false)} onAdd={(name) => { addCategory(name); setAddingCat(false); }} />}
      {deleting && (
        <ConfirmDialog
          title="刪除品項"
          confirmLabel="刪除"
          danger
          note="按「儲存」後才會生效。已經點過的單不受影響。"
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            edit((m) => ({ ...m, items: m.items.filter((x) => x.id !== deleting.id) }));
            setDeleting(null);
          }}
        >
          把 <strong>{deleting.name || "未命名"}</strong> 從菜單刪除？
        </ConfirmDialog>
      )}
      {optionsFor && (
        <ItemOptionsDialog
          item={menu.items.find((i) => i.id === optionsFor.id) ?? optionsFor}
          groups={menu.optionGroups}
          onClose={() => setOptionsFor(null)}
          onChange={(ids) => updateItem(optionsFor.id, { optionGroupIds: ids })}
        />
      )}
      {editGroups && (
        <OptionGroupsDialog
          groups={menu.optionGroups}
          onClose={() => setEditGroups(false)}
          onChange={(groups) =>
            edit((m) => {
              const ids = new Set(groups.map((g) => g.id));
              return {
                ...m,
                optionGroups: groups,
                items: m.items.map((i) => ({ ...i, optionGroupIds: i.optionGroupIds.filter((g) => ids.has(g)) })),
              };
            })
          }
        />
      )}
    </div>
  );
}

function ItemOptionsDialog(props: { item: MenuItem; groups: OptionGroup[]; onClose: () => void; onChange: (ids: string[]) => void }) {
  const { item, groups, onClose, onChange } = props;
  const toggle = (id: string) =>
    onChange(item.optionGroupIds.includes(id) ? item.optionGroupIds.filter((x) => x !== id) : [...item.optionGroupIds, id]);
  return (
    <Modal title={`${item.name || "品項"} 的選項`} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>完成</button>}>
      {groups.map((g) => (
        <label key={g.id} className="check-row">
          <input type="checkbox" className="check" checked={item.optionGroupIds.includes(g.id)} onChange={() => toggle(g.id)} />
          <span>
            {g.name}
            <span className="muted small">（{g.choices.map((c) => c.name + (c.delta ? `+${c.delta}` : "")).join("、")}）</span>
          </span>
        </label>
      ))}
    </Modal>
  );
}

function OptionGroupsDialog(props: { groups: OptionGroup[]; onClose: () => void; onChange: (g: OptionGroup[]) => void }) {
  const { groups, onClose, onChange } = props;
  const update = (id: string, patch: Partial<OptionGroup>) => onChange(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const [deleting, setDeleting] = useState<OptionGroup | null>(null);
  return (
    <>
    <Modal title="選項群組" wide onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>完成</button>}>
      {groups.map((g) => (
        <div key={g.id} className="group-edit">
          <div className="group-edit-head">
            <input className="input" value={g.name} onChange={(e) => update(g.id, { name: e.target.value })} />
            <label className="check-row inline">
              <input type="checkbox" className="check" checked={g.required} onChange={(e) => update(g.id, { required: e.target.checked })} />
              必選
            </label>
            <button className="icon-btn danger" aria-label="刪除群組" onClick={() => setDeleting(g)}>
              ✕
            </button>
          </div>
          {g.choices.map((c) => (
            <div key={c.id} className="choice-row">
              <input
                className="input"
                value={c.name}
                onChange={(e) => update(g.id, { choices: g.choices.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)) })}
              />
              <span className="muted">加價</span>
              <input
                className="input input-price"
                inputMode="numeric"
                value={String(c.delta)}
                onChange={(e) =>
                  update(g.id, { choices: g.choices.map((x) => (x.id === c.id ? { ...x, delta: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)) })
                }
              />
              <button className="icon-btn danger" aria-label="刪除選項" onClick={() => update(g.id, { choices: g.choices.filter((x) => x.id !== c.id) })}>
                ✕
              </button>
            </div>
          ))}
          <button className="btn btn-small" onClick={() => update(g.id, { choices: [...g.choices, { id: newId(), name: "", delta: 0 }] })}>
            ＋ 選項
          </button>
        </div>
      ))}
      <button className="btn" onClick={() => onChange([...groups, { id: newId(), name: "新選項群組", required: false, choices: [] }])}>
        ＋ 新增選項群組
      </button>
    </Modal>
    {deleting && (
      <ConfirmDialog
        title="刪除選項群組"
        confirmLabel="刪除"
        danger
        note="用到這個群組的品項會一起拿掉這些選項。按「儲存」後才會生效。"
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          onChange(groups.filter((x) => x.id !== deleting.id));
          setDeleting(null);
        }}
      >
        把選項群組 <strong>{deleting.name || "未命名"}</strong> 刪除？
      </ConfirmDialog>
    )}
    </>
  );
}

function AddCategoryDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  const ok = name.trim().length > 0;
  return (
    <Modal
      title="新增分類"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary btn-lg" disabled={!ok} onClick={() => onAdd(name.trim())}>
            新增
          </button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onAdd(name.trim()); }}>
        <input className="input" autoFocus placeholder="分類名稱，例如：甜點" value={name} onChange={(e) => setName(e.target.value)} />
      </form>
    </Modal>
  );
}
