const { AspectLayout } = await import('../aspectLayout.js?ver='+window.srcVersion);
// begin code

/**
 * Layout of {@link CPCPlatform}: the 320x200 desktop (a pixel of mode 1 is
 * a logical pixel) scaled by a whole number from 2x up, fractional between
 * 1x and 2x, drawn at 1x and shrunk by CSS below, with the border around it
 * — {@link AspectLayout} under the platform's name, with `pixelAspect` 1 by
 * default.
 */
export class CPCLayout extends AspectLayout {

  /**
   * @param {Object} app - The application instance.
   * @param {Object} config - The platform config, see {@link CPCPlatform}.
   */
  constructor(app, config) {
    super(app, config);
    this.id = 'CPCLayout';
  } // constructor

} // CPCLayout
