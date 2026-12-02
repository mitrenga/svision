const { AbstractModel } = await import('../../../abstractModel.js?ver='+window.srcVersion);
const { ZXResetEntity } = await import('./zxResetEntity.js?ver='+window.srcVersion);
const { ZX128MenuEntity } = await import('./zx128MenuEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../textEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('./zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * Boot model that orchestrates the ZX Spectrum reset sequence: it plays the
 * reset animation, then shows the original ROM copyright line, loads
 * application data and finally hands over to the menu model. Any of the
 * {@link ZXResetModel.SKIP_KEYS} cuts it short and hands over at once, the
 * way the C64 and Atari boot models do (`C64BootModel.skipKeys`).
 *
 * The hand-over waits for the application data: while `appData.db` is
 * still on its way ({@link AbstractApp#bootPending}) the copyright line
 * stays and the menu comes as soon as the data has come or failed — a skip
 * or a slow line never reaches the menu before its data.
 *
 * The machine is the 48K unless the application says otherwise
 * ({@link ZXResetModel#machine}, by the constructor's properties or set
 * before init). The 128K has no red lines: its screen stays black for
 * 600 ms, then comes the copyright line of 1986 and, a frame later, the
 * start-up menu built from the top ({@link ZX128MenuEntity} — a picture,
 * nothing can be selected). Timing is that of the 128K ROM.
 */
export class ZXResetModel extends AbstractModel {

  /** the keys that skip the reset: as the sibling platforms' boot models */
  static get SKIP_KEYS() { return ['Escape', 'Enter', ' ', 'GamepadOK', 'Mouse1', 'Mouse2', 'Touch']; }

  /**
   * Creates the reset model.
   * @param {Object} app - The application instance.
   * @param {Object} [properties] - `machine`: `'48K'` (the default) or `'128K'`.
   */
  constructor(app, properties = {}) {
    super(app);   
    this.id = 'ZXResetModel'
    
    /** the machine whose reset is shown: '48K' or '128K'; read by init */
    this.machine = ('machine' in properties) ? properties.machine : '48K';
    this.resetEntity = null;
    this.inputLineEntity = null;
    /** the start-up menu of the 128K, null on the 48K */
    this.menuEntity = null;
    /** when the 128K menu began to build (app.now), false before that */
    this.menuTimer = false;
    /** the hand-over has happened (by the sequence or by a skip) */
    this.finished = false;
    /** the hand-over is due, waiting for the application data */
    this.awaitingData = false;
  } // constructor

  /**
   * Builds the reset and copyright entities and schedules the reset animation
   * event. Application data is loaded by the app, not by this display model.
   */
  init() {
    super.init();

    this.resetEntity = new ZXResetEntity(this.desktopEntity, 0, 0, 32*8, 24*8);
    this.resetEntity.hide = true;
    this.desktopEntity.addEntity(this.resetEntity);
    var copyright = (this.machine == '128K') ? '© 1986 Sinclair Research Ltd' : '© 1982 Sinclair Research Ltd';
    this.inputLineEntity = new TextEntity(this.desktopEntity, this.app.fonts.zxFonts8x8Mono, 0, 23*8, 32*8, 8, copyright, ZXColor.black, false, {align: 'left'});
    this.inputLineEntity.hide = true;
    this.desktopEntity.addEntity(this.inputLineEntity);
    if (this.machine == '128K') {
      // no red lines on the 128K: the reset entity is the black screen only
      this.resetEntity.resetTime = 0;
      this.menuEntity = new ZX128MenuEntity(this.desktopEntity, this.app.fonts.zxFonts8x8Mono);
      this.menuEntity.rows = 0;
      this.menuEntity.hide = true;
      this.desktopEntity.addEntity(this.menuEntity);
    }
    this.sendEvent(500, {id: 'showReset'});
  } // init

  /**
   * Handles the reset sequence events that advance through the reset animation,
   * the copyright display and the transition to the menu model.
   * @param {Object} event - The event object, identified by its id property.
   * @returns {boolean} True if the event was handled, otherwise false.
   */
  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'showReset':
        this.timer = this.app.now;
        this.resetEntity.hide = false;
        // the black screen: a second after the 48K's red lines, 600 ms on the 128K
        this.sendEvent(this.resetEntity.resetTime+((this.machine == '128K') ? 600 : 1000), {id: 'showCopyright'});
        return true;
      case 'showCopyright':
        this.timer = false;
        this.resetEntity.hide = true;
        this.inputLineEntity.hide = false;
        this.drawModel();
        if (this.machine == '128K') {
          // the menu starts a frame after the copyright line
          this.sendEvent(20, {id: 'showMenu'});
        } else {
          this.sendEvent(1200, {id: 'setMenuModel'});
        }
        return true;
      case 'showMenu':
        this.menuTimer = this.app.now;
        this.menuEntity.hide = false;
        // 100 ms to build, then it stands for the 48K's 1200 ms and the
        // 400 ms the 128K's black screen is shorter
        this.sendEvent(100+1200+400, {id: 'setMenuModel'});
        return true;
      case 'setMenuModel':
        this.handOver();
        return true;
      case 'keyPress':
        if (ZXResetModel.SKIP_KEYS.indexOf(event.key) >= 0) {
          // the sequence goes on while the hand-over waits for the data
          this.handOver();
          return true;
        }
        break;
      case 'retryLoadAppData':
        // sent by the error panel's RETRY button: reload the application data
        // and hand over once the request has delivered or failed (handOver
        // waits for it; offline there is no request and the app falls back
        // to storage at once)
        this.app.loadAppData();
        this.handOver();
        return true;
    }

    return false;
  } // handleEvent

  /**
   * Hands over to the menu, once: the sequence's end and a skip key both come
   * here, and the queued events of this model go with it (a model's queue is
   * its own). While the application data is still on its way it only marks
   * the hand-over as due; loopModel makes it when the request is over. When
   * the menu refuses (no data: the app shows its error panel and the model
   * stays) the hand-over is open again for RETRY.
   */
  handOver() {
    if (this.finished) {
      return;
    }
    if (this.app.bootPending()) {
      this.awaitingData = true;
      return;
    }
    this.awaitingData = false;
    this.finished = true;
    this.app.setModel('MenuModel');
    if (this.app.model === this) {
      this.finished = false;
    }
  } // handOver

  /**
   * Per-frame update that advances the reset entity animation and redraws the model.
   * @param {number} timestamp - The current frame timestamp in milliseconds.
   */
  loopModel(timestamp) {
    super.loopModel(timestamp);

    this.resetEntity.loopEntity(timestamp);
    if (this.menuTimer !== false) {
      // the 128K ROM builds its menu two character rows a frame
      this.menuEntity.rows = Math.min(ZX128MenuEntity.ROWS, 2+2*Math.floor((timestamp-this.menuTimer)/20));
    }
    this.drawModel();

    if (this.awaitingData && !this.app.bootPending()) {
      this.handOver();
    }
  } // loopModel

} // ZXResetModel
