const { CPCDialogProperties } = await import('./cpcDialogProperties.js?ver='+window.srcVersion);
const { SettingsEntity } = await import('../dialogs/settingsEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The Amstrad CPC look of SettingsEntity: the properties are completed from
 * CPCDialogProperties, so the panel is in the machine's 8x8 font with its
 * window of 288 x 176. A thin wrapper (R-056), the constructor is
 * SettingsEntity's.
 */
export class CPCSettingsEntity extends SettingsEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity that owns this panel.
   * @param {number} x - X position of the panel.
   * @param {number} y - Y position of the panel.
   * @param {number} width - Panel width.
   * @param {number} height - Panel height.
   * @param {Object} options - Per-device key/option definitions used to build the UI.
   * @param {Object} [properties] - The dialog properties, see CPCDialogProperties.
   */
  constructor(parentEntity, x, y, width, height, options, properties = {}) {
    super(parentEntity, x, y, width, height, options, CPCDialogProperties.merge(properties));
    this.id = 'CPCSettingsEntity';
  } // constructor

} // CPCSettingsEntity
