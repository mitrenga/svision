const { C64TextRAM } = await import('./c64TextRAM.js?ver='+window.srcVersion);
// begin code

/**
 * The **hires bitmap** screen of the Commodore 64 as the VIC-II sees it
 * ($D011 bit 5 set, $D016 bit 4 clear): 8000 bytes of bitmap, 320 x 200
 * pixels in cells of 8 x 8 stored cell by cell — the eight bytes of cell
 * `row*40+col` are its eight lines, bit 7 the leftmost pixel — and the
 * 1000 bytes of the **screen matrix**, which in this mode hold the colours:
 * the high nibble is the colour of the set bits of a cell, the low nibble
 * the colour of the clear ones. The colour RAM and $D021 play no part, so a
 * cell has two colours of its own and nothing is shared — the C64's answer
 * to the Spectrum's attributes, without the bright bit.
 *
 * Where the two memories are is the game's business: $D018 bit 3 picks the
 * half of the 16 KB bank for the bitmap and bits 4-7 the kilobyte for the
 * matrix; the class takes them as two arrays, usually views into the
 * game's own 64 KB (Pyjamarama: bank 3, the bitmap at $E000 and the matrix
 * at $CC00).
 *
 * **The display enable bit** ($D011 bit 4) is here because a loader blanks
 * the screen with it: with the display off the chip shows the border
 * colour over the whole picture.
 *
 * Multicolour bitmap mode (160 x 200, $D016 bit 4) is not modelled — no
 * game here uses it yet.
 *
 * ## Deliberately free of DOM
 *
 * Nothing here touches `document` or a canvas; the picture goes into a
 * buffer of packed pixels, so a tool under Node paints the screen the way
 * the browser does (R-001). The entity owning a canvas is {@link
 * C64BitmapEntity}; hardware sprites over the bitmap are {@link C64Sprites}.
 *
 * ```js
 * var bitmap = new C64BitmapRAM(memory.subarray(0xE000, 0xFF40), memory.subarray(0xCC00, 0xCFE8));
 * bitmap.paint32(pixels, littleEndian);
 * ```
 */
export class C64BitmapRAM {

  /** the picture in pixels */
  static get WIDTH() { return 320; }
  static get HEIGHT() { return 200; }
  /** the picture in cells */
  static get COLS() { return 40; }
  static get ROWS() { return 25; }
  /** the two memories in bytes */
  static get BITMAP_SIZE() { return 8000; }
  static get CELLS() { return 1000; }

  /**
   * @param {Uint8Array} [bitmap] - The bitmap, 8000 bytes; used as it is (a view is not copied).
   * @param {Uint8Array} [matrix] - The screen matrix, 1000 bytes; used as it is.
   */
  constructor(bitmap, matrix) {
    this.id = 'C64BitmapRAM';

    /** the bitmap, cell by cell */
    this.bitmap = bitmap || new Uint8Array(C64BitmapRAM.BITMAP_SIZE);
    /** the colours: high nibble the set bits, low nibble the clear ones */
    this.matrix = matrix || new Uint8Array(C64BitmapRAM.CELLS);
    /** $D011 bit 4: with the display off the picture is the border colour */
    this.display = true;
    /** $D020: seen here only while the display is off */
    this.border = 14;
    /** bumped by every change; a painter compares it with the one it painted */
    this.version = 0;
  } // constructor

  /**
   * Takes other memories — or the same ones with new contents: the class
   * cannot see a write into an array, so the owner says so.
   * @param {Uint8Array} [bitmap] - 8000 bytes; the current one when omitted.
   * @param {Uint8Array} [matrix] - 1000 bytes; the current one when omitted.
   * @returns {C64BitmapRAM} This.
   */
  setMemory(bitmap, matrix) {
    if (bitmap) {
      this.bitmap = bitmap;
    }
    if (matrix) {
      this.matrix = matrix;
    }
    this.version++;
    return this;
  } // setMemory

  /**
   * $D011 bit 4.
   * @param {boolean} on - False blanks the picture to the border colour.
   * @returns {C64BitmapRAM} This.
   */
  setDisplay(on) {
    on = !!on;
    if (on !== this.display) {
      this.display = on;
      this.version++;
    }
    return this;
  } // setDisplay

  /**
   * $D020, for the blanked picture.
   * @param {number} color - 0-15.
   * @returns {C64BitmapRAM} This.
   */
  setBorder(color) {
    color &= 15;
    if (color !== this.border) {
      this.border = color;
      this.version++;
    }
    return this;
  } // setBorder

  /**
   * Clears both memories.
   * @param {number} [colors] - The byte for every cell of the matrix, 0 by default.
   * @returns {C64BitmapRAM} This.
   */
  clear(colors) {
    this.bitmap.fill(0);
    this.matrix.fill(colors === undefined ? 0 : colors & 255);
    this.version++;
    return this;
  } // clear

  /**
   * The colour index of one pixel, as the chip would show it.
   * @param {number} x - 0-319.
   * @param {number} y - 0-199.
   * @returns {number} 0-15.
   */
  pixelAt(x, y) {
    if (!this.display) {
      return this.border;
    }
    var cell = (y >> 3)*C64BitmapRAM.COLS+(x >> 3);
    var colors = this.matrix[cell];
    return (this.bitmap[cell*8+(y & 7)] & (0x80 >> (x & 7))) ? colors >> 4 : colors & 15;
  } // pixelAt

  /**
   * Paints the picture into a buffer of packed pixels, 320 x 200.
   * @param {Uint32Array} pixels - Target, 320*200 elements.
   * @param {boolean} littleEndian - Byte order of the target.
   * @returns {C64BitmapRAM} This.
   */
  paint32(pixels, littleEndian) {
    var colors = C64TextRAM.lookup(littleEndian);
    var width = C64BitmapRAM.WIDTH;
    if (!this.display) {
      pixels.fill(colors[this.border], 0, width*C64BitmapRAM.HEIGHT);
      return this;
    }
    var bitmap = this.bitmap;
    var matrix = this.matrix;
    var source = 0;
    for (var row = 0; row < C64BitmapRAM.ROWS; row++) {
      for (var col = 0; col < C64BitmapRAM.COLS; col++) {
        var pair = matrix[row*C64BitmapRAM.COLS+col];
        var fg = colors[pair >> 4];
        var bg = colors[pair & 15];
        var offset = row*8*width+col*8;
        for (var line = 0; line < 8; line++) {
          var mask = bitmap[source++];
          pixels[offset] = (mask & 0x80) ? fg : bg;
          pixels[offset+1] = (mask & 0x40) ? fg : bg;
          pixels[offset+2] = (mask & 0x20) ? fg : bg;
          pixels[offset+3] = (mask & 0x10) ? fg : bg;
          pixels[offset+4] = (mask & 0x08) ? fg : bg;
          pixels[offset+5] = (mask & 0x04) ? fg : bg;
          pixels[offset+6] = (mask & 0x02) ? fg : bg;
          pixels[offset+7] = (mask & 0x01) ? fg : bg;
          offset += width;
        }
      }
    }
    return this;
  } // paint32

} // C64BitmapRAM
