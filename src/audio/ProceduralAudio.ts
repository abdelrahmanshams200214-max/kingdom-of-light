import { RETENTION_CONFIG } from '../config/balance';
import type { AudioMode, GameSettings } from '../types/gameTypes';

const INNOCENT_MAJOR_HZ = [349.23, 440.0, 523.25, 659.25, 698.46, 523.25, 440.0, 392.0];
const CURSED_MINOR_HZ = [293.66, 349.23, 440.0, 466.16, 554.37, 440.0, 392.0, 329.63];

export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private mutedSfx: boolean;
  private mutedMusic: boolean;
  private currentMode: AudioMode = 'innocent_major';
  private tempoMultiplier = 1.0;
  private droneVolume = 0;

  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private noteIndex = 0;
  private musicPlaying = false;
  private pausedByVisibility = false;

  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;
  private windLfo: OscillatorNode | null = null;

  constructor(settings?: Partial<Pick<GameSettings, 'mutedSfx' | 'mutedMusic'>>) {
    this.mutedSfx = Boolean(settings?.mutedSfx);
    this.mutedMusic = Boolean(settings?.mutedMusic);
  }

  public isMutedSfx(): boolean {
    return this.mutedSfx;
  }

  public isMutedMusic(): boolean {
    return this.mutedMusic;
  }

  public isAllMuted(): boolean {
    return this.mutedSfx && this.mutedMusic;
  }

  public setMuteSfx(muted: boolean): void {
    this.mutedSfx = muted;
  }

  public setMuteMusic(muted: boolean): void {
    this.mutedMusic = muted;
    if (muted) {
      this.stopMusicNodesOnly();
    } else if (this.musicPlaying && !this.pausedByVisibility) {
      this.startActiveMusicLayer();
    }
  }

  public setAllMuted(muted: boolean): void {
    this.setMuteSfx(muted);
    this.setMuteMusic(muted);
  }

  public unlock(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore browser autoplay rejection until user gesture
      });
    }
    return true;
  }

  public setMusicMode(mode: AudioMode, tempoMultiplier = 1.0, droneVolume = 0): void {
    this.currentMode = mode;
    this.tempoMultiplier = Math.max(0.4, Math.min(2.0, tempoMultiplier));
    this.droneVolume = Math.max(0, Math.min(0.35, droneVolume));

    if (this.musicPlaying && !this.mutedMusic && !this.pausedByVisibility) {
      this.stopMusicNodesOnly();
      this.startActiveMusicLayer();
    }
  }

  public startMusic(): void {
    this.musicPlaying = true;
    this.unlock();
    if (!this.mutedMusic && !this.pausedByVisibility) {
      this.stopMusicNodesOnly();
      this.startActiveMusicLayer();
    }
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    this.stopMusicNodesOnly();
  }

  public pauseForVisibility(): void {
    this.pausedByVisibility = true;
    this.stopMusicNodesOnly();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public resumeFromVisibility(): void {
    this.pausedByVisibility = false;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.musicPlaying && !this.mutedMusic) {
      this.stopMusicNodesOnly();
      this.startActiveMusicLayer();
    }
  }

  public stopAll(): void {
    this.musicPlaying = false;
    this.stopMusicNodesOnly();
  }

  public hasActiveContext(): boolean {
    return this.ctx !== null && this.ctx.state !== 'closed';
  }

  public async destroy(): Promise<void> {
    this.stopAll();
    const currentCtx = this.ctx;
    this.ctx = null;
    if (currentCtx && currentCtx.state !== 'closed') {
      await currentCtx.close().catch(() => {});
    }
  }

  public playUiClick(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playMatchPop(comboStep = 1): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const detune = Math.min(
      Math.max(0, comboStep - 1) * RETENTION_CONFIG.pitchEscalationCents,
      RETENTION_CONFIG.maxPitchDetuneCents
    );

    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    osc.detune.setValueAtTime(detune, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(1046.5, now);
    overtone.detune.setValueAtTime(detune, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    overtone.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 0.24);
    overtone.stop(now + 0.24);
  }

  public playAmplifyChord(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  public playCancelFizzle(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.35);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.32);
    filter.Q.setValueAtTime(2.2, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.35);
  }

  public playFreezeChime(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [1567.98, 2349.32].forEach((freq, i) => {
      const start = now + i * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.1, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.5);
    });
  }

  public playBloodCrack(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Sharp glass fracture burst
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.14);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.13);

    // Deep heart thump
    const sub = ctx.createOscillator();
    const sGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(84, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.28);
    sGain.gain.setValueAtTime(0.22, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sub.connect(sGain);
    sGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.31);
  }

  /**
   * Quiet horror Hit 1 for w1_l3: dimmed off-key music-box note + soft leaf/paper rustle (NO jumpscare).
   */
  public playQuietCrackHit1(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(392.0, now);
    osc.frequency.linearRampToValueAtTime(369.99, now + 0.34); // gentle half-step slip

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  /**
   * Quiet horror Hit 2 for w1_l3: crystalline stillness + muffled breath hush beneath the stone (low gain).
   */
  public playQuietHushHit2(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.45);

    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(720, now);
    lp.frequency.exponentialRampToValueAtTime(320, now + 0.4);
    lp.Q.setValueAtTime(2.0, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.09, now + 0.06);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

    src.connect(lp);
    lp.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.46);
  }

  /**
   * Subtle lone heartbeat pulse for w1_l5 breather_reward transition (calm eerie stillness, no explosion).
   */
  public playQuietHeartbeatPulse(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [0, 0.24].forEach((offset, idx) => {
      const start = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 56 : 46, start);
      osc.frequency.exponentialRampToValueAtTime(34, start + 0.18);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.1 : 0.075, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  public playCurseScrape(): void {
    if (this.mutedSfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Softened eerie stone-unsealing hush (no loud harsh jumpscare spike)
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.48);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.42);
    bp.Q.setValueAtTime(3.0, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.48);

    // Delayed quiet 45Hz deep seal pulse after silence gap
    const pulseStart = now + 0.5;
    const osc = ctx.createOscillator();
    const pGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(45, pulseStart);
    pGain.gain.setValueAtTime(0.001, pulseStart);
    pGain.gain.linearRampToValueAtTime(0.14, pulseStart + 0.06);
    pGain.gain.exponentialRampToValueAtTime(0.001, pulseStart + 0.6);
    osc.connect(pGain);
    pGain.connect(ctx.destination);
    osc.start(pulseStart);
    osc.stop(pulseStart + 0.62);
  }

  public playWindEmpty(): void {
    this.setMusicMode('wind_empty', 1.0, 0);
    this.startMusic();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  private startActiveMusicLayer(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.currentMode === 'wind_empty') {
      this.startWindLoop(ctx);
      return;
    }

    this.startMusicBoxLoop(ctx);
    if (this.droneVolume > 0.001) {
      this.startLowDrone(ctx);
    }
  }

  private startMusicBoxLoop(ctx: AudioContext): void {
    const scale = this.currentMode === 'innocent_major' ? INNOCENT_MAJOR_HZ : CURSED_MINOR_HZ;
    const stepMs = Math.max(240, Math.round(520 / this.tempoMultiplier));

    const playNextNote = () => {
      if (this.mutedMusic || this.pausedByVisibility || !this.musicPlaying) return;
      if (ctx.state !== 'running') return;

      const freq = scale[this.noteIndex % scale.length];
      this.noteIndex += 1;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      harmonic.type = 'sine';
      harmonic.frequency.setValueAtTime(freq * 2, now);

      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.25, now);

      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.56);

      osc.connect(gain);
      harmonic.connect(hGain);
      hGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      harmonic.start(now);
      osc.stop(now + 0.58);
      harmonic.stop(now + 0.58);
    };

    playNextNote();
    this.musicTimer = setInterval(playNextNote, stepMs);
  }

  private startLowDrone(ctx: AudioContext): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(55, ctx.currentTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(125, ctx.currentTime);

    gain.gain.setValueAtTime(this.droneVolume * 0.22, ctx.currentTime);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start();

    this.droneOsc = osc;
    this.droneGain = gain;
  }

  private startWindLoop(ctx: AudioContext): void {
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 3.0);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, ctx.currentTime);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(0.16, ctx.currentTime);
    lfoGain.gain.setValueAtTime(160, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, ctx.currentTime);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start();
    lfo.start();

    this.windSource = src;
    this.windGain = gain;
    this.windLfo = lfo;
  }

  private stopMusicNodesOnly(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }

    if (this.droneOsc) {
      try {
        this.droneOsc.stop();
        this.droneOsc.disconnect();
      } catch {
        // Ignore already stopped oscillator
      }
      this.droneOsc = null;
    }
    if (this.droneGain) {
      this.droneGain.disconnect();
      this.droneGain = null;
    }

    if (this.windSource) {
      try {
        this.windSource.stop();
        this.windSource.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.windSource = null;
    }
    if (this.windLfo) {
      try {
        this.windLfo.stop();
        this.windLfo.disconnect();
      } catch {
        // Ignore already stopped LFO
      }
      this.windLfo = null;
    }
    if (this.windGain) {
      this.windGain.disconnect();
      this.windGain = null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
