import type { SimEvent } from '@/game/sim'

/**
 * Sound made with the browser's built-in synthesizer, so there are no audio files to download. It starts only after
 * the first tap (browsers require that) and is completely silent when sound is turned off.
 */
export class GameAudio {
  private context?: AudioContext
  private master?: GainNode
  private engine?: { low: OscillatorNode; high: OscillatorNode; gain: GainNode; wind: GainNode }
  private noise?: AudioBuffer
  enabled = true

  /** Call from a tap or key press. */
  unlock(): void {
    if (this.context) {
      void this.context.resume()
      return
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    try {
      const context = new Ctor()
      this.context = context
      this.master = context.createGain()
      this.master.gain.value = this.enabled ? 0.7 : 0
      this.master.connect(context.destination)
      const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
      this.noise = buffer
      this.startEngine()
    } catch {
      this.context = undefined
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.master) this.master.gain.value = on ? 0.7 : 0
  }

  private startEngine(): void {
    const context = this.context
    const master = this.master
    if (!context || !master || !this.noise) return
    const gain = context.createGain()
    gain.gain.value = 0
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    const low = context.createOscillator()
    low.type = 'sawtooth'
    const high = context.createOscillator()
    high.type = 'square'
    low.connect(filter)
    high.connect(filter)
    filter.connect(gain)
    gain.connect(master)
    low.start()
    high.start()
    const wind = context.createGain()
    wind.gain.value = 0
    const source = context.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const band = context.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 1400
    source.connect(band)
    band.connect(wind)
    wind.connect(master)
    source.start()
    this.engine = { low, high, gain, wind }
  }

  /** Called every frame while racing: the engine note follows the speed. */
  update(speed: number, racing: boolean, boosting: boolean): void {
    const context = this.context
    const engine = this.engine
    if (!context || !engine) return
    const now = context.currentTime
    const fraction = Math.min(1.4, speed / 60)
    engine.low.frequency.setTargetAtTime(48 + fraction * 150 + (boosting ? 40 : 0), now, 0.05)
    engine.high.frequency.setTargetAtTime(96 + fraction * 300 + (boosting ? 60 : 0), now, 0.05)
    engine.gain.gain.setTargetAtTime(racing ? 0.05 + fraction * 0.05 : 0, now, 0.1)
    engine.wind.gain.setTargetAtTime(racing ? fraction * 0.05 + (boosting ? 0.06 : 0) : 0, now, 0.15)
  }

  private tone(frequency: number, duration: number, type: OscillatorType, volume: number, delay = 0, slide = 0): void {
    const context = this.context
    if (!context || !this.master) return
    const start = context.currentTime + delay
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, frequency + slide), start + duration)
    gain.gain.setValueAtTime(volume, start)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(gain)
    gain.connect(this.master)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.05)
  }

  private burst(duration: number, volume: number, frequency: number): void {
    const context = this.context
    if (!context || !this.master || !this.noise) return
    const source = context.createBufferSource()
    source.buffer = this.noise
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = frequency
    const gain = context.createGain()
    gain.gain.setValueAtTime(volume, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration)
    source.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    source.start()
    source.stop(context.currentTime + duration + 0.05)
  }

  play(event: SimEvent): void {
    if (event.type === 'crash') {
      this.burst(0.35, 0.5 + event.strength * 0.4, 700)
      this.tone(90, 0.3, 'sine', 0.5, 0, -50)
    } else if (event.type === 'scrape') this.burst(0.18, 0.2, 2500)
    else if (event.type === 'pickup') {
      this.tone(660, 0.12, 'sine', 0.25)
      this.tone(990, 0.16, 'sine', 0.25, 0.08)
    } else if (event.type === 'checkpoint') {
      ;[523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.25, i * 0.08))
    } else if (event.type === 'finish') {
      ;[523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.3, i * 0.11))
    } else if (event.type === 'timeup') this.tone(400, 0.7, 'sawtooth', 0.25, 0, -300)
  }

  beep(final: boolean): void {
    this.tone(final ? 880 : 520, final ? 0.4 : 0.15, 'square', 0.18)
  }

  dispose(): void {
    try {
      this.engine?.low.stop()
      this.engine?.high.stop()
      void this.context?.close()
    } catch {
      // already closed
    }
    this.context = undefined
    this.engine = undefined
  }
}
