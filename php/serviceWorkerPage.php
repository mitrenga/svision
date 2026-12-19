<?php

require_once 'abstractPage.php';

/**
 * Generates the service worker script. It takes the serviceWorker.js template
 * and substitutes the runtime placeholders: the list of assets to pre-cache
 * (collected from the project) and the application version used as the cache
 * name.
 */
class ServiceWorkerPage extends AbstractPage {

  /**
   * Builds the service worker source by injecting the collected asset list and
   * the version into the serviceWorker.js template.
   */
  public function createPage() {
    $assets = $this->collectAssets();
    sort($assets);
    $template = file_get_contents('app/svision/js/serviceWorker.js');
    $assetsJson = json_encode($assets, JSON_UNESCAPED_SLASHES);
    $assetsContent = substr($assetsJson, 1, -1);
    $version = $this->readVersion();
    $output = str_replace('/* PHP_ASSETS_PLACEHOLDER */', $assetsContent, $template);
    $output = str_replace("'PHP_VERSION_PLACEHOLDER'", "'".$version."'", $output);
    $output = str_replace("'PHP_PLATFORM_PLACEHOLDER'", "'".($this->workerPlatform() ?? '')."'", $output);
    $this->data[] = $output;
  } // createPage

  /**
   * Sends the generated service worker as a non-cached JavaScript response.
   */
  public function showPage() {
    header('Content-Type: application/javascript');
    header('Cache-Control: no-cache');
    foreach ($this->data as $line) {
      echo $line;
    }
  } // showPage

  /**
   * The platform this worker serves, for an application of several platforms
   * (R-065), or null. It comes in the worker's address
   * (`serviceWorker?platform=zx`, put there by registerServiceWorker from
   * what the page runs on — a module service worker is fetched without
   * cookies); without it the cookie decides, as for the page.
   *
   * @return string|null The platform name, or null.
   */
  private function workerPlatform() {
    return $this->platform(isset($_GET['platform']) ? (string)$_GET['platform'] : null);
  } // workerPlatform

  /**
   * Leaves out the JavaScript of the other platforms of an application of
   * several platforms (R-065): their directories (app/<platform>/ or
   * js/<platform>/) and their bundles (js/bundle.<version>.<platform>...).
   * The worker of a platform pre-caches the code of that platform only.
   *
   * @param array $assets The collected asset paths.
   * @return array The asset paths without the code of the other platforms.
   */
  private function filterPlatform($assets) {
    $platform = $this->workerPlatform();
    if ($platform === null) return $assets;
    $root = './'.$this->importPath().'/';
    $others = array_diff($this->platforms(), [$platform]);
    return array_values(array_filter($assets, function($path) use ($root, $others) {
      foreach ($others as $other) {
        if (strpos($path, $root.$other.'/') === 0) return false;
        if (preg_match('~^\\./js/bundle\\..*\\.'.preg_quote($other, '~').'(\\.min)?\\.js$~', $path)) return false;
      }
      return true;
    }));
  } // filterPlatform

  /**
   * Collects the list of asset URLs the service worker should pre-cache: the
   * app root, manifest and favicon, plus every JavaScript (from the active
   * import path directory), css and image file found by scanning the relevant
   * directories, and the static data of assets/ where a project has it (json,
   * m4a, ogg, opus and mp3 — of the sound files only one format when the
   * cookie `audioFormat` names it, see filterAudioFormat; meshes, tracks and music a game fetches on demand;
   * data/ is not scanned, the worker passes it through as dynamic). The
   * JavaScript directory follows importPath() so the pre-cache matches
   * whichever module set the app actually loads (js/ when a bundle is served,
   * app/ when it runs from the sources).
   *
   * @return array The list of asset paths (relative, prefixed with './').
   */
  private function collectAssets() {
    $assets = [
      './',
      './manifest.webmanifest',
      './favicon.ico',
    ];
    $this->scanDir($this->importPath(), $assets, ['js']);
    $this->scanDir('app/svision/css', $assets, ['css']);
    $this->scanDir('images', $assets, ['png', 'svg', 'jpg', 'gif', 'ico']);
    // static data a game fetches on demand (geometryrace: the meshes of the
    // ships, the tracks of the worlds, the music of the worlds) — not under
    // data/, which the worker passes through as dynamic
    $this->scanDir('assets', $assets, array_merge(['json'], self::AUDIO_EXTENSIONS));
    return $this->filterPlatform($this->filterAudioFormat($assets));
  } // collectAssets

  /** the sound files of assets/ the worker pre-caches */
  const AUDIO_EXTENSIONS = ['m4a', 'ogg', 'opus', 'mp3'];

  /**
   * Leaves only one format of the sound files of assets/ when the
   * application has chosen one: an application that has its sounds in
   * several formats detects at start which of them the browser plays and
   * keeps it in the cookie `audioFormat` (the file extension); the worker
   * then pre-caches the files of that format only, not all of them. The
   * format comes in the worker's address (`serviceWorker?audioFormat=opus`,
   * put there by registerServiceWorker from the cookie — a module service
   * worker is fetched without cookies); the cookie itself is read as well,
   * for a browser that does send it. Without either, with a value that is not a sound extension, or when assets/
   * has no file of that format (a cookie of another application on the same
   * origin), nothing is left out.
   *
   * @param array $assets The collected asset paths.
   * @return array The asset paths without the sound files of the other formats.
   */
  private function filterAudioFormat($assets) {
    $format = strtolower($_GET['audioFormat'] ?? $_COOKIE['audioFormat'] ?? '');
    if (!in_array($format, self::AUDIO_EXTENSIONS, true)) return $assets;
    $isAudio = function($path) {
      return strpos($path, './assets/') === 0
        && in_array(strtolower(pathinfo($path, PATHINFO_EXTENSION)), self::AUDIO_EXTENSIONS, true);
    };
    $chosen = array_filter($assets, function($path) use ($isAudio, $format) {
      return $isAudio($path) && strtolower(pathinfo($path, PATHINFO_EXTENSION)) === $format;
    });
    if (count($chosen) === 0) return $assets;
    return array_values(array_filter($assets, function($path) use ($isAudio, $format) {
      return !$isAudio($path) || strtolower(pathinfo($path, PATHINFO_EXTENSION)) === $format;
    }));
  } // filterAudioFormat

  /**
   * Recursively scans a directory and appends every file with a matching
   * extension to the asset list, skipping dot files/dirs and the service
   * worker script itself.
   *
   * @param string $dir The directory to scan.
   * @param array $assets Asset list to append to (passed by reference).
   * @param array $extensions Lower-case file extensions to include.
   */
  private function scanDir($dir, &$assets, $extensions) {
    if (!is_dir($dir)) return;
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, RecursiveDirectoryIterator::SKIP_DOTS));
    foreach ($iterator as $file) {
      if (!$file->isFile()) continue;
      $path = str_replace('\\', '/', $file->getPathname());
      if (strpos($path, '/.') !== false) continue;
      if (substr($path, -strlen('/svision/js/serviceWorker.js')) === '/svision/js/serviceWorker.js') continue;
      $ext = strtolower($file->getExtension());
      if (!in_array($ext, $extensions)) continue;
      $assets[] = './'.$path;
    }
  } // scanDir

} // ServiceWorkerPage
