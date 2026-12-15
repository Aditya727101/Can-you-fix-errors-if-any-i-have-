import { WeaponId } from '../../shared/config/weapons';
import { GameSettings } from '../services/progressionStore';

/**
 * 100% procedural Web Audio API sound synthesizer for Dropzone: Last Survivor.
 * Zero external audio files, zero 404s, clean lifecycle teardown between matches.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private masterVolume = 0.75;
  private musicVolume = 0.4;
  private sfxVolume = 0.85;
  private muted = false;

  private menuMusicTimer: number | null = null;
  private menuStep = 0;
  private ambienceNodes: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  public unlock(): void {
    const ua = (navigator as unknown as { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (!this.ctx && ua && !ua.hasBeenActive) {
      return;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') {
      if (!ua || ua.hasBeenActive) {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public applySettings(settings: Pick<GameSettings, 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'muted'>): void {
    this.masterVolume = settings.masterVolume;
    this.musicVolume = settings.musicVolume;
    this.sfxVolume = settings.sfxVolume;
    this.muted = settings.muted;
    this.applyVolumes();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.02);
    this.musicGain.gain.setTargetAtTime(this.musicVolume, now, 0.04);
  }

  public startMenuMusic(): void {
    this.stopAmbience();
    if (this.menuMusicTimer !== null) return;
    const notes = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];
    this.menuMusicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.musicGain || this.muted) return;
      const now = this.ctx.currentTime;
      const freq = notes[this.menuStep % notes.length];
      this.menuStep++;

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);

      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.16, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.45);
    }, 480);
  }

  public stopMenuMusic(): void {
    if (this.menuMusicTimer !== null) {
      window.clearInterval(this.menuMusicTimer);
      this.menuMusicTimer = null;
    }
  }

  public startGameplayAmbience(): void {
    this.stopMenuMusic();
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || !this.musicGain || this.ambienceNodes) return;

    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.045;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    source.start();

    this.ambienceNodes = { source, gain };
  }

  public stopAmbience(): void {
    if (this.ambienceNodes) {
      try {
        this.ambienceNodes.source.stop();
        this.ambienceNodes.source.disconnect();
        this.ambienceNodes.gain.disconnect();
      } catch {
        // Already stopped
      }
      this.ambienceNodes = null;
    }
  }

  public stopAllLoops(): void {
    this.stopMenuMusic();
    this.stopAmbience();
  }

  public playUiClick(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.045);
    env.gain.setValueAtTime(0.09, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playWeaponShot(weaponId: WeaponId, distanceAttenuation = 1.0): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted || distanceAttenuation <= 0.04) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;
    const vol = Math.min(1, distanceAttenuation);

    // Noise crack layer
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    const nGain = this.ctx.createGain();

    // Punch body oscillator
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();

    let dur = 0.14;
    if (weaponId === 'sniper') {
      dur = 0.34;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100 * pitchJitter, now);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.25);
      nGain.gain.setValueAtTime(0.45 * vol, now);
      oGain.gain.setValueAtTime(0.35 * vol, now);
    } else if (weaponId === 'shotgun') {
      dur = 0.28;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400 * pitchJitter, now);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
      nGain.gain.setValueAtTime(0.5 * vol, now);
      oGain.gain.setValueAtTime(0.4 * vol, now);
    } else if (weaponId === 'smg') {
      dur = 0.085;
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(950 * pitchJitter, now);
      osc.type = 'square';
      osc.frequency.setValueAtTime(240 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.07);
      nGain.gain.setValueAtTime(0.24 * vol, now);
      oGain.gain.setValueAtTime(0.18 * vol, now);
    } else if (weaponId === 'dmr') {
      dur = 0.2;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1350 * pitchJitter, now);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(185 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
      nGain.gain.setValueAtTime(0.36 * vol, now);
      oGain.gain.setValueAtTime(0.28 * vol, now);
    } else if (weaponId === 'pistol') {
      dur = 0.11;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600 * pitchJitter, now);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(270 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);
      nGain.gain.setValueAtTime(0.26 * vol, now);
      oGain.gain.setValueAtTime(0.2 * vol, now);
    } else {
      // Assault rifle
      dur = 0.14;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1250 * pitchJitter, now);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.11);
      nGain.gain.setValueAtTime(0.34 * vol, now);
      oGain.gain.setValueAtTime(0.26 * vol, now);
    }

    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.85);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxGain);

    osc.connect(oGain);
    oGain.connect(this.sfxGain);

    noise.start(now);
    noise.stop(now + dur + 0.02);
    osc.start(now);
    osc.stop(now + dur);
  }

  public playReload(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const clicks = [0, 0.24];
    clicks.forEach((offset, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(idx === 0 ? 480 : 760, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 220 : 1080, now + offset + 0.06);
      env.gain.setValueAtTime(0.11, now + offset);
      env.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.07);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.08);
    });
  }

  public playHitMarker(headshot: boolean, killed: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1480 : 960, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2100 : 540, now + 0.07);
    env.gain.setValueAtTime(headshot ? 0.24 : 0.16, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);

    if (killed) {
      const kOsc = this.ctx.createOscillator();
      const kEnv = this.ctx.createGain();
      kOsc.type = 'triangle';
      kOsc.frequency.setValueAtTime(523.25, now + 0.06);
      kOsc.frequency.setValueAtTime(783.99, now + 0.14);
      kEnv.gain.setValueAtTime(0.22, now + 0.06);
      kEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      kOsc.connect(kEnv);
      kEnv.connect(this.sfxGain);
      kOsc.start(now + 0.06);
      kOsc.stop(now + 0.36);
    }
  }

  public playFootstep(sprint: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = (sprint ? 420 : 300) * (0.9 + Math.random() * 0.2);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(sprint ? 0.09 : 0.055, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    noise.connect(filter);
    filter.connect(env);
    env.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.08);
  }

  public playJump(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.1);
    env.gain.setValueAtTime(0.11, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playPickup(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [587.33, 880];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      env.gain.setValueAtTime(0.14, now + idx * 0.055);
      env.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.13);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.14);
    });
  }

  public playDamageHurt(fromZone: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = fromZone ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(fromZone ? 210 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    env.gain.setValueAtTime(fromZone ? 0.12 : 0.24, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playZoneWarning(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.linearRampToValueAtTime(330, now + 0.35);
    env.gain.setValueAtTime(0.13, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playVictory(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.11);
      env.gain.setValueAtTime(0.2, now + i * 0.11);
      env.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.42);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.45);
    });
  }

  public playDefeat(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [311.13, 277.18, 220];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + i * 0.14);
      env.gain.setValueAtTime(0.13, now + i * 0.14);
      env.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.35);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.38);
    });
  }
}

export const soundEngine = new SoundEngine();
