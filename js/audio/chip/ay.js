// begin code

/**
 * General Instrument **AY-3-8910 / 8912** (and Yamaha's YM2149, its
 * pin-compatible twin) — the programmable sound generator of the ZX
 * Spectrum 128, the Amstrad CPC, the MSX and the Atari ST: three square
 * wave channels, one noise generator that any of them can mix in, and one
 * envelope generator that any of them can take its volume from.
 *
 * ## The interface
 *
 * Registers, as the program wrote them (on a Spectrum 128 the number goes
 * to port `$FFFD` and the value to `$BFFD`):
 *
 * | register | what it is |
 * |---|---|
 * | 0, 1 (2, 3 / 4, 5) | the 12-bit tone period of channel A (B / C): low byte, high nibble |
 * | 6 | the 5-bit noise period |
 * | 7 | the mixer: bits 0-2 **disable** the tone of A, B, C, bits 3-5 disable the noise in A, B, C |
 * | 8 (9 / 10) | the amplitude of A (B / C): bits 0-3 the level, bit 4 take the envelope instead |
 * | 11, 12 | the 16-bit envelope period |
 * | 13 | the envelope shape: bit 3 continue, 2 attack, 1 alternate, 0 hold; a write restarts the envelope |
 *
 * The two I/O ports (14, 15) are not a sound matter and are not here.
 *
 * ## The model
 *
 *  - **clock**: the chip divides its clock by 8 first — 1 773 400 Hz on a
 *    Spectrum 128, 1 000 000 on a CPC, 2 000 000 on an Atari ST, 1 789 772
 *    on an MSX — and everything below counts those **ticks**.
 *  - **tone**: a channel's counter counts up to its period and flips the
 *    output, so **f = clock / (16 · period)**. A period of 0 counts as 1.
 *    The counter is compared with the register as it is now, so a shorter
 *    period takes effect at once, as on the chip.
 *  - **noise**: a 17-bit shift register (taps 0 and 3) stepped every
 *    `2 · period` ticks — clock / (16 · period) shifts a second.
 *  - **mixer**: a channel is high when `(tone | tone disabled) & (noise |
 *    noise disabled)`. With both disabled the channel is a steady level,
 *    which is how a program plays samples through the amplitude register.
 *  - **envelope**: a counter stepping every `2 · period` ticks through 16
 *    levels a ramp (the AY's; the YM2149 has 32 — `steps` in the options),
 *    one ramp taking `256 · period` clocks. The four bits of the shape make
 *    the ten forms of the datasheet: one ramp and silence (or hold), or
 *    saws and triangles for ever.
 *  - **levels**: the 16 amplitude levels are logarithmic, about 3 dB a
 *    step; the table is the measured one of the AY-3-8910 that emulators of
 *    the Spectrum use. The three channels are summed and divided by three,
 *    so one channel at 15 is a third of full scale and the output is
 *    0..1, unipolar like the chip's pin (the DC is the board's capacitor's
 *    business, or the handler's).
 *  - **time**: tick by tick — five and a bit to a sample at 44.1 kHz — and a
 *    sample is the mean level over the ticks and the fraction of a tick it
 *    covers, a box filter that takes the edge off the aliasing.
 *
 * Deliberately free of the DOM: the same class renders in a worker, in a
 * worklet and under Node, so a tool prints the samples the player hears
 * (R-001). It is a chip for {@link ChipStream}: `write(register, value)`,
 * `render(out, offset, count)`, `reset()`.
 *
 * @example
 * var chip = new AY(AY.CLOCK_ZX128, 44100);
 * chip.write(0, 0xFC); chip.write(1, 0x00);      // channel A: 440 Hz
 * chip.write(7, 0x3E);                           // tone A on, everything else off
 * chip.write(8, 0x0F);                           // full level
 * var out = new Float32Array(4410);
 * chip.render(out, 0, out.length);
 */
export class AY {

  /** The clock of the AY in a ZX Spectrum 128 (half the CPU's 3 546 900 Hz). */
  static get CLOCK_ZX128() { return 1773400; }

  /** The clock in an Amstrad CPC. */
  static get CLOCK_CPC() { return 1000000; }

  /** The clock of the YM2149 in an Atari ST. */
  static get CLOCK_ST() { return 2000000; }

  /**
   * The output of the 16 amplitude levels, 0..1: the measured levels of an
   * AY-3-8910 (about 3 dB a step, level 0 silent).
   * @returns {Array<number>}
   */
  static get LEVELS() {
    return [0.0, 0.0137, 0.0205, 0.0291, 0.0423, 0.0618, 0.0847, 0.1369,
            0.1691, 0.2647, 0.3527, 0.4499, 0.5704, 0.6873, 0.8482, 1.0];
  } // LEVELS

  /**
   * @param {number} [clock] - The chip clock in Hz (1 773 400 by default).
   * @param {number} [sampleRate] - Samples a second the renderer produces (44 100 by default).
   * @param {Object} [options] - `steps`: 16 levels a ramp of the envelope (the AY) or 32 (the YM2149).
   */
  constructor(clock, sampleRate, options) {
    this.id = 'AY';
    this.clock = clock || AY.CLOCK_ZX128;
    this.sampleRate = sampleRate || 44100;
    this.levels = AY.LEVELS;
    /** the levels of the envelope's ramp: the amplitude levels, or twice as many in between for the YM */
    this.envelopeLevels = this.levels;
    /** ticks a step of the envelope takes for a period of 1: a ramp is `256 · period` clocks either way */
    this.envelopeTicks = 2;
    if (options && options.steps === 32) {
      this.envelopeTicks = 1;
      this.envelopeLevels = [];
      for (var i = 0; i < 32; i++) {
        this.envelopeLevels.push(Math.pow(2, (i-31)/4));       // 1.5 dB a step
      }
      this.envelopeLevels[0] = 0;
    }
    this.registers = new Uint8Array(16);
    /** the tone counters and outputs */
    this.toneCount = [0, 0, 0];
    this.toneOut = [0, 0, 0];
    /** the noise counter, shift register and output */
    this.noiseCount = 0;
    this.noiseShift = 1;
    this.noiseOut = 1;
    /** the envelope: counter, position on the ramp, direction and whether it has stopped */
    this.envelopeCount = 0;
    this.envelopeStep = 0;
    this.envelopeUp = false;
    this.envelopeHolding = false;
    this.envelopeLevel = 0;
    /** the fraction of the current tick already rendered */
    this.fraction = 0;
    this.reset();
  } // constructor

  /**
   * A register write.
   * @param {number} register - 0..13.
   * @param {number} value - A byte.
   */
  write(register, value) {
    if (register < 0 || register > 15) {
      return;
    }
    this.registers[register] = value & 0xFF;
    if (register === 13) {
      // a write of the shape restarts the envelope from the top of its first ramp
      this.envelopeCount = 0;
      this.envelopeStep = 0;
      this.envelopeUp = (value & 0x04) !== 0;
      this.envelopeHolding = false;
      this.setEnvelopeLevel();
    }
  } // write

  /**
   * Silences the chip: every register 0 but the mixer, which disables
   * everything (the state a program finds after it has set the chip up).
   */
  reset() {
    this.registers.fill(0);
    this.registers[7] = 0x3F;
    for (var c = 0; c < 3; c++) {
      this.toneCount[c] = 0;
      this.toneOut[c] = 0;
    }
    this.noiseCount = 0;
    this.noiseShift = 1;
    this.noiseOut = 1;
    this.envelopeCount = 0;
    this.envelopeStep = 0;
    this.envelopeUp = false;
    this.envelopeHolding = true;
    this.envelopeLevel = 0;
  } // reset

  /**
   * The envelope's level from its position on the ramp and its direction.
   */
  setEnvelopeLevel() {
    var last = this.envelopeLevels.length-1;
    this.envelopeLevel = this.envelopeLevels[this.envelopeUp ? this.envelopeStep : last-this.envelopeStep];
  } // setEnvelopeLevel

  /**
   * One step of the envelope: along the ramp, and at its end what the shape
   * says — stop at silence, hold, start again, or turn round.
   */
  stepEnvelope() {
    if (this.envelopeHolding) {
      return;
    }
    var last = this.envelopeLevels.length-1;
    this.envelopeStep++;
    if (this.envelopeStep > last) {
      var shape = this.registers[13];
      if (!(shape & 0x08)) {
        // not "continue": one ramp, then silence
        this.envelopeHolding = true;
        this.envelopeLevel = 0;
        return;
      }
      if (shape & 0x01) {
        // hold: at the end level, or at the other end when it alternates
        this.envelopeHolding = true;
        if (shape & 0x02) {
          this.envelopeUp = !this.envelopeUp;
        }
        this.envelopeStep = last;
        this.setEnvelopeLevel();
        return;
      }
      if (shape & 0x02) {
        this.envelopeUp = !this.envelopeUp;
      }
      this.envelopeStep = 0;
    }
    this.setEnvelopeLevel();
  } // stepEnvelope

  /**
   * One tick of the chip (8 clocks): the tone counters, the noise and the
   * envelope.
   */
  tick() {
    var r = this.registers;
    for (var c = 0; c < 3; c++) {
      var period = r[c*2] | ((r[c*2+1] & 0x0F) << 8);
      if (++this.toneCount[c] >= (period || 1)) {
        this.toneCount[c] = 0;
        this.toneOut[c] ^= 1;
      }
    }
    if (++this.noiseCount >= ((r[6] & 0x1F) || 1)*2) {
      this.noiseCount = 0;
      var shift = this.noiseShift;
      this.noiseShift = (shift >> 1) | (((shift ^ (shift >> 3)) & 1) << 16);
      this.noiseOut = this.noiseShift & 1;
    }
    if (++this.envelopeCount >= ((r[11] | (r[12] << 8)) || 1)*this.envelopeTicks) {
      this.envelopeCount = 0;
      this.stepEnvelope();
    }
  } // tick

  /**
   * The output level right now: the three channels through the mixer and
   * their amplitudes, over three.
   * @returns {number} 0..1
   */
  level() {
    var r = this.registers, mixer = r[7], sum = 0;
    for (var c = 0; c < 3; c++) {
      var high = (this.toneOut[c] | ((mixer >> c) & 1)) & (this.noiseOut | ((mixer >> (c+3)) & 1));
      if (high) {
        var amplitude = r[8+c];
        sum += (amplitude & 0x10) ? this.envelopeLevel : this.levels[amplitude & 0x0F];
      }
    }
    return sum/3;
  } // level

  /**
   * Renders samples at `sampleRate`: each sample is the mean level over the
   * ticks, and the parts of ticks, that fall into it.
   * @param {Float32Array} out - Where the samples go.
   * @param {number} offset - The first index written.
   * @param {number} count - How many samples.
   */
  render(out, offset, count) {
    var ticksPerSample = this.clock/8/this.sampleRate;
    for (var i = 0; i < count; i++) {
      var left = ticksPerSample, sum = 0;
      while (left > 0) {
        var rest = 1-this.fraction;
        if (left < rest) {
          sum += this.level()*left;
          this.fraction += left;
          left = 0;
        } else {
          sum += this.level()*rest;
          left -= rest;
          this.fraction = 0;
          this.tick();
        }
      }
      out[offset+i] = sum/ticksPerSample;
    }
  } // render

} // AY

export default AY;
