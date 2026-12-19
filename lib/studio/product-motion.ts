export const moves = ["Still", "Turntable", "Float", "Bounce"] as const
export type Move = typeof moves[number]

// Ballistic arcs. Each impact loses speed and reduces the next flight time.
// The final rest interval lets the shot settle before it loops.
export function lift(move: Move, progress: number) {
  const t = Math.min(1, Math.max(0, progress))
  if (move === "Float") return .085 * Math.sin(Math.PI * t) ** 2
  if (move !== "Bounce") return 0
  let elapsed = t
  for (const frames of [64, 32, 16, 8]) {
    const duration = frames / 128
    if (elapsed <= duration) return 1.6 * elapsed * (duration - elapsed)
    elapsed -= duration
  }
  return 0
}

export function motionKeys(move: Move, seconds: number) {
  const times = [], rotations = [], translations = []
  for (let i = 0; i <= 128; i++) {
    const t = i / 128
    times.push(t * seconds)
    rotations.push(0, Math.sin(Math.PI * t), 0, Math.cos(Math.PI * t))
    translations.push(0, lift(move, t), 0)
  }
  return [times, rotations, translations].map(values => new Float32Array(values))
}
