const { Tool } = await import('./tool.js?ver='+window.srcVersion);
const { InputEventsManager } = await import('./inputEventsManager.js?ver='+window.srcVersion);
// begin code

/**
 * Base class for an application. Owns the platform, layout, input handling,
 * the active model and the data/storage plumbing, and drives the per-frame
 * loop and resize lifecycle.
 */
export class AbstractApp {

  /**
   * Creates the application, wiring up the platform, canvas element, layout
   * and input manager, and initializing the control/state defaults.
   *
   * `this.controls` is the state of the input devices the user has set up,
   * filled in by the settings dialogs and read by the input manager:
   * - `keyboard` — the key bindings
   * - `mouse.enable` — whether the mouse serves as a game control
   * - `gamepads.supported` — whether the browser exposes the Gamepad API;
   *   `gamepads.devices` — the configured pads keyed by gamepad id, each
   *   `{buttons: {index: {action, event}}, axes: {index: {'+'|'-': {action, event}}}}`
   *   as ZXRemapKeysEntity writes it; InputEventsManager.updateGamepadsStates()
   *   polls only the pads found here and ZXSettingsEntity shows their bindings
   * - `touchscreen.supported` — set on the first touch;
   *   `touchscreen.type` — the chosen layout of the touch controls, one of
   *   the keys of the game's `touchscreen.types` (persisted in a cookie)
   * @param {AbstractPlatform} platform - The platform implementation used to create the canvas, layout and entities.
   * @param {HTMLElement|string} parentElement - The parent element (or its id) that hosts the canvas.
   * @param {string} importPath - Base path used when dynamically importing application modules.
   * @param {string} wsURL - WebSocket URL associated with the application.
   */
  constructor(platform, parentElement, importPath, wsURL) {
    this.parentElement = false;
    this.element = false;
    this.prevSize = {width: 0, height: 0};
    this.resizeRequested = false;   // set by the window resize event; consumed once per frame in loopApp
    this.importPath = importPath;
    this.now = 0;
    this.language = false;          // selected language (ISO 639-1); false => not chosen yet
    this.fallbackLanguage = 'en';   // used when a string is missing in `language`
    this.texts = {};                // full dictionary {lang: {...}}, set by the subclass via setTexts()
    this.inputEventsManager = new InputEventsManager(this);
    this.audioManager = false;
    this.model = false;
    this.stack = {};
    this.platform = platform;
    this.platform.initCanvasElement(this, parentElement);

    this.layout = platform.newLayout(this);
    this.wsURL = wsURL;
    this.webSocket = false;
    // the requests of fetchData still running, by URL: {url: count}
    // (isFetching, appDataPending)
    this.pendingFetches = {};

    this.controls = {
      keyboard: {
      },
      mouse: {
        enable: false
      },
      gamepads: {
        supported: false,
        devices: {}
      },
      touchscreen: {
        supported: false,
        type: false
      }
    }
  } // constructor

  /**
   * Per-frame application loop. Triggers a resize when the element size has
   * changed, stores the current timestamp and advances the active model.
   * @param {number} timestamp - The current frame timestamp.
   */
  loopApp(timestamp) {
    this.now = timestamp;
    // Coalesce resizing to at most one resizeApp() per frame: a burst of window
    // 'resize' events (or a size change) collapses into a single resize here, and
    // the frame after the burst ends runs the final one. This avoids piling up
    // heavy resizeModel() calls that would keep the app busy after a drag-resize.
    if (this.resizeRequested || this.prevSize.width != this.element.clientWidth || this.prevSize.height != this.element.clientHeight) {
      this.resizeRequested = false;
      this.resizeApp();
    }
    if (this.model) {
      this.model.loopModel(timestamp);
    }
  } // loopApp
  
  /**
   * Handles a change in the application/viewport size by updating the
   * --app-height CSS variable, resizing the model and caching the new size.
   */
  resizeApp() {
    if (window.innerHeight != this.element.height) {
      document.documentElement.style.setProperty('--app-height', window.innerHeight+'px');
    }
    if (this.model) {
      this.model.resizeModel();
    }
    this.prevSize = {width: this.element.clientWidth, height: this.element.clientHeight};
  } // resizeApp
  
  /**
   * Window resize event handler that delegates to resizeApp.
   * @param {Event} event - The window resize event.
   */
  eventResizeWindow(event) {
    // Only request a resize; loopApp performs it (at most once per frame). Doing
    // resizeApp() directly here fires many times per frame during a drag and piles
    // up heavy resizeModel() calls that keep the app busy after the drag ends.
    this.resizeRequested = true;
  } // eventResizeWindow

  /**
   * Fetches data from a URL, optionally serving it from localStorage first
   * depending on the storage policy and the current online/offline status,
   * otherwise POSTing and resolving the result back to the receiver.
   * @param {string} url - The endpoint to fetch data from.
   * @param {Object|false} storage - Storage policy with `key` and `when` properties, or false to skip storage.
   * @param {*} data - The payload to send in the request body.
   * @param {Object} receiver - Object that receives results via setData/errorData and carries an id/fetchDataId.
   * @param {number} [timeout] - Optional timeout in ms; when the server does not respond in time the request is aborted and errorData is called. Without it a request to an unreachable server may hang for tens of seconds before failing.
   * @returns {string|undefined} The generated fetchDataId, or undefined when served from storage or skipped while offline.
   *
   * A request counts as running ({@link AbstractApp#isFetching}) from here
   * until the receiver's setData or errorData has returned — so whatever
   * they store is there once it stops running.
   */
  fetchData(url, storage, data, receiver, timeout) {
    var connectionStatus = 'offline';
    if (navigator.onLine) {
      connectionStatus = 'online';
    }

    if (storage !== false) {
      if ('key' in storage) {
        if ('when' in storage) {
          if (storage.when == 'required' || storage.when == connectionStatus) {
            if (localStorage.getItem(window.appPrefix+'.'+storage.key) !== null) {
              try {
                var dataJSON = localStorage.getItem(window.appPrefix+'.'+storage.key);
                var data = {url: url, source: 'storage', data: JSON.parse(dataJSON)};
                receiver.setData(data);
                return;
              } catch (error) {
                receiver.errorData(error);
              }
            }
          }
        } else {
          console.error('the storage object for key:\''+storage.key+'\' does not have a parameter \'when\'');
        }
      } else {
        console.error('the storage object for url:\''+url+'\' does not have a parameter \'key\'');
      }
    } else {
      if (connectionStatus == 'offline') {
        return;
      }
    }

    var fetchDataId = receiver.id+Date.now().toString();
    var options = {
      method: 'POST',
      url: url,
      body: JSON.stringify(data),
      dataType: 'json',
      headers: {fetchDataId: fetchDataId},
      // today's default, but spelled out for pre-2018 engines (TVs): the old
      // fetch spec defaulted to 'omit', which silently drops the session
      // cookie from both the request and the response
      credentials: 'same-origin',
    }
    var abortTimer = false;
    if (timeout && typeof AbortController !== 'undefined') {
      var abortController = new AbortController();
      options.signal = abortController.signal;
      abortTimer = setTimeout(() => abortController.abort(), timeout);
    }
    this.pendingFetches[url] = (this.pendingFetches[url] || 0)+1;
    fetch(url, options)
      .then((response) => {
        // headers arrived, so the server is alive: let the body download
        // without the timeout
        if (abortTimer !== false) {
          clearTimeout(abortTimer);
        }
        if (response.ok) {
          return response.json();
        }
        throw new Error (response.status);
      })
      .then((data) => {
        if ('error' in data) {
          receiver.errorData(data.error);
        } else {
          if (receiver.fetchDataId == data.fetchDataId) {
            receiver.setData({...{url: url}, ...data});
          }
        }
      })
      .catch((error) => receiver.errorData(error))
      // an error thrown by errorData itself must not leave the request
      // running for ever (a boot model would wait on it)
      .catch((error) => console.error(error))
      .then(() => {
        this.pendingFetches[url]--;
        if (this.pendingFetches[url] <= 0) {
          delete this.pendingFetches[url];
        }
      });

    return fetchDataId;
  } // fetchData

  /**
   * Whether a request of fetchData to the URL is still running (its receiver
   * has not had setData or errorData yet).
   * @param {string} url - The endpoint as given to fetchData.
   * @returns {boolean} True while one is running.
   */
  isFetching(url) {
    return url in this.pendingFetches;
  } // isFetching

  /**
   * Whether the application data (`appData.db`, which every game loads at
   * start into localStorage) is still on its way: the boot models hand over
   * to the game only after it has come or failed, so a skip or a slow line
   * never reaches the menu before its data.
   * @returns {boolean} True while the request is running.
   */
  appDataPending() {
    return this.isFetching(AbstractApp.APP_DATA_URL);
  } // appDataPending

  /**
   * Whether something the application's first model needs is still on its
   * way: the boot models (ZXResetModel, C64BootModel, DOSBootModel,
   * Atari8BootModel) hand over only when this is false. The application
   * data by default; an application that downloads more at start (its
   * music, its meshes) overrides it and adds its own.
   * @returns {boolean} True while the boot has to wait.
   */
  bootPending() {
    return this.appDataPending();
  } // bootPending

  /**
   * Forces an application upgrade: unregisters every service worker and deletes
   * all caches, then reloads the page so every asset is fetched fresh as the
   * new version.
   */
  upgradeApp() {
    var cleanups = [];
    if ('serviceWorker' in navigator) {
      cleanups.push(navigator.serviceWorker.getRegistrations().then((regs) => Promise.all(regs.map((reg) => reg.unregister()))));
    }
    if ('caches' in window) {
      cleanups.push(caches.keys().then((names) => Promise.all(names.map((name) => caches.delete(name)))));
    }
    // reload on both outcomes, so a failed cleanup never leaves the app stuck
    Promise.all(cleanups).then(() => window.location.reload(), () => window.location.reload());
  } // upgradeApp

  /**
   * Switches an application of several platforms (R-065) to another platform:
   * keeps the choice in the cookie the server reads (application prefix +
   * 'Platform'), lets go of the service worker — it serves the shell and the
   * code of the platform it was registered for; the caches stay, so coming
   * back to a platform downloads nothing — and loads the page again, which
   * boots the chosen platform. In a developer build a ?devPlatform= in the
   * address is dropped, or it would override the choice.
   * @param {string} platform - One of window.appPlatforms.
   * @returns {boolean} False when the platform is not offered or already runs.
   */
  switchPlatform(platform) {
    var platforms = window.appPlatforms || [];
    if (platforms.indexOf(platform) < 0 || platform === window.appPlatformName) {
      return false;
    }
    Tool.writeCookie(window.appPrefix+'Platform', platform);
    var reload = () => {
      var url = new URL(window.location.href);
      url.searchParams.delete('devPlatform');
      window.location.replace(url.toString());
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .then(reload, reload);
    } else {
      reload();
    }
    return true;
  } // switchPlatform

  /**
   * Saves data to localStorage under the application-prefixed key.
   * @param {string} key - The storage key (prefixed with the app prefix).
   * @param {*} data - The value to serialize and store.
   */
  saveDataToStorage(key, data) {
    localStorage.setItem(window.appPrefix+'.'+key, JSON.stringify(data));
  } // saveDataToStorage

  /**
   * Saves the data files of appData to localStorage, `global` last: its
   * presence marks the whole save as complete, which the offline fallback
   * relies on. localStorage is only a cache of the server's data (R-062), so
   * when a write fails (the quota is exceeded — on a dev origin shared by
   * several games, or with storage blocked) the whole localStorage is cleared
   * and the save runs once more from the start. There is no third attempt:
   * the game then runs on, and {@link AbstractApp#loadDataFiles} downloads
   * what is missing.
   * @param {Object} files - The data files keyed by name.
   * @param {*} [global] - The `global` entry of appData; a game without one
   *   leaves it out.
   * @returns {boolean} True when everything was saved.
   */
  saveAppDataToStorage(files, global) {
    for (var attempt = 1; attempt <= 2; attempt++) {
      try {
        Object.keys(files).forEach((key) => this.saveDataToStorage(key, files[key]));
        if (global !== undefined) {
          this.saveDataToStorage('global', global);
        }
        return true;
      } catch (error) {
        if (attempt == 1) {
          console.warn('localStorage: '+error.message+' - clearing it and saving the application data once more (R-062)');
          try {
            localStorage.clear();
          } catch (clearError) {
            console.warn('localStorage: '+clearError.message);
          }
        } else {
          console.warn('localStorage: '+error.message+' - the application data stay unsaved, they will be downloaded when needed (R-062)');
        }
      }
    }
    return false;
  } // saveAppDataToStorage

  /**
   * Reads a group of data files that came with appData. When all of them are
   * in localStorage, the callback runs at once, synchronously — so a model
   * can call this from init() just like {@link Tool.loadDataFile}. When any is
   * missing (localStorage was cleared, full or blocked), the whole group comes
   * from the server in one request (`dataFiles.data`) and the callback runs
   * when it arrives. What comes from the server is not saved: data missing
   * from localStorage means a problem the next appData load deals with.
   * @param {string[]} keys - The data file names without their extension.
   * @param {function(Object|null, Error=, string=)} callback - Gets the files
   *   keyed by name (a file the server does not have is null), or null and the
   *   error; the third argument says where they came from ('storage' or
   *   'server').
   * @param {number} [timeout] - Request timeout in ms
   *   ({@link AbstractApp.DATA_FILES_TIMEOUT} by default).
   */
  loadDataFiles(keys, callback, timeout) {
    var files = {};
    var missing = false;
    keys.forEach((key) => {
      var stored = null;
      try {
        stored = localStorage.getItem(window.appPrefix+'.'+key);
        if (stored !== null) {
          files[key] = JSON.parse(stored);
        }
      } catch (error) {
        stored = null;
      }
      if (stored === null) {
        missing = true;
      }
    });
    if (!missing) {
      callback(files, undefined, 'storage');
      return;
    }
    if (!navigator.onLine) {
      callback(null, new Error('offline, data files missing: '+keys.join(', ')));
      return;
    }
    var receiver = {
      id: 'dataFiles',
      fetchDataId: '',
      setData: (data) => callback(data.data, undefined, 'server'),
      errorData: (error) => callback(null, error instanceof Error ? error : new Error(error.message || String(error)))
    };
    receiver.fetchDataId = this.fetchData(AbstractApp.DATA_FILES_URL, false, {keys: keys}, receiver, timeout === undefined ? AbstractApp.DATA_FILES_TIMEOUT : timeout);
  } // loadDataFiles

  /**
   * Installs the localization dictionary used by text().
   * @param {Object} texts - Dictionary keyed by language code, each holding the
   *   (optionally nested) strings for that language, e.g. {en: {...}, cs: {...}}.
   */
  setTexts(texts) {
    this.texts = texts;
  } // setTexts

  /**
   * Resolves a localized string for the current language. The key is a dotted
   * path into the dictionary ('mainMenu.startGame'); missing strings fall back
   * to `fallbackLanguage`, then to a visible '⟨key⟩' marker so gaps are obvious.
   * Optional {placeholder} tokens are substituted from `params`.
   * @param {string} key - Dotted path into the language dictionary.
   * @param {Object} [params] - Values substituted into {name} placeholders.
   * @returns {string} The localized string.
   */
  text(key, params) {
    var str = this._resolveText(this.texts[this.language], key);
    if (str === undefined && this.language !== this.fallbackLanguage) {
      str = this._resolveText(this.texts[this.fallbackLanguage], key);
    }
    if (str === undefined) {
      return '⟨'+key+'⟩';
    }
    if (params) {
      // function replacer so a '$' in the substituted value is not treated as a
      // special replacement pattern ($&, $1, ...).
      str = str.replace(/\{(\w+)\}/g, (match, name) => (name in params ? params[name] : match));
    }
    return str;
  } // text

  /**
   * Walks a dotted-path key into a dictionary, returning undefined if any
   * segment is missing.
   * @param {Object|undefined} dict - The language dictionary to walk.
   * @param {string} key - Dotted path, e.g. 'mainMenu.startGame'.
   * @returns {string|undefined} The found string, or undefined.
   */
  _resolveText(dict, key) {
    if (!dict) {
      return undefined;
    }
    return key.split('.').reduce((node, segment) => (node == null ? undefined : node[segment]), dict);
  } // _resolveText

  /**
   * Reports an error message to the user. The base implementation logs it to
   * the console.
   * @param {string} message - The error message to display.
   * @param {string} action - The suggested follow-up action (e.g. 'restart').
   */
  showErrorMessage(message, action) {
    console.error('ERROR: '+message);
  } // showErrorMessage

} // AbstractApp

/** the application data every game loads at start (appDataPending) */
AbstractApp.APP_DATA_URL = 'appData.db';
/** a group of data files from data/ in one request (loadDataFiles) */
AbstractApp.DATA_FILES_URL = 'dataFiles.data';
/** how long loadDataFiles waits for the server's response headers, in ms */
AbstractApp.DATA_FILES_TIMEOUT = 10000;
