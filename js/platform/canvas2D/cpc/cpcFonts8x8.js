const { AbstractFonts } = await import('../../../abstractFonts.js?ver='+window.srcVersion);
const { Tool } = await import('../../../tool.js?ver='+window.srcVersion);
// begin code

/**
 * The 8x8 character set of the Amstrad CPC firmware (the OS ROM of the CPC
 * 464, `$3800`-`$3FFF`, 2 KB) as a font: 256 glyphs by character code, eight
 * bytes a glyph, bit 7 the leftmost pixel. Codes 32-126 are ASCII (the
 * machine's `^` is an up arrow and 96 a grave accent), 127-255 are
 * graphics, Greek and symbols — `©` is 164, `£` 163, the full block 143.
 * Codes 0-31 are the firmware's control characters; their glyphs are the
 * little pictures the ROM has for them.
 *
 * Two doors into it:
 *
 * - {@link CPCFonts8x8#glyphBytes} gives the eight rows of a **character
 *   code** — what {@link CPCVideoRAM} writes into the video memory, the way
 *   `TXT OUTPUT` does.
 * - {@link AbstractFonts#getCharData} makes it a font of the library: a
 *   `TextEntity` can print with it anywhere, fixed width or proportional.
 *
 * The ROM is Amstrad's and Locomotive Software's; the character set is here
 * for study of the machine (see SOURCES.md).
 */
export class CPCFonts8x8 extends AbstractFonts {

  /** glyphs in the set */
  static get SET_SIZE() { return 256; }
  /** bytes in a glyph */
  static get GLYPH_BYTES() { return 8; }
  /** glyphs in one row of `fontsData` */
  static get ROW_GLYPHS() { return 32; }

  /**
   * The character code of a JavaScript character: ASCII as it is, and the
   * few others the machine has under their own codes.
   * @param {string} char - One character.
   * @returns {number} 0-255; 63 (`?`) for a character the set does not have.
   */
  static encodeChar(char) {
    var code = char.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      return code;
    }
    var special = CPCFonts8x8.SPECIAL[char];
    return special === undefined ? 63 : special;
  } // encodeChar

  /**
   * @param {Object} app - The application instance.
   * @param {boolean} [proportional] - Whether glyphs are trimmed to proportional widths.
   */
  constructor(app, proportional) {
    super(app);
    this.id = 'CPCFonts8x8';

    this.proportional = !!proportional;
    this.charsHeight = 8;
    if (this.proportional) {
      this.charsSpacing = 2;
    }
    this.paragraphSpacing = 8;

    this.monospaceWidth = 8;
    this.spaces = {
      ' ': {width: 5, breaking: true, stretch: true}   // normal (breaking) space; games add hard/short via addSpace()
    };

    /** the ROM: 8 rows of 32 glyphs, 16 hex digits each */
    this.fontsData = [
      'FFC3C3C3C3C3C3FFFFC0C0C0C0C0C0C018181818181818FF03030303030303FF0C18307E0C183000FFC3E7DBDBE7C3FF00010306CC7830003C66C3C3FF24E70000003060FF60300000000C06FF060C0018181818DB7E3C18183C7EDB18181818185A3C99DB7E3C1800033363FE6030003C66FFDBDBFF663C3C66C3DBDBC3663CFFC3C3FFC3C3C3FF3C7EDBDBDFC3663C3C66C3DFDBDB7E3C3C66C3FBDBDB7E3C3C7EDBDBFBC3663C0001331ECE7B31007E666666666666E7030303FF03030300FF663C18183C66FF18183C3C3C3C18183C666630180018003C66C3FFC3C3663CFFDBDBDBFBC3C3FFFFC3C3FBDBDBDBFFFFC3C3DFDBDBDBFFFFDBDBDBDFC3C3FF',
      '000000000000000018181818180018006C6C6C00000000006C6CFE6CFE6C6C00183E583C1A7C180000C6CC183066C600386C3876DCCC760018183000000000000C18303030180C0030180C0C0C18300000663CFF3C6600000018187E1818000000000000001818300000007E000000000000000000181800060C183060C080007CC6CED6E6C67C001838181818187E003C66063C60667E003C66061C06663C001C3C6CCCFE0C1E007E62607C06663C003C66607C66663C007E66060C181818003C66663C66663C003C66663E06663C00000018180018180000001818001818300C18306030180C0000007E00007E00006030180C183060003C66660C18001800',
      '7CC6DEDEDEC07C00183C66667E666600FC66667C6666FC003C66C0C0C0663C00F86C6666666CF800FE6268786862FE00FE6268786860F0003C66C0C0CE663E006666667E666666007E18181818187E001E0C0C0CCCCC7800E6666C786C66E600F06060606266FE00C6EEFEFED6C6C600C6E6F6DECEC6C600386CC6C6C66C3800FC66667C6060F000386CC6C6DACC7600FC66667C6C66E6003C66603C06663C007E5A181818183C006666666666663C0066666666663C1800C6C6C6D6FEEEC600C66C38386CC6C6006666663C18183C00FEC68C183266FE003C30303030303C00C06030180C0602003C0C0C0C0C0C3C00183C7E181818180000000000000000FF',
      '30180C00000000000000780C7CCC7600E0607C666666DC0000003C6660663C001C0C7CCCCCCC760000003C667E603C001C3630783030780000003E66663E067CE0606C766666E6001800381818183C0006000E060666663CE060666C786CE6003818181818183C0000006CFED6D6C6000000DC666666660000003C6666663C000000DC66667C60F0000076CCCC7C0C1E0000DC766060F00000003C603C067C0030307C3030361C000000666666663E0000006666663C18000000C6D6D6FE6C000000C66C386CC60000006666663E067C00007E4C18327E000E18187018180E0018181818181818007018180E1818700076DC000000000000CC33CC33CC33CC33',
      '0000000000000000F0F0F0F0000000000F0F0F0F00000000FFFFFFFF0000000000000000F0F0F0F0F0F0F0F0F0F0F0F00F0F0F0FF0F0F0F0FFFFFFFFF0F0F0F0000000000F0F0F0FF0F0F0F00F0F0F0F0F0F0F0F0F0F0F0FFFFFFFFF0F0F0F0F00000000FFFFFFFFF0F0F0F0FFFFFFFF0F0F0F0FFFFFFFFFFFFFFFFFFFFFFFFF000000181800000018181818180000000000001F1F0000001818181F0F000000000000181818181818181818181818180000000F1F1818181818181F1F181818000000F8F8000000181818F8F0000000000000FFFF000000181818FFFF000000000000F0F8181818181818F8F8181818000000FFFF181818181818FFFF181818',
      '10386CC6000000000C1830000000000066660000000000003C6660F86066FE003844BAA2BA4438007EF4F474343434001E30386C3818F00018180C000000000040C0444C541E040040C04C5244081E00E0106216EA0F02000018187E18187E001818007E001818000000007E060600001800183066663C001800181818181800000073DECCDE73007CC6C6FCC6C6F8C00066663C66663C003C60603C66663C0000001E307C301E00386CC6FEC66C380000C06030386CC60000006666667C6060000000FE6C6C6C000000007ED8D8700003060C3C663C60C003060C66663C60C000E63C18386CC700000066C3DBDB7E00FEC6603060C6FE00007CC6C6C66CEE00',
      '183060C080000000180C0603010000000000000103060C1800000080C0603018183C66C381000000180C060303060C1800000081C3663C18183060C0C0603018183060C183060C18180C0683C1603018183C66C3C3663C18C3E77E3C3C7EE7C303070E1C3870E0C0C0E070381C0E0703CCCC3333CCCC3333AA55AA55AA55AA55FFFF0000000000000303030303030303000000000000FFFFC0C0C0C0C0C0C0C0FFFEFCF8F0E0C080FF7F3F1F0F0703010103070F1F3F7FFF80C0E0F0F8FCFEFFAA55AA55000000000A050A050A050A0500000000AA55AA55A050A050A050A050AA54A850A0408000AA552A150A0502010102050A152A55AA008040A050A854AA',
      '7EFF99FFBDC3FF7E7EFF99FFC3BDFF7E3838FEFEFE10380010387CFE7C3810006CFEFEFE7C38100010387CFEFE103800003C66C3C3663C00003C7EFFFF7E3C00007E666666667E00007E7E7E7E7E7E000F070D78CCCCCC783C6666663C187E180C0C0C0C0C3C7C38181C1E1B1878F870995A24C3C3245A991038383838387CD6183C7EFF1818181818181818FF7E3C18103070FFFF703010080C0EFFFF0E0C080000183C7EFFFF000000FFFF7E3C180080E0F8FEF8E08000020E3EFE3E0E02003838927C10282828383810FE102844823838127C902824223838907C12284888003C183C3C3C18003CFFFF180C183018183C7E18187E3C18002466FF66240000'
    ];
    /** glyph rows by code, filled on the first request of each */
    this.glyphs = new Array(CPCFonts8x8.SET_SIZE);
  } // constructor

  /**
   * The hex digits of a glyph.
   * @param {number} code - The character code, 0-255.
   * @returns {string} 16 hex digits, top row first.
   */
  glyphHex(code) {
    var index = code & 0xFF;
    var row = Math.floor(index/CPCFonts8x8.ROW_GLYPHS);
    var at = (index%CPCFonts8x8.ROW_GLYPHS)*CPCFonts8x8.GLYPH_BYTES*2;
    return this.fontsData[row].substring(at, at+CPCFonts8x8.GLYPH_BYTES*2);
  } // glyphHex

  /**
   * The eight bytes of a glyph, top row first, bit 7 the leftmost pixel.
   * Untrimmed whatever the `proportional` setting, because a cell is always
   * eight pixels wide.
   * @param {number} code - The character code, 0-255.
   * @returns {Uint8Array} 8 bytes.
   */
  glyphBytes(code) {
    var c = code & 0xFF;
    if (!this.glyphs[c]) {
      var hex = this.glyphHex(c);
      var rows = new Uint8Array(CPCFonts8x8.GLYPH_BYTES);
      for (var y = 0; y < CPCFonts8x8.GLYPH_BYTES; y++) {
        rows[y] = parseInt(hex.substring(y*2, y*2+2), 16);
      }
      this.glyphs[c] = rows;
    }
    return this.glyphs[c];
  } // glyphBytes

  /**
   * The whole set as one block, 2048 bytes — what `$3800`-`$3FFF` of the
   * ROM holds.
   * @returns {Uint8Array} 2048 bytes, glyph 0 first.
   */
  setBytes() {
    var bytes = new Uint8Array(CPCFonts8x8.SET_SIZE*CPCFonts8x8.GLYPH_BYTES);
    for (var code = 0; code < CPCFonts8x8.SET_SIZE; code++) {
      bytes.set(this.glyphBytes(code), code*CPCFonts8x8.GLYPH_BYTES);
    }
    return bytes;
  } // setBytes

  /**
   * Decodes a character's glyph into scaled pixel rectangles for the text
   * entities, trimming blank columns when the font is proportional. Unknown
   * characters fall back to '?'.
   * @param {string} char - The character to render.
   * @param {string} bitMask - The bit value ('1' or '0') treated as a set pixel.
   * @param {number} scale - Pixel scale factor applied to coordinates and sizes.
   * @returns {Object} An object with a data array of [x, y, w, h] rects and the glyph width.
   */
  getCharData(char, bitMask, scale) {
    var spaceData = this.spaceCharData(char, bitMask, scale);
    if (spaceData !== null) {
      return spaceData;
    }

    var width = 8;
    var charObject = {data: []};
    var binData = [];
    var hex = this.glyphHex(CPCFonts8x8.encodeChar(char));
    for (var y = 0; y < 8; y++) {
      binData.push(Tool.hexToBin(hex.substring(y*2, y*2+2)));
    }

    if (this.proportional) {
      // left cut
      var doIt = true;
      while (doIt && width > 1) {
        for (var y = 0; y < 8; y++) {
          if (binData[y][0] == bitMask) {
            doIt = false;
            break;
          }
        }
        if (doIt) {
          for (var y = 0; y < 8; y++) {
            binData[y] = binData[y].substring(1);
          }
          width--;
        }
      }
      // right cut
      doIt = true;
      while (doIt && width > 1) {
        for (var y = 0; y < 8; y++) {
          if (binData[y][binData[y].length-1] == bitMask) {
            doIt = false;
            break;
          }
        }
        if (doIt) {
          for (var y = 0; y < 8; y++) {
            binData[y] = binData[y].substring(0, width-1);
          }
          width--;
        }
      }
    }

    binData.forEach((mask, y) => {
      for (var x = 0; x < mask.length; x++) {
        if (mask[x] == bitMask) {
          charObject.data.push([x*scale, y*scale, scale, scale]);
        }
      }
    });
    charObject.width = width*scale;

    return charObject;
  } // getCharData

  /**
   * Reports whether a character has a glyph of its own — one that does not
   * fall back to '?'.
   * @param {string} char - The character to test.
   * @returns {boolean} True if the character is part of the set.
   */
  validChar(char) {
    if (char in this.spaces) {
      return true;
    }
    return char === '?' || CPCFonts8x8.encodeChar(char) !== 63;
  } // validChar

} // CPCFonts8x8

/** the characters outside ASCII the machine has, by their codes */
CPCFonts8x8.SPECIAL = {
  '£': 163, '©': 164, '¶': 165, '§': 166, '‘': 167, '¼': 168, '½': 169, '¾': 170, '±': 171, '÷': 172,
  '¬': 173, '¿': 174, '¡': 175,
  '█': 143, '↑': 240, '↓': 241, '←': 242, '→': 243, '▲': 244, '▼': 245, '▶': 246, '◀': 247,
  '♣': 226, '♦': 227, '♥': 228, '♠': 229, '○': 230, '●': 231, '□': 232, '■': 233
};
