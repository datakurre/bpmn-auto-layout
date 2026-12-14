/**
 * Small deterministic comparison and loop-based reduction helpers shared across
 * graph and hierarchy modules. Avoids locale-dependent string sorting and
 * `Math.max(...iter)` / `Math.min(...iter)` call-stack limits on large graphs.
 */

/** Deterministic code-point string comparison (locale-independent). */
export function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

/** Loop-based maximum over an iterable of numbers (avoids spread call-stack overflow). */
export function maxOf(values: Iterable<number>, initial = -Infinity): number {
  let max = initial;
  for (const v of values) {
    if (v > max) {
      max = v;
    }
  }
  return max;
}

/** Loop-based minimum over an iterable of numbers (avoids spread call-stack overflow). */
export function minOf(values: Iterable<number>, initial = Infinity): number {
  let min = initial;
  for (const v of values) {
    if (v < min) {
      min = v;
    }
  }
  return min;
}
