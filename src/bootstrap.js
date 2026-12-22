/* global Zotero, Components, setTimeout, clearTimeout, setInterval, clearInterval */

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

function safe(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

const logError = (error) =>
  safe(() => typeof Zotero !== "undefined" && Zotero.logError?.(error));

function getForwardLabel(reader) {
  const mainWins = safe(() => Zotero?.getMainWindows?.());
  const candidates = new Set([
    safe(() => reader?._window),
    safe(() => Zotero?.getMainWindow?.()),
    ...(Array.isArray(mainWins) ? mainWins : [])
  ]);
  for (const win of candidates) {
    const label = safe(() =>
      win?.document?.getElementById("go-menuitem-forward")?.getAttribute("label")
    );
    if (label) return label;
  }
  return "Forward";
}

function canNavigateForward(reader) {
  return safe(() => {
    if (typeof reader?._internalReader?.canNavigateForward === "boolean") {
      return reader._internalReader.canNavigateForward;
    }
    return typeof reader?.canNavigateForward === "boolean" && reader.canNavigateForward;
  }, false);
}

function isRecordStale(record) {
  if (!record) return true;
  return safe(() => {
    const isDead = typeof Components !== "undefined" && Components?.utils?.isDeadWrapper;
    if (
      typeof isDead === "function" &&
      ((record.doc && isDead(record.doc)) || (record.win && isDead(record.win)))
    ) {
      return true;
    }
    return Boolean(record.win?.closed);
  }, true);
}

function syncButtonState(record) {
  if (!record) return;
  if (isRecordStale(record)) {
    cleanupRecord(record.reader, record);
    return;
  }
  try {
    const btn = record.doc?.getElementById(BUTTON_ID) || record.button;
    if (!btn) return;
    const shouldDisable = !canNavigateForward(record.reader);
    if (btn.disabled !== shouldDisable) btn.disabled = shouldDisable;
  } catch (e) {
    if (isRecordStale(record) || /dead object/i.test(String(e))) {
      cleanupRecord(record.reader, record);
    }
  }
}

function scheduleSync(record) {
  if (!record || isShutDown) return;
  safe(() => {
    if (record.syncTimer != null) clearTimeout(record.syncTimer);
    record.syncTimer = setTimeout(() => {
      record.syncTimer = null;
      if (!isShutDown) syncButtonState(record);
    }, SYNC_DELAY_MS);
  });
}

function createSvgEl(doc, tag, attrs) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, value);
  }
  return el;
}

function createForwardButton(doc, reader) {
  const button = doc.createElement("button");
  button.id = BUTTON_ID;
  button.className = "toolbar-button navigateForward";
  button.setAttribute("tabindex", "-1");
  button.title = getForwardLabel(reader);
  button.disabled = !canNavigateForward(reader);

  const svg = createSvgEl(doc, "svg", {
    xmlns: SVG_NS,
    width: "20",
    height: "20",
    viewBox: "0 0 20 20",
    fill: "none"
  });
  svg.appendChild(
    createSvgEl(doc, "path", {
      fill: "currentColor",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: GO_BACK_PATH_D,
      transform: "translate(20 0) scale(-1 1)"
    })
  );
  button.appendChild(svg);

  button.addEventListener("click", () => {
    try {
      const target =
        typeof reader?._internalReader?.navigateForward === "function"
          ? reader._internalReader
          : reader;
      target?.navigateForward?.();
    } catch (e) {
      logError(e);
    }
    const record = attachedReaders.get(reader);
    if (record) {
      syncButtonState(record);
      scheduleSync(record);
    } else {
      const shouldDisable = !canNavigateForward(reader);
      if (button.disabled !== shouldDisable) button.disabled = shouldDisable;
    }
  });

  return button;
}

function detachBackSync(record) {
  safe(() => record.backBtn?.removeEventListener("click", record.onBackClick));
  safe(() => record.backObserver?.disconnect());
  record.backBtn = record.onBackClick = record.backObserver = null;
}

function detachWindow(record) {
  if (record.win && record.onUnload) {
    safe(() => record.win.removeEventListener("pagehide", record.onUnload));
    safe(() => record.win.removeEventListener("unload", record.onUnload));
  }
  record.win = record.onUnload = null;
}

function attachStateSync(record, backBtn) {
  if (isShutDown || !record) return;

  if (record.pollTimer == null) {
    record.pollTimer = setInterval(() => {
      if (!isShutDown) syncButtonState(record);
    }, POLL_INTERVAL_MS);
  }

  if (!backBtn || record.backBtn === backBtn) return;

  detachBackSync(record);

  const onBackClick = () => scheduleSync(record);
  safe(() => {
    backBtn.addEventListener("click", onBackClick);
    record.backBtn = backBtn;
    record.onBackClick = onBackClick;
  });

  safe(() => {
    const MutationObserverCtor = record.doc?.defaultView?.MutationObserver;
    if (typeof MutationObserverCtor !== "function") return;
    const observer = new MutationObserverCtor(() => {
      if (!isShutDown) syncButtonState(record);
    });
    observer.observe(backBtn, { attributes: true, attributeFilter: ["disabled"] });
    record.backObserver = observer;
  });
}

function cleanupRecord(reader, record) {
  if (!record) return;
  if (record.pollTimer != null) safe(() => clearInterval(record.pollTimer));
  if (record.syncTimer != null) safe(() => clearTimeout(record.syncTimer));
  record.pollTimer = record.syncTimer = null;
  detachBackSync(record);
  detachWindow(record);
  safe(() => (record.doc?.getElementById(BUTTON_ID) || record.button)?.remove());
  attachedReaders.delete(reader);
}

function attachToReader(reader, doc) {
  if (isShutDown || !reader || !doc) return;
  const backBtn = doc.getElementById(BACK_BUTTON_ID);
  if (!backBtn) return;

  const button = doc.getElementById(BUTTON_ID) || createForwardButton(doc, reader);
  if (backBtn.nextElementSibling !== button) {
    backBtn.insertAdjacentElement("afterend", button);
  }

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

  safe(() => {
    const win = doc.defaultView;
    if (!win || record.win === win) return;
    detachWindow(record);
    const onUnload = () => cleanupRecord(reader, record);
    win.addEventListener("pagehide", onUnload);
    win.addEventListener("unload", onUnload);
    record.win = win;
    record.onUnload = onUnload;
  });

  attachStateSync(record, backBtn);
  syncButtonState(record);
}

function attachExistingReader(reader) {
  if (isShutDown || !reader) return;
  const doc = safe(() => reader._iframeWindow?.document);
  if (doc && safe(() => doc.getElementById(BACK_BUTTON_ID))) {
    attachToReader(reader, doc);
    return;
  }

  if (typeof reader._initPromise?.then === "function") {
    reader._initPromise.then(
      () => {
        if (isShutDown) return;
        try {
          const readyDoc = reader._iframeWindow?.document;
          if (readyDoc) attachToReader(reader, readyDoc);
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
      attachToReader(event?.reader, event?.doc);
    } catch (e) {
      logError(e);
    }
  };

  Zotero?.Reader?.registerEventListener?.("renderToolbar", renderToolbarHandler, pluginID);

  try {
    const readers = Zotero?.Reader?.getReaders?.() ?? Zotero?.Reader?._readers;
    if (Array.isArray(readers)) {
      for (const reader of readers) attachExistingReader(reader);
    }
  } catch (e) {
    logError(e);
  }
}

function shutdown() {
  isShutDown = true;
  try {
    if (renderToolbarHandler) {
      Zotero?.Reader?.unregisterEventListener?.("renderToolbar", renderToolbarHandler);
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
