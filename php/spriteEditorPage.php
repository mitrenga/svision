<?php

/**
 * The /spriteEditor page — the sprite editor, a development tool of svision
 * shared by every application (it came from Endless Universe, 2026-12-25).
 *
 * The page exists in dev mode only ($devMode in the application's
 * config/config.php): without it the request is refused with 404, as if the
 * page were not there. The editor is a standalone DOM application
 * (js/editor/spriteEditor.js): it shares no code with the application's
 * bundle and never loads on any other page.
 *
 * What it edits is the application's business: the application provides the
 * db commands `db/editorSpriteList.php` (the files and the sprites in them)
 * and `db/editorSaveSprite.php` (the write) and has to refuse both outside
 * dev mode itself — the page is just the first gate.
 */
class SpriteEditorPage {

  private $allowed = false;

  public function createPage() {
    $this->allowed = !empty($GLOBALS['devMode']);
  } // createPage

  public function showPage() {
    if (!$this->allowed) {
      http_response_code(404);
      header('Content-Type: text/html; charset=utf-8');
      echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">'
        .'<title>404</title></head><body><h1>404</h1></body></html>';
      return;
    }

    // cache busting by file modification time — the editor is developed
    // live, a stale cached copy would be confusing
    $css = 'app/svision/css/spriteEditor.css?v='.filemtime('app/svision/css/spriteEditor.css');
    $js = 'app/svision/js/editor/spriteEditor.js?v='.filemtime('app/svision/js/editor/spriteEditor.js');
    $title = ($GLOBALS['appName'] ?? 'SVISION').' — sprites';

    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title><?php echo htmlspecialchars($title); ?></title>
  <link rel="stylesheet" href="<?php echo $css; ?>">
</head>
<body>
  <header>
    <div class="header-left">
      <button id="btnSave" title="Save to server">&#128190; Save</button>
      <button id="btnImport" title="Import JSON">Import JSON</button>
      <button id="btnExport" title="Export JSON">Export JSON</button>
      <select id="spritesMapSelect" title="Sprite to edit"></select>
    </div>
    <div class="header-right">
<?php if (file_exists('./sceneEditorPage.php')) { ?>
      <a class="nav-link" href="sceneEditor">scene editor &rarr;</a>
<?php } ?>
      <div class="header-title"><?php echo htmlspecialchars($title); ?></div>
    </div>
  </header>

  <main>
    <!-- Left panel: palette + tools -->
    <aside id="panel-left">
      <section id="palette-section">
        <h3>Palette</h3>
        <div id="palette"></div>
      </section>
      <section id="tools-section">
        <h3>Tools</h3>
        <label><input type="radio" name="tool" value="flood" checked> Flood fill</label>
        <label><input type="radio" name="tool" value="pencil"> Pencil</label>
        <div class="shift-btns">
          <button id="btnShiftLeft">&larr; Shift</button>
          <button id="btnShiftRight">Shift &rarr;</button>
        </div>
        <div class="undo-btns">
          <button id="btnUndo">&#8617; Undo</button>
          <button id="btnRedo">&#8618; Redo</button>
        </div>
      </section>
      <section id="zoom-section">
        <label>Zoom: <span id="zoomValue">8</span>x</label>
        <input type="range" id="zoomSlider" min="2" max="16" value="8" step="1">
      </section>
      <section id="background-section">
        <h3>Background</h3>
        <div id="bgSwatches">
          <button class="bg-btn active" data-bg="" title="Checkerboard (transparent)"><span class="swatch transparent"></span></button>
          <button class="bg-btn" data-bg="#000000" title="Black"><span class="swatch" style="background:#000"></span></button>
          <button class="bg-btn" data-bg="#555555" title="Gray"><span class="swatch" style="background:#555"></span></button>
          <button class="bg-btn" data-bg="#ffffff" title="White"><span class="swatch" style="background:#fff"></span></button>
          <button class="bg-btn" data-bg="#ff00ff" title="Magenta"><span class="swatch" style="background:#f0f"></span></button>
        </div>
        <label class="bg-custom">Custom:
          <input type="color" id="bgColorInput" value="#336699">
        </label>
      </section>
    </aside>

    <!-- Center: canvas editor -->
    <div id="panel-center">
      <div id="canvas-wrap">
        <canvas id="editorCanvas"></canvas>
      </div>
      <div id="hover-info">&#8212; , &#8212;</div>
      <div id="readonly-badge" style="display:none">READ ONLY (clone)</div>
    </div>

    <!-- Right panel: animation preview + timeline -->
    <aside id="panel-right">
      <section id="preview-section">
        <h3>Animation &#8212; preview</h3>
        <div id="preview-wrap">
          <canvas id="previewCanvas"></canvas>
        </div>
        <div class="preview-controls">
          <div class="loop-row">
            <label>Frame: <strong id="loopMs">70</strong> ms</label>
            <input type="range" id="loopSlider" min="20" max="500" value="70" step="10">
          </div>
          <div class="play-btns">
            <button id="btnPlay">&#9654; Play</button>
            <button id="btnPause">&#9646;&#9646; Pause</button>
          </div>
        </div>
      </section>
      <section id="timeline-section">
        <div class="timeline-header">
          <h3>Timeline</h3>
          <label><input type="checkbox" id="timelineLoop" checked> Loop</label>
        </div>
        <div class="timeline-select-row">
          <select id="timelineSelect"></select>
          <button id="btnNewTimeline" title="New timeline">+</button>
          <button id="btnDeleteTimeline" title="Delete timeline">&#10005;</button>
        </div>
        <div id="timeline-scroll">
          <table id="timelineTable">
            <thead>
              <tr><th>#</th><th>Animation</th><th>Frame</th><th>Duration (ms)</th><th>Actions</th></tr>
            </thead>
            <tbody id="timelineBody"></tbody>
          </table>
        </div>
        <button id="btnAddStep">+ Add step</button>
      </section>
    </aside>
  </main>

  <!-- Bottom bar -->
  <footer>
    <label>Animation:
      <select id="animSelect"></select>
    </label>
    <label>Sprite:
      <select id="spriteSelect"></select>
    </label>
    <button id="btnPrevSprite">&lt;</button>
    <button id="btnNextSprite">&gt;</button>
    <button id="btnNewSprite">+ New sprite</button>
    <button id="btnDeleteSprite">&#10005; Delete sprite</button>
  </footer>

  <!-- Import dialog -->
  <div id="dlgImport" class="dialog-overlay" style="display:none">
    <div class="dialog">
      <div class="dialog-header">
        <span>Import JSON</span>
        <button class="dialog-close" data-close="dlgImport">&#10005;</button>
      </div>
      <div class="dialog-body">
        <div id="importDrop" class="drop-zone">
          <textarea id="importArea" spellcheck="false" placeholder="Paste JSON here or drop a file..."></textarea>
          <div id="importDropHint" class="drop-hint">Drop file here</div>
        </div>
        <div id="importError" class="dialog-error" style="display:none"></div>
      </div>
      <div class="dialog-footer">
        <label class="btn-file">
          From file&#8230;
          <input type="file" id="fileInput" accept=".json">
        </label>
        <button id="btnImportLoad">Load</button>
        <button data-close="dlgImport">Close</button>
      </div>
    </div>
  </div>

  <!-- Export dialog -->
  <div id="dlgExport" class="dialog-overlay" style="display:none">
    <div class="dialog">
      <div class="dialog-header">
        <span>Export JSON</span>
        <button class="dialog-close" data-close="dlgExport">&#10005;</button>
      </div>
      <div class="dialog-body">
        <textarea id="exportArea" spellcheck="false" readonly></textarea>
      </div>
      <div class="dialog-footer">
        <button id="btnExportDownload">Download global.json</button>
        <button id="btnExportCopy">Copy to clipboard</button>
        <button data-close="dlgExport">Close</button>
      </div>
    </div>
  </div>

  <script src="<?php echo $js; ?>"></script>
</body>
</html>
<?php
  } // showPage

} // SpriteEditorPage
