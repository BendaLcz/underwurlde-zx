const Z80_CLOCK_HZ = 3_500_000;

/** Queued pulse trains of the original's tone routine ($A06A): `loops` DJNZ loops high, then low, `cycles` times. */
interface Pulse {
  loops: number;
  cycles: number;
}

/** T-states of one full period of the $A06A loop with B = loops: two DJNZ delays plus the fixed instructions. */
const periodT = (loops: number): number => 2 * ((loops || 256) * 13 - 5) + 91;

/** Adds 1 over the fractional sample span [from, to) of `data`, weighted by coverage of each sample. */
function addHigh(data: Float32Array, from: number, to: number, level = 1): void {
  let i = Math.floor(from);
  while (i < to && i < data.length) {
    const lo = Math.max(from, i);
    const hi = Math.min(to, i + 1);
    if (hi > lo) data[i] += (hi - lo) * level;
    i++;
  }
}

/**
 * 1-bit beeper. The game calls tone() while it runs a frame (the original blocked the CPU for the duration);
 * flush() then renders everything queued since into one audio buffer, played right after the previous one.
 */
export class ZXBeeper {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private queue: Pulse[] = [];
  private nextStart = 0;
  /** sources not yet finished, so a backlog can be cut instead of played on top of the new sound */
  private active: AudioBufferSourceNode[] = [];
  private muted = false;
  private volume = 0.3;

  /** Must be called from a user gesture before any sound is heard. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 4800;
      this.filter.Q.value = 0.6;
      this.gain = this.ctx.createGain();
      this.filter.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.applyGain();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private stopAll(): void {
    for (const s of this.active) {
      try {
        s.stop();
      } catch {
        // already finished
      }
    }
    this.active = [];
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.queue = [];
      this.stopAll();
    }
    this.applyGain();
  }

  isMuted(): boolean {
    return this.muted;
  }

  private applyGain(): void {
    if (this.gain) this.gain.gain.value = this.muted ? 0 : this.volume;
  }

  tone(loops: number, cycles: number): void {
    if (!this.ctx || this.muted) return;
    this.queue.push({ loops: loops & 0xff, cycles: (cycles & 0xff) || 256 });
  }

  /** Render what the last frame queued. */
  flush(): void {
    const ctx = this.ctx;
    const pulses = this.queue;
    if (!ctx || !this.filter || pulses.length === 0) return;
    this.queue = [];
    // A suspended context has a frozen clock: everything would be scheduled for the same moment and sound at once.
    if (ctx.state !== "running") return;
    const rate = ctx.sampleRate;
    let total = 0;
    for (const p of pulses) total += p.cycles * periodT(p.loops);
    const samples = Math.max(1, Math.ceil((total / Z80_CLOCK_HZ) * rate));
    const buffer = ctx.createBuffer(1, samples, rate);
    const data = buffer.getChannelData(0);
    let pos = 0; // in samples (fractional)
    // Each output sample is the fraction of its time the beeper line was high (area averaging). Pulses faster than
    // the sample rate (the whistle goes up to ~30 kHz) then average out to silence instead of aliasing into noise.
    for (const p of pulses) {
      const half = ((p.loops || 256) * 13 + 40) / Z80_CLOCK_HZ * rate;
      const audible = half * 2 > rate / 18000; // above ~18 kHz the speaker and the ear give nothing
      for (let c = 0; c < p.cycles; c++) {
        if (audible) addHigh(data, pos, Math.min(samples, pos + half));
        else addHigh(data, pos, Math.min(samples, pos + 2 * half), 0.5); // silence at the mid level
        pos += 2 * half;
      }
    }
    for (let i = 0; i < samples; i++) data[i] -= 0.5; // centre on zero: no DC step at the buffer edges
    const now = ctx.currentTime;
    if (this.nextStart > now + 0.4) this.stopAll(); // drop the backlog rather than layering it
    if (this.nextStart < now || this.nextStart > now + 0.4) this.nextStart = now + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.filter);
    src.start(this.nextStart);
    this.active.push(src);
    src.onended = () => {
      this.active = this.active.filter((s) => s !== src);
    };
    this.nextStart += buffer.duration;
  }
}
