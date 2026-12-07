// begin code

/**
 * The **beeper of a ZX Spectrum** as a chip for {@link ChipStream}: one bit
 * of a port and a speaker behind it. A program makes sound by writing port
 * `$FE` in a loop it times itself, so the "register writes" of this chip
 * are those writes, each placed where the program made it (in T states of
 * its frame), and the output is the level the last one left.
 *
 * It is the stream form of what the pulse handlers
 * ({@link AudioWorkletHandler}) play from a prepared list of pulse lengths:
 * a game whose sound is **part of its main loop** — a burst of pulses a
 * few times a pass, for as long as the game runs (Penetrator) — has no
 * list to prepare, and one `playSound` a burst would be at the mercy of
 * the timers. Here the worker reports the writes of a pass and the audio
 * thread keeps their spacing.
 *
 *  - **register**: any; the value is the byte written to port `$FE`. Bit 4
 *    is the speaker (`mask` in the options says otherwise — the MIC bit 3
 *    of the tape output is quieter on the machine and is left out).
 *  - **output**: 0 or 1, unipolar like the AY's (the DC is the handler's
 *    business). An edge is placed by the stream on a whole sample, as the
 *    pulse handlers place theirs.
 *
 * Deliberately free of the DOM: the same class renders in a worklet and
 * under Node (R-001). `clock` is taken for the sake of the common
 * constructor of the chips and not used: the stream does the timing.
 *
 * @example
 * var stream = new ChipStream(new Beeper(Beeper.CLOCK_ZX48, 44100), 44100, {rate: 50, lines: 69888});
 * stream.frame(1, [[0, 0, 0x10], [3500, 0, 0x00]]);   // a pulse of one millisecond
 */
export class Beeper {

  /** The clock of the Z80 in a ZX Spectrum 48K, T states a second. */
  static get CLOCK_ZX48() { return 3500000; }

  /** The clock of the Z80 in a ZX Spectrum 128K. */
  static get CLOCK_ZX128() { return 3546900; }

  /** Bit 4 of port `$FE`: the speaker. */
  static get SPEAKER() { return 0x10; }

  /**
   * @param {number} [clock] - T states a second (not used: the stream times the writes).
   * @param {number} [sampleRate] - Samples a second the renderer produces (44 100 by default).
   * @param {Object} [options] - `mask`: the bits of the written byte that move the speaker (`$10`).
   */
  constructor(clock, sampleRate, options) {
    this.id = 'Beeper';
    this.clock = clock || Beeper.CLOCK_ZX48;
    this.sampleRate = sampleRate || 44100;
    this.mask = (options && options.mask) ? options.mask : Beeper.SPEAKER;
    this.level = 0;
  } // constructor

  /**
   * A write of port `$FE`.
   * @param {number} register - Not used.
   * @param {number} value - The byte written.
   */
  write(register, value) {
    this.level = (value & this.mask) ? 1 : 0;
  } // write

  /** The speaker at rest. */
  reset() {
    this.level = 0;
  } // reset

  /**
   * Renders samples: the level the last write left.
   * @param {Float32Array} out - Where the samples go.
   * @param {number} offset - The first index written.
   * @param {number} count - How many samples.
   */
  render(out, offset, count) {
    out.fill(this.level, offset, offset+count);
  } // render

} // Beeper

export default Beeper;
