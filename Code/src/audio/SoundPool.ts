const DEFAULT_MUSIC_ID = 'zone1_marimba';

// Warm Zone 1 felt-marimba pentatonic pattern (Hz): C4, D4, E4, G4, A4, C5, D5, E5
const MARIMBA_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
const MARIMBA_PATTERN = [0, 2, 3, 5, 4, 3, 2, 1, 0, 3, 5, 7, 5, 4, 3, 2];
const BASS_PATTERN = [130.81, 130.81, 174.61, 146.83];

/**
 * Lazy-unlocked WebAudio SoundPool for TENFOLD acoustic toy-box SFX & Zone 1 marimba music.
 * Loads `./assets/audio/<id>.ogg` buffers with instant procedural acoustic foley fallback.
 */
export class SoundPool {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loadingIds = new Set<string>();
  private readonly failedIds = new Set<string>();

  private muted = false;
  private musicActive = false;
  private currentMusicId = DEFAULT_MUSIC_ID;
  private musicSource: AudioBufferSourceNode | null = null;
  private synthMusicTimer: ReturnType<typeof setInterval> | null = null;
  private synthStep = 0;

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore autoplay rejection until next user gesture
      });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
    if (muted) {
      this.stopSynthLoop();
    } else if (this.musicActive && !this.musicSource) {
      this.startSynthLoop();
    }
  }

  public preload(sfxIds: string[]): void {
    for (let i = 0; i < sfxIds.length; i += 1) {
      const id = sfxIds[i];
      if (id) {
        this.loadBuffer(id);
      }
    }
  }

  public play(sfxId: string, volume: number = 0.75): void {
    if (this.muted || !sfxId) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const clampedVol = Math.max(0, Math.min(1.5, volume));
    const decoded = this.buffers.get(sfxId);
    if (decoded) {
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      const gain = ctx.createGain();
      gain.gain.value = clampedVol;
      src.connect(gain);
      gain.connect(this.masterGain);
      src.start();
      return;
    }

    // Trigger async load for next playback & immediately play crisp procedural foley
    this.loadBuffer(sfxId);
    this.playProceduralSfx(ctx, sfxId, clampedVol);
  }

  public startMusic(trackId: string = DEFAULT_MUSIC_ID): void {
    this.currentMusicId = trackId || DEFAULT_MUSIC_ID;
    this.musicActive = true;

    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain) {
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const existing = this.buffers.get(this.currentMusicId);
    if (existing) {
      this.startBufferMusic(ctx, existing);
      return;
    }

    // Start warm procedural marimba immediately and switch to .ogg if/when it decodes
    if (!this.muted) {
      this.startSynthLoop();
    }
    this.loadBuffer(this.currentMusicId, (buffer) => {
      if (this.musicActive && this.currentMusicId === trackId && this.ctx) {
        this.stopSynthLoop();
        this.startBufferMusic(this.ctx, buffer);
      }
    });
  }

  public stopMusic(): void {
    this.musicActive = false;
    this.stopSynthLoop();
    if (this.musicSource) {
      try {
        this.musicSource.stop();
        this.musicSource.disconnect();
      } catch {
        // Already stopped
      }
      this.musicSource = null;
    }
  }

  public dispose(): void {
    this.stopMusic();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.noiseBuffer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(ctx.destination);

      const music = ctx.createGain();
      music.gain.value = 0.24;
      music.connect(master);

      this.ctx = ctx;
      this.masterGain = master;
      this.musicGain = music;
      return ctx;
    } catch {
      return null;
    }
  }

  private loadBuffer(id: string, onLoaded?: (buffer: AudioBuffer) => void): void {
    if (this.buffers.has(id) || this.loadingIds.has(id) || this.failedIds.has(id)) {
      return;
    }
    if (typeof fetch !== 'function') {
      this.failedIds.add(id);
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    this.loadingIds.add(id);
    fetch(`./assets/audio/${id}.ogg`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.loadingIds.delete(id);
        this.buffers.set(id, decoded);
        if (onLoaded) {
          onLoaded(decoded);
        }
      })
      .catch(() => {
        this.loadingIds.delete(id);
        this.failedIds.add(id);
      });
  }

  private startBufferMusic(ctx: AudioContext, buffer: AudioBuffer): void {
    if (!this.musicGain) return;
    if (this.musicSource) {
      try {
        this.musicSource.stop();
        this.musicSource.disconnect();
      } catch {
        // Ignore
      }
      this.musicSource = null;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(this.musicGain);
    src.start();
    this.musicSource = src;
  }

  private startSynthLoop(): void {
    if (this.synthMusicTimer !== null) {
      return;
    }
    // ~104 BPM eighth-note cozy felt marimba loop
    this.synthMusicTimer = setInterval(() => {
      if (!this.musicActive || this.muted || !this.ctx || !this.musicGain) {
        return;
      }
      if (this.ctx.state !== 'running') {
        return;
      }

      const now = this.ctx.currentTime;
      const step = this.synthStep % MARIMBA_PATTERN.length;
      const noteFreq = MARIMBA_SCALE[MARIMBA_PATTERN[step]];
      this.triggerMarimbaNote(this.ctx, this.musicGain, noteFreq, now, 0.24, 0.26);

      // Gentle warm bass pulse on every 4th beat
      if (step % 4 === 0) {
        const bassFreq = BASS_PATTERN[(step / 4) % BASS_PATTERN.length];
        this.triggerMarimbaNote(this.ctx, this.musicGain, bassFreq, now, 0.2, 0.42);
      }

      this.synthStep += 1;
    }, 288);
  }

  private stopSynthLoop(): void {
    if (this.synthMusicTimer !== null) {
      clearInterval(this.synthMusicTimer);
      this.synthMusicTimer = null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private playProceduralSfx(ctx: AudioContext, sfxId: string, volume: number): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const out = this.masterGain;

    switch (sfxId) {
      case 'block_snap':
      case 'ui_click': {
        // Crisp wooden magnetic snap
        this.triggerWoodTap(ctx, out, 740, now, volume * 0.45, 0.055);
        this.triggerWoodTap(ctx, out, 1180, now + 0.012, volume * 0.3, 0.04);
        break;
      }
      case 'cardstock_fold':
      case 'paper_flip': {
        // Crisp cardstock fold swoosh + snap
        this.triggerNoiseBurst(ctx, out, now, 0.085, 1900, 1.4, volume * 0.38);
        this.triggerWoodTap(ctx, out, 520, now + 0.04, volume * 0.22, 0.045);
        break;
      }
      case 'domino_clack':
      case 'knockback': {
        // Twin sharp bakelite domino clacks
        this.triggerWoodTap(ctx, out, 1420, now, volume * 0.42, 0.04);
        this.triggerWoodTap(ctx, out, 1960, now + 0.055, volume * 0.38, 0.045);
        break;
      }
      case 'split_flap_tick':
      case 'latch_tick': {
        // Vintage split-flap mechanical click
        this.triggerNoiseBurst(ctx, out, now, 0.025, 3200, 2.5, volume * 0.32);
        this.triggerWoodTap(ctx, out, 460, now, volume * 0.25, 0.028);
        break;
      }
      case 'tape_zip': {
        // Rising steel carpenter tape zip
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(1480, now + 0.14);
        gain.gain.setValueAtTime(volume * 0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(out);
        osc.start(now);
        osc.stop(now + 0.16);
        break;
      }
      case 'bullseye_chime':
      case 'exact_zero_stamp':
      case 'latch_success': {
        // Warm felt-marimba major triad chime + sparkle overtone
        this.triggerMarimbaNote(ctx, out, 523.25, now, volume * 0.4, 0.22);
        this.triggerMarimbaNote(ctx, out, 659.25, now + 0.065, volume * 0.42, 0.24);
        this.triggerMarimbaNote(ctx, out, 783.99, now + 0.13, volume * 0.46, 0.32);
        this.triggerMarimbaNote(ctx, out, 1046.5, now + 0.195, volume * 0.36, 0.36);
        break;
      }
      case 'ten_forge': {
        // Golden Base-10 weld clunk + rising chord
        this.triggerWoodTap(ctx, out, 420, now, volume * 0.45, 0.07);
        this.triggerMarimbaNote(ctx, out, 440, now + 0.03, volume * 0.36, 0.3);
        this.triggerMarimbaNote(ctx, out, 554.37, now + 0.07, volume * 0.36, 0.3);
        this.triggerMarimbaNote(ctx, out, 659.25, now + 0.11, volume * 0.4, 0.36);
        break;
      }
      case 'bridge_unfold': {
        // Cascading wooden 1..10 ruler xylophone unfold
        for (let n = 0; n < 6; n += 1) {
          this.triggerMarimbaNote(
            ctx,
            out,
            MARIMBA_SCALE[n],
            now + n * 0.048,
            volume * 0.34,
            0.16
          );
        }
        break;
      }
      case 'gachapon_crank': {
        // Plastic ratchet clicks + capsule drop pop
        this.triggerWoodTap(ctx, out, 900, now, volume * 0.3, 0.025);
        this.triggerWoodTap(ctx, out, 1020, now + 0.07, volume * 0.3, 0.025);
        this.triggerWoodTap(ctx, out, 1180, now + 0.14, volume * 0.34, 0.03);
        this.triggerMarimbaNote(ctx, out, 698.46, now + 0.22, volume * 0.38, 0.2);
        break;
      }
      case 'latch_fail':
      case 'error': {
        // Soft low cardboard thud (never harsh!)
        this.triggerWoodTap(ctx, out, 195, now, volume * 0.4, 0.12);
        this.triggerWoodTap(ctx, out, 155, now + 0.06, volume * 0.35, 0.14);
        break;
      }
      default: {
        // Default crisp tactile wooden block tap
        this.triggerWoodTap(ctx, out, 680, now, volume * 0.36, 0.055);
        break;
      }
    }
  }

  private triggerWoodTap(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    peakGain: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.68, startTime + duration);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private triggerMarimbaNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    peakGain: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();
    const overGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 4, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    overGain.gain.setValueAtTime(0.001, startTime);
    overGain.gain.linearRampToValueAtTime(peakGain * 0.18, startTime + 0.005);
    overGain.gain.exponentialRampToValueAtTime(0.001, startTime + duration * 0.25);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(dest);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.02);
    overtone.stop(startTime + duration * 0.3 + 0.02);
  }

  private triggerNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    duration: number,
    centerFreq: number,
    q: number,
    peakGain: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }
}
