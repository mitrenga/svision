// begin code

/**
 * The 27 colours of the Amstrad CPC gate array, as hex strings, with the
 * names of the user manual and the two numberings the machine has:
 *
 * - the **firmware** number 0-26 — `INK`, `BORDER`, `SCR SET INK`; the one
 *   this class and {@link CPCVideoRAM} speak. Blue is `n % 3`, red
 *   `(n / 3) % 3`, green `n / 9`, each one of three levels.
 * - the **hardware** number 0-31 — what a program writes to the gate array
 *   itself (`$40 + n`); 27 colours, five of the numbers repeat.
 *
 * The three levels are 00, 80 and FF, the way today's emulators show them
 * (see SOURCES.md); the middle level is one constant here
 * ({@link CPCColor.LEVELS}). `match*` tools compare colour numbers, never
 * these values.
 *
 * Unlike the Spectrum or the C64 the colours are a palette: a pen is one of
 * 16 (4 or 2 in the higher modes) and the game says which of the 27 colours
 * each pen and the border show.
 */
export class CPCColor {

  /**
   * Resolves a firmware colour number into its hex colour string.
   * @param {number} color - 0-26; out of range gives black.
   * @returns {string} The hex colour string.
   */
  static color(color) {
    return CPCColor.hexColors[color] || CPCColor.hexColors[0];
  } // color

  /**
   * The firmware number of a hardware colour number.
   * @param {number} hardware - 0-31; higher bits are ignored, as the gate array ignores them.
   * @returns {number} 0-26.
   */
  static fromHardware(hardware) {
    return CPCColor.HARDWARE_TO_FIRMWARE[hardware & 31];
  } // fromHardware

  /**
   * The hardware number of a firmware colour — the first of the two where
   * the gate array has a colour twice.
   * @param {number} color - 0-26.
   * @returns {number} 0-31.
   */
  static toHardware(color) {
    return CPCColor.FIRMWARE_TO_HARDWARE[color];
  } // toHardware

  /**
   * The number of a colour name, for readable code: `CPCColor.index('brightYellow')`.
   * @param {string} name - One of {@link CPCColor.colorsNames}.
   * @returns {number} 0-26, or -1 for an unknown name.
   */
  static index(name) {
    return CPCColor.colorsNames.indexOf(name);
  } // index

  /**
   * The red, green and blue of a firmware colour.
   * @param {number} color - 0-26.
   * @returns {number[]} Three values 0-255.
   */
  static rgb(color) {
    var levels = CPCColor.LEVELS;
    return [levels[Math.floor(color/3)%3], levels[Math.floor(color/9)%3], levels[color%3]];
  } // rgb

} // CPCColor

/** the three levels of a colour component */
CPCColor.LEVELS = [0x00, 0x80, 0xFF];

/** the names in firmware order, so `colorsNames[24]` is 'brightYellow' */
CPCColor.colorsNames = [
  'black', 'blue', 'brightBlue', 'red', 'magenta', 'mauve', 'brightRed', 'purple', 'brightMagenta',
  'green', 'cyan', 'skyBlue', 'yellow', 'white', 'pastelBlue', 'orange', 'pink', 'pastelMagenta',
  'brightGreen', 'seaGreen', 'brightCyan', 'lime', 'pastelGreen', 'pastelCyan', 'brightYellow',
  'pastelYellow', 'brightWhite'
];

/** hardware number 0-31 → firmware number */
CPCColor.HARDWARE_TO_FIRMWARE = [
  13, 13, 19, 25, 1, 7, 10, 16, 7, 25, 24, 26, 6, 8, 15, 17,
  1, 19, 18, 20, 0, 2, 9, 11, 4, 22, 21, 23, 3, 5, 12, 14
];

/** firmware number 0-26 → hardware number */
CPCColor.FIRMWARE_TO_HARDWARE = [
  20, 4, 21, 28, 24, 29, 12, 5, 13, 22, 6, 23, 30, 0, 31, 14, 7, 15, 18, 2, 19, 26, 25, 27, 10, 3, 11
];

/** the hex strings in firmware order; also as `CPCColor.<name>` */
CPCColor.hexColors = [];
CPCColor.colorsNames.forEach((name, color) => {
  var hex = '#'+CPCColor.rgb(color).map((v) => (v < 16 ? '0' : '')+v.toString(16)).join('');
  CPCColor.hexColors.push(hex);
  CPCColor[name] = hex;
});

/** what the firmware sets at power-on: the 16 pens (the last two flash, the first of their two colours here) and the border */
CPCColor.DEFAULT_PENS = [1, 24, 20, 6, 26, 0, 2, 8, 10, 12, 14, 16, 18, 22, 24, 16];
CPCColor.DEFAULT_BORDER = 1;
