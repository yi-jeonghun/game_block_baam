/** Lightweight, original game effects synthesized at runtime; no audio assets to download. */
export type SoundEffect = 'select' | 'place' | 'invalid' | 'line' | 'spawn' | 'bomb' | 'gravity' | 'lightning' | 'gameOver';
const STORAGE_KEY = 'block-baam.sound';
const MASTER_LEVEL = 0.28;
const MOBILE_LEVEL = 0.42;
const MAX_PENDING_AGE = 700;
const AUDIO_IDLE_MS = 5000;
type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

function appleMobile() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export class SoundEffects {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private pending: { effect: SoundEffect; at: number }[] = [];
  private primed = false;
  private sessionClaimed = false;
  private parked = false;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onStateChange: () => void = () => {}) {
    try { this.enabled = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch {}
  }
  get isEnabled() { return this.enabled; }
  get isReady() { return this.enabled && !this.parked && this.context?.state === 'running'; }
  get isAvailable() { return this.isReady || (this.enabled && this.parked); }

  private get masterLevel() {
    return navigator.maxTouchPoints > 0 ? MOBILE_LEVEL : MASTER_LEVEL;
  }

  // Web Audio is otherwise categorized as ambient on iOS, which can suppress
  // it in silent mode even when the context reports that it is running.
  // Only claim the media audio session while the user has sound enabled.
  private setMediaSession(active: boolean) {
    try {
      const session = (navigator as AudioSessionNavigator).audioSession;
      if (!session || !appleMobile()) return;
      if (active && !this.sessionClaimed) {
        session.type = 'playback';
        this.sessionClaimed = true;
      } else if (!active && this.sessionClaimed) {
        session.type = 'auto';
        this.sessionClaimed = false;
      }
    } catch { /* Audio Session is optional, including in older webviews. */ }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch {}
    if (this.master && this.context) {
      this.master.gain.setValueAtTime(enabled ? this.masterLevel : 0, this.context.currentTime);
    }
    if (enabled) this.unlock();
    else this.pause();
    this.onStateChange();
  }

  // Call on a real native gesture, especially touchend/pointerup on iOS.
  unlock() {
    if (!this.enabled || document.hidden) return;
    try {
      this.setMediaSession(true);
      if (!this.context || this.context.state === 'closed') {
        const AudioCtor = window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        const ctx = new AudioCtor();
        const master = ctx.createGain();
        master.gain.value = this.masterLevel;
        const compressor = ctx.createDynamicsCompressor();
        master.connect(compressor);
        compressor.connect(ctx.destination);
        const noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.65), ctx.sampleRate);
        const samples = noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        this.context = ctx;
        this.master = master;
        this.noiseBuffer = noiseBuffer;
        this.primed = false;
        ctx.onstatechange = () => {
          if (this.context === ctx) {
            if (ctx.state !== 'running') this.primed = false;
            this.flush();
            this.onStateChange();
          }
        };
      }
      const ctx = this.context;
      const wasParked = this.parked;
      this.parked = false;
      this.scheduleIdle();
      // Start a one-frame silent source synchronously within the gesture,
      // in addition to resume(). No looping media and no background audio.
      if (wasParked || !this.primed || ctx.state !== 'running') {
        try {
          const source = ctx.createBufferSource();
          source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
          source.connect(this.master!);
          source.onended = () => source.disconnect();
          source.start(0);
          this.primed = true;
        } catch { /* Still try resume even if priming is unsupported. */ }
      }
      if (wasParked || ctx.state !== 'running') {
        void ctx.resume().then(
          () => { if (this.context === ctx) {
            if (!this.enabled || document.hidden) this.pause();
            else if (this.parked) this.suspendContext();
            else { this.flush(); this.onStateChange(); }
          } },
          () => { if (this.context === ctx) { this.primed = false; this.onStateChange(); } },
        );
      } else this.flush();
      this.onStateChange();
    } catch { /* Unavailable audio must never interrupt gameplay. */ }
  }

  private scheduleIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      // Leave enough time for the longest effect and delayed item sounds.
      this.parked = this.isReady;
      this.primed = false;
      this.setMediaSession(false);
      this.suspendContext();
      this.onStateChange();
    }, AUDIO_IDLE_MS);
  }

  private suspendContext() {
    if (this.context?.state === 'running') {
      try { void this.context.suspend().catch(() => {}); } catch {}
    }
  }

  // Returning from a call, app switch or locked screen can interrupt iOS
  // audio. Drop stale effects and let the next user gesture resume it.
  pause() {
    clearTimeout(this.idleTimer);this.idleTimer = undefined;
    this.parked = false;
    this.pending = [];
    this.primed = false;
    this.setMediaSession(false);
    this.suspendContext();
    this.onStateChange();
  }

  private flush() {
    if (!this.isReady || document.hidden) return;
    const pending = this.pending.splice(0);
    for (const entry of pending) {
      if (Date.now() - entry.at <= MAX_PENDING_AGE) this.render(entry.effect);
    }
  }

  play(effect: SoundEffect) {
    if (!this.enabled || document.hidden) return;
    if (this.isReady) {
      this.flush();
      this.render(effect);
    } else {
      // Phaser can request a sound on touchstart before Safari allows audio
      // on touchend. Keep only a small, fresh queue until playback unlocks.
      const now = Date.now();
      this.pending = this.pending.filter(entry => now - entry.at <= MAX_PENDING_AGE).slice(-3);
      this.pending.push({ effect, at: now });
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
    this.scheduleIdle();
    try {
      const t = this.context!.currentTime + 0.008;
      switch (effect) {
        case 'select': // soft, dry touch click
          this.tone(t, 0.045, 920, 470, 0.16, 'triangle'); break;
        case 'place': // rounded, tactile block lock
          this.tone(t, 0.095, 400, 165, 0.42, 'triangle');
          this.tone(t, 0.035, 1250, 650, 0.12, 'triangle');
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
