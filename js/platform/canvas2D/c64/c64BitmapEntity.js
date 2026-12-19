const { RasterEntity } = await import('../rasterEntity.js?ver='+window.srcVersion);
const { C64BitmapRAM } = await import('./c64BitmapRAM.js?ver='+window.srcVersion);
// begin code

/**
 * An entity showing the hires bitmap screen of the Commodore 64 — {@link
 * C64BitmapRAM} painted into a 320x200 frame and blitted to the entity, 1:1
 * on the desktop of {@link C64Platform} — with the hardware sprites over it
 * when the game hands them over.
 *
 * ```js
 * this.screen = new C64BitmapEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
 * this.screen.bitmapRAM.setMemory(memory.subarray(0xE000, 0xFF40), memory.subarray(0xCC00, 0xCFE8));
 * this.screen.setSprites(new C64Sprites(memory.subarray(0xC000)));
 * ```
 *
 * The frame is composed by the DOM-free classes, so a tool under Node gets
 * the same pixels. A model whose worker rewrites the memories calls
 * `bitmapRAM.setMemory()` (and the sprites' setters) after each message —
 * the entity repaints when their versions moved.
 *
 * With the display off ($D011 bit 4, {@link C64BitmapRAM#setDisplay}) the
 * sprites are not drawn either, as on the chip.
 */
export class C64BitmapEntity extends RasterEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity.
   * @param {number} x - X position relative to the parent.
   * @param {number} y - Y position relative to the parent.
   * @param {number} width - Logical width the 320 pixels are fitted to; the desktop's.
   * @param {number} height - Logical height for the 200 lines; the desktop's.
   * @param {C64BitmapRAM} [bitmapRAM] - Memory to show; the entity makes its own without it.
   */
  constructor(parentEntity, x, y, width, height, bitmapRAM) {
    super(parentEntity, x, y, width, height);
    this.id = 'C64BitmapEntity';

    /** the memory itself */
    this.bitmapRAM = bitmapRAM || new C64BitmapRAM();
    /** the memory version the cache was painted with */
    this.paintedVersion = -1;
    /** the hardware sprites painted into the frame, or null */
    this.sprites = null;
    /** the sprites' version the cache was painted with */
    this.paintedSpritesVersion = -1;
  } // constructor

  /**
   * Paints these sprites over the bitmap.
   * @param {C64Sprites|null} sprites - The sprites, or null for none.
   */
  setSprites(sprites) {
    this.sprites = sprites;
    this.invalidate();
  } // setSprites

  /**
   * Paints the 320x200 frame into the cache when the memory or the sprites
   * changed, and blits it fitted to the entity's logical size.
   */
  drawEntity() {
    if (this.hide) {
      return;
    }
    this.paintBackground();
    if (this.bitmapRAM.version !== this.paintedVersion
        || (this.sprites && this.sprites.version !== this.paintedSpritesVersion)) {
      this.cleanCache();
    }
    var cache = this.drawingCache[0];
    if (cache.preparePaint(C64BitmapRAM.WIDTH, C64BitmapRAM.HEIGHT)) {
      var frame = this.frameBytes(cache, C64BitmapRAM.WIDTH, C64BitmapRAM.HEIGHT);
      this.paintedVersion = this.bitmapRAM.version;
      this.bitmapRAM.paint32(this.pixels, RasterEntity.littleEndian);
      if (this.sprites) {
        this.paintedSpritesVersion = this.sprites.version;
        if (this.bitmapRAM.display) {
          this.sprites.paint32(this.pixels, RasterEntity.littleEndian);
        }
      }
      cache.ctx.putImageData(frame, 0, 0);
    }
    this.app.layout.paintImage(this, cache.canvas, 0, 0, this.width, this.height);
    this.drawSubEntities();
  } // drawEntity

} // C64BitmapEntity
