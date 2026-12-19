const { RasterEntity } = await import('../rasterEntity.js?ver='+window.srcVersion);
const { CPCVideoRAM } = await import('./cpcVideoRAM.js?ver='+window.srcVersion);
// begin code

/**
 * An entity showing the screen of the Amstrad CPC — {@link CPCVideoRAM}
 * painted into a 640x200 frame and blitted fitted to the entity: on the
 * 320x200 desktop of {@link CPCPlatform} a pixel of mode 1 is one logical
 * pixel, a pixel of mode 0 two, and mode 2 gets its full resolution from a
 * layout ratio of 2 up.
 *
 * ```js
 * this.screen = new CPCVideoRAMEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
 * this.screen.videoRAM.setMemory(memory).setMode(0).setPens(pens);
 * ```
 *
 * The frame is composed by the DOM-free class, so a tool under Node gets
 * the same pixels. A model whose worker rewrites the memory calls
 * `videoRAM.setMemory()` after each message — the entity repaints when the
 * version moved.
 *
 * ## The cursor
 *
 * A visible text cursor ({@link CPCVideoRAM#showCursor}) blinks when the
 * model hands the clock to {@link CPCVideoRAMEntity#loopEntity} once per
 * frame, the way {@link CPCBootModel} does; the firmware's cursor does not
 * blink, so `blinking` is false by default.
 */
export class CPCVideoRAMEntity extends RasterEntity {

  /** the period of a blinking cursor */
  static get CURSOR_BLINK_MS() { return 400; }

  /**
   * @param {AbstractEntity} parentEntity - The parent entity.
   * @param {number} x - X position relative to the parent.
   * @param {number} y - Y position relative to the parent.
   * @param {number} width - Logical width the 640 pixels are fitted to; the desktop's.
   * @param {number} height - Logical height for the 200 lines; the desktop's.
   * @param {CPCVideoRAM} [videoRAM] - Memory to show; the entity makes its own without it.
   */
  constructor(parentEntity, x, y, width, height, videoRAM) {
    super(parentEntity, x, y, width, height);
    this.id = 'CPCVideoRAMEntity';

    /** the memory itself */
    this.videoRAM = videoRAM || new CPCVideoRAM();
    /** the memory version the cache was painted with */
    this.paintedVersion = -1;
    /** the phase the cache was painted in */
    this.cursorPhase = true;
    /** whether the cursor follows the clock */
    this.blinking = false;
  } // constructor

  /**
   * Advances the cursor phase from the clock and repaints when it turned
   * over. Called by the model once per frame.
   * @param {number} timestamp - The current frame timestamp in milliseconds.
   */
  loopEntity(timestamp) {
    if (!this.blinking) {
      return;
    }
    var cursorPhase = Math.floor(timestamp/CPCVideoRAMEntity.CURSOR_BLINK_MS)%2 === 0;
    if (cursorPhase !== this.cursorPhase) {
      this.cursorPhase = cursorPhase;
      this.cleanCache();
    }
  } // loopEntity

  /**
   * Paints the 640x200 frame into the cache when the memory or the cursor
   * phase changed, and blits it fitted to the entity's logical size.
   */
  drawEntity() {
    if (this.hide) {
      return;
    }
    this.paintBackground();
    if (this.videoRAM.version !== this.paintedVersion) {
      this.cleanCache();
    }
    var cache = this.drawingCache[0];
    if (cache.preparePaint(CPCVideoRAM.WIDTH, CPCVideoRAM.HEIGHT)) {
      var frame = this.frameBytes(cache, CPCVideoRAM.WIDTH, CPCVideoRAM.HEIGHT);
      this.paintedVersion = this.videoRAM.version;
      this.videoRAM.paint32(this.pixels, RasterEntity.littleEndian, {cursorPhase: this.cursorPhase});
      cache.ctx.putImageData(frame, 0, 0);
    }
    this.app.layout.paintImage(this, cache.canvas, 0, 0, this.width, this.height);
    this.drawSubEntities();
  } // drawEntity

} // CPCVideoRAMEntity
