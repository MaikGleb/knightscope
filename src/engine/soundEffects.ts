/**
 * Tactile, zero-asset Web Audio chess sound synthesizer.
 * Produces crisp wooden piece clacks, captures, checks, castles, and game-end chimes
 * without loading external audio files.
 */
class ChessSoundEngine {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playWoodTap(timeOffset: number, freq: number, gainPeak: number, duration = 0.065) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + timeOffset;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.42, now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  public playMove() {
    this.playWoodTap(0, 290, 0.16, 0.055);
  }

  public playCapture() {
    this.playWoodTap(0, 220, 0.24, 0.075);
    this.playWoodTap(0.015, 130, 0.14, 0.06);
  }

  public playCastle() {
    this.playWoodTap(0, 280, 0.15, 0.05);
    this.playWoodTap(0.09, 320, 0.15, 0.05);
  }

  public playCheck() {
    const ctx = this.getContext();
    if (!ctx) return;
    this.playWoodTap(0, 310, 0.16, 0.05);
    const now = ctx.currentTime + 0.03;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playGameOver() {
    const ctx = this.getContext();
    if (!ctx) return;
    [392, 493.88, 587.33].forEach((freq, i) => {
      const now = ctx.currentTime + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    });
  }
}

export const soundEngine = new ChessSoundEngine();
