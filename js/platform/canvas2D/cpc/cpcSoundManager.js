// begin code

/**
 * The **sound manager of the Amstrad CPC's firmware** (CPC 464, ROM
 * `$1E68`–`$2363`) — what stands between a program and the AY-3-8912 on
 * this machine (R-066). A program does not write the chip: it defines
 * amplitude and tone envelopes (`SOUND AMPL ENVELOPE`, `SOUND TONE
 * ENVELOPE`), puts sounds into the queues of the three channels (`SOUND
 * QUEUE`) and the firmware plays them from its interrupt — a hundred
 * times a second it steps the envelopes, counts the durations down, takes
 * the next sound of a queue and writes the chip's registers.
 *
 * The model is that code routine by routine (a method carries the ROM's
 * address in its comment), so **the writes to the chip come out in the
 * firmware's order** — including what it does that the manual does not
 * say: a sound's first volume is `2 · volume & 15` when its envelope
 * starts with a step of zero (★ `$21CF`: 14 sounds as 12, 15 as 14), the
 * tone period is written twice at a sound's start and again with every
 * step of a tone envelope, and silencing a channel always writes the
 * mixer. `pyjamarama/tools/cpc/matchsound.mjs` holds it against the
 * original write by write — a title tune, the sounds of whole games and
 * the made-up sounds — and its state against the firmware's memory field
 * by field.
 *
 * The owner calls {@link CPCSoundManager#interrupt} for every interrupt of
 * the machine (300 a second; every third is a tick of the sound) and gets
 * the chip's writes through `write(register, value)` — MC SOUND REGISTER.
 * What the firmware does as an event after the interrupt is done here
 * within it.
 *
 * Held sounds, rendezvous, the chip's own envelopes, a full queue and the
 * calls SOUND RELEASE / HOLD / CONTINUE / CHECK / RESET are what no game
 * here uses yet: they are held against the ROM by sounds a tool makes up
 * (pyjamarama/tools/cpc/tracesound.py, drawn envelopes, blocks and calls
 * made straight into the firmware in a simulator). SOUND ARM EVENT is not
 * here.
 *
 * Free of the DOM and of imports: it runs on the main thread, in a worker
 * and under Node.
 *
 * @example
 * var sound = new CPCSoundManager((register, value) => writes.push([register, value]));
 * sound.amplEnvelope(1, [1, 15, -1 & 255, 10]);
 * sound.queue([0x81, 1, 0, 0xEF, 0, 0, 15, 0, 0]);   // channel A, flush, envelope 1, period 239
 * for (var i = 0; i < 300; i++) { sound.interrupt(); }
 */
export class CPCSoundManager {

  /** ★ `$21B2`: the envelope of a sound without one — one step of nothing, two seconds long */
  static get DEFAULT_ENVELOPE() { return [1, 1, 0, 0xC8]; }
  /** where the tone envelopes start in the envelopes' memory (`$B6FA` − `$B60A`) */
  static get TONE() { return 0xF0; }
  /** where {@link CPCSoundManager.DEFAULT_ENVELOPE} is kept in the envelopes' memory */
  static get DEFAULT() { return 0x1F0; }

  /**
   * @param {function(number, number)} write - MC SOUND REGISTER: a register
   *        of the AY and the byte written to it.
   */
  constructor(write) {
    this.write = write;
    /** called when the manager's event runs (`$1F03`), for tools */
    this.onEvent = null;
    // the amplitude envelopes 1–15 at 16·n, the tone envelopes at 0xF0+16·n,
    // 16 bytes each (`$B60A`, `$B6FA`), and the default envelope after them
    this.envelopes = new Uint8Array(0x1F4);
    this.envelopes.set(CPCSoundManager.DEFAULT_ENVELOPE, CPCSoundManager.DEFAULT);
    this.channels = [];
    for (var n = 0; n < 3; n++) {
      // `IX+0`, `IX+1`, `IX+2`: the channel, its bit, the bit of its noise in the mixer
      this.channels.push({number: n, bit: 1 << n, noiseBit: 8 << n, queue: new Uint8Array(32)});
    }
    // `$B550`: the channels whose sound has just ended; `$B553`: interrupts
    // to the next tick, `$B554`: the event is on its way
    this.finished = 0;
    this.fast = 0;
    this.pending = 0;
    this.reset();
  } // constructor

  /**
   * ★ `$1E68` SOUND RESET: nothing plays, the queues are empty. The
   * envelopes stay, and so does the count of interrupts to the next tick.
   */
  reset() {
    // `$B552` the channels that play, `$B551` the channels whose sound has
    // just started
    this.active = 0;
    this.started = 0;
    // `$B619`: the mixer as the chip has it
    this.mixer = 0x3F;
    this.flush1E9A(7);
  } // reset

  /**
   * ★ `$2338` SOUND AMPL ENVELOPE.
   * @param {number} number - 1–15.
   * @param {Array|Uint8Array} bytes - The count of sections and up to five
   *        sections of three bytes (16 bytes are taken).
   * @returns {boolean} False for a number out of range.
   */
  amplEnvelope(number, bytes) {
    return this.envelope2351(0, number, bytes);
  } // amplEnvelope

  /**
   * ★ `$233D` SOUND TONE ENVELOPE.
   * @param {number} number - 1–15.
   * @param {Array|Uint8Array} bytes - As {@link CPCSoundManager#amplEnvelope}.
   * @returns {boolean} False for a number out of range.
   */
  toneEnvelope(number, bytes) {
    return this.envelope2351(CPCSoundManager.TONE, number, bytes);
  } // toneEnvelope

  envelope2351(base, number, bytes) {
    if (number == 0 || number >= 16) {
      return false;
    }
    for (var i = 0; i < 16; i++) {
      this.envelopes[base+16*number+i] = bytes[i] || 0;
    }
    return true;
  } // envelope2351

  /**
   * ★ `$1F9F` SOUND QUEUE.
   * @param {Array|Uint8Array} block - Nine bytes: the channels and their
   *        status (bits 0–2 channels A B C, 3–5 rendezvous, 6 hold,
   *        7 flush), the amplitude envelope, the tone envelope, the tone
   *        period (two bytes), the noise period, the volume, the duration
   *        (two bytes).
   * @returns {boolean} False when a queue is full and nothing was queued.
   */
  queue(block) {
    this.continue1EE6();
    var c = block[0] & 7;
    if (c == 0) {
      return true;
    }
    if (block[0] & 0x80) {
      this.flush1E9A(c);
    }
    var n, channel;
    for (n = 0; n < 3; n++) {
      if ((c & (1 << n)) && this.channels[n].free == 0) {
        return false;
      }
    }
    var status = ((block[0] >> 3) | c) & 0x0F;
    for (n = 0; n < 3; n++) {
      if (!(c & (1 << n))) {
        continue;
      }
      channel = this.channels[n];
      var slot = 8*(channel.writeIndex & 3);
      channel.writeIndex = (channel.writeIndex+1) & 0xFF;
      channel.free--;
      var q = channel.queue;
      q[slot] = status & ~channel.bit;
      q[slot+1] = (block[1] << 4) | (block[2] & 0x0F);
      for (var i = 0; i < 6; i++) {
        q[slot+2+i] = block[3+i];
      }
      var waiting = channel.count;
      channel.count++;
      if ((waiting | channel.state) == 0) {
        this.start20BD(channel, slot);
      }
    }
    this.activate201E();
    return true;
  } // queue

  /**
   * ★ `$1ECB` SOUND HOLD: everything stops where it is.
   * @returns {boolean} True when something was playing.
   */
  hold() {
    var a = this.active;
    this.active = 0;
    if (a == 0) {
      return false;
    }
    this.started = a;
    for (var l = 3; l > 0; l--) {
      this.write(7+l, 0);
    }
    return true;
  } // hold

  /** ★ `$1EE6` SOUND CONTINUE: what SOUND HOLD has stopped plays on. */
  continue1EE6() {
    if (this.started == 0) {
      return;
    }
    for (var n = 0; n < 3; n++) {
      if (this.started & (1 << n)) {
        this.write(8+n, this.channels[n].volume);
      }
    }
    this.activate201E();
  } // continue1EE6

  /**
   * ★ `$204A` SOUND RELEASE: held sounds of the channels start.
   * @param {number} channels - Bits 0–2.
   */
  release(channels) {
    this.continue1EE6();
    for (var n = 0; n < 3; n++) {
      if ((channels & (1 << n)) && (this.channels[n].state & 8)) {
        this.head20B7(this.channels[n]);
      }
    }
    this.activate201E();
  } // release

  /**
   * ★ `$206C` SOUND CHECK.
   * @param {number} channels - A bit of 0–2; the lowest one set counts.
   * @returns {number} Bits 0–2 the free places of the queue, 3–5 the
   *          channels it waits for, 6 held, 7 playing.
   */
  check(channels) {
    for (var n = 0; n < 3; n++) {
      if (channels & (1 << n)) {
        return ((this.channels[n].state << 3) | this.channels[n].free) & 0xFF;
      }
    }
    return 0;
  } // check

  /**
   * ★ `$1F61`: an interrupt of the machine, 300 a second. Every third one
   * is a tick of the sound: the pauses of the envelopes count down and the
   * manager's event (`$1F03`) steps those that have come due.
   */
  interrupt() {
    if (this.active == 0) {
      return;
    }
    this.fast = (this.fast-1) & 0xFF;
    if (this.fast != 0) {
      return;
    }
    this.fast = 1;
    if (this.pending != 0) {
      return;
    }
    this.fast = 3;
    var due = 0;
    for (var n = 0; n < 3; n++) {
      if (!(this.active & (1 << n))) {
        continue;
      }
      var channel = this.channels[n];
      channel.tonePause = (channel.tonePause-1) & 0xFF;
      if (channel.tonePause == 0) {
        // RLC (HL): 0x80 → 0x01 with carry
        due += channel.toneDue >> 7;
        channel.toneDue = ((channel.toneDue << 1) | (channel.toneDue >> 7)) & 0xFF;
      }
      channel.volPause = (channel.volPause-1) & 0xFF;
      if (channel.volPause == 0) {
        due += channel.volDue >> 7;
        channel.volDue = ((channel.volDue << 1) | (channel.volDue >> 7)) & 0xFF;
      }
    }
    if (due != 0) {
      this.pending = due;
      this.event1F03();
    }
  } // interrupt

  /** ★ `$1F03`: the envelopes that are due, the next sounds of the queues */
  event1F03() {
    if (this.onEvent) {
      this.onEvent();
    }
    this.finished = 0;
    var before = this.started;
    var a = this.active;
    var n;
    for (n = 0; n < 3; n++) {
      if (!(a & (1 << n))) {
        continue;
      }
      var channel = this.channels[n];
      if (channel.toneDue & 1) {
        this.toneStep22C2(channel);
      }
      if (channel.volDue & 1) {
        if (this.volumeStep21B6(channel)) {
          this.next20A8(channel);
        }
      }
    }
    if (this.finished != 0) {
      var c = this.finished;
      var b = this.started ^ before;
      this.started = before;
      this.active |= b;
      a = ~b & c;
      for (n = 0; n < 3; n++) {
        if (a & (1 << n)) {
          this.silence227F(this.channels[n]);
        }
      }
    }
    this.pending = 0;
  } // event1F03

  /** ★ `$1E9A`: the channels go silent and their queues empty */
  flush1E9A(channels) {
    for (var n = 0; n < 3; n++) {
      if (!(channels & (1 << n))) {
        continue;
      }
      var channel = this.channels[n];
      this.silence227F(channel);
      // `IX+3` … `IX+$3E`
      channel.state = 0;         // `IX+3`: $10 plays, 8 held, bits 0–2 the channels it waits for
      channel.toneDue = 0;       // `IX+4`: $80 the tone envelope runs, 1 its step is due
      channel.tonePause = 0;     // `IX+5`
      channel.volPause = 0;      // `IX+6`
      channel.volDue = 0;        // `IX+7`
      channel.duration = 0;      // `IX+8`, `IX+9`
      channel.volEnvelope = 0;   // `IX+$A`, `IX+$B`
      channel.volSections = 0;   // `IX+$C`
      channel.volPointer = 0;    // `IX+$D`, `IX+$E`
      channel.volume = 0;        // `IX+$F`: bit 7 until the envelope has set it
      channel.volSteps = 0;      // `IX+$10`
      channel.toneEnvelope = 0;  // `IX+$11`, `IX+$12`
      channel.toneSections = 0;  // `IX+$13`
      channel.tonePointer = 0;   // `IX+$14`, `IX+$15`
      channel.period = 0;        // `IX+$16`, `IX+$17`
      channel.toneSteps = 0;     // `IX+$18`
      channel.readIndex = 0;     // `IX+$19`
      channel.count = 0;         // `IX+$1A`
      channel.writeIndex = 0;    // `IX+$1B`
      channel.queue.fill(0);     // `IX+$1F` …
      channel.free = 4;          // `IX+$1C`
    }
  } // flush1E9A

  /** ★ `$201E`: the channels whose sounds have started join those that play */
  activate201E() {
    if (this.started == 0) {
      return;
    }
    var a = this.started;
    this.started = 0;
    var b = this.active;
    this.active = a | b;
    if (b == 0) {
      // nothing played: the ticks start from here
      this.fast = 3;
      this.pending = 0;
    }
  } // activate201E

  /** ★ `$20A8`: a sound has ended — the next one of the queue, or silence */
  next20A8(channel) {
    if (channel.count == 0) {
      this.silence227F(channel);
      return;
    }
    this.finished |= channel.bit;
    this.head20B7(channel);
  } // next20A8

  /** ★ `$20B7`: the sound at the head of the queue */
  head20B7(channel) {
    this.start20BD(channel, 8*(channel.readIndex & 3));
  } // head20B7

  /** ★ `$20BD`: a sound of the queue starts — unless it is held or waits for another channel */
  start20BD(channel, slot) {
    var q = channel.queue;
    var a = q[slot];
    if (a != 0) {
      if (a & 8) {
        q[slot] = a & ~8;
        channel.state = 8;
        return;
      }
      q[slot] = 0;
      if (!this.rendezvous211F(channel, a)) {
        return;
      }
    }
    channel.state = 0x10;
    var envelope = q[slot+1] & 0xF0;
    var e = q[slot+1] & 0x0F;
    var c = q[slot+2];
    var d = q[slot+3];
    if ((e | d | c) != 0) {
      this.tone22AB(channel, c, d, e);
      d = channel.bit;
    }
    this.volume2175(channel, envelope, q[slot+4], d, q[slot+5], q[slot+6] | q[slot+7] << 8);
    this.started |= channel.bit;
    channel.readIndex = (channel.readIndex+1) & 0xFF;
    channel.count--;
    channel.free++;
  } // start20BD

  /**
   * ★ `$211F`: a sound that waits for other channels.
   * @returns {boolean} True when they were all waiting for it and start with it.
   */
  rendezvous211F(channel, a) {
    var first = this.channels[(a & 1) ? 0 : ((a & 2) ? 1 : 2)];
    if ((first.state & channel.bit) == 0) {
      channel.state = a;
      return false;
    }
    if (a != first.bit) {
      var second = this.channels[(a & 4) ? 2 : 1];
      if ((second.state & channel.bit) == 0) {
        channel.state = a;
        return false;
      }
      this.head20B7(second);
    }
    first.state = 0;
    this.head20B7(first);
    return true;
  } // rendezvous211F

  /** ★ `$2175`: the volume, the duration, the noise and the amplitude envelope of a sound that starts */
  volume2175(channel, envelope, noise, toneBit, volume, duration) {
    channel.volume = volume | 0x80;
    channel.duration = duration == 0 ? 0xFFFF : duration;
    var a = noise;
    if (noise != 0) {
      this.write(6, noise);
      a = channel.noiseBit;
    }
    this.mixer228B(channel, a | toneBit);
    var hl = CPCSoundManager.DEFAULT;
    if (envelope != 0 && this.envelopes[envelope] != 0) {
      hl = envelope;
    }
    channel.volEnvelope = hl;
    var e = this.section2265(channel, hl);
    this.volumeLoop21BF(channel, channel.volPointer, e);
  } // volume2175

  /** ★ `$21B6`: a step of the amplitude envelope. @returns {boolean} True when the sound has ended. */
  volumeStep21B6(channel) {
    return this.volumeLoop21BF(channel, channel.volPointer, channel.volSteps);
  } // volumeStep21B6

  volumeLoop21BF(channel, hl, e) {
    var env = this.envelopes;
    var a, c;
    for (;;) {
      if (e == 0xFF) {
        // `$223A`: the sound is over
        channel.state = 0;
        channel.volDue = 0;
        channel.toneDue = 0;
        return true;
      }
      a = env[hl];
      hl++;
      if (e & 0x80) {
        // `$2213`: a section of the chip's own envelope
        this.write(13, e);
        this.write(11, a);
        this.write(12, env[hl]);
        this.setVolume2273(channel, 0x10);
        e = this.nextSection2246(channel, hl);
        if (e == 0xFF) {
          e = this.section2265(channel, CPCSoundManager.DEFAULT);
        }
        hl = channel.volPointer;
        continue;
      }
      break;
    }
    if (e == 0) {
      // a step count of zero: the volume itself
      this.setVolume2273(channel, a & 0x0F);
    } else {
      e--;
      if (a != 0) {
        this.setVolume2273(channel, (a+channel.volume) & 0x0F);
      } else if (channel.volume & 0x80) {
        // ★ `$21CF`: the volume not yet set comes out doubled
        this.setVolume2273(channel, (2*channel.volume) & 0x0F);
      }
    }
    // `$21DD`: the pause, taken off the duration
    c = env[hl];
    var high = channel.duration >> 8;
    if (!(high & 0x80)) {
      var low = channel.duration & 0xFF;
      a = (low-c) & 0xFF;
      if (!(c != 0 && low >= c)) {
        high--;
        if (high < 0) {
          // the duration ends within the pause
          c = low;
          a = 0;
          high = 0;
        }
      }
      channel.duration = high << 8 | a;
      if (channel.duration == 0) {
        e = 0xFF;
      }
    }
    if (e == 0) {
      e = this.nextSection2246(channel, hl);
    }
    channel.volSteps = e;
    channel.volPause = c;
    channel.volDue = 0x80;
    return false;
  } // volumeLoop21BF

  /** ★ `$2246`: the next section of the amplitude envelope; `hl` is at the pause of the one that ends */
  nextSection2246(channel, hl) {
    channel.volSections = (channel.volSections-1) & 0xFF;
    if (channel.volSections != 0) {
      var e = this.envelopes[hl+1];
      channel.volPointer = hl+2;
      return e;
    }
    if (!(channel.duration & 0x8000)) {
      // the envelope is over and the duration is not: the sound holds
      return this.section2265(channel, CPCSoundManager.DEFAULT);
    }
    // a negative duration counts the envelope's repeats
    channel.duration = (channel.duration+1) & 0xFFFF;
    if (channel.duration == 0) {
      return 0xFF;
    }
    return this.section2265(channel, channel.volEnvelope);
  } // nextSection2246

  /** ★ `$2265`: an amplitude envelope from its start. @returns {number} The steps of its first section. */
  section2265(channel, hl) {
    channel.volSections = this.envelopes[hl];
    channel.volPointer = hl+2;
    return this.envelopes[hl+1];
  } // section2265

  /** ★ `$2273` */
  setVolume2273(channel, a) {
    channel.volume = a;
    this.write(8+channel.number, a);
  } // setVolume2273

  /** ★ `$227F`: the channel plays nothing */
  silence227F(channel) {
    this.active &= ~channel.bit;
    this.mixer228B(channel, 0);
  } // silence227F

  /** ★ `$228B`: the channel's tone and noise in the mixer; `b` has the bits to switch on */
  mixer228B(channel, b) {
    var a = ((channel.bit | channel.noiseBit) | this.mixer) ^ b;
    var changed = a != this.mixer;
    this.mixer = a;
    if (!changed && b != 0) {
      return;
    }
    this.write(8+channel.number, 0);
    this.write(7, this.mixer);
  } // mixer228B

  /** ★ `$22AB`: the tone period and the tone envelope of a sound that starts */
  tone22AB(channel, c, d, e) {
    this.setPeriod2324(channel, c, d);
    if (e == 0 || e >= 16) {
      return;
    }
    var hl = CPCSoundManager.TONE+16*e;
    var a = this.envelopes[hl] & 0x7F;
    if (a == 0) {
      return;
    }
    channel.toneEnvelope = hl;
    e = this.toneSection2313(channel, hl, a);
    this.toneLoop22CB(channel, channel.tonePointer, e);
  } // tone22AB

  /** ★ `$22C2`: a step of the tone envelope */
  toneStep22C2(channel) {
    this.toneLoop22CB(channel, channel.tonePointer, channel.toneSteps);
  } // toneStep22C2

  toneLoop22CB(channel, hl, e) {
    var env = this.envelopes;
    var c = env[hl];
    hl++;
    var d;
    if (e >= 0xF0) {
      // the period itself: its high nibble is in the count
      d = e-0xF0;
      e = 0;
    } else {
      e--;
      var period = (channel.period+c+(c & 0x80 ? 0xFF00 : 0)) & 0xFFFF;
      c = period & 0xFF;
      d = period >> 8;
    }
    this.setPeriod2324(channel, c, d);
    c = env[hl];
    if (e == 0) {
      var a = (channel.toneSections-1) & 0xFF;
      if (a != 0) {
        e = this.toneSection2313(channel, hl, a);
      } else {
        hl = channel.toneEnvelope;
        a = env[hl];
        if (!(a & 0x80)) {
          // the envelope is over and does not repeat
          channel.toneDue = 0;
          return;
        }
        e = this.toneSection2313(channel, hl, a & 0x7F);
      }
    }
    channel.toneSteps = e;
    channel.tonePause = c;
    channel.toneDue = 0x80;
  } // toneLoop22CB

  /** ★ `$2313`: a section of the tone envelope; `hl` is a byte before its step count */
  toneSection2313(channel, hl, a) {
    channel.toneSections = a;
    var e = this.envelopes[hl+1];
    channel.tonePointer = hl+2;
    return e == 0 ? 1 : e;
  } // toneSection2313

  /** ★ `$2324` */
  setPeriod2324(channel, c, d) {
    channel.period = d << 8 | c;
    this.write(2*channel.number, c);
    this.write(2*channel.number+1, d);
  } // setPeriod2324

} // CPCSoundManager
