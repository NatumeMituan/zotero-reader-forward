/* global Zotero, setTimeout, clearTimeout, setInterval, clearInterval */

const BUTTON_ID = "navigateForward";
const BACK_BUTTON_ID = "navigateBack";
const SVG_NS = "http://www.w3.org/2000/svg";
// Exact SvgGoBack path from Zotero's built-in reader (mirrored horizontally for Forward).
const GO_BACK_PATH_D =
  "m1.616 6.5 5.5-5.5.884.884-3.991 3.991H12a6.125 6.125 0 0 1 0 12.25h-2v-1.25h2a4.875 4.875 0 1 0 0-9.75H4.009L8 11.116 7.116 12z";

const POLL_INTERVAL_MS = 150;
const SYNC_DELAY_MS = 120;

let pluginID = null;
let isShutDown = false;
let renderToolbarHandler = null;
const attachedReaders = new Map();

function logError(error) {
  try {
    if (typeof Zotero !== "undefined" && typeof Zotero.logError === "function") {
      Zotero.logError(error);
      return;
    }
  } catch {
    // Ignore logging errors
  }
}

function getForwardLabel(reader) {
  try {
    const label = reader?._window?.document
      ?.getElementById("go-menuitem-forward")
      ?.getAttribute("label");
    if (label) {
      return label;
    }
  } catch {
    // Ignore dead wrapper or missing window
  }
  return "Forward";
}

function canNavigateForward(reader) {
  try {
    if (
      reader?._internalReader &&
      typeof reader._internalReader.canNavigateForward === "boolean"
    ) {
      return reader._internalReader.canNavigateForward;
    }
    if (reader && typeof reader.canNavigateForward === "boolean") {
      return reader.canNavigateForward;
    }
  } catch {
    // Ignore dead wrapper
  }
  return false;
}

function syncButtonState(record) {
  if (!record) return;
  try {
    const btn = record.doc?.getElementById(BUTTON_ID) || record.button;
    if (!btn) return;
    const shouldDisable = !canNavigateForward(record.reader);
    if (btn.disabled !== shouldDisable) {
      btn.disabled = shouldDisable;
    }
  } catch {
    // Ignore dead wrapper
  }
}

function scheduleSync(record) {
  if (!record || isShutDown) return;
  try {
    if (record.syncTimer != null) {
      clearTimeout(record.syncTimer);
    }
    record.syncTimer = setTimeout(() => {
      record.syncTimer = null;
      if (!isShutDown) {
        syncButtonState(record);
      }
    }, SYNC_DELAY_MS);
  } catch {
    // Ignore timer errors
  }
}

function createForwardButton(doc, reader) {
  const button = doc.createElement("button");
  button.id = BUTTON_ID;
  button.className = "toolbar-button navigateForward";
  button.setAttribute("tabindex", "-1");
  button.title = getForwardLabel(reader);
  button.disabled = !canNavigateForward(reader);

  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("fill", "none");

  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("clip-rule", "evenodd");
  path.setAttribute("d", GO_BACK_PATH_D);
  path.setAttribute("transform", "translate(20 0) scale(-1 1)");

  svg.appendChild(path);
  button.appendChild(svg);

  button.addEventListener("click", () => {
    try {
      const target = reader?._internalReader || reader;
      if (target && typeof target.navigateForward === "function") {
        target.navigateForward();
      } else if (reader && typeof reader.navigateForward === "function") {
        reader.navigateForward();
      }
    } catch (e) {
      logError(e);
    }
    const record = attachedReaders.get(reader);
    if (record) {
      syncButtonState(record);
      scheduleSync(record);
    } else {
      const shouldDisable = !canNavigateForward(reader);
      if (button.disabled !== shouldDisable) {
        button.disabled = shouldDisable;
      }
    }
  });

  return button;
}

function ensureButtonInToolbar(reader, doc) {
  if (!doc) return null;
  const backBtn = doc.getElementById(BACK_BUTTON_ID);
  if (!backBtn) return null;

  let button = doc.getElementById(BUTTON_ID);
  if (!button) {
    button = createForwardButton(doc, reader);
    backBtn.insertAdjacentElement("afterend", button);
  } else if (backBtn.nextElementSibling !== button) {
    backBtn.insertAdjacentElement("afterend", button);
  }

  return button;
}

function attachStateSync(reader, record, backBtn) {
  if (isShutDown || !reader || !record) return;

  if (record.pollTimer == null) {
    record.pollTimer = setInterval(() => {
      if (!isShutDown) {
        syncButtonState(record);
      }
    }, POLL_INTERVAL_MS);
  }

  if (backBtn && record.backBtn !== backBtn) {
    try {
      if (record.backBtn && record.onBackClick) {
        record.backBtn.removeEventListener("click", record.onBackClick);
      }
    } catch {
      // Ignore dead wrapper
    }

    try {
      record.backObserver?.disconnect();
      record.backObserver = null;
    } catch {
      // Ignore dead wrapper
    }

    const onBackClick = () => scheduleSync(record);
    try {
      backBtn.addEventListener("click", onBackClick);
      record.backBtn = backBtn;
      record.onBackClick = onBackClick;
    } catch {
      // Ignore dead wrapper
    }

    try {
      const MutationObserverCtor = record.doc?.defaultView?.MutationObserver;
      if (typeof MutationObserverCtor === "function") {
        const observer = new MutationObserverCtor(() => {
          if (!isShutDown) {
            syncButtonState(record);
          }
        });
        observer.observe(backBtn, {
          attributes: true,
          attributeFilter: ["disabled"]
        });
        record.backObserver = observer;
      }
    } catch {
      // MutationObserver is optional; polling and click sync remain active
    }
  }
}

function cleanupRecord(reader, record) {
  if (!record) return;

  try {
    if (record.pollTimer != null) {
      clearInterval(record.pollTimer);
      record.pollTimer = null;
    }
  } catch {
    // Ignore
  }

  try {
    if (record.syncTimer != null) {
      clearTimeout(record.syncTimer);
      record.syncTimer = null;
    }
  } catch {
    // Ignore
  }

  try {
    if (record.backObserver) {
      record.backObserver.disconnect();
      record.backObserver = null;
    }
  } catch {
    // Ignore dead wrapper
  }

  try {
    if (record.backBtn && record.onBackClick) {
      record.backBtn.removeEventListener("click", record.onBackClick);
      record.backBtn = null;
      record.onBackClick = null;
    }
  } catch {
    // Ignore dead wrapper
  }

  try {
    if (record.win && record.onUnload) {
      record.win.removeEventListener("pagehide", record.onUnload);
      record.win.removeEventListener("unload", record.onUnload);
      record.win = null;
      record.onUnload = null;
    }
  } catch {
    // Ignore dead wrapper
  }

  try {
    const btn = record.doc?.getElementById(BUTTON_ID) || record.button;
    btn?.remove();
  } catch {
    // Ignore dead wrapper
  }

  attachedReaders.delete(reader);
}

function attachToReader(reader, doc) {
  if (isShutDown || !reader || !doc) return;

  const backBtn = doc.getElementById(BACK_BUTTON_ID);
  if (!backBtn) return;

  const button = ensureButtonInToolbar(reader, doc);
  if (!button) return;

  let record = attachedReaders.get(reader);
  if (!record) {
    record = {
      reader,
      doc,
      button,
      backBtn: null,
      onBackClick: null,
      backObserver: null,
      pollTimer: null,
      syncTimer: null,
      win: null,
      onUnload: null
    };
    attachedReaders.set(reader, record);
  } else {
    record.doc = doc;
    record.button = button;
  }

  try {
    const win = doc.defaultView;
    if (win && record.win !== win) {
      if (record.win && record.onUnload) {
        record.win.removeEventListener("pagehide", record.onUnload);
        record.win.removeEventListener("unload", record.onUnload);
      }
      const onUnload = () => cleanupRecord(reader, record);
      win.addEventListener("pagehide", onUnload);
      win.addEventListener("unload", onUnload);
      record.win = win;
      record.onUnload = onUnload;
    }
  } catch {
    // Ignore dead wrapper or missing defaultView
  }

  attachStateSync(reader, record, backBtn);
  syncButtonState(record);
}

function attachExistingReader(reader) {
  if (isShutDown || !reader) return;
  try {
    const doc = reader._iframeWindow?.document;
    if (doc && doc.getElementById(BACK_BUTTON_ID)) {
      attachToReader(reader, doc);
      return;
    }
  } catch {
    // Ignore
  }

  if (reader._initPromise && typeof reader._initPromise.then === "function") {
    reader._initPromise.then(
      () => {
        if (isShutDown) return;
        try {
          const doc = reader._iframeWindow?.document;
          if (doc) {
            attachToReader(reader, doc);
          }
        } catch (e) {
          logError(e);
        }
      },
      () => {}
    );
  }
}

function install() {}

function uninstall() {}

function onMainWindowLoad() {}

function onMainWindowUnload() {}

function startup({ id }) {
  isShutDown = false;
  pluginID = id;

  renderToolbarHandler = (event) => {
    if (isShutDown) return;
    try {
      const { reader, doc } = event;
      attachToReader(reader, doc);
    } catch (e) {
      logError(e);
    }
  };

  if (Zotero?.Reader?.registerEventListener) {
    Zotero.Reader.registerEventListener("renderToolbar", renderToolbarHandler, pluginID);
  }

  try {
    const readers = Zotero?.Reader?._readers;
    if (Array.isArray(readers)) {
      for (const reader of readers) {
        attachExistingReader(reader);
      }
    }
  } catch (e) {
    logError(e);
  }
}

function shutdown() {
  isShutDown = true;

  try {
    if (renderToolbarHandler && Zotero?.Reader?.unregisterEventListener) {
      Zotero.Reader.unregisterEventListener("renderToolbar", renderToolbarHandler);
    }
  } catch (e) {
    logError(e);
  }
  renderToolbarHandler = null;

  for (const [reader, record] of Array.from(attachedReaders.entries())) {
    cleanupRecord(reader, record);
  }
  attachedReaders.clear();
  pluginID = null;
}
