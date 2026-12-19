#!/usr/bin/env python3
"""sim6502 — a small MOS 6502 simulator for calling routines of an original.

Shared (R-008) by the projects whose original runs on a 6502 (Commodore 64,
Atari 8-bit). It is the counterpart of SkoolKit's Z80 simulator used by the
ZX projects: **a CPU over 64 KB and nothing else**. It does not replace the
machine emulator (VICE, Altirra) — that stays the witness of what the
original does on the real hardware; this one is for what the emulator in
batch mode cannot do cheaply: call one routine of the original over a memory
image, thousands of times, and see every byte it read and wrote.

    from sim6502 import CPU
    c = CPU(memory)                 # bytes / bytearray of 65 536
    c.call(0x4AD5, a=1, x=2)        # JSR: runs until the matching RTS
    c.run(0x0A02, stop={0x4AD5})    # runs until PC is in `stop`
    c.reads, c.writes               # when track=True: addresses read before
                                    # the program wrote them, and written
    c.coverage                      # every PC executed, when cover=True

Hardware is two optional callbacks, `io_read(addr)` and `io_write(addr,
value)`, called for addresses in `io` (a range, `$D000`-`$DFFF` by default)
— returning None from `io_read` means "plain memory". Interrupts are the
caller's: `c.irq()` pushes PC and flags and jumps through `$FFFE`.

Documented opcodes only (decimal mode included); an undocumented one raises
`Illegal`, because a program that reaches one has usually run into data.
Cycle counts are the base ones plus the taken-branch and page-crossing
penalties — good enough to pace a model of interrupts, **not** a substitute
for measuring on the emulator.
"""


class Illegal(Exception):
    pass


class Limit(Exception):
    pass


# (mnemonic, mode, cycles) by opcode
_T = {}


def _d(mn, *rows):
    for code, mode, cyc in rows:
        _T[code] = (mn, mode, cyc)


_d('ADC', (0x69, 'imm', 2), (0x65, 'zp', 3), (0x75, 'zpx', 4), (0x6D, 'abs', 4), (0x7D, 'abx', 4), (0x79, 'aby', 4), (0x61, 'izx', 6), (0x71, 'izy', 5))
_d('AND', (0x29, 'imm', 2), (0x25, 'zp', 3), (0x35, 'zpx', 4), (0x2D, 'abs', 4), (0x3D, 'abx', 4), (0x39, 'aby', 4), (0x21, 'izx', 6), (0x31, 'izy', 5))
_d('ASL', (0x0A, 'acc', 2), (0x06, 'zp', 5), (0x16, 'zpx', 6), (0x0E, 'abs', 6), (0x1E, 'abx', 7))
_d('BCC', (0x90, 'rel', 2)); _d('BCS', (0xB0, 'rel', 2)); _d('BEQ', (0xF0, 'rel', 2)); _d('BMI', (0x30, 'rel', 2))
_d('BNE', (0xD0, 'rel', 2)); _d('BPL', (0x10, 'rel', 2)); _d('BVC', (0x50, 'rel', 2)); _d('BVS', (0x70, 'rel', 2))
_d('BIT', (0x24, 'zp', 3), (0x2C, 'abs', 4))
_d('BRK', (0x00, 'imp', 7))
_d('CLC', (0x18, 'imp', 2)); _d('CLD', (0xD8, 'imp', 2)); _d('CLI', (0x58, 'imp', 2)); _d('CLV', (0xB8, 'imp', 2))
_d('CMP', (0xC9, 'imm', 2), (0xC5, 'zp', 3), (0xD5, 'zpx', 4), (0xCD, 'abs', 4), (0xDD, 'abx', 4), (0xD9, 'aby', 4), (0xC1, 'izx', 6), (0xD1, 'izy', 5))
_d('CPX', (0xE0, 'imm', 2), (0xE4, 'zp', 3), (0xEC, 'abs', 4))
_d('CPY', (0xC0, 'imm', 2), (0xC4, 'zp', 3), (0xCC, 'abs', 4))
_d('DEC', (0xC6, 'zp', 5), (0xD6, 'zpx', 6), (0xCE, 'abs', 6), (0xDE, 'abx', 7))
_d('DEX', (0xCA, 'imp', 2)); _d('DEY', (0x88, 'imp', 2))
_d('EOR', (0x49, 'imm', 2), (0x45, 'zp', 3), (0x55, 'zpx', 4), (0x4D, 'abs', 4), (0x5D, 'abx', 4), (0x59, 'aby', 4), (0x41, 'izx', 6), (0x51, 'izy', 5))
_d('INC', (0xE6, 'zp', 5), (0xF6, 'zpx', 6), (0xEE, 'abs', 6), (0xFE, 'abx', 7))
_d('INX', (0xE8, 'imp', 2)); _d('INY', (0xC8, 'imp', 2))
_d('JMP', (0x4C, 'abs', 3), (0x6C, 'ind', 5))
_d('JSR', (0x20, 'abs', 6))
_d('LDA', (0xA9, 'imm', 2), (0xA5, 'zp', 3), (0xB5, 'zpx', 4), (0xAD, 'abs', 4), (0xBD, 'abx', 4), (0xB9, 'aby', 4), (0xA1, 'izx', 6), (0xB1, 'izy', 5))
_d('LDX', (0xA2, 'imm', 2), (0xA6, 'zp', 3), (0xB6, 'zpy', 4), (0xAE, 'abs', 4), (0xBE, 'aby', 4))
_d('LDY', (0xA0, 'imm', 2), (0xA4, 'zp', 3), (0xB4, 'zpx', 4), (0xAC, 'abs', 4), (0xBC, 'abx', 4))
_d('LSR', (0x4A, 'acc', 2), (0x46, 'zp', 5), (0x56, 'zpx', 6), (0x4E, 'abs', 6), (0x5E, 'abx', 7))
_d('NOP', (0xEA, 'imp', 2))
_d('ORA', (0x09, 'imm', 2), (0x05, 'zp', 3), (0x15, 'zpx', 4), (0x0D, 'abs', 4), (0x1D, 'abx', 4), (0x19, 'aby', 4), (0x01, 'izx', 6), (0x11, 'izy', 5))
_d('PHA', (0x48, 'imp', 3)); _d('PHP', (0x08, 'imp', 3)); _d('PLA', (0x68, 'imp', 4)); _d('PLP', (0x28, 'imp', 4))
_d('ROL', (0x2A, 'acc', 2), (0x26, 'zp', 5), (0x36, 'zpx', 6), (0x2E, 'abs', 6), (0x3E, 'abx', 7))
_d('ROR', (0x6A, 'acc', 2), (0x66, 'zp', 5), (0x76, 'zpx', 6), (0x6E, 'abs', 6), (0x7E, 'abx', 7))
_d('RTI', (0x40, 'imp', 6)); _d('RTS', (0x60, 'imp', 6))
_d('SBC', (0xE9, 'imm', 2), (0xE5, 'zp', 3), (0xF5, 'zpx', 4), (0xED, 'abs', 4), (0xFD, 'abx', 4), (0xF9, 'aby', 4), (0xE1, 'izx', 6), (0xF1, 'izy', 5))
_d('SEC', (0x38, 'imp', 2)); _d('SED', (0xF8, 'imp', 2)); _d('SEI', (0x78, 'imp', 2))
_d('STA', (0x85, 'zp', 3), (0x95, 'zpx', 4), (0x8D, 'abs', 4), (0x9D, 'abx', 5), (0x99, 'aby', 5), (0x81, 'izx', 6), (0x91, 'izy', 6))
_d('STX', (0x86, 'zp', 3), (0x96, 'zpy', 4), (0x8E, 'abs', 4))
_d('STY', (0x84, 'zp', 3), (0x94, 'zpx', 4), (0x8C, 'abs', 4))
_d('TAX', (0xAA, 'imp', 2)); _d('TAY', (0xA8, 'imp', 2)); _d('TSX', (0xBA, 'imp', 2))
_d('TXA', (0x8A, 'imp', 2)); _d('TXS', (0x9A, 'imp', 2)); _d('TYA', (0x98, 'imp', 2))

OPCODES = _T
_WRITERS = {'STA', 'STX', 'STY'}
_RMW = {'ASL', 'LSR', 'ROL', 'ROR', 'INC', 'DEC'}


class CPU:
    """A 6502 over `mem`. Registers are plain attributes; flags are the
    separate booleans `n v d i z c`."""

    def __init__(self, mem, track=False, cover=False, io=range(0xD000, 0xE000),
                 io_read=None, io_write=None):
        self.mem = bytearray(mem)
        if len(self.mem) != 65536:
            raise ValueError('memory must be 65 536 bytes')
        self.a = self.x = self.y = 0
        self.sp = 0xFF
        self.pc = 0
        self.n = self.v = self.d = self.z = self.c = False
        self.i = True
        self.cycles = 0
        self.steps = 0
        self.track, self.cover = track, cover
        self.reads, self.writes, self.coverage = set(), set(), set()
        self.io_lo, self.io_hi = (io.start, io.stop) if io else (0x10000, 0x10000)
        self.io_read, self.io_write = io_read, io_write
        self.write_log = None            # a list → (addr, value) of every write, in order
        # the caller's hardware: `on_timer(cpu)` is called when `cycles`
        # reaches `timer_at`; while `irq_line` is up and I is clear, the
        # interrupt is taken before the next instruction
        self.timer_at = float('inf')
        self.on_timer = None
        self.irq_line = False

    # --- memory ----------------------------------------------------------
    def rd(self, a):
        if self.io_lo <= a < self.io_hi and self.io_read:
            v = self.io_read(a)
            if v is not None:
                return v
        if self.track and a not in self.writes:
            self.reads.add(a)
        return self.mem[a]

    def wr(self, a, v):
        if self.io_lo <= a < self.io_hi and self.io_write:
            if self.io_write(a, v) is not None:
                return
        if self.track:
            self.writes.add(a)
        if self.write_log is not None:
            self.write_log.append((a, v))
        self.mem[a] = v

    def push(self, v):
        self.wr(0x100 + self.sp, v); self.sp = (self.sp - 1) & 0xFF

    def pull(self):
        self.sp = (self.sp + 1) & 0xFF
        return self.rd(0x100 + self.sp)

    # --- flags -----------------------------------------------------------
    def p(self, brk=True):
        return (self.n << 7 | self.v << 6 | 0x20 | (0x10 if brk else 0) | self.d << 3
                | self.i << 2 | self.z << 1 | int(self.c))

    def set_p(self, v):
        self.n, self.v, self.d = bool(v & 0x80), bool(v & 0x40), bool(v & 8)
        self.i, self.z, self.c = bool(v & 4), bool(v & 2), bool(v & 1)

    def _nz(self, v):
        self.n, self.z = v >= 0x80, v == 0
        return v

    # --- interrupts ------------------------------------------------------
    def irq(self, vector=0xFFFE, force=False):
        """Maskable interrupt; returns False when I is set (unless `force`,
        which is an NMI with `vector=0xFFFA`)."""
        if self.i and not force:
            return False
        self.push(self.pc >> 8); self.push(self.pc & 0xFF); self.push(self.p(brk=False))
        self.i = True
        self.pc = self.mem[vector] | self.mem[vector + 1] << 8
        self.cycles += 7
        return True

    # --- one instruction -------------------------------------------------
    def step(self):
        mem, pc = self.mem, self.pc
        if self.cover:
            self.coverage.add(pc)
        op = mem[pc]
        try:
            mn, mode, cyc = _T[op]
        except KeyError:
            raise Illegal('undocumented opcode $%02X at $%04X' % (op, pc))
        self.steps += 1
        ea = None
        if mode == 'imp' or mode == 'acc':
            pc += 1
        elif mode == 'imm':
            ea = pc + 1; pc += 2
        elif mode == 'zp':
            ea = mem[pc + 1]; pc += 2
        elif mode == 'zpx':
            ea = (mem[pc + 1] + self.x) & 0xFF; pc += 2
        elif mode == 'zpy':
            ea = (mem[pc + 1] + self.y) & 0xFF; pc += 2
        elif mode == 'abs':
            ea = mem[pc + 1] | mem[(pc + 2) & 0xFFFF] << 8; pc += 3
        elif mode == 'abx':
            b = mem[pc + 1] | mem[(pc + 2) & 0xFFFF] << 8
            ea = (b + self.x) & 0xFFFF; pc += 3
            if (b ^ ea) & 0xFF00 and mn not in _WRITERS and mn not in _RMW: cyc += 1
        elif mode == 'aby':
            b = mem[pc + 1] | mem[(pc + 2) & 0xFFFF] << 8
            ea = (b + self.y) & 0xFFFF; pc += 3
            if (b ^ ea) & 0xFF00 and mn not in _WRITERS: cyc += 1
        elif mode == 'izx':
            z = (mem[pc + 1] + self.x) & 0xFF
            ea = self.rd(z) | self.rd((z + 1) & 0xFF) << 8; pc += 2
        elif mode == 'izy':
            z = mem[pc + 1]
            b = self.rd(z) | self.rd((z + 1) & 0xFF) << 8
            ea = (b + self.y) & 0xFFFF; pc += 2
            if (b ^ ea) & 0xFF00 and mn not in _WRITERS: cyc += 1
        elif mode == 'rel':
            o = mem[pc + 1]; pc += 2
            ea = (pc + (o - 256 if o & 0x80 else o)) & 0xFFFF
        elif mode == 'ind':
            b = mem[pc + 1] | mem[(pc + 2) & 0xFFFF] << 8
            ea = self.rd(b) | self.rd((b & 0xFF00) | ((b + 1) & 0xFF)) << 8; pc += 3
        self.pc = pc & 0xFFFF
        self.cycles += cyc
        getattr(self, '_' + mn)(mode, ea)

    # --- instructions ----------------------------------------------------
    def _LDA(self, m, ea): self.a = self._nz(self.rd(ea))
    def _LDX(self, m, ea): self.x = self._nz(self.rd(ea))
    def _LDY(self, m, ea): self.y = self._nz(self.rd(ea))
    def _STA(self, m, ea): self.wr(ea, self.a)
    def _STX(self, m, ea): self.wr(ea, self.x)
    def _STY(self, m, ea): self.wr(ea, self.y)
    def _TAX(self, m, ea): self.x = self._nz(self.a)
    def _TAY(self, m, ea): self.y = self._nz(self.a)
    def _TXA(self, m, ea): self.a = self._nz(self.x)
    def _TYA(self, m, ea): self.a = self._nz(self.y)
    def _TSX(self, m, ea): self.x = self._nz(self.sp)
    def _TXS(self, m, ea): self.sp = self.x
    def _INX(self, m, ea): self.x = self._nz((self.x + 1) & 0xFF)
    def _INY(self, m, ea): self.y = self._nz((self.y + 1) & 0xFF)
    def _DEX(self, m, ea): self.x = self._nz((self.x - 1) & 0xFF)
    def _DEY(self, m, ea): self.y = self._nz((self.y - 1) & 0xFF)
    def _INC(self, m, ea): self.wr(ea, self._nz((self.rd(ea) + 1) & 0xFF))
    def _DEC(self, m, ea): self.wr(ea, self._nz((self.rd(ea) - 1) & 0xFF))
    def _AND(self, m, ea): self.a = self._nz(self.a & self.rd(ea))
    def _ORA(self, m, ea): self.a = self._nz(self.a | self.rd(ea))
    def _EOR(self, m, ea): self.a = self._nz(self.a ^ self.rd(ea))
    def _CLC(self, m, ea): self.c = False
    def _SEC(self, m, ea): self.c = True
    def _CLD(self, m, ea): self.d = False
    def _SED(self, m, ea): self.d = True
    def _CLI(self, m, ea): self.i = False
    def _SEI(self, m, ea): self.i = True
    def _CLV(self, m, ea): self.v = False
    def _NOP(self, m, ea): pass

    def _BIT(self, m, ea):
        v = self.rd(ea)
        self.n, self.v, self.z = bool(v & 0x80), bool(v & 0x40), (v & self.a) == 0

    def _cmp(self, r, ea):
        v = self.rd(ea)
        self.c = r >= v
        self._nz((r - v) & 0xFF)

    def _CMP(self, m, ea): self._cmp(self.a, ea)
    def _CPX(self, m, ea): self._cmp(self.x, ea)
    def _CPY(self, m, ea): self._cmp(self.y, ea)

    def _ADC(self, m, ea):
        v, a, c = self.rd(ea), self.a, int(self.c)
        if self.d:
            lo = (a & 15) + (v & 15) + c
            hi = (a >> 4) + (v >> 4)
            if lo > 9: lo += 6; hi += 1
            self.z = ((a + v + c) & 0xFF) == 0
            self.n = bool(hi & 8)
            self.v = bool(~(a ^ v) & (a ^ (hi << 4)) & 0x80)
            if hi > 9: hi += 6
            self.c = hi > 15
            self.a = ((hi << 4) | (lo & 15)) & 0xFF
        else:
            r = a + v + c
            self.v = bool(~(a ^ v) & (a ^ r) & 0x80)
            self.c = r > 0xFF
            self.a = self._nz(r & 0xFF)

    def _SBC(self, m, ea):
        v, a, c = self.rd(ea), self.a, int(self.c)
        r = a - v - (1 - c)
        self.v = bool((a ^ v) & (a ^ r) & 0x80)
        if self.d:
            lo = (a & 15) - (v & 15) - (1 - c)
            hi = (a >> 4) - (v >> 4)
            if lo < 0: lo -= 6; hi -= 1
            if hi < 0: hi -= 6
            self._nz(r & 0xFF)
            self.c = r >= 0
            self.a = ((hi << 4) | (lo & 15)) & 0xFF
        else:
            self.c = r >= 0
            self.a = self._nz(r & 0xFF)

    def _shift(self, m, ea, f):
        if m == 'acc':
            self.a = self._nz(f(self.a))
        else:
            self.wr(ea, self._nz(f(self.rd(ea))))

    def _asl(self, v):
        self.c = bool(v & 0x80); return (v << 1) & 0xFF

    def _lsr(self, v):
        self.c = bool(v & 1); return v >> 1

    def _rol(self, v):
        r = ((v << 1) | int(self.c)) & 0xFF; self.c = bool(v & 0x80); return r

    def _ror(self, v):
        r = (v >> 1) | (0x80 if self.c else 0); self.c = bool(v & 1); return r

    def _ASL(self, m, ea): self._shift(m, ea, self._asl)
    def _LSR(self, m, ea): self._shift(m, ea, self._lsr)
    def _ROL(self, m, ea): self._shift(m, ea, self._rol)
    def _ROR(self, m, ea): self._shift(m, ea, self._ror)

    def _branch(self, cond, ea):
        if cond:
            self.cycles += 2 if (self.pc ^ ea) & 0xFF00 else 1
            self.pc = ea

    def _BCC(self, m, ea): self._branch(not self.c, ea)
    def _BCS(self, m, ea): self._branch(self.c, ea)
    def _BEQ(self, m, ea): self._branch(self.z, ea)
    def _BNE(self, m, ea): self._branch(not self.z, ea)
    def _BMI(self, m, ea): self._branch(self.n, ea)
    def _BPL(self, m, ea): self._branch(not self.n, ea)
    def _BVS(self, m, ea): self._branch(self.v, ea)
    def _BVC(self, m, ea): self._branch(not self.v, ea)
    def _JMP(self, m, ea): self.pc = ea

    def _JSR(self, m, ea):
        r = (self.pc - 1) & 0xFFFF
        self.push(r >> 8); self.push(r & 0xFF)
        self.pc = ea

    def _RTS(self, m, ea):
        lo = self.pull(); self.pc = ((lo | self.pull() << 8) + 1) & 0xFFFF

    def _RTI(self, m, ea):
        self.set_p(self.pull())
        lo = self.pull(); self.pc = lo | self.pull() << 8

    def _PHA(self, m, ea): self.push(self.a)
    def _PHP(self, m, ea): self.push(self.p())
    def _PLA(self, m, ea): self.a = self._nz(self.pull())
    def _PLP(self, m, ea): self.set_p(self.pull())

    def _BRK(self, m, ea):
        r = (self.pc + 1) & 0xFFFF
        self.push(r >> 8); self.push(r & 0xFF); self.push(self.p())
        self.i = True
        self.pc = self.mem[0xFFFE] | self.mem[0xFFFF] << 8

    # --- running ---------------------------------------------------------
    def run(self, pc=None, stop=(), limit=50_000_000, each=None):
        """Run from `pc` until PC is in `stop`. `each(cpu)` is called before
        every instruction (the caller's hardware model: raise interrupts,
        advance a raster counter); `limit` is in instructions."""
        if pc is not None:
            self.pc = pc
        stop = stop if isinstance(stop, (set, frozenset)) else set(stop)
        end = self.steps + limit
        step = self.step
        while self.pc not in stop:
            if self.cycles >= self.timer_at:
                self.on_timer(self)
            if self.irq_line and not self.i:
                self.irq()
                if self.pc in stop:
                    break
            if each:
                each(self)
            step()
            if self.steps >= end:
                raise Limit('no stop within %d instructions, PC $%04X' % (limit, self.pc))
        return self

    RETURN = 0xFFF0        # a return address no program has

    def call(self, addr, a=None, x=None, y=None, limit=50_000_000, each=None, stop=()):
        """JSR `addr` and run until its RTS (or until an address in `stop`)."""
        if a is not None: self.a = a
        if x is not None: self.x = x
        if y is not None: self.y = y
        r = self.RETURN - 1
        self.push(r >> 8); self.push(r & 0xFF)
        return self.run(addr, stop={self.RETURN} | set(stop), limit=limit, each=each)
