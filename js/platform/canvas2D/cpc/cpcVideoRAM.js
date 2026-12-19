const { CPCColor } = await import('./cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * The screen of the Amstrad CPC as the CRTC 6845 and the gate array see it:
 * 16 KB of video memory, one of three modes for the whole picture, 16 pens
 * and a border, each showing one of the 27 colours.
 *
 * ## Where a byte is
 *
 * The CRTC counts character rows and the raster lines inside them; the
 * address of a byte is
 *
 * ```
 * MA      = (R12 << 8 | R13) + row * R1 + (column >> 1)
 * address = (MA & $3000) << 2 | (line & 7) << 11 | (MA & $3FF) << 1 | (column & 1)
 * ```
 *
 * so the eight raster lines of a character row lie `$800` apart and a
 * character is two bytes wide. The standard picture is 40 x 25 characters,
 * 80 bytes x 200 lines. The class takes the memory as an array of 64 KB (a
 * game's own) or of 16 KB (the page alone) and {@link CPCVideoRAM#address}
 * is the formula above, reduced to the array it has.
 *
 * ## What a byte shows
 *
 * | mode | pixels a line | pixels a byte | pens | the bits of a pixel (pen bit 0, 1, 2, 3) |
 * |---|---|---|---|---|
 * | 0 | 160 | 2 | 16 | left 7, 3, 5, 1 — right 6, 2, 4, 0 |
 * | 1 | 320 | 4 | 4 | k-th from the left: 7-k, 3-k |
 * | 2 | 640 | 8 | 2 | k-th from the left: 7-k |
 *
 * The picture is always painted **640 x 200**: a pixel of mode 0 is four
 * columns of the frame, of mode 1 two. The pens and the border hold
 * **firmware** colour numbers ({@link CPCColor}).
 *
 * ## Text
 *
 * {@link CPCVideoRAM#printChar} and {@link CPCVideoRAM#print} write
 * characters of an 8x8 font into the memory the way the firmware's `TXT
 * OUTPUT` does, in any of the modes — 20, 40 or 80 columns — with a pen and
 * a paper, a cursor, new lines and the roll of the picture by a character
 * row. That is what the boot and a loading screen need; a game drawing with
 * its own code writes the memory itself.
 *
 * ## Deliberately free of DOM
 *
 * Nothing here touches `document` or a canvas; the picture goes into a
 * buffer of packed pixels, so a tool under Node paints the screen the way
 * the browser does (R-001). The entity owning a canvas is {@link
 * CPCVideoRAMEntity}.
 *
 * ```js
 * var video = new CPCVideoRAM(memory);           // the game's 64 KB, the page at $C000
 * video.setMode(0).setPens([0, 24, 20, 6]);
 * video.paint32(pixels, littleEndian);
 * ```
 */
export class CPCVideoRAM {

  /** the frame in pixels */
  static get WIDTH() { return 640; }
  static get HEIGHT() { return 200; }
  /** the video memory in bytes */
  static get SIZE() { return 0x4000; }
  /** pixels of the frame one pixel of a mode covers */
  static get PIXEL_WIDTH() { return [4, 2, 1]; }
  /** pixels in a byte, by mode */
  static get PIXELS_PER_BYTE() { return [2, 4, 8]; }
  /** pens, by mode */
  static get PENS() { return [16, 4, 2]; }
  /** the CRTC's R2 and R7 of the standard picture: where the frame's left and top edges are */
  static get HSYNC() { return 46; }
  static get VSYNC() { return 30; }

  /**
   * The pens of the pixels of one byte, left to right.
   * @param {number} byte - 0-255.
   * @param {number} mode - 0, 1 or 2.
   * @returns {number[]} 2, 4 or 8 pens.
   */
  static pensOfByte(byte, mode) {
    return CPCVideoRAM.decodeTables()[mode][byte & 255];
  } // pensOfByte

  /**
   * The byte holding these pens, left to right — the inverse of
   * {@link CPCVideoRAM.pensOfByte}.
   * @param {number[]} pens - 2, 4 or 8 pens.
   * @param {number} mode - 0, 1 or 2.
   * @returns {number} 0-255.
   */
  static byteOfPens(pens, mode) {
    var byte = 0;
    if (mode === 0) {
      for (var k = 0; k < 2; k++) {
        var p = pens[k] & 15;
        byte |= ((p & 1) << (7-k)) | (((p >> 1) & 1) << (3-k)) | (((p >> 2) & 1) << (5-k)) | (((p >> 3) & 1) << (1-k));
      }
    } else if (mode === 1) {
      for (var k = 0; k < 4; k++) {
        var p = pens[k] & 3;
        byte |= ((p & 1) << (7-k)) | (((p >> 1) & 1) << (3-k));
      }
    } else {
      for (var k = 0; k < 8; k++) {
        byte |= (pens[k] & 1) << (7-k);
      }
    }
    return byte;
  } // byteOfPens

  /**
   * The tables behind {@link CPCVideoRAM.pensOfByte}: for each mode and
   * byte the pens of its pixels. Built once.
   * @returns {Array} `[mode][byte]` → array of pens.
   */
  static decodeTables() {
    if (!CPCVideoRAM.tables) {
      var tables = [[], [], []];
      for (var b = 0; b < 256; b++) {
        tables[0].push([
          ((b >> 7) & 1) | (((b >> 3) & 1) << 1) | (((b >> 5) & 1) << 2) | (((b >> 1) & 1) << 3),
          ((b >> 6) & 1) | (((b >> 2) & 1) << 1) | (((b >> 4) & 1) << 2) | ((b & 1) << 3)
        ]);
        var four = [], eight = [];
        for (var k = 0; k < 4; k++) {
          four.push(((b >> (7-k)) & 1) | (((b >> (3-k)) & 1) << 1));
        }
        for (var k = 0; k < 8; k++) {
          eight.push((b >> (7-k)) & 1);
        }
        tables[1].push(four);
        tables[2].push(eight);
      }
      CPCVideoRAM.tables = tables;
    }
    return CPCVideoRAM.tables;
  } // decodeTables

  /**
   * The 27 colours packed for a `Uint32Array` over an `ImageData`.
   * @param {boolean} littleEndian - Whether to pack for a little-endian machine.
   * @returns {Uint32Array} 27 packed opaque pixels, by firmware number.
   */
  static lookup(littleEndian) {
    var key = littleEndian ? 'le' : 'be';
    if (!CPCVideoRAM.lookups[key]) {
      var table = new Uint32Array(27);
      for (var i = 0; i < 27; i++) {
        var rgb = CPCColor.rgb(i);
        table[i] = (littleEndian
          ? (255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]
          : (rgb[0] << 24) | (rgb[1] << 16) | (rgb[2] << 8) | 255) >>> 0;
      }
      CPCVideoRAM.lookups[key] = table;
    }
    return CPCVideoRAM.lookups[key];
  } // lookup

  /**
   * @param {Uint8Array} [memory] - 64 KB (the game's memory) or 16 KB (the
   *        page alone); used as it is, a view is not copied. The class
   *        makes 16 KB of its own without it.
   */
  constructor(memory) {
    this.id = 'CPCVideoRAM';

    /** the memory the picture is read from */
    this.memory = memory || new Uint8Array(CPCVideoRAM.SIZE);
    /** the gate array's mode: 0, 1 or 2 */
    this.mode = 1;
    /** the firmware colours of the 16 pens */
    this.pens = CPCColor.DEFAULT_PENS.slice();
    /** the firmware colour of the border — seen here only while the display is off */
    this.border = CPCColor.DEFAULT_BORDER;
    /** false shows the border colour over the whole picture (R6 = 0, a blanking loader) */
    this.display = true;
    /** the CRTC: R1 characters a row, R6 character rows, R9+1 raster lines a row, R12/R13 the start */
    this.columns = 40;
    this.rows = 25;
    this.lines = 8;
    this.start = 0x3000;
    /** the CRTC: R2 and R7, the positions of the syncs — they place the picture on the screen */
    this.hsync = CPCVideoRAM.HSYNC;
    this.vsync = CPCVideoRAM.VSYNC;
    /** the text cursor, in character cells of the current mode */
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorVisible = false;
    /** the pen and the paper `print` writes with */
    this.textPen = 1;
    this.textPaper = 0;
    /** bumped by every change; a painter compares it with the one it painted */
    this.version = 0;
  } // constructor

  // ---------------------------------------------------------------- registers

  /**
   * Takes another memory — or the same one with new contents: the class
   * cannot see a write into an array, so the owner says so.
   * @param {Uint8Array} [memory] - 64 KB or 16 KB; the current one when omitted.
   * @returns {CPCVideoRAM} This.
   */
  setMemory(memory) {
    if (memory) {
      this.memory = memory;
    }
    this.version++;
    return this;
  } // setMemory

  /**
   * The gate array's mode.
   * @param {number} mode - 0, 1 or 2 (3 is mode 0 with 4 pens on the chip; taken as 0).
   * @returns {CPCVideoRAM} This.
   */
  setMode(mode) {
    mode &= 3;
    if (mode === 3) {
      mode = 0;
    }
    if (mode !== this.mode) {
      this.mode = mode;
      this.version++;
    }
    return this;
  } // setMode

  /**
   * The colour of one pen.
   * @param {number} pen - 0-15.
   * @param {number} color - Firmware colour 0-26.
   * @returns {CPCVideoRAM} This.
   */
  setPen(pen, color) {
    pen &= 15;
    if (this.pens[pen] !== color) {
      this.pens[pen] = color;
      this.version++;
    }
    return this;
  } // setPen

  /**
   * The colours of the pens from pen 0 up.
   * @param {number[]} colors - Firmware colours; pens past the end keep theirs.
   * @returns {CPCVideoRAM} This.
   */
  setPens(colors) {
    for (var pen = 0; pen < colors.length && pen < 16; pen++) {
      this.setPen(pen, colors[pen]);
    }
    return this;
  } // setPens

  /**
   * The border colour, for the blanked picture.
   * @param {number} color - Firmware colour 0-26.
   * @returns {CPCVideoRAM} This.
   */
  setBorder(color) {
    if (color !== this.border) {
      this.border = color;
      this.version++;
    }
    return this;
  } // setBorder

  /**
   * Blanks the picture to the border colour, or shows it again.
   * @param {boolean} on - False blanks.
   * @returns {CPCVideoRAM} This.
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
   * The CRTC registers that shape the picture. The frame stays 640 x 200:
   * what does not fit is not painted, what is missing is border.
   *
   * The frame is where the standard picture is (R2 = 46, R7 = 30). The
   * monitor follows the syncs, so a picture with another R2 or R7 moves:
   * a character to the right for every one R2 is smaller, a character row
   * down for every one R7 is smaller. A loader that narrows the picture to
   * 32 characters and sets R2 = 42 has it in the middle of the frame.
   * @param {Object} registers - Any of `columns` (R1), `rows` (R6), `lines`
   *        (R9+1), `start` (R12 << 8 | R13), `hsync` (R2) and `vsync` (R7).
   * @returns {CPCVideoRAM} This.
   */
  setCRTC(registers) {
    ['columns', 'rows', 'lines', 'start', 'hsync', 'vsync'].forEach((key) => {
      if (registers[key] !== undefined && registers[key] !== this[key]) {
        this[key] = registers[key];
        this.version++;
      }
    });
    return this;
  } // setCRTC

  // ---------------------------------------------------------------- memory

  /**
   * The index into `memory` of one byte of the picture.
   * @param {number} row - The character row.
   * @param {number} line - The raster line inside it, 0-7.
   * @param {number} column - The byte column, 0-79 on the standard picture.
   * @returns {number} The index; an address when the memory is 64 KB.
   */
  address(row, line, column) {
    var ma = this.start+row*this.columns+(column >> 1);
    var address = ((ma & 0x3000) << 2) | ((line & 7) << 11) | ((ma & 0x3FF) << 1) | (column & 1);
    return this.memory.length > CPCVideoRAM.SIZE ? address : address & 0x3FFF;
  } // address

  /**
   * The index of the byte holding a pixel of the current mode.
   * @param {number} x - The pixel column in the current mode.
   * @param {number} y - The raster line, 0-199.
   * @returns {number} The index into `memory`.
   */
  pixelAddress(x, y) {
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    return this.address(Math.floor(y/this.lines), y%this.lines, Math.floor(x/perByte));
  } // pixelAddress

  /**
   * The pen of one pixel of the current mode.
   * @param {number} x - The pixel column in the current mode (0-159, 0-319 or 0-639).
   * @param {number} y - The raster line, 0-199.
   * @returns {number} The pen.
   */
  penAt(x, y) {
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    return CPCVideoRAM.decodeTables()[this.mode][this.memory[this.pixelAddress(x, y)]][x%perByte];
  } // penAt

  /**
   * The firmware colour of one pixel, as the screen would show it.
   * @param {number} x - The pixel column in the current mode.
   * @param {number} y - The raster line.
   * @returns {number} 0-26.
   */
  pixelAt(x, y) {
    return this.display ? this.pens[this.penAt(x, y)] : this.border;
  } // pixelAt

  /**
   * Sets one pixel of the current mode to a pen.
   * @param {number} x - The pixel column in the current mode.
   * @param {number} y - The raster line.
   * @param {number} pen - The pen.
   * @returns {CPCVideoRAM} This.
   */
  setPixel(x, y, pen) {
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    var at = this.pixelAddress(x, y);
    var pens = CPCVideoRAM.decodeTables()[this.mode][this.memory[at]].slice();
    pens[x%perByte] = pen;
    this.memory[at] = CPCVideoRAM.byteOfPens(pens, this.mode);
    this.version++;
    return this;
  } // setPixel

  /**
   * Fills the whole picture with a pen.
   * @param {number} [pen] - 0 by default.
   * @returns {CPCVideoRAM} This.
   */
  clear(pen) {
    var count = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    var pens = [];
    for (var k = 0; k < count; k++) {
      pens.push(pen || 0);
    }
    var byte = CPCVideoRAM.byteOfPens(pens, this.mode);
    var bytes = this.columns*2;
    for (var row = 0; row < this.rows; row++) {
      for (var line = 0; line < this.lines; line++) {
        for (var column = 0; column < bytes; column++) {
          this.memory[this.address(row, line, column)] = byte;
        }
      }
    }
    this.cursorX = this.cursorY = 0;
    this.version++;
    return this;
  } // clear

  // ---------------------------------------------------------------- text

  /** character columns of the current mode: 20, 40 or 80 on the standard picture */
  get textColumns() {
    return (this.columns*2*CPCVideoRAM.PIXELS_PER_BYTE[this.mode]) >> 3;
  } // textColumns

  /**
   * Writes one glyph at a character cell, pen on paper, as `TXT OUTPUT` does.
   * @param {Uint8Array} glyph - Eight row masks, bit 7 the leftmost pixel.
   * @param {number} column - The cell column in the current mode.
   * @param {number} row - The cell row.
   * @param {number} [pen] - The pen of the set bits; the text pen by default.
   * @param {number} [paper] - The pen of the clear bits; the text paper by default.
   * @returns {CPCVideoRAM} This.
   */
  printGlyph(glyph, column, row, pen, paper) {
    pen = pen === undefined ? this.textPen : pen;
    paper = paper === undefined ? this.textPaper : paper;
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    var bytes = 8/perByte;
    var pens = new Array(perByte);
    for (var line = 0; line < 8; line++) {
      var mask = glyph[line];
      for (var b = 0; b < bytes; b++) {
        for (var k = 0; k < perByte; k++) {
          pens[k] = (mask & (0x80 >> (b*perByte+k))) ? pen : paper;
        }
        this.memory[this.address(row, line, column*bytes+b)] = CPCVideoRAM.byteOfPens(pens, this.mode);
      }
    }
    this.version++;
    return this;
  } // printGlyph

  /**
   * Prints text at the cursor and moves it: `\n` is a new line, the picture
   * rolls up by a row when the cursor leaves the last one.
   * @param {string} text - The text.
   * @param {Object} font - Anything with `glyphBytes(code)` and a static or
   *        own `encodeChar(char)`: {@link CPCFonts8x8}.
   * @returns {CPCVideoRAM} This.
   */
  print(text, font) {
    var encode = font.encodeChar ? font.encodeChar.bind(font) : font.constructor.encodeChar;
    for (var i = 0; i < text.length; i++) {
      var char = text.charAt(i);
      if (char === '\n') {
        this.cursorX = 0;
        this.cursorY++;
      } else {
        if (this.cursorX >= this.textColumns) {
          this.cursorX = 0;
          this.cursorY++;
        }
        this.rollIfNeeded();
        this.printGlyph(font.glyphBytes(encode(char)), this.cursorX, this.cursorY);
        this.cursorX++;
        continue;
      }
      this.rollIfNeeded();
    }
    this.version++;
    return this;
  } // print

  /**
   * Reads a character row back as text, the way the firmware's `TXT RD
   * CHAR` does: the pixels that are not the paper make a glyph, and the
   * glyph is looked up in the font. A cell that matches nothing reads as
   * `?`.
   * @param {number} row - The cell row.
   * @param {Object} font - Anything with `glyphBytes(code)`.
   * @param {number} [paper] - The paper pen; the text paper by default.
   * @returns {string} The row, `textColumns` characters.
   */
  rowText(row, font, paper) {
    paper = paper === undefined ? this.textPaper : paper;
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    var bytes = 8/perByte;
    var table = CPCVideoRAM.decodeTables()[this.mode];
    var text = '';
    for (var column = 0; column < this.textColumns; column++) {
      var key = '';
      for (var line = 0; line < 8; line++) {
        var mask = 0;
        for (var b = 0; b < bytes; b++) {
          var pens = table[this.memory[this.address(row, line, column*bytes+b)]];
          for (var k = 0; k < perByte; k++) {
            mask = (mask << 1) | (pens[k] !== paper ? 1 : 0);
          }
        }
        key += (mask < 16 ? '0' : '')+mask.toString(16);
      }
      var found = 63;
      for (var code = 32; code < 256; code++) {
        var glyph = font.glyphBytes(code);
        var hex = '';
        for (var y = 0; y < 8; y++) {
          hex += (glyph[y] < 16 ? '0' : '')+glyph[y].toString(16);
        }
        if (hex === key) {
          found = code;
          break;
        }
      }
      text += found < 127 ? String.fromCharCode(found) : (found === 164 ? '©' : (found === 163 ? '£' : (found === 143 ? '█' : '?')));
    }
    return text;
  } // rowText

  /**
   * Rolls the picture up while the cursor is below the last row.
   */
  rollIfNeeded() {
    while (this.cursorY >= this.rows) {
      this.rollUp();
      this.cursorY--;
    }
  } // rollIfNeeded

  /**
   * Moves the picture up by one character row and clears the last one with
   * the text paper. The firmware does it by moving the CRTC's start; the
   * bytes are moved here, the picture is the same.
   * @returns {CPCVideoRAM} This.
   */
  rollUp() {
    var bytes = this.columns*2;
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[this.mode];
    var pens = [];
    for (var k = 0; k < perByte; k++) {
      pens.push(this.textPaper);
    }
    var blank = CPCVideoRAM.byteOfPens(pens, this.mode);
    for (var row = 0; row < this.rows; row++) {
      for (var line = 0; line < this.lines; line++) {
        for (var column = 0; column < bytes; column++) {
          this.memory[this.address(row, line, column)] =
            row+1 < this.rows ? this.memory[this.address(row+1, line, column)] : blank;
        }
      }
    }
    this.version++;
    return this;
  } // rollUp

  /**
   * Moves the text cursor.
   * @param {number} column - The cell column.
   * @param {number} row - The cell row.
   * @returns {CPCVideoRAM} This.
   */
  locate(column, row) {
    this.cursorX = column;
    this.cursorY = row;
    this.version++;
    return this;
  } // locate

  /**
   * The pen and the paper of the text that follows.
   * @param {number} pen - The pen.
   * @param {number} [paper] - The paper; kept when omitted.
   * @returns {CPCVideoRAM} This.
   */
  setTextPens(pen, paper) {
    this.textPen = pen;
    if (paper !== undefined) {
      this.textPaper = paper;
    }
    return this;
  } // setTextPens

  /**
   * Shows or hides the cursor: a cell of the text pen at the cursor,
   * painted over the picture (the memory is not touched).
   * @param {boolean} on - Whether the cursor shows.
   * @returns {CPCVideoRAM} This.
   */
  showCursor(on) {
    on = !!on;
    if (on !== this.cursorVisible) {
      this.cursorVisible = on;
      this.version++;
    }
    return this;
  } // showCursor

  // ---------------------------------------------------------------- painting

  /**
   * Paints the picture into a buffer of packed pixels, 640 x 200.
   * @param {Uint32Array} pixels - Target, 640*200 elements.
   * @param {boolean} littleEndian - Byte order of the target.
   * @param {Object} [options] - `cursorPhase`: false hides a visible cursor (its blink).
   * @returns {CPCVideoRAM} This.
   */
  paint32(pixels, littleEndian, options) {
    var colors = CPCVideoRAM.lookup(littleEndian);
    var width = CPCVideoRAM.WIDTH;
    var height = CPCVideoRAM.HEIGHT;
    var borderColor = colors[this.border] === undefined ? colors[0] : colors[this.border];
    if (!this.display) {
      pixels.fill(borderColor, 0, width*height);
      return this;
    }
    var mode = this.mode;
    var table = CPCVideoRAM.decodeTables()[mode];
    var perByte = CPCVideoRAM.PIXELS_PER_BYTE[mode];
    var pixelWidth = CPCVideoRAM.PIXEL_WIDTH[mode];
    var pens = new Uint32Array(16);
    for (var p = 0; p < 16; p++) {
      pens[p] = colors[this.pens[p]] === undefined ? colors[0] : colors[this.pens[p]];
    }
    var memory = this.memory;
    // where the picture is in the frame: the standard one fills it
    var left = (CPCVideoRAM.HSYNC-this.hsync)*16;
    var top = (CPCVideoRAM.VSYNC-this.vsync)*this.lines;
    var bytes = this.columns*2;
    pixels.fill(borderColor, 0, width*height);
    for (var row = 0; row < this.rows; row++) {
      for (var line = 0; line < this.lines; line++) {
        var y = top+row*this.lines+line;
        if (y < 0 || y >= height) {
          continue;
        }
        var offset = y*width;
        var x = left;
        for (var column = 0; column < bytes && x < width; column++) {
          if (x+8 <= 0) {
            x += 8;
            continue;
          }
          var byte = table[memory[this.address(row, line, column)]];
          for (var k = 0; k < perByte; k++) {
            var color = pens[byte[k]];
            for (var w = 0; w < pixelWidth; w++, x++) {
              if (x >= 0 && x < width) {
                pixels[offset+x] = color;
              }
            }
          }
        }
      }
    }
    if (this.cursorVisible && !(options && options.cursorPhase === false)
        && this.cursorY < this.rows && this.cursorX < this.textColumns) {
      var cell = 8*pixelWidth;
      var cursorColor = pens[this.textPen];
      var from = Math.max(0, left+this.cursorX*cell);
      var to = Math.min(width, left+this.cursorX*cell+cell);
      for (var cy = 0; cy < 8 && to > from; cy++) {
        var cursorLine = top+this.cursorY*this.lines+cy;
        if (cursorLine >= 0 && cursorLine < height) {
          pixels.fill(cursorColor, cursorLine*width+from, cursorLine*width+to);
        }
      }
    }
    return this;
  } // paint32

} // CPCVideoRAM

/** the packed colours by byte order, see lookup() */
CPCVideoRAM.lookups = {};
/** the decode tables, see decodeTables() */
CPCVideoRAM.tables = null;
