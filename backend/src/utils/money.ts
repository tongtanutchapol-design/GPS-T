// Exact decimal math on strings via BigInt, so money never touches floating point.

function toScaled(value: string, scale: number): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) throw new Error(`Not a decimal: ${value}`);
  const frac = (m[3] ?? '').padEnd(scale, '0');
  if (frac.length > scale && /[1-9]/.test(frac.slice(scale))) throw new Error(`Too many decimals: ${value}`);
  const n = BigInt(m[2] + frac.slice(0, scale));
  return m[1] ? -n : n;
}

function fromScaled(n: bigint, scale: number): string {
  const neg = n < 0n;
  const s = (neg ? -n : n).toString().padStart(scale + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, s.length - scale)}.${s.slice(s.length - scale)}`;
}

/** Half-up division of non-negative bigints. */
function divRound(n: bigint, d: bigint): bigint {
  return (n * 2n + d) / (2n * d);
}

/** Meters (float from Haversine) to a km string with 3 decimals, half-up. */
export function metersToKm(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) throw new Error(`Invalid distance: ${meters}`);
  return fromScaled(BigInt(Math.round(meters)), 3);
}

/** Total = km x rate, rounded half-up to 2 decimals. Inputs are DECIMAL strings, e.g. "100.000" x "5.00". */
export function calcExpenseAmount(distanceKm: string, ratePerKm: string): string {
  const km = toScaled(distanceKm, 3); // thousandths of a km
  const rate = toScaled(ratePerKm, 2); // satang per km
  if (km < 0n || rate < 0n) throw new Error('Distance and rate must be non-negative');
  return fromScaled(divRound(km * rate, 1000n), 2);
}
