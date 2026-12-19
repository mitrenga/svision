<?php

require_once 'abstractPage.php';

/**
 * Serves the application shell: the HTML document that loads the app's CSS and
 * bootstraps the JavaScript entry point. It picks the script to load based on
 * what is available — a built bundle, the sources under app/ in development,
 * or a maintenance page as the fallback.
 */
class AppPage extends AbstractPage {

  /**
   * Builds the application shell HTML, injecting runtime globals (app name,
   * client IP, websocket URL, version, dev flags) and the appropriate module
   * script tag.
   */
  public function createPage() {
    $srcVersion = $this->srcVersion();

    $this->data[] = '<!-- free source code on https://github.com/mitrenga -->';
    $this->data[] = '<!DOCTYPE html>';
    $this->data[] = '<html lang="en">';
    $this->data[] = '  <head>';
    $appDescription = empty($GLOBALS['appDescription']) ? $GLOBALS['appName'] : $GLOBALS['appDescription'];

    $this->data[] = '    <title>'.$GLOBALS['appName'].'</title>';
    $this->data[] = '    <meta name="description" lang="en" content="'.$appDescription.'">';
    $this->addOpenGraphTags($appDescription);
    $this->data[] = '    <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=0, viewport-fit=cover">';
    $this->data[] = '    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">';
    $this->data[] = '    <meta name="mobile-web-app-capable" content="yes">';
    // ?ver= on the icons and the manifest, as on the scripts: iOS takes the
    // icon of an installed app from apple-touch-icon at install time, and
    // Safari's HTTP cache would otherwise hand it the old picture
    $this->data[] = '    <link rel="shortcut icon" sizes="256x256" href="images/app-icon-256x256.png?ver='.$srcVersion.'" id="app-icon">';
    $this->data[] = '    <link rel="apple-touch-icon" sizes="192x192" href="images/app-icon-192x192.png?ver='.$srcVersion.'">';
    $this->data[] = '    <meta name="theme-color" content="#000000">';
    $this->data[] = '    <link rel="manifest" href="'.$GLOBALS['webURL'].'manifest.webmanifest?ver='.$srcVersion.'">';
    $this->data[] = '    <meta http-equiv="X-UA-Compatible" content="IE=Edge; IE=11;" />';
    $this->data[] = '    <link rel="stylesheet" type="text/css" href="app/svision/css/main.css?ver='.$srcVersion.'">';
    $this->addJsonLd($appDescription);
    $this->data[] = '  </head>';
    $this->data[] = '  <body id="bodyApp">';
    $this->addNoscript();
    $this->data[] = '    <script>window.appName = "'.$GLOBALS['appName'].'";</script>';
    $this->data[] = '    <script>window.clientIP = "'.$GLOBALS['clientIP'].'";</script>';
    $this->data[] = '    <script>window.appPrefix = "'.$GLOBALS['appPrefix'].'";</script>';
    $this->data[] = '    <script>window.wsURL = "'.$GLOBALS['wsURL'].'";</script>';     
    $this->data[] = '    <script>window.srcVersion = "'.$srcVersion.'";</script>';
    $bundle = $this->bundleFile();
    $this->data[] = '    <script>window.devMode = '.json_encode($GLOBALS['devMode'] ?? false).';</script>';
    $devModeName = $this->devModeName($bundle);
    $this->data[] = '    <script>window.devModeName = '.(($devModeName === false) ? 'false' : '"'.$devModeName.'"').';</script>';
    $this->data[] = '    <script>window.appIconSprite = false;</script>';

    $this->data[] = '    <script>window.importPath = "'.$this->importPath().'";</script>';
    // an application of several platforms (R-065): the platform this page
    // runs on, the choice the menu offers, and the entry point of the platform
    $platform = $this->platform();
    $entry = 'app/main.js';
    if ($platform !== null) {
      $this->data[] = '    <script>window.appPlatformName = "'.$platform.'";</script>';
      $this->data[] = '    <script>window.appPlatforms = '.json_encode($this->platforms()).';</script>';
      $entry = 'app/'.$platform.'/main.js';
    }

    if ($bundle !== false) {
      $this->data[] = '    <script type="module" src="'.$bundle.'?ver='.$srcVersion.'"></script>';
    } elseif (!empty($GLOBALS['devMode'])) {
      $this->data[] = '    <script type="module" src="'.$entry.'?ver='.$srcVersion.'"></script>';
    } else {
      $this->data[] = '    <script type="module" src="app/svision/js/maintenance.js?ver='.$srcVersion.'"></script>';
    }
    $this->data[] = '  </body>';
    $this->data[] = '</html>';
  } // createPage

  /**
   * The developer-mode banner text for the border (R-025):
   *
   * 1. no $devMode — no banner at all, whatever the configuration says;
   * 2. $devMode with a configured $devModeName — that text, as it is: the
   *    configured banner is for the special cases (a test flight, say) and
   *    says what it needs to say;
   * 3. $devMode without a configured $devModeName — the standard banner:
   *    yellow DEVELOPER MODE when the sources under app/ are served, and a
   *    **red** banner naming the bundle when js/bundle.<version> is, so that a
   *    stale bundle can never again pass for the sources without anyone
   *    seeing it.
   *
   * The text starts with a JSON block of TextEntity properties
   * ('.{\"penColor\":\"#000000\",...}text'); the quotes are escaped for the
   * JavaScript string literal the value is emitted into, and a configured value
   * is emitted as it is, never re-encoded. No width is given: the border sizes
   * the banner to its text.
   *
   * @param string|false $bundle The bundle this request serves, or false.
   * @return string|false The banner text, or false when there is no banner.
   */
  protected function devModeName($bundle) {
    if (empty($GLOBALS['devMode'])) {
      return false;
    }
    if (!empty($GLOBALS['devModeName'])) {
      return $GLOBALS['devModeName'];
    }
    if ($bundle === false) {
      return '.{\\"penColor\\":\\"#000000\\",\\"bkColor\\":\\"#fefe00\\"} ◢◤ ◢◤ ◢◤ ◢◤  DEVELOPER MODE ◢◤ ◢◤ ◢◤ ◢◤ ';
    }
    return sprintf('.{\\"penColor\\":\\"#ffffff\\",\\"bkColor\\":\\"#ff0000\\"} >>>>  %s  <<<< ', basename($bundle));
  } // devModeName

  /**
   * Emits Open Graph (and Twitter card) meta tags. Generated only when the
   * application defines $appOpenGraph — an array of optional overrides:
   * 'title', 'description' and 'image' (path relative to the web root).
   * Everything else falls back to $appName, the page description and webURL.
   */
  private function addOpenGraphTags($appDescription) {
    if (empty($GLOBALS['appOpenGraph'])) {
      return;
    }
    $og = $GLOBALS['appOpenGraph'];
    $title = empty($og['title']) ? $GLOBALS['appName'] : $og['title'];
    $description = empty($og['description']) ? $appDescription : $og['description'];
    $image = $GLOBALS['webURL'].(empty($og['image']) ? 'images/app-icon-512x512.png' : $og['image']);

    $this->data[] = '    <meta property="og:type" content="website">';
    $this->data[] = '    <meta property="og:site_name" content="'.$GLOBALS['appName'].'">';
    $this->data[] = '    <meta property="og:title" content="'.$title.'">';
    $this->data[] = '    <meta property="og:description" content="'.$description.'">';
    $this->data[] = '    <meta property="og:url" content="'.$GLOBALS['webURL'].'">';
    $this->data[] = '    <meta property="og:image" content="'.$image.'">';
    $this->data[] = '    <meta name="twitter:card" content="summary_large_image">';
    $this->data[] = '    <meta name="twitter:title" content="'.$title.'">';
    $this->data[] = '    <meta name="twitter:description" content="'.$description.'">';
    $this->data[] = '    <meta name="twitter:image" content="'.$image.'">';
  } // addOpenGraphTags

  /**
   * Emits schema.org VideoGame structured data as a JSON-LD script tag.
   * Generated only when the application defines $appJsonLd — an array of
   * schema.org properties merged over the defaults below, so an application
   * can extend or override any of them (e.g. 'genre', 'isBasedOn', 'author').
   */
  private function addJsonLd($appDescription) {
    if (empty($GLOBALS['appJsonLd'])) {
      return;
    }
    $jsonLd = array_merge([
      '@context' => 'https://schema.org',
      '@type' => 'VideoGame',
      'name' => $GLOBALS['appName'],
      'description' => $appDescription,
      'url' => $GLOBALS['webURL'],
      'image' => $GLOBALS['webURL'].'images/app-icon-512x512.png',
      'gamePlatform' => 'Web browser',
      'operatingSystem' => 'Any',
      'applicationCategory' => 'Game',
      'playMode' => 'SinglePlayer',
      'inLanguage' => 'en',
      'isAccessibleForFree' => true,
      'offers' => [
        '@type' => 'Offer',
        'price' => '0',
        'priceCurrency' => 'USD',
        'availability' => 'https://schema.org/InStock',
      ],
    ], $GLOBALS['appJsonLd']);
    $this->data[] = '    <script type="application/ld+json">'
      .json_encode($jsonLd, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
      .'</script>';
  } // addJsonLd

  /**
   * Emits a <noscript> block right after <body>. Generated only when the
   * application defines $appNoscript (an HTML fragment). Visitors without
   * JavaScript see it instead of a blank page, and it gives search engine
   * crawlers textual content on an otherwise canvas-only page.
   */
  private function addNoscript() {
    if (empty($GLOBALS['appNoscript'])) {
      return;
    }
    $this->data[] = '    <noscript>';
    $this->data[] = '      '.$GLOBALS['appNoscript'];
    $this->data[] = '    </noscript>';
  } // addNoscript

} // AppPage
