#!/usr/bin/env python3
"""cpcscreen — the picture of an Amstrad CPC from its memory and gate array
state, as a PNG.

    from cpcscreen import render, save, machine_png
    save('build/cpc/x.png', *render(ram, mode, inks, crtc))
    machine_png('build/cpc/x.png', machine)        # a cpcemu.Machine

`ram` is 64 KB, `inks` 17 hardware colour numbers (16 pens + border), `crtc`
the 6845 registers (R1, R6, R9, R12, R13 are enough). Shared (R-008) by the
projects whose original runs on a CPC. It is something to look at, not a
measure — tools compare memory bytes and gate array writes.
"""
import struct, zlib

# hardware colour number (0-31) → firmware colour number (0-26)
HARDWARE_TO_FIRMWARE = (13, 13, 19, 25, 1, 7, 10, 16, 7, 25, 24, 26, 6, 8, 15, 17,
                        1, 19, 18, 20, 0, 2, 9, 11, 4, 22, 21, 23, 3, 5, 12, 14)
LEVEL = (0, 128, 255)
BORDER = 16


def rgb(hardware):
    n = HARDWARE_TO_FIRMWARE[hardware & 31]
    return (LEVEL[(n // 3) % 3], LEVEL[n // 9], LEVEL[n % 3])


def pens(byte, mode):
    """Pens of the pixels of one byte, left to right."""
    if mode == 0:
        return (((byte >> 7) & 1) | ((byte >> 3) & 1) << 1 | ((byte >> 5) & 1) << 2 | ((byte >> 1) & 1) << 3,
                ((byte >> 6) & 1) | ((byte >> 2) & 1) << 1 | ((byte >> 4) & 1) << 2 | (byte & 1) << 3)
    if mode == 1:
        return tuple(((byte >> (7 - k)) & 1) | ((byte >> (3 - k)) & 1) << 1 for k in range(4))
    return tuple((byte >> (7 - k)) & 1 for k in range(8))


def address(crtc, row, line, column):
    """Address of a byte: character row, scanline within it, byte column."""
    ma = ((crtc[12] & 0x3F) << 8 | crtc[13]) + row * crtc[1] + (column >> 1)
    return ((ma & 0x3000) << 2) | ((line & 7) << 11) | ((ma & 0x3FF) << 1) | (column & 1)


def render(ram, mode, inks, crtc=None, border=BORDER):
    """→ (RGB rows, width). 640 dots per line, every scanline twice."""
    crtc = crtc or [63, 40, 46, 0x8E, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0]
    cols, rows, lines = crtc[1] * 2, crtc[6], crtc[9] + 1
    width = cols * 8 + 2 * border * 2
    edge = bytes(rgb(inks[16]))
    colours = [bytes(rgb(i)) for i in inks[:16]]
    repeat = {0: 4, 1: 2, 2: 1}[mode]
    out = [edge * width] * (border * 2)
    for row in range(rows):
        for line in range(lines):
            px = bytearray(edge * (border * 2))
            for col in range(cols):
                for p in pens(ram[address(crtc, row, line, col)], mode):
                    px += colours[p] * repeat
            px += edge * (border * 2)
            out.append(bytes(px))
            out.append(bytes(px))
    out += [edge * width] * (border * 2)
    return out, width


def save(path, rows, width):
    raw = b''.join(b'\x00' + r for r in rows)

    def chunk(tag, payload):
        return (struct.pack('>I', len(payload)) + tag + payload
                + struct.pack('>I', zlib.crc32(tag + payload) & 0xFFFFFFFF))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, len(rows), 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


def machine_png(path, m):
    """A picture of the state of a `cpcemu.Machine`."""
    save(path, *render(m.mem.ram, m.mode, m.inks, m.crtc))
