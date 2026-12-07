const { AbstractEntity } = await import('../../../abstractEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../buttonEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../textEntity.js?ver='+window.srcVersion);
const { Tool } = await import('../../../tool.js?ver='+window.srcVersion);
const { DialogProperties } = await import('./dialogProperties.js?ver='+window.srcVersion);
const { DialogTheme } = await import('./dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * Dialog of the display options: SETTINGS > DISPLAY of a game that has
 * options of its own beside the display style. One row for each option —
 * its label and its value — a cursor on the value of one of them, a CHANGE
 * button beside it and CLOSE at the bottom right.
 *
 * It looks and is driven like RemapKeysEntity: SettingsEntity opens it in a
 * window (DialogEntity) with the same `remapKeys` part of the dialog
 * properties, whose `theme` colours it and gives it its fonts, and the layout
 * is computed the same way (the labels two column gaps from the left, the
 * values and the button at the right, the rows the label font's height plus
 * 7 apart, closer when they would run into CLOSE). The cursor goes up and
 * down with the arrows (GamepadUp / GamepadDown) or to the row clicked or
 * touched; Enter, GamepadOK or the CHANGE button puts the next of the row's
 * values there — at once to the game (`app.displayOptions`), to the cookie
 * and, as 'updateEntity' of the member `display.<id>`, to the panel under the
 * window. Escape, GamepadExit or CLOSE shuts it and sends 'contentClosed' to
 * the parent so the window can close with it.
 *
 * **The options** are rows `{id, label, values, cookie}`: a choice of
 * `values` (strings, shown in capitals), kept in `app.displayOptions[id]`
 * and in the cookie `cookie` (`id` by default). The first one is always the
 * display style (`style`: retro / sharp, of the layout), the others are the
 * game's `options.display.rows` — see {@link DisplayOptionsEntity.rows}. A
 * game reads its cookies at its start and the values from
 * `app.displayOptions` when it needs them.
 */
export class DisplayOptionsEntity extends AbstractEntity {

  /**
   * @param {AbstractEntity} parentEntity - The parent entity that owns this dialog.
   * @param {number} x - X position of the dialog.
   * @param {number} y - Y position of the dialog.
   * @param {number} width - Dialog width.
   * @param {number} height - Dialog height.
   * @param {Object} options - The game's settings options (`display.rows` are its own display options).
   * @param {Object} [properties] - The `remapKeys` dialog properties, see DialogProperties; the contents use its `theme`.
   */
  constructor(parentEntity, x, y, width, height, options, properties = {}) {
    properties = DialogProperties.merge(properties, 'remapKeys');
    super(parentEntity, x, y, width, height, false, properties.theme.bkColor);
    this.id = 'DisplayOptionsEntity';

    this.properties = properties;
    this.theme = properties.theme;
    this.options = options;
    this.optionRows = [];
    this.position = 0;
    this.rowY = 9;
    this.rowPitch = 12;
    this.labelEntities = [];
    this.valueEntities = [];
    // Enter is what opens this dialog (the CHANGE button's hot key), and the
    // models repeat a key that is held: an Enter still down from opening the
    // dialog changes nothing. It counts once it has been let go
    this.heldEnter = false;
  } // constructor

  /**
   * The display options of a game: the display style and the game's own.
   * @param {Object} options - The game's settings options.
   * @returns {Array<Object>} The rows, see the class comment.
   */
  static rows(options) {
    var own = (options && options.display && options.display.rows) || [];
    return [{id: 'style', label: 'STYLE', values: ['retro', 'sharp'], cookie: 'displayStyle'}].concat(own);
  } // rows

  /**
   * The current value of an option: the layout's display style, or the
   * game's `app.displayOptions[id]` — the first of the row's values when it
   * is not one of them.
   * @param {AbstractApp} app - The application.
   * @param {Object} row - The option.
   * @returns {string}
   */
  static value(app, row) {
    var value = (row.id == 'style') ? app.layout.displayStyle : (app.displayOptions ? app.displayOptions[row.id] : undefined);
    return row.values.indexOf(value) >= 0 ? value : row.values[0];
  } // value

  /**
   * Puts the next of its values into an option: to the game and to the
   * cookie. The display style takes effect at once — the layout's
   * constructor reads the cookie only at startup, so the style goes into
   * the layout directly and a resize is asked for.
   * @param {AbstractApp} app - The application.
   * @param {Object} row - The option.
   * @returns {string} The new value.
   */
  static change(app, row) {
    var value = row.values[(row.values.indexOf(DisplayOptionsEntity.value(app, row))+1)%row.values.length];
    Tool.writeCookie(row.cookie || row.id, value);
    if (row.id == 'style') {
      app.layout.displayStyle = value;
      app.resizeRequested = true;
    } else {
      app.displayOptions = app.displayOptions || {};
      app.displayOptions[row.id] = value;
    }
    return value;
  } // change

  /**
   * The width of the values column that all the values of the options fit
   * in: five characters at least, as the other columns of values have.
   * @param {Object} fonts - The font of the values.
   * @param {Array<Object>} rows - The options.
   * @returns {number}
   */
  static valuesWidth(fonts, rows) {
    var width = DialogTheme.textWidth(fonts, 'MMMMM');
    rows.forEach((row) => {
      row.values.forEach((value) => {
        width = Math.max(width, DialogTheme.textWidth(fonts, String(value).toUpperCase()));
      });
    });
    return width+4;
  } // valuesWidth

  /**
   * Builds the dialog contents: one label/value row per option, the CHANGE
   * button beside the first one and the close button.
   */
  init() {
    super.init();
    this.heldEnter = ('Enter' in this.app.inputEventsManager.keysMap);
    this.optionRows = DisplayOptionsEntity.rows(this.options);
    var labelFont = DialogTheme.font(this.app, this.theme.labelFont);
    var buttonFont = DialogTheme.font(this.app, this.theme.buttonFont);
    var gap = labelFont.charsHeight;
    var rowHeight = labelFont.charsHeight+4;
    var valuesWidth = DisplayOptionsEntity.valuesWidth(labelFont, this.optionRows);
    var changeWidth = Math.max(DialogTheme.textWidth(labelFont, 'MMMMM')+4, DialogTheme.textWidth(buttonFont, 'CHANGE')+6);
    var buttonHeight = buttonFont.charsHeight+8;
    var closeY = this.height-2-buttonHeight;
    var n = this.optionRows.length;
    this.rowY = gap+4;
    // the rows the height plus 7 apart, closer when they would run into CLOSE — down to the font plus 2
    this.rowPitch = rowHeight+3;
    if (n > 1) {
      this.rowPitch = Math.max(labelFont.charsHeight+2, Math.min(this.rowPitch, Math.floor((closeY-this.rowY-rowHeight)/(n-1))));
    }
    var changeX = this.width-gap-6-changeWidth;
    var valuesX = changeX-7-valuesWidth;
    var labelsX = 2*gap;

    for (var k = 0; k < n; k++) {
      var row = this.optionRows[k];
      this.labelEntities[k] = new TextEntity(this, labelFont, labelsX, this.rowY+this.rowPitch*k, valuesX-gap-labelsX, rowHeight, row.label, this.theme.penColor, false, {margin: 2});
      this.addEntity(this.labelEntities[k]);
      this.valueEntities[k] = new TextEntity(this, labelFont, valuesX, this.rowY+this.rowPitch*k, valuesWidth, rowHeight, DisplayOptionsEntity.value(this.app, row).toUpperCase(), this.theme.valueColor, false, {align: 'center', margin: 2, member: 'option.'+row.id});
      this.addEntity(this.valueEntities[k]);
    }
    // no hot keys: Enter and GamepadOK are taken in handleEvent, past the Enter that is still held
    this.addEntity(new ButtonEntity(this, buttonFont, changeX, this.rowY, changeWidth, rowHeight, 'CHANGE', {id: 'changeDisplayOption'}, [], this.theme.buttonPenColor, this.theme.buttonColor, {align: 'center', topMargin: Math.floor((rowHeight-buttonFont.charsHeight)/2), member: 'changeDisplayOption'}));

    var closeWidth = DialogTheme.textWidth(buttonFont, 'CLOSE')+10;
    this.addEntity(new ButtonEntity(this, buttonFont, this.width-2-closeWidth, closeY, closeWidth, buttonHeight, 'CLOSE', {id: 'closeDisplayOptions'}, ['Escape', 'GamepadExit'], this.theme.buttonPenColor, this.theme.closeButtonColor, {align: 'center', topMargin: 4}));

    this.moveCursor(0);
  } // init

  /**
   * Puts the cursor on a row: its value in the selection colours, the
   * others in their own, and the CHANGE button beside it.
   * @param {number} position - The row; out of the range nothing happens.
   */
  moveCursor(position) {
    if (position < 0 || position >= this.optionRows.length) {
      return;
    }
    this.position = position;
    this.valueEntities.forEach((entity, k) => {
      entity.setPenColor(k == position ? this.theme.selectionPenColor : this.theme.valueColor);
      entity.setBkColor(k == position ? this.theme.selectionColor : false);
    });
    this.sendEvent(1, 0, {id: 'updateEntity', member: 'changeDisplayOption', y: this.rowY+this.rowPitch*position});
  } // moveCursor

  /**
   * The row at a point of a mouse or touch event.
   * @param {Object} event - The event.
   * @returns {number} Its index, -1 when the point is on none.
   */
  rowAt(event) {
    for (var k = 0; k < this.optionRows.length; k++) {
      if (this.labelEntities[k].pointOnEntity(event) || this.valueEntities[k].pointOnEntity(event)) {
        return k;
      }
    }
    return -1;
  } // rowAt

  /**
   * Closes the dialog: the contents go, and the parent is told so a window
   * can go with them.
   */
  close() {
    this.destroy();
    this.sendEvent(-1, 0, {id: 'contentClosed', entity: this});
  } // close

  /**
   * Handles the dialog's events: moving the cursor, changing the option
   * under it and closing.
   * @param {Object} event - The event object, including its id and key fields.
   * @returns {boolean} True if the event was handled.
   */
  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'closeDisplayOptions':
        this.close();
        return true;

      case 'changeDisplayOption':
        var row = this.optionRows[this.position];
        var text = DisplayOptionsEntity.change(this.app, row).toUpperCase();
        this.valueEntities[this.position].setText(text);
        // the panel under the window shows the same values
        this.sendEvent(-1, 0, {id: 'updateEntity', member: 'display.'+row.id, text: text});
        return true;

      case 'keyRelease':
        if (event.key == 'Enter') {
          this.heldEnter = false;
        }
        break;

      case 'changeFlashState':
        // in case the release went past this dialog
        if (this.heldEnter && !('Enter' in this.app.inputEventsManager.keysMap)) {
          this.heldEnter = false;
        }
        break;

      case 'keyPress':
        switch (event.key) {
          case 'ArrowDown':
          case 'GamepadDown':
            this.moveCursor(this.position+1);
            return true;
          case 'ArrowUp':
          case 'GamepadUp':
            this.moveCursor(this.position-1);
            return true;
          case 'Enter':
            if (this.heldEnter) {
              return true;
            }
          case 'GamepadOK':
            return this.handleEvent({id: 'changeDisplayOption'});
          case 'Mouse1':
          case 'Touch':
            var k = this.rowAt(event);
            if (k >= 0) {
              this.moveCursor(k);
              return true;
            }
            break;
        }
        break;
    }

    return false;
  } // handleEvent

} // DisplayOptionsEntity
