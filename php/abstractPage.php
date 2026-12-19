<?php

/**
 * Base class for every server-rendered page. A page builds its output into the
 * $data buffer in createPage() and then writes it to the client in showPage().
 * Subclasses represent the different responses the front controller can serve
 * (the app shell, the manifest, the service worker, data/db endpoints, etc.).
 */
class AbstractPage {

  /** @var array Output buffer; each entry is one line (or chunk) of the response. */
  var $data = [];

  /**
   * Builds the page output into $data. Empty by default; subclasses override it.
   */
  public function createPage() {
  } // createPage

  /**
   * Writes the buffered output to the client, one entry per line.
   */
  public function showPage() {
    foreach ($this->data as $line) {
      echo $line."\n";
    }
  } // showPage

  /**
   * Reads the application version from app/version.js.
   *
   * @return string The version string, or 'unknown' if it cannot be parsed.
   */
  protected function readVersion() {
    $source = file_get_contents('app/version.js');
    if (preg_match("/Version\s*=\s*'([^']+)'/", $source, $m)) {
      return $m[1];
    }
    return 'unknown';
  } // readVersion

  /**
   * Returns the built bundle this request should serve, or false when none is
   * available and the application has to run from its sources. The debug bundle
   * (the same concatenation left unminified, built with `svtool build
   * debug-bundle`) wins when present: it is only ever built deliberately, so a
   * stale minified bundle must not silently take its place.
   *
   * This is the single place that decides bundle versus sources; the app shell,
   * the import path and the config page all ask it rather than working it out
   * for themselves. Nothing else may reconstruct the bundle path by hand.
   *
   * @return string|false Path to the bundle to load, or false for source mode.
   */
  protected function bundleFile() {
    $version = $this->readVersion();
    $platform = $this->platform();
    if ($platform !== null) {
      // an application of several platforms has one bundle per platform (R-065)
      $version .= '.'.$platform;
    }
    foreach (['js/bundle.'.$version.'.js', 'js/bundle.'.$version.'.min.js'] as $bundle) {
      if (file_exists($bundle)) {
        return $bundle;
      }
    }
    return false;
  } // bundleFile

  /**
   * The platforms of an application that runs on several of them (R-065):
   * $appPlatforms of the application's index.php, e.g. ['zx', 'c64', 'cpc'],
   * the first being the default. An ordinary application does not define it.
   *
   * @return array The platform names, empty for an ordinary application.
   */
  protected function platforms() {
    $platforms = $GLOBALS['appPlatforms'] ?? [];
    return is_array($platforms) ? array_values($platforms) : [];
  } // platforms

  /**
   * The name of the cookie an application of several platforms keeps the
   * chosen platform in: the application prefix + 'Platform' (the prefix,
   * because a development origin is shared by several applications).
   *
   * @return string The cookie name.
   */
  protected function platformCookie() {
    return ($GLOBALS['appPrefix'] ?? '').'Platform';
  } // platformCookie

  /**
   * The platform this request runs on, for an application of several
   * platforms (R-065); null for an ordinary application. The platform is the
   * player's choice kept in a cookie (it is switched in the application's
   * menu) and the first of $appPlatforms when there is no valid choice. The
   * address does not choose the platform — except in a developer build, where
   * ?devPlatform= overrides the cookie.
   *
   * This is the single place that decides the platform; the app shell (entry
   * point, bundle) and the service worker (cache, assets) both ask it.
   *
   * @param string|null $asked A platform named by the caller (the service
   *        worker gets it in its address, being fetched without cookies).
   * @return string|null The platform name, or null.
   */
  protected function platform($asked = null) {
    $platforms = $this->platforms();
    if (count($platforms) === 0) {
      return null;
    }
    if ($asked === null) {
      $asked = $_COOKIE[$this->platformCookie()] ?? null;
      if (!empty($GLOBALS['devMode']) && isset($_GET['devPlatform'])) {
        $asked = $_GET['devPlatform'];
      }
    }
    return in_array($asked, $platforms, true) ? $asked : $platforms[0];
  } // platform

  /**
   * Returns the base directory the application loads its JavaScript modules from
   * for this request: 'js' when a built bundle is served, otherwise 'app' (the
   * source mode or the maintenance fallback). Both the app shell and the service
   * worker rely on this so the pre-cached assets always match what the app
   * actually loads.
   *
   * @return string Either 'js' or 'app'.
   */
  protected function importPath() {
    return ($this->bundleFile() === false) ? 'app' : 'js';
  } // importPath

  /**
   * Decides whether the service worker should be active for this request. It is
   * enabled in production (devMode empty) and, for development, only when the
   * devMode flag is an array carrying a truthy 'serviceWorker' entry (e.g.
   * $devMode = ['serviceWorker' => true]). Plain dev mode ($devMode = true)
   * keeps the service worker disabled.
   *
   * @return bool True when the service worker should be registered/cached.
   */
  protected function isServiceWorkerEnabled() {
    $devMode = $GLOBALS['devMode'] ?? false;
    return empty($devMode) || (is_array($devMode) && !empty($devMode['serviceWorker']));
  } // isServiceWorkerEnabled

  /**
   * Returns the version used for cache-busting asset URLs. In plain development
   * mode it returns a fresh hash on every request (always bust the cache);
   * otherwise (production, or dev mode with the service worker enabled) it
   * returns the stable application version so the service worker cache holds
   * until the next version change.
   *
   * @return string The cache-busting version token.
   */
  protected function srcVersion() {
    $version = $this->readVersion();
    return $this->isServiceWorkerEnabled() ? $version : md5(time());
  } // srcVersion

} // AbstractPage
