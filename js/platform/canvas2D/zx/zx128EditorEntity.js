const { AbstractEntity } = await import('../../../abstractEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../textEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('./zxColor.js?ver='+window.srcVersion);
const { ZX128MenuEntity } = await import('./zx128MenuEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The editor of 128 BASIC as the ZX Spectrum 128K shows it after "128 BASIC"
 * is chosen in its start-up menu: an empty screen with the flashing block of
 * the cursor in its top left corner, and near the bottom the black bar with
 * "128 BASIC" and the four slanted stripes of the menu's title bar. A
 * picture only — the owner sets the line being typed with
 * {@link ZX128EditorEntity#setText} (a game's tape loading types `load ""`
 * with it) and the cursor stands behind it.
 *
 * The entity covers the whole 256×192 screen and paints nothing but the bar,
 * the line and the cursor, so the paper is the owner's (white). The cursor
 * flashes with `app.stack.flashState`, which the owner toggles as it does
 * for a flashing TextEntity.
 */
export class ZX128EditorEntity extends AbstractEntity {

  /** the character row of the bar; the two rows under it are the lower screen */
  static get BAR_ROW() { return 21; }

  /**
   * @param {AbstractEntity} parentEntity - The parent entity in the entity tree (the 256×192 desktop).
   * @param {Object} fonts - The 8×8 fixed-pitch ZX font set (`app.fonts.zxFonts8x8Mono`).
   */
  constructor(parentEntity, fonts) {
    super(parentEntity, 0, 0, 256, 192, false, false);
    this.id = 'ZX128EditorEntity';

    this.fonts = fonts;
    /** the line being typed */
    this.text = '';
    this.lineEntity = null;
  } // constructor

  /**
   * Builds the line and the name on the bar.
   */
  init() {
    super.init();

    this.lineEntity = new TextEntity(this, this.fonts, 0, 0, 32*8, 8, this.text, ZXColor.black, false, {align: 'left'});
    this.addEntity(this.lineEntity);
    this.addEntity(new TextEntity(this, this.fonts, 0, ZX128EditorEntity.BAR_ROW*8, 9*8, 8, '128 BASIC', ZXColor.brightWhite, false, {align: 'left'}));
  } // init

  /**
   * Sets the line being typed; the cursor moves behind its last character.
   * @param {string} text - The line, up to 31 characters.
   */
  setText(text) {
    this.text = String(text);
    if (this.lineEntity) {
      this.lineEntity.setText(this.text);
    }
  } // setText

  /**
   * Paints the bar with its stripes and the cursor, then the texts.
   */
  drawEntity() {
    if (this.hide == true) {
      return;
    }

    // the bar: the stripes as far from its right end as in the menu's title
    // bar, each 8 pixels wide and leaning one pixel to the left with every
    // line down
    var barY = ZX128EditorEntity.BAR_ROW*8;
    var stripesX = this.width-ZX128MenuEntity.RECT.width+71;
    this.app.layout.paint(this, 0, barY, this.width, 8, ZXColor.black);
    ZX128MenuEntity.STRIPES.forEach((color, stripe) => {
      for (var line = 0; line < 8; line++) {
        this.app.layout.paint(this, stripesX+stripe*8-line, barY+line, 8, 1, color);
      }
    });

    // the cursor: an empty cell with FLASH, blue ink on white paper
    if (this.app.stack.flashState) {
      this.app.layout.paint(this, Math.min(31, this.text.length)*8, 0, 8, 8, ZXColor.blue);
    }

    this.drawSubEntities();
  } // drawEntity

} // ZX128EditorEntity
