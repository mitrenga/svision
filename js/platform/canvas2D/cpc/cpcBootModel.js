const { AbstractModel } = await import('../../../abstractModel.js?ver='+window.srcVersion);
const { CPCVideoRAMEntity } = await import('./cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('./cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * Power-on of an Amstrad CPC 464: the blue border and paper, the bright
 * yellow banner of the firmware and BASIC, `Ready` and the cursor — then
 * `run"` typed at it, `Press PLAY then any key:`, and the game's first
 * model. The CPC counterpart of {@link ZXResetModel}, {@link CPCBootModel}
 * and {@link DOSBootModel}; the script and its schedule have the shape of
 * the C64 one — a list of steps in milliseconds, driven from `loopModel`,
 * a skip that flushes what is left.
 *
 * The banner is what the ROM of the 464 prints (read off the machine's
 * video memory in a simulator), in mode 1 with the firmware's font. A real
 * cassette took minutes — the timing here is a few seconds and every number
 * can be changed.
 *
 * ## What a game passes
 *
 * ```js
 * this.model = new CPCBootModel(this, {
 *   nextModel: 'MenuModel',
 *   commands: [
 *     {command: 'run"', output: ['Press PLAY then any key:']}
 *   ]
 * });
 * ```
 *
 * Every key of {@link CPCBootModel.DEFAULTS} can be overridden; the last
 * command is the game, after which the model hands over — the screen stays
 * as it is until the game's model paints its own, as on the machine.
 *
 * Any of Escape, Enter, Space, the left or middle mouse button or a touch
 * skips to the end (`skipKeys`).
 */
export class CPCBootModel extends AbstractModel {

  /**
   * The facts the boot script is generated from, with their defaults.
   * @returns {Object} The defaults; every key can be overridden.
   */
  static get DEFAULTS() {
    return {
      /** the character set; `app.fonts.cpcFonts8x8` when not given */
      font: null,
      /** the model to switch to when the boot is over — a name for
          `app.setModel()`, or a function of the app */
      nextModel: 'MenuModel',
      /** the firmware colours at power-on: border, paper (pen 0) and ink (pen 1) */
      borderColor: 1,
      backgroundColor: 1,
      textColor: 24,
      /** what the firmware and BASIC print, row by row from the top */
      banner: [
        '',
        ' Amstrad 64K Microcomputer  (v1)',
        '',
        ' ©1984 Amstrad Consumer Electronics plc',
        '           and Locomotive Software Ltd.',
        '',
        ' BASIC 1.0',
        '',
        'Ready'
      ],
      /** typed one after another; `output` lines follow the Enter, `ready`
          prints Ready after them; the last command is the game */
      commands: [
        {command: 'run"', output: ['Press PLAY then any key:']}
      ],
      /** the pauses: a quarter of the first version's (1200/120/400/900/2500/700) — the boot is seen
          on every start and a key skips it anyway (operator, 2026-10-19) */
      timing: {
        promptPauseMs: 300,
        typingMs: 30,
        enterMs: 100,
        outputMs: 225,
        readyMs: 625,
        launchMs: 175
      },
      /** the keys that skip the boot; the string 'any' makes every reported
          key skip it */
      skipKeys: ['Escape', 'Enter', ' ', 'Mouse1', 'Mouse2', 'Touch']
    };
  } // DEFAULTS

  /**
   * @param {Object} app - The application instance.
   * @param {Object} [properties] - Overrides of {@link CPCBootModel.DEFAULTS},
   *        merged one level deep (`timing` is an object).
   */
  constructor(app, properties) {
    super(app);
    this.id = 'CPCBootModel';

    this.properties = CPCBootModel.merge(properties || {});
    this.screen = null;
    this.steps = [];
    this.stepIndex = 0;
    this.startTime = false;
    this.finished = false;
    this.handoverAt = false;
  } // constructor

  /**
   * Merges overrides into the defaults, one level deep.
   * @param {Object} properties - The overrides.
   * @returns {Object} The merged properties.
   */
  static merge(properties) {
    var merged = CPCBootModel.DEFAULTS;
    Object.keys(properties).forEach((key) => {
      var value = properties[key];
      if (value !== null && typeof value === 'object' && !Array.isArray(value)
          && merged[key] !== null && typeof merged[key] === 'object' && !Array.isArray(merged[key])) {
        merged[key] = Object.assign({}, merged[key], value);
      } else {
        merged[key] = value;
      }
    });
    return merged;
  } // merge

  /**
   * Sets the colours, builds the screen and compiles the boot script.
   */
  init() {
    super.init();

    var p = this.properties;
    var font = p.font || (this.app.fonts && this.app.fonts.cpcFonts8x8);
    if (!font) {
      throw new Error('CPCBootModel: a character set is needed (properties.font or app.fonts.cpcFonts8x8)');
    }
    this.font = font;
    if (this.borderEntity != null) {
      this.borderEntity.bkColor = CPCColor.color(p.borderColor);
    }
    this.desktopEntity.bkColor = CPCColor.color(p.backgroundColor);
    this.screen = new CPCVideoRAMEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
    this.desktopEntity.addEntity(this.screen);
    this.screen.videoRAM.setMode(1).setBorder(p.borderColor).setPen(0, p.backgroundColor).setPen(1, p.textColor)
      .setTextPens(1, 0).clear(0).showCursor(true);
    this.buildSteps();
  } // init

  // ---------------------------------------------------------------- the script

  /**
   * Compiles the boot into a schedule: a list of {at, run} in milliseconds
   * from the start, in order.
   */
  buildSteps() {
    var p = this.properties;
    var t = p.timing;
    var text = this.screen.videoRAM;
    var font = this.font;
    var steps = [];
    var now = 0;
    var add = function(delay, run) {
      now += delay;
      steps.push({at: now, run: run});
    };

    // power-on: the banner is there at once
    add(0, () => {
      text.clear(0);
      p.banner.forEach((line) => text.print(line+'\n', font));
    });

    // the commands typed at the cursor
    p.commands.forEach((entry, index) => {
      var isLast = index === p.commands.length-1;
      var typed = entry.command;
      add(t.promptPauseMs, () => {});
      for (var c = 0; c < typed.length; c++) {
        let ch = typed.charAt(c);   // let: one value per closure
        add(t.typingMs, () => text.print(ch, font));
      }
      add(t.enterMs, () => {
        text.print('\n', font);
      });
      if (entry.output && entry.output.length) {
        add(t.outputMs, () => {
          entry.output.forEach((line, n) => text.print(line+(n+1 < entry.output.length ? '\n' : ' '), font));
        });
      }
      if (entry.ready) {
        add(t.readyMs, () => {
          text.print('\nReady\n', font);
        });
      }
      if (isLast) {
        add(t.launchMs, () => {
          text.showCursor(false);
          this.finished = true;
        });
      }
    });

    this.steps = steps;
    this.stepIndex = 0;
  } // buildSteps

  /**
   * Runs every step whose time has come.
   * @param {number} elapsed - Milliseconds since the boot started.
   */
  driveSteps(elapsed) {
    while (this.stepIndex < this.steps.length && elapsed >= this.steps[this.stepIndex].at) {
      this.steps[this.stepIndex].run();
      this.stepIndex++;
    }
  } // driveSteps

  /**
   * Skips to the end: runs what is left at once and hands over right away.
   */
  skipBoot() {
    if (this.finished) {
      return;
    }
    while (this.stepIndex < this.steps.length) {
      this.steps[this.stepIndex].run();
      this.stepIndex++;
    }
    this.finished = true;
    this.handoverAt = this.app.now;
  } // skipBoot

  /**
   * Switches to the game's first model.
   */
  handOver() {
    var next = this.properties.nextModel;
    if (typeof next === 'function') {
      next(this.app);
    } else {
      this.app.setModel(next);
    }
  } // handOver

  // ---------------------------------------------------------------- the loop

  /**
   * Skips the boot on any of the skip keys.
   * @param {Object} event - The event object, identified by its id property.
   * @returns {boolean} True if the event was handled.
   */
  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }
    if (event.id === 'keyPress' &&
        (this.properties.skipKeys === 'any' || this.properties.skipKeys.indexOf(event.key) >= 0)) {
      this.skipBoot();
      return true;
    }
    return false;
  } // handleEvent

  /**
   * Drives the schedule, blinks the cursor, draws, and hands over when the
   * boot is over.
   * @param {number} timestamp - The current frame timestamp in milliseconds.
   */
  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.startTime === false) {
      this.startTime = timestamp;
    }
    if (!this.finished) {
      this.driveSteps(timestamp-this.startTime);
      if (this.finished && this.handoverAt === false) {
        this.handoverAt = timestamp;
      }
    }
    this.screen.loopEntity(timestamp);
    this.drawModel();

    // not before the application data has come or failed
    // (AbstractApp.bootPending): a skip or a slow line would otherwise
    // reach the game's first model without its data
    if (this.finished && this.handoverAt !== false && timestamp >= this.handoverAt
        && !this.app.bootPending()) {
      this.handoverAt = false;
      this.handOver();
    }
  } // loopModel

} // CPCBootModel
