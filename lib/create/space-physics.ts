/** Vertical motion in metres. Solve impact times exactly so frames can be skipped. */
export function dropHeight(height: number, seconds: number, restitution: number) {
  const gravity = 9.81;
  if (!Number.isFinite(seconds) || height <= 0) return 0;
  restitution = Math.max(0, Math.min(0.9, restitution));
  if (seconds <= 0) return height;
  const fall = Math.sqrt(2 * height / gravity);
  if (seconds < fall) return height - gravity * seconds * seconds / 2;
  let elapsed = seconds - fall;
  let flight = 2 * fall * restitution;
  while (flight > 0.04) {
    if (elapsed < flight) return gravity * elapsed * (flight - elapsed) / 2;
    elapsed -= flight;
    flight *= restitution;
  }
  return 0;
}
