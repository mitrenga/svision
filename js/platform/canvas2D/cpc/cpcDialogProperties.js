const { DialogProperties } = await import('../dialogs/dialogProperties.js?ver='+window.srcVersion);
// begin code

/**
 * The dialog properties of an Amstrad CPC game: DialogProperties with the
 * 8x8 font of the firmware (`app.fonts.cpcFonts8x8`) everywhere and a
 * window of 288 x 176 (36 x 22 cells of mode 1) centred on the 320 x 200
 * desktop — the contents lay themselves out in it (VolumeEntity). A thin
 * wrapper (R-056); the colours stay neutral, they are the game's — no two
 * games share them.
 */
const CPC_DIALOG_PROPERTIES_DEFAULTS = DialogProperties.platformDefaults({
  x: 16,
  y: 12,
  width: 288,
  height: 176,
  titleHeight: 10,
  fonts: 'cpcFonts8x8',
  theme: {labelFont: 'cpcFonts8x8', buttonFont: 'cpcFonts8x8', stepFont: 'cpcFonts8x8', buttonsBottomMargin: 0, inputBlockShift: 3, keyboardShift: -1, inputPrompt: false, counterFont: 'cpcFonts8x8', inputCursor: '█', inputOverwrite: true, inputFont: 'cpcFonts8x8', keyboardFont: 'cpcFonts8x8', keyboardLabelFont: 'fonts3x3'},
  // the nested dialogs inside 286 x 165 of contents: the remap and the gamepad list over the whole of the settings
  // contents (false, see DialogProperties)
  remapKeys: {x: false, y: false, width: false, height: false, titleHeight: 10, fonts: 'cpcFonts8x8'},
  selectingGamepad: {x: false, y: false, width: false, height: false, titleHeight: 10, fonts: 'cpcFonts8x8'},
  waitForAudioEvent: {x: 53, y: 50, width: 180, height: 66}
});

/**
 * The dialog properties of an Amstrad CPC game; see DialogProperties for
 * the keys and the nested dialogs.
 */
export class CPCDialogProperties extends DialogProperties {

  /**
   * Fills the properties in with the CPC defaults, key by key and in depth.
   * @param {Object} [properties] - The game's properties, any of the keys.
   * @param {string|false} [dialog] - A nested dialog whose defaults apply; false for the dialogs a game opens.
   * @returns {Object} A complete properties object, the caller's to alter.
   */
  static merge(properties, dialog = false) {
    return DialogProperties.merge(properties, dialog, CPC_DIALOG_PROPERTIES_DEFAULTS);
  } // merge

  /**
   * The CPC defaults, a copy for the caller to alter.
   * @param {string|false} [dialog] - A nested dialog, see merge.
   * @returns {Object} The defaults.
   */
  static defaults(dialog = false) {
    return CPCDialogProperties.merge({}, dialog);
  } // defaults

} // CPCDialogProperties
