/** Fixed-size rolling samples. Reports what the server actually saw; no client timing is assumed. */
const CAPACITY = 2000;
const samples = new Map<string, number[]>();

export function observe(name: string, milliseconds: number): void {
  const list = samples.get(name) ?? [];
  list.push(milliseconds);
  if (list.length > CAPACITY) list.shift();
  samples.set(name, list);
}
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
export function report(): Record<string, {count: number; p50: number; p95: number; max: number}> {
  const output: Record<string, {count: number; p50: number; p95: number; max: number}> = {};
  for (const [name, list] of samples) {
    const sorted = [...list].sort((a, b) => a - b), round = (value: number) => Math.round(value * 100) / 100;
    output[name] = {count: list.length, p50: round(percentile(sorted, .5)), p95: round(percentile(sorted, .95)), max: round(sorted.at(-1)!)};
  }
  return output;
}
