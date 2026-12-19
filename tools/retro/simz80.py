#!/usr/bin/env python3
"""simz80 — SkoolKit's Z80 simulator for machines that are not a ZX Spectrum.

Shared (R-008) by the projects whose original runs on a Z80 outside the
Spectrum (Amstrad CPC first). The counterpart of `sim6502.py`: **a CPU over
64 KB and nothing else** — the machine around it (paging, ports, interrupts,
video timing) is the caller's.

SkoolKit's `Simulator` is written for the Spectrum 48K and refuses every
write below `$4000` (the ROM). A machine with RAM there needs those writes,
so this module loads SkoolKit's own source with that one guard removed —
nothing else of the simulator is touched, no copy of it is kept here.

    from simz80 import simulator_class, find_skoolkit
    Simulator = simulator_class()        # SkoolKit's class, RAM everywhere
    sim = Simulator(memory, {'PC': 0, 'SP': 0xC000})

`memory` may be any object with integer `__getitem__` / `__setitem__`; a
`list` subclass that overrides only `__setitem__` keeps reads at C speed and
is what a paged machine wants (see `cpc/cpcemu.py`).

`cpc_nops()` is the instruction timing of the Amstrad CPC, where the gate
array stretches every bus cycle to the 1 MHz grid, so an instruction lasts a
whole number of microseconds ("NOPs") that the Spectrum T-state count does
not give by simple rounding.
"""
import os
import sys
import types

_CLASS = None


def find_skoolkit(start=None):
    """Path of the SkoolKit vendored in svision (`sources/skoolkit`)."""
    here = os.path.dirname(os.path.abspath(__file__))
    p = os.path.normpath(os.path.join(here, '..', '..', 'sources', 'skoolkit'))
    if os.path.isdir(p):
        return p
    raise FileNotFoundError('SkoolKit is not in svision/sources/skoolkit '
                            '(tools/retro/fetchsources.py fetches it)')


def simulator_class():
    """SkoolKit's `Simulator` with writes below `$4000` allowed."""
    global _CLASS
    if _CLASS is not None:
        return _CLASS
    sk = find_skoolkit()
    if sk not in sys.path:
        sys.path.insert(0, sk)
    path = os.path.join(sk, 'skoolkit', 'simulator.py')
    source = open(path).read()
    count = source.count('> 0x3FFF')
    if count < 20:
        raise RuntimeError('simulator.py of SkoolKit has an unexpected shape '
                           '(%d ROM guards)' % count)
    # every guard has the form `if <address> > 0x3FFF:` — the address is
    # always a 16-bit value, so `>= 0` holds and the write always happens
    source = source.replace('> 0x3FFF', '>= 0')
    module = types.ModuleType('skoolkit_simulator_ram')
    module.__file__ = path
    module.__package__ = 'skoolkit'
    exec(compile(source, path, 'exec'), module.__dict__)
    _CLASS = module.Simulator
    return _CLASS


# --- Amstrad CPC instruction timing -------------------------------------------
#
# Microseconds by the T-state count SkoolKit charges (which also tells a
# taken branch from a not taken one), with the opcodes that break the rule.
# The rule behind the numbers: WAIT is released once in four clock cycles,
# so T2 of every memory cycle (and TW of every I/O cycle) falls on the same
# phase of the 4 MHz clock.

_MAIN = {4: 1, 5: 2, 6: 2, 7: 2, 8: 3, 10: 3, 11: 4, 12: 3, 13: 4, 16: 5, 17: 5, 19: 6}
_MAIN_11_AS_3 = frozenset((0x09, 0x19, 0x29, 0x39,      # ADD HL,rr
                           0x34, 0x35,                  # INC (HL) / DEC (HL)
                           0xD3, 0xDB))                 # OUT (n),A / IN A,(n)
_CB = {8: 2, 12: 3, 15: 4}
_ED = {8: 2, 9: 3, 12: 4, 14: 4, 15: 4, 16: 5, 18: 5, 20: 6, 21: 6}
_ED_16_AS_4 = frozenset((0xA1, 0xA9, 0xB1, 0xB9))        # CPI CPD and the end of CPIR CPDR
_XY = {8: 2, 10: 3, 11: 3, 14: 4, 15: 4, 19: 5, 20: 6, 23: 6}
_XYCB = {20: 6, 23: 7}


def cpc_nops(memory, pc, tstates):
    """Microseconds the instruction at `pc` takes on a CPC, given the
    T-states SkoolKit charged for it."""
    op = memory[pc]
    if op == 0xCB:
        n = _CB.get(tstates)
    elif op == 0xED:
        n = _ED.get(tstates)
        if tstates == 16 and memory[(pc + 1) & 0xFFFF] in _ED_16_AS_4:
            n = 4
    elif op == 0xDD or op == 0xFD:
        op2 = memory[(pc + 1) & 0xFFFF]
        if op2 == 0xCB:
            n = _XYCB.get(tstates)
        else:
            n = _XY.get(tstates)
            if op2 == 0xE5 and tstates == 15:           # PUSH IX
                n = 5
            elif op2 == 0x36 and tstates == 19:         # LD (IX+d),n
                n = 6
            elif op2 == 0xE3 and tstates == 23:         # EX (SP),IX
                n = 7
    else:
        n = _MAIN.get(tstates)
        if tstates == 11 and op in _MAIN_11_AS_3:
            n = 3
    if n is None:
        n = (tstates + 3) // 4
    return n


def cpc_main_table():
    """`table[opcode][tstates]` → microseconds for unprefixed opcodes; None
    for the four prefixes (use `cpc_nops`). The fast path of a run loop."""
    table = []
    for op in range(256):
        if op in (0xCB, 0xED, 0xDD, 0xFD):
            table.append(None)
            continue
        row = dict(_MAIN)
        if op in _MAIN_11_AS_3:
            row[11] = 3
        table.append(row)
    return table
