const { RasterEntity } = await import('./rasterEntity.js?ver='+window.srcVersion);
// begin code

/**
 * A line of text that runs through its window once: it comes in at the right
 * edge, moves to the left at a constant speed and is gone when its last
 * point has left at the left edge — the running text of a game's panel, a
 * ticker. What runs is a **strip**: a picture of one colour as wide as the
 * whole text, given as points ({@link ScrollTextEntity#roll}) or made of a
 * text and the entity's fonts ({@link ScrollTextEntity#rollText}).
 *
 * The strip is painted once, into a cache as wide as it is; a draw only
 * copies the cache to where the text is by now, clipped to the window. So a
 * text running over a game costs a copy of a few lines a draw and the game's
 * picture is not painted again — and the text moves by the points of the
 * device, not by the logical ones.
 *
 * The entity does not repeat anything by itself and does not queue: {@link
 * ScrollTextEntity#roll} while a text runs is refused, and whoever wants a
 * text to go round asks again when it has gone ({@link
 * ScrollTextEntity#rolling}). The owner calls {@link
 * ScrollTextEntity#loopEntity} from its loop and draws while the text runs.
 */
export class ScrollTextEntity extends RasterEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity.
   * @param {number} x - X position relative to the parent.
   * @param {number} y - Y position relative to the parent.
   * @param {number} width - Width of the window the text runs through.
   * @param {number} height - Height of the window.
   * @param {string|false} penColor - The colour of the text.
   * @param {string|false} bkColor - The colour of the window, or false.
   * @param {Object} [options] - `speed`: milliseconds a logical pixel (10);
   *        `fonts` and `scale` for {@link ScrollTextEntity#rollText};
   *        `maxStep`: the longest time one call of the loop moves the text
   *        by, in ms (100) — a tab that was hidden does not make it jump.
   */
  constructor(parentEntity, x, y, width, height, penColor, bkColor, options) {
    super(parentEntity, x, y, width, height, penColor, bkColor);
    this.id = 'ScrollTextEntity';

    this.options = {speed: 10, fonts: null, scale: 1, maxStep: 100};
    Object.keys(options || {}).forEach((key) => {
      if (key in this.options) {
        this.options[key] = options[key];
      }
    });

    /** the strip that runs: {width, height, bits}, or null */
    this.strip = null;
    /** how far it has come, in logical pixels from the right edge of the window */
    this.position = 0;
    /** the clock of the last call of the loop, or false */
    this.timestamp = false;
    /** true stops the text where it is (a pause) */
    this.frozen = false;
  } // constructor

  /** whether a text is running */
  get rolling() {
    return this.strip !== null;
  } // rolling

  /**
   * Starts a strip at the right edge of the window, unless one runs.
   * @param {Object} strip - `{width, height, bits}`: `bits` one byte a
   *        point, row by row, not zero where the text is; `height` at most
   *        the window's.
   * @returns {boolean} False when a text runs and the strip was refused.
   */
  roll(strip) {
    if (this.strip !== null || !strip || !(strip.width > 0)) {
      return false;
    }
    this.strip = strip;
    this.position = 0;
    this.timestamp = false;
    this.cleanCache();
    return true;
  } // roll

  /**
   * Starts a text in the entity's fonts, unless one runs.
   * @param {string} text - The text.
   * @returns {boolean} False when a text runs and this one was refused.
   */
  rollText(text) {
    if (this.strip !== null) {
      return false;
    }
    return this.roll(ScrollTextEntity.textStrip(this.options.fonts, text, this.options.scale, this.height));
  } // rollText

  /**
   * A text as a strip.
   * @param {Object} fonts - The font set.
   * @param {string} text - The text.
   * @param {number} scale - 1, 2, 3 …
   * @param {number} height - The height of the strip.
   * @returns {Object} `{width, height, bits}`.
   */
  static textStrip(fonts, text, scale, height) {
    var glyphs = [], width = 0;
    for (var ch = 0; ch < text.length; ch++) {
      var charData = fonts.getCharData(text[ch], '1', 1);
      glyphs.push({x: width, data: charData.data});
      width += (charData.width+fonts.charsSpacing)*scale;
    }
    var bits = new Uint8Array(Math.max(1, width)*height);
    glyphs.forEach((glyph) => {
      glyph.data.forEach((rect) => {
        for (var y = rect[1]*scale; y < (rect[1]+rect[3])*scale && y < height; y++) {
          bits.fill(1, y*width+glyph.x+rect[0]*scale, y*width+glyph.x+(rect[0]+rect[2])*scale);
        }
      });
    });
    return {width: Math.max(1, width), height: height, bits: bits};
  } // textStrip

  /** Takes the running text away at once. */
  stop() {
    this.strip = null;
    this.position = 0;
    this.timestamp = false;
  } // stop

  /**
   * Moves the text by the time that has passed since the last call.
   * @param {number} timestamp - The clock, in milliseconds.
   * @returns {boolean} True while a text runs — the picture wants a draw.
   */
  loopEntity(timestamp) {
    if (this.strip === null) {
      this.timestamp = false;
      return false;
    }
    if (this.timestamp !== false && !this.frozen) {
      var passed = Math.max(0, Math.min(this.options.maxStep, timestamp-this.timestamp));
      this.position += passed/this.options.speed;
      if (this.position >= this.width+this.strip.width) {
        this.stop();
        return true;
      }
    }
    this.timestamp = timestamp;
    return true;
  } // loopEntity

  /**
   * The strip into its cache when it is new, and the cache to its place,
   * clipped to the window.
   */
  drawEntity() {
    if (this.hide) {
      return;
    }
    this.paintBackground();
    var strip = this.strip;
    var ctx = this.app.stack.ctx;
    if (strip === null || !ctx || this.width <= 0 || this.height <= 0) {
      return;
    }
    var cache = this.drawingCache[0];
    if (cache.preparePaint(strip.width, strip.height)) {
      var frame = this.frameBytes(cache, strip.width, strip.height);
      var pixels = this.pixels;
      var value = RasterEntity.colorValue(this.penColor);
      for (var i = 0; i < strip.bits.length; i++) {
        pixels[i] = strip.bits[i] ? value : 0;
      }
      cache.ctx.putImageData(frame, 0, 0);
    }
    var ratio = this.app.layout.ratio;
    var left = (this.parentX+this.x)*ratio, top = (this.parentY+this.y)*ratio;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, this.width*ratio, this.height*ratio);
    ctx.clip();
    ctx.drawImage(cache.canvas, Math.round(left+(this.width-this.position)*ratio), top, strip.width*ratio, strip.height*ratio);
    ctx.restore();
  } // drawEntity

} // ScrollTextEntity
