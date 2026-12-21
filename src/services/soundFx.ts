/**
 * Lightweight optional Web Audio API sound effects for key game events.
 * Zero external audio files required; respects user mute preference.
 */

class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    volume = 0.09,
    delaySec = 0,
  ): void {
    try {
      const ctx = this.getContext();
      if (!ctx) return;

      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore audio playback errors in restricted mobile WebViews
    }
  }

  public playRoundStart(): void {
    this.playTone(440, 0.14, 'triangle', 0.09, 0);
    this.playTone(554.37, 0.14, 'triangle', 0.09, 0.1);
    this.playTone(659.25, 0.24, 'triangle', 0.1, 0.2);
  }

  public playAutobusBuzzer(): void {
    // Classic playful two-tone transit chime
    this.playTone(587.33, 0.18, 'sawtooth', 0.07, 0);
    this.playTone(440, 0.34, 'sawtooth', 0.07, 0.16);
  }

  public playTickWarning(): void {
    this.playTone(880, 0.06, 'sine', 0.05, 0);
  }

  public playVoteClick(approved: boolean): void {
    this.playTone(approved ? 660 : 330, 0.08, 'triangle', 0.06, 0);
  }

  public playLetterSpinTick(stepIndex: number): void {
    const baseFreq = 320 + Math.min(14, stepIndex) * 24;
    this.playTone(baseFreq, 0.045, 'triangle', 0.045, 0);
  }

  public playLetterReveal(): void {
    this.playTone(523.25, 0.12, 'triangle', 0.09, 0);
    this.playTone(783.99, 0.24, 'triangle', 0.1, 0.09);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.22, 'triangle', 0.09, idx * 0.11);
    });
  }

  public playChallengeAlert(): void {
    this.playTone(587.33, 0.12, 'triangle', 0.1, 0);
    this.playTone(783.99, 0.12, 'triangle', 0.1, 0.11);
    this.playTone(1046.5, 0.28, 'triangle', 0.11, 0.22);
  }

  public playChallengeWin(): void {
    this.playTone(659.25, 0.14, 'triangle', 0.1, 0);
    this.playTone(880, 0.14, 'triangle', 0.1, 0.1);
    this.playTone(1174.66, 0.3, 'triangle', 0.11, 0.2);
  }
}

export const soundFx = new SoundEffects();
