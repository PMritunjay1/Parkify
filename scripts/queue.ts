// Deterministic single FIFO feeding two gates. All durations in seconds.
// Change assumptions after collecting service times in a supervised pilot.
const arrivals = 80
for (const expressPerFour of [0, 2, 3, 4]) {
  const freeAt = [0, 0]
  const waits: number[] = []
  const starts: number[] = []
  let peak = 0
  for (let i = 0; i < arrivals; i++) {
    const arrival = i * 5
    const lane = freeAt[0] <= freeAt[1] ? 0 : 1
    const start = Math.max(arrival, freeAt[lane])
    starts.push(start)
    waits.push(start - arrival)
    peak = Math.max(peak, starts.filter((t) => t > arrival).length)
    freeAt[lane] = start + (i % 4 < expressPerFour ? 6 : 18)
  }
  waits.sort((a, b) => a - b)
  console.log({
    expressPercent: expressPerFour * 25,
    peakWaiting: peak,
    p95WaitSeconds: waits[Math.ceil(0.95 * arrivals) - 1],
  })
}
