const { AbstractEntity } = await import('../../../abstractEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../textEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('./zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * The start-up menu of the ZX Spectrum 128K as its ROM draws it after a
 * reset: the black title bar "128" with the four slanted stripes, "Tape
 * Loader" on the cyan selection bar and the other four items on bright
 * white, in a frame one pixel wide. A picture only — nothing can be
 * selected. Pixels and attributes are those of the 128K ROM's screen.
 *
 * The ROM builds the menu from the top; {@link ZX128MenuEntity#rows} says
 * how many of its seven character rows already stand.
 */
export class ZX128MenuEntity extends AbstractEntity {

  /** the position and size of the menu on the 256×192 screen, in pixels */
  static get RECT() { return {x: 7*8, y: 7*8, width: 14*8, height: 7*8}; }

  /** the menu items, from the row under the title down */
  static get ITEMS() { return ['Tape Loader', '128 BASIC', 'Calculator', '48 BASIC', 'Tape Tester']; }

  /** the stripes of the title bar, left to right */
  static get STRIPES() { return [ZXColor.brightRed, ZXColor.brightYellow, ZXColor.brightGreen, ZXColor.brightCyan]; }

  /** the character rows of the whole menu: title, five items, an empty one */
  static get ROWS() { return 7; }

  /**
   * Creates the menu entity; it takes its place on the screen from
   * {@link ZX128MenuEntity.RECT}.
   * @param {AbstractEntity} parentEntity - The parent entity in the entity tree (the 256×192 desktop).
   * @param {Object} fonts - The 8×8 fixed-pitch ZX font set (`app.fonts.zxFonts8x8Mono`).
   */
  constructor(parentEntity, fonts) {
    var rect = ZX128MenuEntity.RECT;
    super(parentEntity, rect.x, rect.y, rect.width, rect.height, false, false);
    this.id = 'ZX128MenuEntity';

    this.fonts = fonts;
    /** how many character rows of the menu stand, 0 to {@link ZX128MenuEntity.ROWS} */
    this.rows = ZX128MenuEntity.ROWS;
    /** the text entities by character row */
    this.rowEntities = [];
  } // constructor

  /**
   * Builds the text of the title and of the items.
   */
  init() {
    super.init();

    var title = new TextEntity(this, this.fonts, 0, 0, 3*8, 8, '128', ZXColor.brightWhite, false, {align: 'left'});
    this.addEntity(title);
    this.rowEntities.push(title);
    ZX128MenuEntity.ITEMS.forEach((item, index) => {
      var itemEntity = new TextEntity(this, this.fonts, 8, (index+1)*8, 12*8, 8, item, ZXColor.black, false, {align: 'left'});
      this.addEntity(itemEntity);
      this.rowEntities.push(itemEntity);
    });
  } // init

  /**
   * Paints the rows that already stand — the title bar with its stripes, the
   * selection bar, the bright paper and the frame — and then their text.
   */
  drawEntity() {
    if (this.hide == true) {
      return;
    }

    var rows = Math.max(0, Math.min(ZX128MenuEntity.ROWS, this.rows));
    this.rowEntities.forEach((entity, row) => {
      entity.hide = (row >= rows);
    });

    if (rows > 0) {
      // the title bar: each stripe is 8 pixels wide and leans one pixel to
      // the left with every line down
      this.app.layout.paint(this, 0, 0, this.width, 8, ZXColor.black);
      ZX128MenuEntity.STRIPES.forEach((color, stripe) => {
        for (var line = 0; line < 8; line++) {
          this.app.layout.paint(this, 71+stripe*8-line, line, 8, 1, color);
        }
      });
    }
    for (var row = 1; row < rows; row++) {
      this.app.layout.paint(this, 0, row*8, this.width, 8, (row == 1) ? ZXColor.brightCyan : ZXColor.brightWhite);
      this.app.layout.paint(this, 0, row*8, 1, 8, ZXColor.black);
      this.app.layout.paint(this, this.width-1, row*8, 1, 8, ZXColor.black);
    }
    if (rows == ZX128MenuEntity.ROWS) {
      this.app.layout.paint(this, 0, this.height-1, this.width, 1, ZXColor.black);
    }

    this.drawSubEntities();
  } // drawEntity

} // ZX128MenuEntity
