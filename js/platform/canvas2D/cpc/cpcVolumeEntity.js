const { CPCDialogProperties } = await import('./cpcDialogProperties.js?ver='+window.srcVersion);
const { VolumeEntity } = await import('../dialogs/volumeEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The Amstrad CPC look of VolumeEntity: the properties are completed from
 * CPCDialogProperties, so the step buttons use `app.fonts.cpcFonts8x8`. A
 * thin wrapper (R-056), the constructor is VolumeEntity's.
 */
export class CPCVolumeEntity extends VolumeEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity in the entity tree.
   * @param {number} x - The x position relative to the parent.
   * @param {number} y - The y position relative to the parent.
   * @param {number} width - The entity width.
   * @param {number} height - The entity height.
   * @param {string} bus - The audio bus identifier this dialog controls.
   * @param {string} cookie - The cookie name used to persist the volume.
   * @param {*} sampleSound - The sample sound played when previewing the volume.
   * @param {Object} [properties] - The dialog properties, see CPCDialogProperties.
   */
  constructor(parentEntity, x, y, width, height, bus, cookie, sampleSound, properties = {}) {
    super(parentEntity, x, y, width, height, bus, cookie, sampleSound, CPCDialogProperties.merge(properties));
    this.id = 'CPCVolumeEntity';
  } // constructor

} // CPCVolumeEntity
