const { Canvas2DPlatform } = await import('../canvas2DPlatform.js?ver='+window.srcVersion);
const { CPCLayout } = await import('./cpcLayout.js?ver='+window.srcVersion);
const { CPCColor } = await import('./cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * Canvas 2D platform for the Amstrad CPC (the 464 is the reference
 * machine): the 200-line picture of the gate array inside a border the game
 * can colour. The border is the gate array's 17th pen, any of the 27
 * colours, and a program may change it on every raster line — the striped
 * border of a cassette loader — so, like the ZX Spectrum and C64 platforms,
 * the border is a coloured entity the model repaints. The machine boots
 * with a blue border, blue paper and bright yellow ink.
 *
 * The picture is {@link CPCVideoRAM} — one of three modes over 16 KB of
 * video memory — shown by {@link CPCVideoRAMEntity}. The desktop is
 * **320x200 logical pixels**: a pixel of mode 1, so the 8x8 fonts and the
 * dialogs sit on the machine's 40x25 character grid; mode 0 pixels are two
 * logical pixels wide, mode 2 pixels half of one. Sound is the library's AY
 * chip clocked at 1 MHz (R-066, DESIGN-cpc.md).
 *
 * Configured per game from the project's appPlatform.js:
 *
 *   {
 *     width, height,        the desktop, 320x200 by default
 *     pixelScale,           logical pixels per pixel of mode 1, 1 by default
 *     pixelAspect,          how much taller than wide a logical pixel is
 *                           shown; 1 by default (a PAL mode 1 pixel was
 *                           close to square)
 *     minimalBorder,        minimal border in logical pixels, 16 by default
 *                           — a PAL machine showed about 32 on the sides
 *                           and 36 above and below, but a border that wide
 *                           costs a whole step of the integer ratio on a
 *                           small display
 *     borderColor,          the border at power-on, blue
 *     screenColor           the paper at power-on, blue
 *   }
 */
export class CPCPlatform extends Canvas2DPlatform {

  /**
   * @param {Object} [config] - The settings above; every key is optional.
   */
  constructor(config) {
    super();
    this.config = Object.assign({
      width: 320,
      height: 200,
      pixelScale: 1,
      pixelAspect: 1,
      minimalBorder: 16,
      borderColor: CPCColor.blue,
      screenColor: CPCColor.blue
    }, config || {});
  } // constructor

  /**
   * Returns the human-readable name of this platform.
   * @returns {string} The platform name.
   */
  platformName() {
    return 'Amstrad CPC [HTML canvas 2D]';
  } // platformName

  /**
   * Initialises the canvas element and gives the buttons their hover and
   * click colours, the way the Spectrum platform has them: a button lights
   * up in the bright variant of its own colour — every component at the
   * middle level goes to the full one (green to bright green, white to
   * bright white) — and a colour with no middle level dims the other way
   * (bright green to green). Black, which has neither, turns dark grey. So
   * every colour of the palette has a visible hover, and a bright white
   * text stays readable on it.
   * @param {Object} app - The application instance.
   * @param {string} parentElementID - The id of the parent DOM element to host the canvas.
   */
  initCanvasElement(app, parentElementID) {
    super.initCanvasElement(app, parentElementID);

    app.stack.ButtonEntity = {clickColor: {}, hoverColor: {}};
    CPCColor.colorsNames.forEach((name, i) => {
      var color = CPCColor[name];
      // the three levels of blue, red and green of the firmware number
      var levels = [i%3, Math.floor(i/3)%3, Math.floor(i/9)];
      var from = levels.includes(1) ? 1 : 2;
      var hover = levels.reduce((sum, level, at) => sum+(level == from ? 3-from : level)*[1, 3, 9][at], 0);
      app.stack.ButtonEntity.clickColor[color] = CPCColor.white;
      app.stack.ButtonEntity.hoverColor[color] = CPCColor[CPCColor.colorsNames[hover]];
    });
    // black has no level to move
    app.stack.ButtonEntity.hoverColor[CPCColor.black] = '#3d3d3dff';
  } // initCanvasElement

  /**
   * Creates the layout instance used by this platform.
   * @param {Object} app - The application instance.
   * @returns {CPCLayout} A new layout.
   */
  newLayout(app) {
    return new CPCLayout(app, this.config);
  } // newLayout

  /**
   * Returns the desktop: 320x200, in the power-on paper colour.
   * @param {Object} app - The application instance.
   * @returns {Object} The desktop descriptor with width, height and defaultColor.
   */
  desktop(app) {
    return {
      width: this.config.width*this.config.pixelScale,
      height: this.config.height*this.config.pixelScale,
      defaultColor: this.config.screenColor
    };
  } // desktop

  /**
   * How many logical pixels one pixel of mode 1 is; 1 on this platform.
   * @returns {number} The pixel scale.
   */
  get pixelScale() {
    return this.config.pixelScale;
  } // pixelScale

  /**
   * Returns the border: the power-on colour, of the configured minimal size.
   * The model recolours it through `borderEntity.bkColor`, as the gate
   * array's border pen does.
   * @param {Object} app - The application instance.
   * @returns {Object} The border descriptor with minimal size and defaultColor.
   */
  border(app) {
    return {minimal: this.config.minimalBorder, defaultColor: this.config.borderColor};
  } // border

} // CPCPlatform
