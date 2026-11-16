const fmt = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });

export function money(n: number): string {
  return `$${fmt.format(n)}`;
}
