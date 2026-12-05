/**
 * Test-only fault injection: proves that an operation interrupted half way
 * leaves no partial data (the kernel's transaction rolls it back). Production
 * code only calls `faultPoint`, which does nothing unless a test armed it.
 */
let armed: string | null = null;

export function armFault(point: string | null): void {
  armed = point;
}

export function faultPoint(point: string): void {
  if (armed !== point) return;
  armed = null;
  throw new Error(`عطل محاكى عند ${point}`);
}
