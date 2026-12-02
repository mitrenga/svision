const { AbstractInstrument } = await import('./abstractInstrument.js?ver='+window.srcVersion);
// begin code

/**
 * An instrument that plays a **recorded sound** instead of synthesizing one:
 * every note of its track is the sample, started on the note's time. For the
 * voices of a score no oscillator comes close to — a drum cut from a
 * recording, a tone with a movement of its own — next to the synthesized
 * ones, in the same score, on the same clock, through the same filter, pan
 * and effect sends (`AbstractInstrument`).
 *
 * Descriptor (besides the base class's `filter`, `pan`, `level` and sends):
 *   {
 *     class: 'SampleInstrument',
 *     sample: {samples: Float32Array, sampleRate: 22050},  // a PCMSample will do; one with an `audioBuffer` plays that
 *     gain: 1,          // the level the sample is played at (1 = as recorded)
 *     offset: 0,        // where in the sample the sound starts, in seconds, and
 *     length: 2.4,      // how long it is: the instrument is then that **part** of a longer recording (many instruments may share one buffer); without them the whole sample
 *     baseHz: 415.3,    // the pitch the sample is at: a note's pitch then retunes it (by the playback rate, so its length changes too); without it every note plays the sample as it is
 *     gate: false,      // true cuts the sample where the note ends, over `env.release` seconds (0.03); false lets it ring out whatever the note's length
 *     env: {release: 0.03}
 *   }
 * The buffer is at the sample's own rate; the context resamples it.
 */
export class SampleInstrument extends AbstractInstrument {

  /**
   * @param {AudioContext} ctx - The shared AudioContext.
   * @param {AudioNode} output - The node this instrument feeds into.
   * @param {Object} descriptor - The instrument descriptor (see class docs).
   */
  constructor(ctx, output, descriptor) {
    super(ctx, output, descriptor);
    this.gainLevel = ('gain' in descriptor) ? descriptor.gain : 1;
    this.baseHz = descriptor.baseHz || 0;
    this.gate = descriptor.gate === true;
    this.offset = descriptor.offset || 0;
    this.length = descriptor.length || 0;
    this.release = (descriptor.env && 'release' in descriptor.env) ? descriptor.env.release : 0.03;
    this.buffer = null;
    var sample = descriptor.sample;
    if (sample && sample.audioBuffer) {
      this.buffer = sample.audioBuffer;
    } else if (sample && sample.samples && sample.samples.length > 0) {
      this.buffer = ctx.createBuffer(1, sample.samples.length, sample.sampleRate);
      this.buffer.getChannelData(0).set(sample.samples);
    }
  } // constructor

  /**
   * Plays the sample once.
   * @param {number} time - Start time on the AudioContext clock.
   * @param {number|string} pitch - With `baseHz`, the pitch the sample is retuned to; ignored without.
   * @param {number} duration - The note's length in seconds; only a gated instrument minds it.
   * @param {number} [vol] - Per-note volume multiplier 0..1.
   * @returns {void}
   */
  play(time, pitch, duration, vol) {
    if (this.buffer === null) {
      return;
    }
    const level = this.gainLevel * ((vol == null) ? 1 : vol);
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    if (this.baseHz > 0 && pitch != null) {
      source.playbackRate.value = this.resolvePitch(pitch) / this.baseHz;
    }
    const gain = this.ctx.createGain();
    // from 0, as the envelopes start: a source may emit a sample a frame early
    gain.gain.value = 0.0;
    gain.gain.setValueAtTime(level, time);
    source.connect(gain);
    gain.connect(this.input);
    // actively prune the finished note's subgraph (see OscillatorInstrument)
    source.onended = () => {
      gain.disconnect();
    };
    if (this.offset > 0 || this.length > 0) {
      source.start(time, this.offset, (this.length > 0) ? this.length : undefined);
    } else {
      source.start(time);
    }
    if (this.gate) {
      const end = time + Math.max(0.001, duration);
      gain.gain.setValueAtTime(level, end);
      gain.gain.linearRampToValueAtTime(0.0, end + this.release);
      source.stop(end + this.release);
    }
  } // play

} // SampleInstrument
