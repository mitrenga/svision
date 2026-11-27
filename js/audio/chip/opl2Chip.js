const { OPL2 } = await import('./opl2.js?ver='+window.srcVersion);
// begin code

/**
 * The {@link OPL2} in the shape {@link ChipStream} and the
 * {@link AudioChipHandler} drive a chip by: `new OPL2Chip(clock, sampleRate)`,
 * `write(register, value)`, `render(out, offset, count)`, `reset()`. The
 * model itself keeps the interface the AdLib players use (`render(out,
 * count, gain)`); this is only the adapter, so a script of register writes
 * plays an AdLib the way it plays a POKEY, an AY or a SID.
 *
 * The bus lists both files, the model first:
 * `{chip: 'OPL2Chip', chipSource: ['audio/chip/opl2.js', 'audio/chip/opl2Chip.js']}`.
 * The clock is the card's own and is not taken from the options (the
 * model renders at the chip's 49 716 Hz and resamples).
 *
 * @example
 * var chip = new OPL2Chip(OPL2.CLOCK, 44100);
 * chip.write(0x20, 0x01); chip.write(0x40, 0x10);
 * chip.write(0xA0, 0x98); chip.write(0xB0, 0x31);   // key on
 * var out = new Float32Array(1024);
 * chip.render(out, 0, out.length);
 */
export class OPL2Chip {

  /**
   * @param {number} [clock] - Unused: the card's clock is fixed.
   * @param {number} [sampleRate] - Samples a second the renderer produces (44 100 by default).
   */
  constructor(clock, sampleRate) {
    this.id = 'OPL2Chip';
    this.chip = new OPL2({sampleRate: sampleRate || 44100});
  } // constructor

  /**
   * A register write, as through ports 388h/389h.
   * @param {number} register - 0x00..0xFF.
   * @param {number} value - A byte.
   */
  write(register, value) {
    this.chip.write(register, value);
  } // write

  /** Silences the chip. */
  reset() {
    this.chip.reset();
  } // reset

  /**
   * @param {Float32Array} out - Where the samples go.
   * @param {number} offset - The first index written.
   * @param {number} count - How many samples.
   */
  render(out, offset, count) {
    this.chip.render(out.subarray(offset, offset+count), count);
  } // render

} // OPL2Chip

export default OPL2Chip;
