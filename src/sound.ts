/** Lightweight, original game effects synthesized at runtime; no audio assets to download. */
export type SoundEffect = 'select' | 'place' | 'invalid' | 'line' | 'spawn' | 'bomb' | 'gravity' | 'lightning' | 'gameOver';
const STORAGE_KEY = 'block-baam.sound';
const MASTER_LEVEL = 0.28;

export class SoundEffects {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private resuming: Promise<void> | null = null;
  private enabled = true;

  constructor() {
    try { this.enabled = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch {}
  }
  get isEnabled() { return this.enabled; }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch {}
    if (this.master && this.context) {
      this.master.gain.setValueAtTime(enabled ? MASTER_LEVEL : 0, this.context.currentTime);
    }
    if (enabled) this.unlock();
  }

  // Call only from user interaction. Mobile Safari can require touchend or
  // pointerup rather than pointerdown before it permits audio.
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.context || this.context.state === 'closed') {
        const AudioCtor = window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        const ctx = new AudioCtor();
        this.context = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = MASTER_LEVEL;
        const compressor = ctx.createDynamicsCompressor();
        this.master.connect(compressor);
        compressor.connect(ctx.destination);
        this.noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.65), ctx.sampleRate);
        const samples = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      // Try each qualifying gesture if the first event was not sufficient.
      if (this.context.state !== 'running') {
        const promise = this.context.resume();
        this.resuming = promise;
        void promise.then(
          () => { if (this.resuming === promise) this.resuming = null; },
          () => { if (this.resuming === promise) this.resuming = null; },
        );
      }
    } catch { /* Unavailable audio must never interrupt gameplay. */ }
  }

  play(effect: SoundEffect) {
    if (!this.enabled || !this.context || document.hidden) return;
    if (this.context.state === 'running') this.render(effect);
    else if (this.resuming) {
      const requestedAt = Date.now();
      void this.resuming.then(() => {
        if (this.enabled && !document.hidden && this.context?.state === 'running' &&
            Date.now() - requestedAt < 250) this.render(effect);
      }, () => {});
    }
  }

  private tone(at: number, duration: number, from: number, to: number, volume: number, type: OscillatorType = 'sine') {
    const ctx = this.context!, out = this.master!;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.012, duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain);
    gain.connect(out);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(at);
    oscillator.stop(at + duration + 0.005);
  }

  private noise(at: number, duration: number, from: number, to: number, volume: number, type: BiquadFilterType = 'lowpass') {
    const ctx = this.context!, out = this.master!;
    if (!this.noiseBuffer) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + duration);
    filter.Q.value = type === 'bandpass' ? 1.1 : 0.65;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.014, duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter); filter.connect(gain); gain.connect(out);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start(at); source.stop(at + duration + 0.005);
  }

  private render(effect: SoundEffect) {
    try {
      const t = this.context!.currentTime + 0.008;
      switch (effect) {
        case 'select': // soft, dry touch click
          this.tone(t, 0.045, 920, 470, 0.16, 'triangle'); break;
        case 'place': // rounded, tactile block lock
          this.tone(t, 0.095, 300, 105, 0.42, 'triangle');
          this.noise(t, 0.045, 1600, 500, 0.16); break;
        case 'invalid':
          this.tone(t, 0.085, 150, 85, 0.19, 'triangle'); break;
        case 'line': // sharp glassy burst
          this.noise(t, 0.19, 5000, 1400, 0.43, 'bandpass');
          this.tone(t, 0.16, 560, 1250, 0.25, 'sine'); break;
        case 'spawn': // quick bright mystery-box shimmer
          this.tone(t, 0.19, 850, 1900, 0.22, 'sine');
          this.noise(t + 0.025, 0.16, 7500, 3500, 0.16, 'highpass'); break;
        case 'bomb': // deep comic impact and debris
          this.tone(t, 0.32, 140, 42, 0.62, 'sine');
          this.noise(t, 0.38, 3400, 160, 0.70);
          this.noise(t + 0.012, 0.11, 5100, 900, 0.29, 'bandpass'); break;
        case 'gravity': // falling air whoosh, followed by landing thud
          this.noise(t, 0.36, 5500, 250, 0.35, 'bandpass');
          this.tone(t, 0.30, 640, 100, 0.27, 'triangle');
          this.tone(t + 0.23, 0.12, 150, 52, 0.36, 'sine'); break;
        case 'lightning': // short electrical crackle
          this.noise(t, 0.22, 8500, 1100, 0.52, 'highpass');
          this.tone(t, 0.14, 1900, 310, 0.21, 'sawtooth');
          this.noise(t + 0.045, 0.11, 5600, 1200, 0.28, 'bandpass'); break;
        case 'gameOver':
          this.tone(t, 0.29, 260, 66, 0.25, 'triangle'); break;
      }
    } catch { /* Silent fallback if an audio node cannot be played. */ }
  }
}
