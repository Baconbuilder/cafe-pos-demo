/** Big number pad for entering amounts with a finger. */
export function Keypad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const press = (k: string) => {
    if (k === "C") return onChange("");
    if (k === "⌫") return onChange(value.slice(0, -1));
    const next = (value + k).replace(/^0+(?=\d)/, "");
    if (next.length <= 6) onChange(next);
  };
  return (
    <div className="keypad">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map((k) => (
        <button key={k} className={`key ${k === "C" || k === "⌫" ? "key-fn" : ""}`} onClick={() => press(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}
