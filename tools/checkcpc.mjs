#!/usr/bin/env node
/**
 * Self-check of the Amstrad CPC platform classes under Node — the DOM-free
 * half of the platform (the 27 colours and their two numberings, the
 * firmware's character set, the video memory in its three modes, text the
 * way `TXT OUTPUT` writes it) and the boot model's schedule driven against
 * a stand-in application. Nothing here needs a browser; it is the harness
 * a match* tool of a CPC game stands on.
 *
 * Every check is one line: what was expected, what came out. The report has
 * the shape of the match tools — the number of checks and the number of
 * differences — and the exit code is the number of differences.
 *
 * usage: node tools/checkcpc.mjs [-v]
 */
import './nodeEnv.mjs';   // must come first: the import headers read window.srcVersion

const { CPCColor } = await import('../js/platform/canvas2D/cpc/cpcColor.js');
const { CPCFonts8x8 } = await import('../js/platform/canvas2D/cpc/cpcFonts8x8.js');
const { CPCVideoRAM } = await import('../js/platform/canvas2D/cpc/cpcVideoRAM.js');
const { CPCBootModel } = await import('../js/platform/canvas2D/cpc/cpcBootModel.js');

const verbose = process.argv.includes('-v');
let checks = 0;
let differences = 0;

function check(name, actual, expected) {
  checks++;
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) {
    differences++;
    console.log(`  DIFF ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  } else if (verbose) {
    console.log(`  ok   ${name}`);
  }
} // check

function hex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
} // hex

// ------------------------------------------------------------------ colours

{
  check('27 names', CPCColor.colorsNames.length, 27);
  check('27 hex colours', CPCColor.hexColors.length, 27);
  check('0 black', CPCColor.color(0), '#000000');
  check('1 blue', CPCColor.color(1), '#000080');
  check('2 bright blue', CPCColor.color(2), '#0000ff');
  check('3 red', CPCColor.color(3), '#800000');
  check('6 bright red', CPCColor.color(6), '#ff0000');
  check('9 green', CPCColor.color(9), '#008000');
  check('13 white is the middle grey', CPCColor.color(13), '#808080');
  check('18 bright green', CPCColor.color(18), '#00ff00');
  check('24 bright yellow', CPCColor.color(24), '#ffff00');
  check('26 bright white', CPCColor.color(26), '#ffffff');
  check('by name', CPCColor.brightYellow, '#ffff00');
  check('index by name', CPCColor.index('brightYellow'), 24);
  check('unknown name', CPCColor.index('grey'), -1);
  check('out of range is black', CPCColor.color(27), '#000000');
  // the two numberings
  check('hardware 20 is black', CPCColor.fromHardware(20), 0);
  check('hardware 4 is blue', CPCColor.fromHardware(4), 1);
  check('hardware 10 is bright yellow', CPCColor.fromHardware(10), 24);
  check('hardware 11 is bright white', CPCColor.fromHardware(11), 26);
  check('hardware 0 and 1 are both white', [CPCColor.fromHardware(0), CPCColor.fromHardware(1)], [13, 13]);
  check('hardware high bits ignored', CPCColor.fromHardware(0x40+20), 0);
  let roundTrip = 0;
  const seen = new Set();
  for (let color = 0; color < 27; color++) {
    if (CPCColor.fromHardware(CPCColor.toHardware(color)) === color) {
      roundTrip++;
    }
  }
  for (let hardware = 0; hardware < 32; hardware++) {
    seen.add(CPCColor.fromHardware(hardware));
  }
  check('firmware → hardware → firmware', roundTrip, 27);
  check('the 32 hardware numbers give 27 colours', seen.size, 27);
  check('power-on pens', CPCColor.DEFAULT_PENS.slice(0, 4), [1, 24, 20, 6]);
  check('power-on border', CPCColor.DEFAULT_BORDER, 1);
}

// --------------------------------------------------------------------- font

{
  const font = new CPCFonts8x8(null, false);
  check('A', hex(font.glyphBytes(65)), '183c66667e666600');
  check('a', hex(font.glyphBytes(97)), '0000780c7ccc7600');
  check('© is 164', hex(font.glyphBytes(164)), '3844baa2ba443800');
  check('the block is 143', hex(font.glyphBytes(143)), 'ffffffffffffffff');
  check('space is blank', hex(font.glyphBytes(32)), '0000000000000000');
  const set = font.setBytes();
  let sum = 0;
  for (let i = 0; i < set.length; i++) {
    sum += set[i];
  }
  check('the set is 2 KB', set.length, 2048);
  check('the sum of the 2 KB (the ROM $3800-$3FFF)', sum, 173621);
  check('encode A', CPCFonts8x8.encodeChar('A'), 65);
  check('encode ©', CPCFonts8x8.encodeChar('©'), 164);
  check('encode £', CPCFonts8x8.encodeChar('£'), 163);
  check('encode the unknown', CPCFonts8x8.encodeChar('ř'), 63);
  check('valid char', [font.validChar('A'), font.validChar('©'), font.validChar('ř'), font.validChar('→')], [true, true, false, true]);
  const data = font.getCharData('A', '1', 1);
  check('char data: width', data.width, 8);
  check('char data: one rectangle a set pixel', data.data.length, 28);
  const proportional = new CPCFonts8x8(null, true).getCharData('i', '1', 2);
  check('proportional i is narrower, scaled', proportional.width < 16 && proportional.width%2 === 0, true);
}

// ------------------------------------------------------------- video memory

{
  const memory = new Uint8Array(65536);
  const video = new CPCVideoRAM(memory);
  // addressing
  check('address: the first byte', video.address(0, 0, 0), 0xC000);
  check('address: the second raster line is $800 on', video.address(0, 1, 0), 0xC800);
  check('address: the last raster line of row 0', video.address(0, 7, 0), 0xF800);
  check('address: row 1 is 80 bytes on', video.address(1, 0, 0), 0xC050);
  check('address: the last byte of the picture', video.address(24, 7, 79), 0xFFCF);
  check('address: row 24', video.address(24, 0, 0), 0xC780);
  const page = new CPCVideoRAM(new Uint8Array(0x4000));
  check('address: a 16 KB memory is the page alone', [page.address(0, 0, 0), page.address(24, 7, 79)], [0, 0x3FCF]);
  video.setCRTC({start: 0x3000+40});
  check('address: a start moved by a row (the firmware scroll)', video.address(0, 0, 0), 0xC050);
  check('address: the last row wraps inside the $800 block', video.address(24, 0, 0), 0xC7D0);
  video.setCRTC({start: 0x3000+0x3FF});
  check('address: the wrap of the 10 low bits', [video.address(0, 0, 0), video.address(0, 0, 2)], [0xC7FE, 0xC000]);
  video.setCRTC({start: 0x1000});
  check('address: another page (R12 = $10)', video.address(0, 0, 0), 0x4000);
  video.setCRTC({start: 0x3000});

  // the three modes: the bits of a pixel
  check('mode 0: pen 1 left is bit 7', CPCVideoRAM.byteOfPens([1, 0], 0), 0x80);
  check('mode 0: pen 1 right is bit 6', CPCVideoRAM.byteOfPens([0, 1], 0), 0x40);
  check('mode 0: pen 2 left is bit 3', CPCVideoRAM.byteOfPens([2, 0], 0), 0x08);
  check('mode 0: pen 4 left is bit 5', CPCVideoRAM.byteOfPens([4, 0], 0), 0x20);
  check('mode 0: pen 8 left is bit 1', CPCVideoRAM.byteOfPens([8, 0], 0), 0x02);
  check('mode 0: pen 15 both', CPCVideoRAM.byteOfPens([15, 15], 0), 0xFF);
  check('mode 0: $82, $41, $C3 are pen 9 left, right, both', [CPCVideoRAM.pensOfByte(0x82, 0), CPCVideoRAM.pensOfByte(0x41, 0), CPCVideoRAM.pensOfByte(0xC3, 0)], [[9, 0], [0, 9], [9, 9]]);
  check('mode 1: pen 1 leftmost is bit 7', CPCVideoRAM.byteOfPens([1, 0, 0, 0], 1), 0x80);
  check('mode 1: pen 2 leftmost is bit 3', CPCVideoRAM.byteOfPens([2, 0, 0, 0], 1), 0x08);
  check('mode 1: pen 3 rightmost', CPCVideoRAM.byteOfPens([0, 0, 0, 3], 1), 0x11);
  check('mode 1: $F0 is four pixels of pen 1', CPCVideoRAM.pensOfByte(0xF0, 1), [1, 1, 1, 1]);
  check('mode 2: a byte is its bits', CPCVideoRAM.pensOfByte(0xA5, 2), [1, 0, 1, 0, 0, 1, 0, 1]);
  let trips = 0;
  for (let mode = 0; mode < 3; mode++) {
    for (let b = 0; b < 256; b++) {
      if (CPCVideoRAM.byteOfPens(CPCVideoRAM.pensOfByte(b, mode), mode) === b) {
        trips++;
      }
    }
  }
  check('every byte of every mode decodes and encodes back', trips, 768);

  // pixels
  video.setMode(0);
  video.setPixel(0, 0, 5).setPixel(1, 0, 10).setPixel(159, 199, 15);
  check('mode 0: setPixel writes the byte', [memory[0xC000], memory[0xFFCF]], [CPCVideoRAM.byteOfPens([5, 10], 0), CPCVideoRAM.byteOfPens([0, 15], 0)]);
  check('mode 0: penAt reads it back', [video.penAt(0, 0), video.penAt(1, 0), video.penAt(159, 199), video.penAt(158, 199)], [5, 10, 15, 0]);
  check('mode 0: pixelAt is the colour of the pen', video.pixelAt(0, 0), CPCColor.DEFAULT_PENS[5]);
  video.setMode(1).clear(0);
  video.setPixel(319, 0, 3);
  check('mode 1: the last pixel of the first line', memory[0xC04F], 0x11);
  video.setMode(2).clear(0);
  video.setPixel(639, 8, 1);
  check('mode 2: line 8 is row 1, raster line 0', memory[0xC050+79], 0x01);
  check('mode 3 is taken as mode 0', new CPCVideoRAM().setMode(3).mode, 0);

  // painting
  const pixels = new Uint32Array(640*200);
  const palette = CPCVideoRAM.lookup(true);
  const at = (x, y) => pixels[y*640+x];
  check('lookup: bright yellow packed little-endian', palette[24], 0xFF00FFFF);
  check('lookup: blue packed big-endian', CPCVideoRAM.lookup(false)[1], 0x000080FF);
  video.setMode(0).clear(0).setPens([0, 24, 20, 6]);
  video.setPixel(0, 0, 1).setPixel(1, 0, 2).setPixel(159, 199, 3);
  video.paint32(pixels, true);
  check('paint mode 0: a pixel is four columns of the frame', [at(0, 0), at(3, 0), at(4, 0), at(7, 0), at(8, 0)], [palette[24], palette[24], palette[20], palette[20], palette[0]]);
  check('paint mode 0: the last pixel', [at(636, 199), at(639, 199), at(635, 199)], [palette[6], palette[6], palette[0]]);
  video.setMode(1).clear(0);
  video.setPixel(1, 3, 1);
  video.paint32(pixels, true);
  check('paint mode 1: a pixel is two columns', [at(1, 3), at(2, 3), at(3, 3), at(4, 3)], [palette[0], palette[24], palette[24], palette[0]]);
  video.setMode(2).clear(0);
  video.setPixel(5, 100, 1);
  video.paint32(pixels, true);
  check('paint mode 2: a pixel is one column', [at(4, 100), at(5, 100), at(6, 100)], [palette[0], palette[24], palette[0]]);
  const version = video.version;
  video.setBorder(6).setDisplay(false);
  video.paint32(pixels, true);
  check('display off: the border colour everywhere', [at(0, 0), at(5, 100), at(639, 199)], [palette[6], palette[6], palette[6]]);
  check('the setters bump the version only on a change', [video.version, video.setDisplay(false).setBorder(6).setMode(2).setPen(1, 24).version], [version+2, version+2]);
  video.setDisplay(true);
  video.setCRTC({rows: 24});
  video.paint32(pixels, true);
  check('a shorter picture: the missing row is border', [at(0, 191) === palette[6], at(0, 192)], [false, palette[6]]);
  video.setCRTC({rows: 25});
  // a narrower picture moved by the horizontal sync: 32 characters with
  // R2 = 42 are in the middle of the frame, the border on both sides
  video.setBorder(6).setMode(1).setPens([0, 24]).setCRTC({columns: 32, rows: 24, hsync: 42});
  video.memory.fill(0);
  video.memory[video.address(0, 0, 0)] = 0x80;
  video.memory[video.address(23, 7, 63)] = 0x10;
  video.paint32(pixels, true);
  check('R2 = 42: the first pixel of the picture is 64 columns in', [at(63, 0), at(64, 0), at(65, 0), at(66, 0)], [palette[6], palette[24], palette[24], palette[0]]);
  check('R2 = 42: the last pixel ends at column 576', [at(573, 191), at(574, 191), at(575, 191), at(576, 191), at(639, 0)], [palette[0], palette[24], palette[24], palette[6], palette[6]]);
  check('R2 = 42: the row the picture has not got is border', [at(64, 192), at(320, 199)], [palette[6], palette[6]]);
  video.locate(31, 23).setTextPens(1, 0).showCursor(true);
  video.paint32(pixels, true);
  check('R2 = 42: the cursor moves with the picture', [at(64+31*16-1, 184) === palette[24], at(64+31*16, 184), at(575, 191), at(576, 191)], [false, palette[24], palette[24], palette[6]]);
  video.showCursor(false).setCRTC({vsync: 29});
  video.paint32(pixels, true);
  check('R7 = 29: the picture is a character row lower', [at(64, 0), at(64, 8), at(575, 199)], [palette[6], palette[24], palette[24]]);
  video.setCRTC({columns: 40, rows: 25, hsync: 46, vsync: 30});
  check('the syncs of the standard picture', [CPCVideoRAM.HSYNC, CPCVideoRAM.VSYNC, video.hsync, video.vsync], [46, 30, 46, 30]);
}

// --------------------------------------------------------------------- text

{
  const font = new CPCFonts8x8(null, false);
  const memory = new Uint8Array(65536);
  const video = new CPCVideoRAM(memory);
  video.setMode(1).clear(0);
  check('text columns by mode', [new CPCVideoRAM().setMode(0).textColumns, video.textColumns, new CPCVideoRAM().setMode(2).textColumns], [20, 40, 80]);
  video.print('A', font);
  // A = 18 3C 66 66 7E 66 66 00; mode 1, pen 1: a set bit is the high nibble's bit
  check('mode 1: A is two bytes a line, pen 1', [memory[0xC000], memory[0xC001], memory[0xC800], memory[0xC801], memory[0xD000], memory[0xD001]],
        [0x10, 0x80, 0x30, 0xC0, 0x60, 0x60]);
  check('the cursor moved', [video.cursorX, video.cursorY], [1, 0]);
  video.setTextPens(2, 3).locate(39, 0).print('A', font);
  check('pen 2 on paper 3: the set bits low nibble, the paper both', [memory[0xC04E], memory[0xC04F]], [0xEF, 0x7F]);
  video.setTextPens(1, 0);
  video.locate(0, 1).print('Ready\n', font);
  check('rowText reads the row back', video.rowText(1, font).trimEnd(), 'Ready');
  check('a new line', [video.cursorX, video.cursorY], [0, 2]);
  video.locate(38, 2).print('abc', font);
  check('a line wraps', [video.rowText(2, font).trim(), video.rowText(3, font).trim()], ['ab', 'c']);
  video.locate(0, 24).print('last\n', font);
  check('the roll: row 1 came up to row 0', video.rowText(0, font).trimEnd(), 'Ready');
  check('the roll: the last line is on row 23, row 24 is clear', [video.rowText(23, font).trimEnd(), video.rowText(24, font).trim()], ['last', '']);
  check('the roll: the cursor stays on the last row', [video.cursorX, video.cursorY], [0, 24]);
  // mode 0: a character is four bytes wide
  const wide = new CPCVideoRAM(new Uint8Array(0x4000)).setMode(0);
  wide.setTextPens(15, 0).print('A', font);
  check('mode 0: A is four bytes a line', [wide.memory[0], wide.memory[1], wide.memory[2], wide.memory[3]], [0, 0x55, 0xAA, 0]);
  check('mode 0: rowText', wide.rowText(0, font).trimEnd(), 'A');
  // mode 2: one byte
  const narrow = new CPCVideoRAM(new Uint8Array(0x4000)).setMode(2);
  narrow.print('A©', font);
  check('mode 2: a character is its glyph', [narrow.memory[0], narrow.memory[0x800], narrow.memory[1]], [0x18, 0x3C, 0x38]);
  check('mode 2: rowText with ©', narrow.rowText(0, font).trimEnd(), 'A©');
  // the cursor is painted, not written
  const pixels = new Uint32Array(640*200);
  const palette = CPCVideoRAM.lookup(true);
  narrow.showCursor(true).paint32(pixels, true);
  check('cursor: a cell of the text pen at the cursor', [pixels[16], pixels[23], pixels[24], pixels[7*640+16]], [palette[24], palette[24], palette[1], palette[24]]);
  check('cursor: the memory is not touched', narrow.memory[2], 0);
  narrow.paint32(pixels, true, {cursorPhase: false});
  check('cursor: hidden in the other phase', pixels[16], palette[1]);
}

// --------------------------------------------------------------- boot model

{
  const font = new CPCFonts8x8(null, false);
  const app = {
    now: 0,
    stack: {},
    fonts: {cpcFonts8x8: font},
    platform: {
      border: () => ({minimal: 16, defaultColor: CPCColor.blue}),
      desktop: () => ({width: 320, height: 200, defaultColor: CPCColor.blue}),
      pixelScale: 1,
      initEntity: () => false
    },
    layout: {
      newDrawingCache: (entity, index) => { entity.drawingCache[index] = {cleanCache() {}, preparePaint() { return false; }}; },
      clearCanvas: () => {},
      paintCache: () => {},
      paintImage: () => {}
    },
    inputEventsManager: {updateGamepadsStates() {}},
    audioManager: false,
    bootPending() { return !!this.dataPending; },
    switchedTo: null,
    setModel(name) { this.switchedTo = name; },
    dataPending: false,
    appDataPending() { return this.dataPending; }
  };
  const model = new CPCBootModel(app, {nextModel: 'DemoModel'});
  model.init();
  const video = model.screen.videoRAM;
  check('border blue', model.borderEntity.bkColor, CPCColor.blue);
  check('paper blue', model.desktopEntity.bkColor, CPCColor.blue);
  check('mode 1, blue paper, bright yellow ink', [video.mode, video.pens[0], video.pens[1]], [1, 1, 24]);
  check('boot steps compiled', model.steps.length > 5, true);
  model.driveSteps(0);
  check('banner row 1', video.rowText(1, font).trimEnd(), ' Amstrad 64K Microcomputer  (v1)');
  check('banner row 3', video.rowText(3, font).trimEnd(), ' ©1984 Amstrad Consumer Electronics plc');
  check('banner row 4', video.rowText(4, font).trimEnd(), '           and Locomotive Software Ltd.');
  check('banner row 6', video.rowText(6, font).trimEnd(), ' BASIC 1.0');
  check('Ready on row 8', video.rowText(8, font).trimEnd(), 'Ready');
  check('cursor on row 9, visible', [video.cursorX, video.cursorY, video.cursorVisible], [0, 9, true]);
  const t = model.properties.timing;
  model.driveSteps(t.promptPauseMs+t.typingMs*2);
  check('typing in progress', video.rowText(9, font).trimEnd(), 'ru');
  const last = model.steps[model.steps.length-1].at;
  model.driveSteps(last-1);
  check('not finished before the last step', model.finished, false);
  check('whole command typed', video.rowText(9, font).trimEnd(), 'run"');
  check('the prompt of the cassette', video.rowText(10, font).trimEnd(), 'Press PLAY then any key:');
  check('the cursor waits after the prompt', [video.cursorX, video.cursorY], [25, 10]);
  model.driveSteps(last);
  check('finished at the last step', model.finished, true);
  check('cursor hidden for the program', video.cursorVisible, false);

  // the loop hands over once finished
  const timed = new CPCBootModel(app, {nextModel: 'DemoModel', commands: [{command: 'run"game', output: ['Loading'], ready: true}, {command: 'call &2000'}]});
  timed.init();
  timed.loopModel(1000);
  check('loop: not over at 1 s', app.switchedTo, null);
  timed.loopModel(1000+timed.steps[timed.steps.length-1].at);
  check('loop: finished', timed.finished, true);
  timed.loopModel(1000+timed.steps[timed.steps.length-1].at+1);
  check('loop: handed over', app.switchedTo, 'DemoModel');
  check('two commands: output, Ready, the second command', [9, 10, 11, 12].map((row) => timed.screen.videoRAM.rowText(row, font).trimEnd()),
        ['run"game', 'Loading', 'Ready', 'call &2000']);

  // the skip
  app.switchedTo = null;
  const skipped = new CPCBootModel(app, {nextModel: 'DemoModel'});
  skipped.init();
  skipped.loopModel(0);
  check('skip: Tab is not a skip key', skipped.handleEvent({id: 'keyPress', key: 'Tab'}), false);
  check('skip: Escape is', skipped.handleEvent({id: 'keyPress', key: 'Escape'}), true);
  check('skip: finished at once', skipped.finished, true);
  check('skip: everything printed', skipped.screen.videoRAM.rowText(10, font).trimEnd(), 'Press PLAY then any key:');
  skipped.loopModel(1);
  check('skip: handed over', app.switchedTo, 'DemoModel');

  // a skip while the application data is on its way: the hand-over waits for it
  app.switchedTo = null;
  app.dataPending = true;
  const waiting = new CPCBootModel(app, {nextModel: 'DemoModel'});
  waiting.init();
  waiting.loopModel(0);
  waiting.handleEvent({id: 'keyPress', key: 'Enter'});
  waiting.loopModel(1);
  check('data pending: no hand-over yet', app.switchedTo, null);
  app.dataPending = false;
  waiting.loopModel(2);
  check('data here: handed over', app.switchedTo, 'DemoModel');
}

console.log(`checkcpc: ${checks} checks, ${differences} differences`);
process.exit(differences);
