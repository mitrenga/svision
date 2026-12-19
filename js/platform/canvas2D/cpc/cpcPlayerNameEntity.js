const { CPCDialogProperties } = await import('./cpcDialogProperties.js?ver='+window.srcVersion);
const { PlayerNameEntity } = await import('../dialogs/playerNameEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The Amstrad CPC look of PlayerNameEntity: the properties are completed
 * from CPCDialogProperties (the firmware's 8x8 for the prompt, the input
 * and the keys, 3x3 for the wide keys' labels), and the keyboard is the
 * plain layout of the library with the machine's names on the wide keys —
 * DEL, ENTER, SHIFT and SPACE. A thin wrapper (R-056).
 *
 * ? The rows are not yet the CPC 464's own (the number row with `^` and
 * CLR, the `@ [` and `: ; ]` keys, the cursor cluster) — DESIGN-cpc.md,
 * open points.
 */
export class CPCPlayerNameEntity extends PlayerNameEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity that owns this dialog.
   * @param {number} x - X position of the dialog.
   * @param {number} y - Y position of the dialog.
   * @param {number} width - Dialog width.
   * @param {number} height - Dialog height.
   * @param {boolean} autoStartGame - Whether confirming the name should start the game immediately.
   * @param {Object} [properties] - The dialog properties, see CPCDialogProperties.
   */
  constructor(parentEntity, x, y, width, height, autoStartGame, properties = {}) {
    super(parentEntity, x, y, width, height, autoStartGame, CPCDialogProperties.merge(properties));
    this.id = 'CPCPlayerNameEntity';
  } // constructor

  /**
   * The plain layout with the machine's names on the wide keys.
   * @param {Object} fonts - See PlayerNameEntity#fonts.
   * @returns {Object} The layout for KeyboardEntity.
   */
  keyboardLayoutDefaults(fonts) {
    var layout = super.keyboardLayoutDefaults(fonts);
    var size = layout.options.buttons.default.width;
    var names = {'⌫': 'DEL', '⏎': 'ENTER', '⇧': 'SHIFT', ' ': 'SPACE'};
    Object.keys(names).forEach((key) => {
      if (layout.options.buttons[key]) {
        layout.options.buttons[key] = PlayerNameEntity.wideKey(fonts, names[key], size);
      }
    });
    return layout;
  } // keyboardLayoutDefaults

} // CPCPlayerNameEntity
