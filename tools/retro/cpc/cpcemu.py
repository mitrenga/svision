#!/usr/bin/env python3
"""cpcemu — a model of the Amstrad CPC 464 around SkoolKit's Z80 simulator.

Shared (R-008) by the projects whose original runs on a CPC. It is a tracing
tool, **not** an emulator to play on: just enough of the machine for the
firmware to boot, read a cassette pulse by pulse and run a game's routines
with every port write visible.

    from cpcemu import Machine, cdt_pulses
    m = Machine(rom)                       # 32 KB: OS + BASIC (sources/rom/)
    m.run(until=lambda m: ...)             # or m.run_us(1_000_000)
    m.press(23, 6)                         # CTRL + small ENTER = RUN"
    m.tape = cdt_pulses(blocks)            # pulses in 1/7 µs
    m.on_out = lambda m, port, value: ...  # every port write
    m.call(0x2345, regs={'A': 1})          # one routine, returns at RETURN

What is modelled:

- **memory**: 64 KB RAM, lower ROM `$0000`-`$3FFF` and upper ROM
  `$C000`-`$FFFF` paged by the gate array; writes always reach the RAM
- **timing**: instructions last whole microseconds as on the real machine
  (`simz80.cpc_nops`); `m.us` is the clock
- **gate array**: pens and border (hardware colour numbers), mode, ROM
  enables, the 52-line interrupt counter with its VSYNC resynchronisation
- **CRTC 6845**: registers, the line / row counters, VSYNC — no display
- **PPI 8255 + AY-3-8912**: PSG register file (every write is reported to
  `on_psg`), keyboard matrix through PSG port A, cassette motor and input
- **cassette**: a list of pulse lengths; the tape moves only while the motor
  relay is on

? The length of the interrupt acknowledge (4 µs here) is derived from the
bus-cycle rule, not measured on a machine.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import simz80                                                    # noqa: E402

Simulator = simz80.simulator_class()

A, F, B, C, D, E, H, L = range(8)
IXH, IXL, IYH, IYL, SP = 8, 9, 10, 11, 12
I, R = 14, 15
PC, T, IFF, IM, HALT = 24, 25, 26, 27, 28
REG = {'A': A, 'F': F, 'B': B, 'C': C, 'D': D, 'E': E, 'H': H, 'L': L,
       'IXh': IXH, 'IXl': IXL, 'IYh': IYH, 'IYl': IYL}

# hardware colour number (0-31) → firmware colour number (0-26)
HARDWARE_TO_FIRMWARE = (13, 13, 19, 25, 1, 7, 10, 16, 7, 25, 24, 26, 6, 8, 15, 17,
                        1, 19, 18, 20, 0, 2, 9, 11, 4, 22, 21, 23, 3, 5, 12, 14)

TAPE_UNITS_PER_US = 7           # tape time in 1/7 µs = half T-states of 3.5 MHz


class Memory(list):
    """What the CPU reads (ROMs paged in) as a plain list — reads stay at C
    speed; writes go to `ram` and to the view where no ROM covers it."""

    def __init__(self, rom):
        super().__init__([0] * 65536)
        self.ram = bytearray(65536)
        self.lower = list(rom[:0x4000])
        self.upper = list(rom[0x4000:0x8000])
        self.lower_on = False
        self.upper_on = False
        self.watch = None           # optional object with .read(addr) / .write(addr, value)

    def __setitem__(self, i, v):
        self.ram[i] = v
        if i < 0x4000:
            if not self.lower_on:
                list.__setitem__(self, i, v)
        elif i >= 0xC000:
            if not self.upper_on:
                list.__setitem__(self, i, v)
        else:
            list.__setitem__(self, i, v)

    def page(self, lower_on, upper_on):
        if lower_on != self.lower_on:
            self.lower_on = lower_on
            list.__setitem__(self, slice(0, 0x4000),
                             self.lower if lower_on else list(self.ram[:0x4000]))
        if upper_on != self.upper_on:
            self.upper_on = upper_on
            list.__setitem__(self, slice(0xC000, 0x10000),
                             self.upper if upper_on else list(self.ram[0xC000:]))

    def poke(self, a, v):
        self[a] = v

    def load(self, address, data):
        for k, v in enumerate(data):
            self[address + k] = v


class TrackedMemory(Memory):
    """Memory that remembers what the program did with the RAM: `reads` are
    addresses read before they were written (ROM reads are not RAM reads),
    `written` the addresses written, `pcs` is filled by the machine."""

    def __init__(self, rom):
        super().__init__(rom)
        self.reads = set()
        self.written = set()
        self.tracking = True

    def __getitem__(self, i):
        if self.tracking and i.__class__ is int and i not in self.written:
            if not ((i < 0x4000 and self.lower_on) or (i >= 0xC000 and self.upper_on)):
                self.reads.add(i)
        return list.__getitem__(self, i)

    def __setitem__(self, i, v):
        if self.tracking:
            self.written.add(i)
        Memory.__setitem__(self, i, v)

    def poke(self, a, v):
        """A write of the tool: not counted among the program's writes."""
        t, self.tracking = self.tracking, False
        Memory.__setitem__(self, a, v)
        self.tracking = t

    def peek(self, a, n=None):
        """RAM as the tool sees it: no ROM, not counted as a read."""
        return self.ram[a] if n is None else bytes(self.ram[a:a + n])

    def forget(self):
        self.reads.clear()
        self.written.clear()


class Limit(Exception):
    pass


class Machine:
    RETURN = 0xBFFE                 # address `call()` returns to (a HALT is put there)

    def __init__(self, rom, tape=None, memory=Memory):
        self.mem = memory(rom)
        self.traps = {}             # PC → function(machine), called before the instruction
        self.pcs = None             # a set to collect every PC executed in RAM, or None
        self.sim = Simulator(self.mem, {'PC': 0, 'SP': 0}, config={'frame_duration': 1 << 62, 'int_active': 0})
        self.r = self.sim.registers
        self.sim.set_tracer(self)
        self.us = 0
        self.instructions = 0
        self.table = simz80.cpc_main_table()
        # gate array
        self.pen = 0
        self.inks = [20] * 17       # hardware numbers; [16] = border
        self.mode = 1
        self.ga_rom = 0             # bits 2, 3 of the mode register (1 = ROM off)
        self.r52 = 0
        self.int_pending = False
        self.vsync_delay = 0
        # CRTC
        self.crtc_sel = 0
        self.crtc = [63, 40, 46, 0x8E, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0, 0, 0]
        self.line_us = 0            # start of the current scanline
        self.ra = 0                 # scanline within the character row
        self.row = 0                # character row
        self.vsync_lines = 0        # remaining lines of VSYNC
        self.frame = 0
        self.next_event = 0
        self._schedule()
        # PPI + PSG + keyboard
        self.ppi_a = 0
        self.ppi_c = 0
        self.ppi_control = 0x82
        self.psg_sel = 0
        self.psg = [0] * 16
        self.keys = [0xFF] * 10
        # cassette
        self.tape = tape or []
        self.tape_index = 0
        self.tape_left = self.tape[0] if self.tape else 0
        self.tape_level = 0
        self.tape_us = 0            # µs at which the tape position was last brought up to date
        self.tape_pos = 0           # tape time played, 1/7 µs
        self.motor = False
        # hooks
        self.on_out = None          # (machine, port, value)
        self.on_psg = None          # (machine, register, value)
        self.on_ga = None           # (machine, value)
        self.on_frame = None        # (machine) at the start of VSYNC
        self.mem.page(True, True)   # reset: both ROMs on

    # --- video timing and interrupts ---------------------------------------

    def _schedule(self):
        # the gate array counts on the falling edge of HSYNC
        c = self.crtc
        self.next_event = self.line_us + min(c[2] + (c[3] & 15), c[0] + 1)

    def _hsync(self):
        c = self.crtc
        # gate array
        self.r52 += 1
        if self.vsync_delay:
            self.vsync_delay -= 1
            if not self.vsync_delay:
                if self.r52 >= 32:
                    self.int_pending = True
                self.r52 = 0
        if self.r52 == 52:
            self.r52 = 0
            self.int_pending = True
        # CRTC: next scanline
        self.line_us += c[0] + 1
        if self.vsync_lines:
            self.vsync_lines -= 1
        height = (c[4] + 1) * (c[9] + 1) + c[5]
        self.ra += 1
        line = self.row * (c[9] + 1) + self.ra
        if line >= height:
            self.row = self.ra = 0
            self.frame += 1
        elif self.ra > c[9] and self.row <= c[4]:
            self.ra = 0
            self.row += 1
        if self.ra == 0 and self.row == c[7]:
            self.vsync_lines = (c[3] >> 4) or 16
            self.vsync_delay = 2
            if self.on_frame:
                self.on_frame(self)
        self._schedule()

    def vsync(self):
        return 1 if self.vsync_lines else 0

    # --- cassette -------------------------------------------------------------

    def _tape_sync(self):
        if self.motor and self.tape_index < len(self.tape):
            d = (self.us - self.tape_us) * TAPE_UNITS_PER_US
            self.tape_pos += d
            while d >= self.tape_left:
                d -= self.tape_left
                self.tape_index += 1
                self.tape_level ^= 1
                if self.tape_index >= len(self.tape):
                    self.tape_left = 0
                    break
                self.tape_left = self.tape[self.tape_index]
            else:
                self.tape_left -= d
        self.tape_us = self.us

    # --- ports ----------------------------------------------------------------

    def read_port(self, registers, port):
        value = 0xFF
        if not port & 0x0800:                       # PPI
            n = (port >> 8) & 3
            if n == 0:
                if (self.ppi_c >> 6) == 1:          # PSG read
                    if self.psg_sel == 14:
                        row = self.ppi_c & 15
                        value = self.keys[row] if row < 10 else 0xFF
                    else:
                        value = self.psg[self.psg_sel & 15]
                else:
                    value = self.ppi_a
            elif n == 1:
                self._tape_sync()
                value = 0x7E | self.vsync() | (self.tape_level << 7)
            elif n == 2:
                value = self.ppi_c
        elif not port & 0x4000:                     # CRTC
            if (port >> 8) & 3 == 3 and 12 <= self.crtc_sel < 18:
                value = self.crtc[self.crtc_sel]
        return value

    def write_port(self, registers, port, value, *rest):
        if self.on_out:
            self.on_out(self, port, value)
        if (port & 0xC000) == 0x4000:               # gate array
            f = value >> 6
            if f == 0:
                self.pen = 16 if value & 16 else value & 15
            elif f == 1:
                self.inks[self.pen] = value & 31
            elif f == 2:
                self.mode = value & 3
                self.ga_rom = value & 0x0C
                if value & 0x10:
                    self.r52 = 0
                    self.int_pending = False
                self.mem.page(not value & 4, not value & 8)
            if self.on_ga:
                self.on_ga(self, value)
        if not port & 0x4000:                       # CRTC
            n = (port >> 8) & 3
            if n == 0:
                self.crtc_sel = value & 31
            elif n == 1 and self.crtc_sel < 18:
                self.crtc[self.crtc_sel] = value
        if not port & 0x0800:                       # PPI
            n = (port >> 8) & 3
            if n == 0:
                self.ppi_a = value
                self._psg()
            elif n == 2:
                self._port_c(value)
            elif n == 3:
                if value & 0x80:
                    self.ppi_control = value
                    self.ppi_a = 0
                    self._port_c(0)
                else:
                    bit = 1 << ((value >> 1) & 7)
                    self._port_c(self.ppi_c | bit if value & 1 else self.ppi_c & ~bit)

    def _port_c(self, value):
        motor = bool(value & 0x10)
        if motor != self.motor:
            self._tape_sync()
            self.motor = motor
        self.ppi_c = value & 0xFF
        self._psg()

    def _psg(self):
        f = self.ppi_c >> 6
        if f == 3:
            self.psg_sel = self.ppi_a
        elif f == 2 and self.psg_sel < 16:
            self.psg[self.psg_sel] = self.ppi_a
            if self.on_psg:
                self.on_psg(self, self.psg_sel, self.ppi_a)

    # --- keyboard ---------------------------------------------------------------

    def press(self, *keys):
        """Key numbers of the firmware (row * 8 + bit)."""
        for k in keys:
            self.keys[k >> 3] &= ~(1 << (k & 7)) & 0xFF

    def release(self, *keys):
        if not keys:
            self.keys = [0xFF] * 10
        for k in keys:
            self.keys[k >> 3] |= 1 << (k & 7)

    # --- CPU --------------------------------------------------------------------

    def step(self):
        r = self.r
        mem = self.mem
        if self.us >= self.next_event:
            self._hsync()
        if self.int_pending and r[IFF]:
            halted = r[HALT]
            if halted:
                # the CPU leaves HALT: the return address is the next instruction
                r[PC] = (r[PC] + 1) & 0xFFFF
                r[HALT] = 0
                self.prev_pc = r[PC]
            # the instruction after EI still runs: SkoolKit checks the opcode before PC
            if self.sim.accept_interrupt(r, mem, self.prev_pc):
                self.int_pending = False
                self.r52 &= 0x1F
                self.us += 4
                r[T] = self.us * 4
                return
        pc = r[PC]
        self.prev_pc = pc
        if self.traps and pc in self.traps:
            self.traps[pc](self)
            if r[PC] != pc:
                return
        if self.pcs is not None:
            # RAM only: the same addresses under an enabled ROM are firmware
            if not ((pc < 0x4000 and mem.lower_on) or (pc >= 0xC000 and mem.upper_on)):
                self.pcs.add(pc)
        if r[HALT]:
            # nothing happens until the next HSYNC
            self.us = max(self.us + 1, self.next_event)
            r[T] = self.us * 4
            return
        t0 = r[T]
        op = mem[pc]
        self.sim.opcodes[op]()
        row = self.table[op]
        dt = r[T] - t0
        n = row.get(dt) if row else None
        if n is None:
            n = simz80.cpc_nops(mem, pc, dt) if not r[HALT] else 1
        self.us += n
        r[T] = self.us * 4
        self.instructions += 1

    prev_pc = 0

    def run(self, until=None, stop=None, limit_us=None):
        """Runs until `until(machine)` is true, or PC is in `stop` (checked
        before each instruction)."""
        end = None if limit_us is None else self.us + limit_us
        r = self.r
        step = self.step
        if stop is not None:
            stop = frozenset(stop)
            while r[PC] not in stop or r[HALT]:
                step()
                if end is not None and self.us >= end:
                    raise Limit('PC $%04X' % r[PC])
        else:
            while not until(self):
                step()
                if end is not None and self.us >= end:
                    raise Limit('PC $%04X' % r[PC])

    def run_us(self, us):
        end = self.us + us
        step = self.step
        while self.us < end:
            step()

    def set(self, **regs):
        r = self.r
        for name, value in regs.items():
            if name == 'PC':
                r[PC] = value
            elif name == 'SP':
                r[SP] = value
            elif len(name) == 2 and name not in REG:
                hi, lo = {'BC': (B, C), 'DE': (D, E), 'HL': (H, L), 'AF': (A, F),
                          'IX': (IXH, IXL), 'IY': (IYH, IYL)}[name]
                r[hi] = value >> 8
                r[lo] = value & 255
            else:
                r[REG[name]] = value

    def get(self, name):
        r = self.r
        if name == 'PC':
            return r[PC]
        if name == 'SP':
            return r[SP]
        if len(name) == 2 and name not in REG:
            hi, lo = {'BC': (B, C), 'DE': (D, E), 'HL': (H, L), 'AF': (A, F),
                      'IX': (IXH, IXL), 'IY': (IYH, IYL)}[name]
            return r[hi] * 256 + r[lo]
        return r[REG[name]]

    def call(self, address, regs=None, stop=None, limit_us=60_000_000, sp=None):
        """CALL address; returns when the routine returns (or PC is in `stop`).
        The return address is pushed on the current stack (or at `sp`)."""
        r = self.r
        if sp is not None:
            r[SP] = sp
        s = (r[SP] - 2) & 0xFFFF
        r[SP] = s
        self.mem.poke(s, self.RETURN & 255)
        self.mem.poke(s + 1, self.RETURN >> 8)
        if regs:
            self.set(**regs)
        r[PC] = address
        r[HALT] = 0
        stops = {self.RETURN}
        if stop:
            stops |= set(stop)
        self.run(stop=stops, limit_us=limit_us)
        return r[PC]

    # --- whole-machine state ----------------------------------------------------

    _STATE = ('us', 'instructions', 'pen', 'inks', 'mode', 'ga_rom', 'r52', 'int_pending',
              'vsync_delay', 'crtc_sel', 'crtc', 'line_us', 'ra', 'row', 'vsync_lines',
              'frame', 'next_event', 'ppi_a', 'ppi_c', 'ppi_control', 'psg_sel', 'psg',
              'keys', 'tape_index', 'tape_left', 'tape_level', 'tape_us', 'tape_pos',
              'motor', 'prev_pc')

    def state(self):
        """Everything but the ROM and the tape, as a picklable dict."""
        out = {k: (list(v) if isinstance(v, list) else v)
               for k, v in ((k, getattr(self, k)) for k in self._STATE)}
        out['ram'] = bytes(self.mem.ram)
        out['registers'] = list(self.r)
        return out

    def restore(self, state):
        for k in self._STATE:
            v = state[k]
            setattr(self, k, list(v) if isinstance(v, list) else v)
        self.mem.ram[:] = state['ram']
        list.__setitem__(self.mem, slice(0, 65536), list(state['ram']))
        self.mem.lower_on = self.mem.upper_on = False
        self.mem.page(not self.ga_rom & 4, not self.ga_rom & 8)
        self.r[:] = state['registers']
        return self

    def screen_base(self):
        return ((self.crtc[12] & 0x30) << 10)

    def screen(self):
        """The 16 KB the CRTC shows (R12 / R13 page; no hardware scroll offset)."""
        base = self.screen_base()
        return bytes(self.mem.ram[base:base + 0x4000])


# --- cassette images ------------------------------------------------------------

def cdt_pulses(blocks):
    """Blocks of a CDT / TZX (dicts as `tzx_all_blocks` of the projects' tape
    libraries give them: `id`, `timing`, `raw`, `pause`) → pulse lengths in
    1/7 µs (the T-states of the file are 3.5 MHz ones: × 2).

    A pause is one long pulse; after a pause the level is left as it falls
    (the loaders measure edges, not levels)."""
    out = []
    marks = []                       # (index of the first pulse, block number)
    for number, b in enumerate(blocks):
        marks.append((len(out), number))
        bid = b['id']
        if bid == 0x20:
            if b['pause']:
                out.append(b['pause'] * 3500 * 2)
        elif bid == 0x12:
            out.extend([b['pulse'] * 2] * b['count'])
        elif bid == 0x13:
            out.extend(p * 2 for p in b['pulses'])
        elif bid in (0x10, 0x11, 0x14):
            t = b['timing'] or {}
            if bid == 0x10:
                t = {'pilot': 2168, 'sync1': 667, 'sync2': 735, 'zero': 855, 'one': 1710,
                     'pilotPulses': 8063 if b['raw'][0] < 128 else 3223, 'lastBits': 8}
            if bid != 0x14:
                out.extend([t['pilot'] * 2] * t['pilotPulses'])
                out.append(t['sync1'] * 2)
                out.append(t['sync2'] * 2)
            raw = b['raw']
            zero, one = t['zero'] * 2, t['one'] * 2
            for k, byte in enumerate(raw):
                bits = 8 if k < len(raw) - 1 else t['lastBits']
                for bit in range(bits):
                    p = one if byte & (0x80 >> bit) else zero
                    out.append(p)
                    out.append(p)
            if b['pause']:
                out.append(b['pause'] * 3500 * 2)
        # other blocks (text, archive info, group marks) carry no signal
    return out, marks
