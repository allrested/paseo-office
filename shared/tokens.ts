/** A count of tokens as the office writes it: 900, 2.1k, 164k, 1.2M. */
export function formatTokens(tokens: number): string {
  const short = (value: number, unit: string) =>
    `${value < 10 ? String(Math.round(value * 10) / 10) : String(Math.round(value))}${unit}`;
  if (tokens >= 1_000_000) return short(tokens / 1_000_000, "M");
  return tokens >= 1000 ? short(tokens / 1000, "k") : String(Math.round(tokens));
}
