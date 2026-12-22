import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, "..");
const SRC_DIR = path.join(ROOT_DIR, "src");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(SRC_DIR, "manifest.json"), "utf8"));
const PLUGIN_ID = MANIFEST.applications.zotero.id;
const PLUGIN_VERSION = MANIFEST.version;

function createMockElement(tagName, ownerDocument, namespaceURI = null) {
  const attrs = new Map();
  const listeners = new Map();
  let isDisabled = false;
  const observers = [];

  const notifyAttributeObservers = (attrName) => {
    for (const obs of observers) {
      if (obs.attributeFilter && !obs.attributeFilter.includes(attrName)) {
        continue;
      }
      obs.callback([{ target: el, attributeName: attrName }]);
    }
  };

  const el = {
    tagName: tagName.toUpperCase(),
    namespaceURI,
    ownerDocument,
    parentNode: null,
    children: [],
    _observers: observers,
    get disabled() {
      return isDisabled;
    },
    set disabled(val) {
      const next = Boolean(val);
      if (isDisabled !== next) {
        isDisabled = next;
        notifyAttributeObservers("disabled");
      }
    },
    get id() {
      return attrs.get("id") || "";
    },
    set id(val) {
      attrs.set("id", String(val));
    },
    get className() {
      return attrs.get("class") || "";
    },
    set className(val) {
      attrs.set("class", String(val));
    },
    get title() {
      return attrs.get("title") || "";
    },
    set title(val) {
      attrs.set("title", String(val));
    },
    setAttribute(name, value) {
      attrs.set(String(name), String(value));
      notifyAttributeObservers(String(name));
    },
    getAttribute(name) {
      return attrs.has(String(name)) ? attrs.get(String(name)) : null;
    },
    appendChild(child) {
      if (child.parentNode) {
        child.remove();
      }
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertAdjacentElement(position, newEl) {
      if (position !== "afterend") {
        throw new Error(`Unsupported position: ${position}`);
      }
      if (!el.parentNode) {
        throw new Error("Cannot insertAdjacentElement without parentNode");
      }
      if (newEl.parentNode) {
        newEl.remove();
      }
      const siblings = el.parentNode.children;
      const idx = siblings.indexOf(el);
      newEl.parentNode = el.parentNode;
      siblings.splice(idx + 1, 0, newEl);
      return newEl;
    },
    get nextElementSibling() {
      if (!el.parentNode) return null;
      const siblings = el.parentNode.children;
      const idx = siblings.indexOf(el);
      return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
    },
    remove() {
      if (!el.parentNode) return;
      const siblings = el.parentNode.children;
      const idx = siblings.indexOf(el);
      if (idx !== -1) {
        siblings.splice(idx, 1);
      }
      el.parentNode = null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (set) {
        for (const fn of Array.from(set)) {
          fn.call(el, event);
        }
      }
      return true;
    },
    click() {
      if (el.disabled) return;
      el.dispatchEvent({ type: "click", target: el, currentTarget: el });
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (
            (selector.startsWith("#") && child.id === selector.slice(1)) ||
            child.tagName.toLowerCase() === selector.toLowerCase()
          ) {
            results.push(child);
          }
          walk(child);
        }
      };
      walk(el);
      return results;
    }
  };
  return el;
}

function createMockDocument() {
  const winListeners = new Map();
  class MockMutationObserver {
    constructor(callback) {
      this._callback = callback;
      this._target = null;
      this._entry = null;
    }
    observe(target, options) {
      this._target = target;
      this._entry = {
        callback: this._callback,
        attributeFilter: options?.attributeFilter || null
      };
      target._observers.push(this._entry);
    }
    disconnect() {
      if (!this._target || !this._entry) return;
      const idx = this._target._observers.indexOf(this._entry);
      if (idx !== -1) {
        this._target._observers.splice(idx, 1);
      }
      this._target = null;
      this._entry = null;
    }
  }

  const defaultView = {
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = winListeners.get(event.type);
      if (set) {
        for (const fn of Array.from(set)) {
          fn.call(defaultView, event);
        }
      }
    },
    _listeners: winListeners
  };

  const doc = {
    defaultView,
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
    createElementNS(ns, tag) {
      return createMockElement(tag, doc, ns);
    },
    getElementById(id) {
      const find = (node) => {
        if (node.id === id) return node;
        for (const child of node.children) {
          const hit = find(child);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.body);
    }
  };

  doc.body = createMockElement("body", doc);
  const toolbar = createMockElement("div", doc);
  toolbar.className = "toolbar";
  const start = createMockElement("div", doc);
  start.className = "start";
  const divider1 = createMockElement("div", doc);
  divider1.className = "divider";
  const backBtn = createMockElement("button", doc);
  backBtn.id = "navigateBack";
  backBtn.className = "toolbar-button navigateBack";
  backBtn.disabled = true;
  const divider2 = createMockElement("div", doc);
  divider2.className = "divider";

  start.appendChild(divider1);
  start.appendChild(backBtn);
  start.appendChild(divider2);
  toolbar.appendChild(start);
  doc.body.appendChild(toolbar);

  return { doc, start, backBtn, divider2 };
}

class MockInternalReader {
  constructor(backBtn = null) {
    this._backStack = [];
    this._forwardStack = [];
    this._currentLocation = { page: 1 };
    this._state = {};
    this._backBtn = backBtn;
  }

  get canNavigateBack() {
    return this._backStack.length > 0;
  }

  get canNavigateForward() {
    return this._forwardStack.length > 0;
  }

  jumpTo(location) {
    this._backStack.push(this._currentLocation);
    this._forwardStack = [];
    this._currentLocation = location;
    this._updateState({ lastJump: location });
  }

  navigateBack() {
    if (!this.canNavigateBack) return;
    this._forwardStack.push(this._currentLocation);
    this._currentLocation = this._backStack.pop();
    this._updateState({ primaryViewStats: { canNavigateForward: this.canNavigateForward } });
  }

  navigateForward() {
    if (!this.canNavigateForward) return;
    this._backStack.push(this._currentLocation);
    this._currentLocation = this._forwardStack.pop();
    this._updateState({ primaryViewStats: { canNavigateForward: this.canNavigateForward } });
  }

  _updateState(state) {
    // Simulate SpiderMonkey cross-compartment restriction if someone passes a foreign Array/Object
    this._state = { ...this._state, ...state };
    if (this._backBtn) {
      this._backBtn.disabled = !this.canNavigateBack;
    }
  }
}

function createMockZoteroWindow(forwardLabel = "Forward") {
  const menuItem = {
    getAttribute(name) {
      return name === "label" ? forwardLabel : null;
    }
  };
  return {
    document: {
      getElementById(id) {
        return id === "go-menuitem-forward" ? menuItem : null;
      }
    }
  };
}

function loadBootstrapSandbox({
  initialReaders = [],
  forwardLabel = "Forward",
  mainWindows = [],
  freezeBuiltins = false
} = {}) {
  const listeners = [];
  const loggedErrors = [];

  const Zotero = {
    logError(err) {
      loggedErrors.push(err);
    },
    getMainWindow() {
      return mainWindows[0] || null;
    },
    getMainWindows() {
      return mainWindows;
    },
    Reader: {
      _readers: initialReaders,
      registerEventListener(type, handler, pluginID) {
        listeners.push({ type, handler, pluginID });
      },
      unregisterEventListener(type, handler) {
        for (let i = listeners.length - 1; i >= 0; i--) {
          if (listeners[i].type === type && listeners[i].handler === handler) {
            listeners.splice(i, 1);
          }
        }
      },
      dispatchRenderToolbar(reader, doc) {
        for (const l of listeners.slice()) {
          if (l.type === "renderToolbar") {
            l.handler({ reader, doc, params: {}, append: () => {} });
          }
        }
      }
    }
  };

  const sandbox = {
    Zotero,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  };
  vm.createContext(sandbox);

  if (freezeBuiltins) {
    vm.runInContext(
      `
      Object.freeze(Object);
      Object.freeze(Object.prototype);
      Object.freeze(Array);
      Object.freeze(Array.prototype);
      Object.freeze(Map);
      Object.freeze(Map.prototype);
      Object.freeze(Set);
      Object.freeze(Set.prototype);
      Object.freeze(Promise);
      Object.freeze(Promise.prototype);
      Object.freeze(JSON);
      `,
      sandbox
    );
  }

  const code = fs.readFileSync(path.join(SRC_DIR, "bootstrap.js"), "utf8");
  vm.runInContext(code, sandbox, { filename: "bootstrap.js" });

  return {
    sandbox,
    Zotero,
    listeners,
    loggedErrors,
    startPlugin: () => sandbox.startup({ id: PLUGIN_ID, version: PLUGIN_VERSION }, 1),
    createMockZoteroWindow: () => createMockZoteroWindow(forwardLabel)
  };
}

test("manifest.json is valid and targets Zotero 7 through 11.*", () => {
  assert.equal(MANIFEST.manifest_version, 2);
  assert.match(MANIFEST.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(MANIFEST.author, "NatumeMituan");
  assert.equal(MANIFEST.homepage_url, "https://github.com/NatumeMituan/zotero-reader-forward");
  assert.equal(MANIFEST.applications.zotero.id, "reader-forward-button@zotero.local");
  assert.equal(
    MANIFEST.applications.zotero.update_url,
    "https://github.com/NatumeMituan/zotero-reader-forward/releases/latest/download/updates.json"
  );
  assert.equal(MANIFEST.applications.zotero.strict_min_version, "7.0");
  assert.equal(MANIFEST.applications.zotero.strict_max_version, "11.*");
});

test("startup attaches to already-open readers and injects button after #navigateBack", () => {
  const { doc, start, backBtn, divider2 } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const existingReader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("前进")
  };

  const { sandbox, listeners, startPlugin } = loadBootstrapSandbox({ initialReaders: [existingReader] });
  startPlugin();

  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, "renderToolbar");

  const forwardBtn = doc.getElementById("navigateForward");
  assert.ok(forwardBtn, "Forward button should be injected");
  assert.equal(backBtn.nextElementSibling, forwardBtn);
  assert.equal(forwardBtn.nextElementSibling, divider2);
  assert.equal(start.children.length, 4);
  assert.equal(forwardBtn.className, "toolbar-button navigateForward");
  assert.equal(forwardBtn.getAttribute("tabindex"), "-1");
  assert.equal(forwardBtn.title, "前进");
  assert.equal(forwardBtn.disabled, true);

  const svg = forwardBtn.children[0];
  assert.equal(svg.tagName, "SVG");
  assert.equal(svg.getAttribute("width"), "20");
  assert.equal(svg.getAttribute("height"), "20");
  const svgPath = svg.children[0];
  assert.equal(svgPath.tagName, "PATH");
  assert.equal(svgPath.getAttribute("transform"), "translate(20 0) scale(-1 1)");

  sandbox.shutdown({}, 2);
});

test("internalReader._updateState is never monkey-patched and sidebar/selection state updates work normally", () => {
  const { sandbox, Zotero, startPlugin } = loadBootstrapSandbox();
  startPlugin();

  const { doc, backBtn } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const reader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("Forward")
  };

  Zotero.Reader.dispatchRenderToolbar(reader, doc);

  assert.equal(Object.prototype.hasOwnProperty.call(internalReader, "_updateState"), false);
  assert.equal(internalReader._updateState, MockInternalReader.prototype._updateState);

  internalReader._updateState({ sidebarOpen: true });
  internalReader._updateState({ primaryViewSelectionPopup: { text: "hi" } });
  assert.equal(internalReader._state.sidebarOpen, true);
  assert.deepEqual(internalReader._state.primaryViewSelectionPopup, { text: "hi" });

  sandbox.shutdown({}, 2);
});

test("renderToolbar is idempotent and does not duplicate buttons or observers", () => {
  const { sandbox, Zotero, startPlugin } = loadBootstrapSandbox();
  startPlugin();

  const { doc, start, backBtn } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const reader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("Forward")
  };

  Zotero.Reader.dispatchRenderToolbar(reader, doc);
  Zotero.Reader.dispatchRenderToolbar(reader, doc);
  Zotero.Reader.dispatchRenderToolbar(reader, doc);

  assert.equal(start.querySelectorAll("#navigateForward").length, 1);
  assert.equal(backBtn._observers.length, 1);

  sandbox.shutdown({}, 2);
});

test("disabled state updates on Back navigation and Forward click invokes navigateForward()", async () => {
  const { sandbox, Zotero, startPlugin } = loadBootstrapSandbox();
  startPlugin();

  const { doc, backBtn } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const reader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("Forward")
  };

  Zotero.Reader.dispatchRenderToolbar(reader, doc);
  const forwardBtn = doc.getElementById("navigateForward");

  assert.equal(forwardBtn.disabled, true);

  internalReader.jumpTo({ page: 10 });
  assert.equal(forwardBtn.disabled, true);

  // Navigate back to page 1 (creates forward history and toggles backBtn.disabled)
  internalReader.navigateBack();
  assert.deepEqual(internalReader._currentLocation, { page: 1 });
  assert.equal(forwardBtn.disabled, false);

  // Clicking Forward returns to page 10 and disables Forward again
  forwardBtn.click();
  assert.deepEqual(internalReader._currentLocation, { page: 10 });
  assert.equal(forwardBtn.disabled, true);

  // Even without backBtn attribute change (e.g., jumping multiple times then going back once),
  // polling syncs state within ~150ms
  internalReader.jumpTo({ page: 20 });
  internalReader.jumpTo({ page: 30 });
  internalReader.navigateBack();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(forwardBtn.disabled, false);

  sandbox.shutdown({}, 2);
});

test("shutdown unregisters listener, removes button, disconnects observers, and leaves prototype intact", () => {
  const { sandbox, Zotero, listeners, startPlugin } = loadBootstrapSandbox();
  startPlugin();

  const { doc, backBtn } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const reader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("Forward")
  };

  Zotero.Reader.dispatchRenderToolbar(reader, doc);
  assert.ok(doc.getElementById("navigateForward"));
  assert.equal(backBtn._observers.length, 1);

  sandbox.shutdown({}, 2);

  assert.equal(listeners.length, 0);
  assert.equal(doc.getElementById("navigateForward"), null);
  assert.equal(backBtn._observers.length, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(internalReader, "_updateState"), false);
  assert.equal(internalReader._updateState, MockInternalReader.prototype._updateState);
});

test("supports multiple main windows, falls back to Zotero.getMainWindows() for label, and cleans up closed windows", async () => {
  const mainWin1 = createMockZoteroWindow("Forward");
  const mainWin2 = createMockZoteroWindow("Avancer");
  const { sandbox, Zotero, startPlugin } = loadBootstrapSandbox({
    mainWindows: [mainWin1, mainWin2]
  });
  startPlugin();

  const view1 = createMockDocument();
  const internal1 = new MockInternalReader(view1.backBtn);
  const reader1 = {
    _iframeWindow: { document: view1.doc },
    _internalReader: internal1,
    _window: mainWin2
  };

  // Second reader has no _window reference (e.g., during tab reparenting) and falls back to main windows
  const view2 = createMockDocument();
  const internal2 = new MockInternalReader(view2.backBtn);
  const reader2 = {
    _iframeWindow: { document: view2.doc },
    _internalReader: internal2,
    _window: null
  };

  Zotero.Reader.dispatchRenderToolbar(reader1, view1.doc);
  Zotero.Reader.dispatchRenderToolbar(reader2, view2.doc);

  const btn1 = view1.doc.getElementById("navigateForward");
  const btn2 = view2.doc.getElementById("navigateForward");
  assert.equal(btn1.title, "Avancer");
  assert.equal(btn2.title, "Forward");

  // Independent navigation states across windows
  internal1.jumpTo({ page: 5 });
  internal1.navigateBack();
  assert.equal(btn1.disabled, false);
  assert.equal(btn2.disabled, true);

  // Closing window 1 without pagehide/unload still cleans up on next poll tick
  view1.doc.defaultView.closed = true;
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(view1.backBtn._observers.length, 0);
  assert.equal(view1.doc.getElementById("navigateForward"), null);
  assert.ok(view2.doc.getElementById("navigateForward"));

  sandbox.shutdown({}, 2);
});

test("runs cleanly in a Firefox 153 / Zotero 11 sandbox with frozen built-ins", () => {
  const { sandbox, Zotero, loggedErrors, startPlugin } = loadBootstrapSandbox({
    freezeBuiltins: true
  });
  startPlugin();

  const { doc, backBtn } = createMockDocument();
  const internalReader = new MockInternalReader(backBtn);
  const reader = {
    _iframeWindow: { document: doc },
    _internalReader: internalReader,
    _window: createMockZoteroWindow("Forward")
  };

  Zotero.Reader.dispatchRenderToolbar(reader, doc);
  const forwardBtn = doc.getElementById("navigateForward");
  assert.ok(forwardBtn);

  internalReader.jumpTo({ page: 4 });
  internalReader.navigateBack();
  assert.equal(forwardBtn.disabled, false);

  forwardBtn.click();
  assert.deepEqual(internalReader._currentLocation, { page: 4 });
  assert.equal(forwardBtn.disabled, true);

  sandbox.shutdown({}, 2);
  assert.equal(loggedErrors.length, 0);
});
