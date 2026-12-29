import type { SimEvent } from './types';

/**
 * Lightweight procedural Web Audio API sound effects synthesizer.
 * Zero external audio assets required.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastHitTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public handleEvents(events: SimEvent[]): void {
    if (this.muted || events.length === 0) return;
    this.unlock();
    if (!this.ctx) return;

    for (const ev of events) {
      switch (ev.type) {
        case 'deploy':
          this.playDeploy();
          break;
        case 'hit': {
          const now = this.ctx.currentTime;
          if (now - this.lastHitTime > 0.065) {
            this.lastHitTime = now;
            this.playHit();
          }
          break;
        }
        case 'spell_cast':
          this.playSpellCast();
          break;
        case 'spell_impact':
          this.playBoom(0.32);
          break;
        case 'tower_down':
          this.playTowerCollapse();
          break;
        case 'king_wake':
          this.playKingWake();
          break;
        case 'overtime':
          this.playOvertime();
          break;
        case 'game_end':
          this.playFanfare(ev.result === 'player_win');
          break;
        case 'ko':
          this.playPop();
          break;
        case 'charge_hit':
          this.playTone(220, 560, 0.14, 'sawtooth', 0.14);
          this.playBoom(0.2);
          break;
        case 'summon':
          this.playTone(360, 720, 0.14, 'triangle', 0.09);
          this.playTone(540, 880, 0.12, 'sine', 0.07, 0.06);
          break;
        case 'transform':
          this.playTone(180, 520, 0.25, 'sawtooth', 0.14);
          this.playBoom(0.26);
          break;
      }
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playDeploy(): void {
    this.playTone(260, 520, 0.11, 'triangle', 0.14);
    this.playTone(390, 620, 0.09, 'sine', 0.08, 0.03);
  }

  private playHit(): void {
    this.playTone(170, 72, 0.08, 'square', 0.045);
  }

  private playPop(): void {
    this.playTone(420, 180, 0.07, 'sine', 0.055);
  }

  private playSpellCast(): void {
    this.playTone(620, 180, 0.35, 'sawtooth', 0.07);
  }

  private playBoom(volume = 0.28): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Low punch
    this.playTone(135, 34, 0.34, 'triangle', volume);
    // Filtered noise burst
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.28);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.26);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume * 0.65, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
  }

  private playTowerCollapse(): void {
    this.playBoom(0.36);
    this.playTone(220, 60, 0.45, 'sawtooth', 0.12, 0.05);
  }

  private playKingWake(): void {
    this.playTone(330, 660, 0.18, 'triangle', 0.14);
    this.playTone(495, 740, 0.2, 'triangle', 0.12, 0.09);
  }

  private playOvertime(): void {
    this.playTone(440, 440, 0.12, 'square', 0.08, 0);
    this.playTone(554, 554, 0.12, 'square', 0.08, 0.14);
    this.playTone(659, 659, 0.22, 'square', 0.09, 0.28);
  }

  private playFanfare(win: boolean): void {
    if (win) {
      this.playTone(523, 523, 0.14, 'triangle', 0.14, 0.0);
      this.playTone(659, 659, 0.14, 'triangle', 0.14, 0.12);
      this.playTone(784, 784, 0.16, 'triangle', 0.14, 0.24);
      this.playTone(1046, 1046, 0.4, 'triangle', 0.16, 0.36);
    } else {
      this.playTone(392, 370, 0.2, 'sawtooth', 0.09, 0.0);
      this.playTone(330, 311, 0.22, 'sawtooth', 0.09, 0.18);
      this.playTone(262, 196, 0.42, 'sawtooth', 0.1, 0.36);
    }
  }
}

export const soundEngine = new SoundEngine();
