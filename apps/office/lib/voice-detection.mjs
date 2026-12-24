// Callback cadence is 65–100 ms. A brief impact should not start a silence timeout.
export class VoiceDetector {
  constructor(started = 0) {
    this.started = started
    this.lastSpeech = null
    this.hits = 0
    this.noise = 0.002
  }
  observe(samples, time, auto = true) {
    let sum = 0
    for (const n of samples) sum += n * n
    const level = Math.sqrt(sum / (samples.length || 1))
    const threshold = Math.max(0.007, Math.min(0.025, this.noise * 2.7))
    if (level > threshold) {
      this.hits = Math.min(5, this.hits + 1)
      if (this.hits >= 3) this.lastSpeech = time
    } else {
      this.hits = Math.max(0, this.hits - 1)
      this.noise = 0.93 * this.noise + 0.07 * level
    }
    const age = this.lastSpeech === null ? null : time - this.lastSpeech
    const end = auto && age !== null && age > 4600
    const silent = auto && age === null && time - this.started > 30000
    return {
      level: Math.max(0, Math.min(1, level * 9)),
      sec: Math.floor((time - this.started) / 1000),
      speech: age !== null && age < 800,
      end,
      silent,
    }
  }
}
