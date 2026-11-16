/** Time-ordered unique id, safe to create offline (no server round trip). */
export function newId(now = Date.now()): string {
  const time = now.toString(36).padStart(9, "0");
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => (b % 36).toString(36)).join("");
  return `${time}${rand}`;
}
