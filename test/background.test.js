"use strict";

// Loads the real background script. The mock matches Firefox return types:
// contextMenus.create() returns a number immediately (it is not a Promise),
// onClicked / onCommand take listeners, and tabs.query, scripting.executeScript,
// notifications.create, and navigator.clipboard read/write return Promises.
// 3.1.0 called .catch() on the menu id, threw TypeError, and never registered
// the listeners. These tests fail if that happens again.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const SCRIPT_PATH = path.join(
  __dirname,
  "..",
  "background-scripts",
  "background-addmoretexttoclipboard.js"
);
const SCRIPT = fs.readFileSync(SCRIPT_PATH, "utf8");

const MENU_APPEND = "contextMenu_addmoretexttoclipboard";
const MENU_APPEND_WITH_NEWLINE = "contextMenu_addmoretexttoclipboard_withline";
const MANIFEST_PATH = path.join(__dirname, "..", "manifest.json");

test("manifest keeps Alt shortcuts and suggests MacCtrl on macOS", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(manifest.version, "3.1.2");
  assert.equal(
    manifest.browser_specific_settings.gecko.id,
    "addmoretexttoclipboard@copan31.github.io"
  );
  assert.deepEqual(manifest.commands["toggle-Append"].suggested_key, {
    default: "Alt+C",
    mac: "MacCtrl+C"
  });
  assert.deepEqual(manifest.commands["toggle-Append-With-New-Line"].suggested_key, {
    default: "Alt+Shift+C",
    mac: "MacCtrl+Shift+C"
  });
});

function settle() {
  return new Promise((resolve) => {
    setImmediate(() => setImmediate(resolve));
  });
}

function loadBackground(options = {}) {
  const menus = [];
  const queries = [];
  const scriptCalls = [];
  const notifications = [];
  const errors = [];
  const writes = [];
  let menuSeq = 1;

  const clipboard = {
    text: Object.prototype.hasOwnProperty.call(options, "clipboard") ? options.clipboard : "AAA",
    holdRead: Boolean(options.holdRead),
    releaseRead: null,
    readMode: options.readMode || "ok",
    writeMode: options.writeMode || "ok"
  };

  const browser = {
    contextMenus: {
      create(props, callback) {
        const id = menuSeq++;
        menus.push({ props, id });
        if (typeof callback === "function") {
          const previous = browser.runtime.lastError;
          if (options.menuError) {
            browser.runtime.lastError = options.menuError;
          }
          try {
            callback();
          } finally {
            browser.runtime.lastError = previous;
          }
        }
        // Firefox returns the new id synchronously. A number has no .catch.
        return id;
      },
      onClicked: {
        addListener(fn) {
          browser.contextMenus.onClicked.listener = fn;
        }
      }
    },
    commands: {
      onCommand: {
        addListener(fn) {
          browser.commands.onCommand.listener = fn;
        }
      }
    },
    tabs: {
      query(queryInfo) {
        queries.push(queryInfo);
        if (options.queryError) {
          return Promise.reject(options.queryError);
        }
        if (Object.prototype.hasOwnProperty.call(options, "tabs")) {
          return Promise.resolve(options.tabs);
        }
        return Promise.resolve([{ id: 7, url: "https://example.com/" }]);
      }
    },
    scripting: {
      executeScript(details) {
        scriptCalls.push(details);
        if (options.scriptError) {
          return Promise.reject(options.scriptError);
        }
        if (options.callInjected) {
          return Promise.resolve([{ result: details.func() }]);
        }
        const injected = { result: Object.prototype.hasOwnProperty.call(options, "selection") ? options.selection : "BBB" };
        if (options.injectionError) {
          injected.error = options.injectionError;
        }
        return Promise.resolve([injected]);
      }
    },
    notifications: {
      create(details) {
        notifications.push(details);
        if (options.notificationError) {
          return Promise.reject(options.notificationError);
        }
        return Promise.resolve("notification-id");
      }
    },
    runtime: {
      lastError: null,
      getURL(resourcePath) {
        return "moz-extension://test-id/" + resourcePath;
      }
    }
  };

  const sandbox = {
    browser,
    console: {
      error(...args) {
        errors.push(args);
      },
      log() {},
      warn() {}
    },
    navigator: {
      platform: Object.prototype.hasOwnProperty.call(options, "platform") ? options.platform : "Win32",
      userAgent: options.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0",
      clipboard: {
        readText() {
          if (clipboard.readMode === "throw") {
            throw new Error("readText threw");
          }
          const produce = () => {
            if (clipboard.readMode === "reject") {
              return Promise.reject(new Error("readText rejected"));
            }
            if (clipboard.readMode === "non-string") {
              return Promise.resolve(null);
            }
            return Promise.resolve(clipboard.text);
          };
          if (clipboard.holdRead) {
            return new Promise((resolve, reject) => {
              clipboard.releaseRead = () => {
                produce().then(resolve, reject);
              };
            });
          }
          return produce();
        },
        writeText(text) {
          if (clipboard.writeMode === "throw") {
            throw new Error("writeText threw");
          }
          if (clipboard.writeMode === "reject") {
            return Promise.reject(new Error("writeText rejected"));
          }
          clipboard.text = text;
          writes.push(text);
          return Promise.resolve();
        }
      }
    }
  };

  vm.createContext(sandbox);
  let loadError = null;
  try {
    vm.runInContext(SCRIPT, sandbox, { filename: "background-addmoretexttoclipboard.js" });
  } catch (e) {
    loadError = e;
  }

  return {
    browser,
    sandbox,
    menus,
    queries,
    scriptCalls,
    notifications,
    errors,
    writes,
    loadError,
    clipboard,
    click(info) {
      browser.contextMenus.onClicked.listener(info);
    },
    command(name) {
      browser.commands.onCommand.listener(name);
    }
  };
}

function assertLoaded(bg) {
  assert.equal(bg.loadError, null, bg.loadError && (bg.loadError.stack || String(bg.loadError)));
  assert.equal(typeof bg.browser.contextMenus.onClicked.listener, "function");
  assert.equal(typeof bg.browser.commands.onCommand.listener, "function");
}

test("contextMenus.create returns a number, which has no catch method", () => {
  const id = loadBackground().menus[0].id;
  assert.equal(typeof id, "number");
  assert.equal(typeof id.catch, "undefined");
  assert.throws(() => {
    id.catch(() => {});
  }, TypeError);
});

test("background script loads, creates both menus, and registers listeners", () => {
  const bg = loadBackground();
  assertLoaded(bg);
  assert.equal(bg.errors.length, 0);
  assert.equal(bg.menus.length, 2);
  assert.equal(bg.menus[0].props.id, MENU_APPEND);
  assert.equal(bg.menus[0].props.title, "Append");
  assert.equal(bg.menus[0].props.contexts.length, 1);
  assert.equal(bg.menus[0].props.contexts[0], "selection");
  assert.equal(bg.menus[1].props.id, MENU_APPEND_WITH_NEWLINE);
  assert.equal(bg.menus[1].props.title, "Append with newline");
  assert.equal(bg.menus[1].props.contexts.length, 1);
  assert.equal(bg.menus[1].props.contexts[0], "selection");
  assert.equal(typeof bg.menus[0].id, "number");
  assert.equal(typeof bg.menus[1].id, "number");
});

test("a menu creation failure is logged and does not skip the listeners", () => {
  const bg = loadBackground({ menuError: { message: "duplicate id" } });
  assertLoaded(bg);
  assert.equal(bg.menus.length, 2);
  assert.ok(bg.errors.length >= 2);
  assert.match(String(bg.errors[0][0]), /context menu was not created/);
});

test("Append adds the selection to the end of the clipboard", async () => {
  const bg = loadBackground({ clipboard: "AAA" });
  assertLoaded(bg);
  bg.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  await settle();
  assert.equal(bg.clipboard.text, "AAABBB");
  assert.equal(bg.writes.length, 1);
  assert.equal(bg.writes[0], "AAABBB");
  assert.equal(bg.errors.length, 0);
});

test("Append with newline uses CRLF on Windows", async () => {
  const bg = loadBackground({ clipboard: "AAA", platform: "Win32" });
  assertLoaded(bg);
  bg.click({ menuItemId: MENU_APPEND_WITH_NEWLINE, selectionText: "BBB" });
  await settle();
  assert.equal(bg.clipboard.text, "AAA\r\nBBB");
});

test("Append with newline uses LF on macOS and Linux", async () => {
  for (const platform of ["MacIntel", "Linux x86_64"]) {
    const bg = loadBackground({
      clipboard: "AAA",
      platform,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0"
    });
    assertLoaded(bg);
    bg.click({ menuItemId: MENU_APPEND_WITH_NEWLINE, selectionText: "BBB" });
    await settle();
    assert.equal(bg.clipboard.text, "AAA\nBBB", platform);
  }
});

test("a Windows user agent still inserts CRLF when platform does not say win", async () => {
  const bg = loadBackground({
    clipboard: "AAA",
    platform: "Linux",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0"
  });
  bg.click({ menuItemId: MENU_APPEND_WITH_NEWLINE, selectionText: "BBB" });
  await settle();
  assert.equal(bg.clipboard.text, "AAA\r\nBBB");
});

test("an empty context-menu selection does not change or clear the clipboard", async () => {
  const bg = loadBackground({ clipboard: "AAA" });
  bg.click({ menuItemId: MENU_APPEND, selectionText: "" });
  bg.click({ menuItemId: MENU_APPEND_WITH_NEWLINE });
  bg.click({ menuItemId: "some-other-extension" });
  await settle();
  assert.equal(bg.clipboard.text, "AAA");
  assert.deepEqual(bg.writes, []);
});

test("the guard ignores a second append until the first write finishes", async () => {
  const bg = loadBackground({ clipboard: "AAA", holdRead: true });
  bg.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  bg.click({ menuItemId: MENU_APPEND, selectionText: "CCC" });
  assert.equal(typeof bg.clipboard.releaseRead, "function");
  bg.clipboard.releaseRead();
  await settle();
  assert.equal(bg.writes.length, 1);
  assert.equal(bg.writes[0], "AAABBB");
  bg.clipboard.holdRead = false;
  bg.click({ menuItemId: MENU_APPEND, selectionText: "CCC" });
  await settle();
  assert.equal(bg.clipboard.text, "AAABBBCCC");
});

test("Alt+C appends the selection read from the active tab", async () => {
  const bg = loadBackground({ clipboard: "AAA", selection: "BBB" });
  bg.command("toggle-Append");
  await settle();
  assert.equal(bg.queries.length, 1);
  assert.equal(bg.queries[0].currentWindow, true);
  assert.equal(bg.queries[0].active, true);
  assert.equal(bg.scriptCalls.length, 1);
  assert.equal(bg.scriptCalls[0].target.tabId, 7);
  assert.equal(typeof bg.scriptCalls[0].func, "function");
  assert.equal(bg.clipboard.text, "AAABBB");
  assert.equal(bg.notifications.length, 0);
});

test("Alt+Shift+C appends the tab selection on a new line", async () => {
  const bg = loadBackground({
    clipboard: "AAA",
    selection: "BBB",
    platform: "Linux x86_64",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0"
  });
  bg.command("toggle-Append-With-New-Line");
  await settle();
  assert.equal(bg.clipboard.text, "AAA\nBBB");
});

test("the injected reader uses the page selection, then a text field", async () => {
  const page = loadBackground({ clipboard: "AAA", callInjected: true });
  page.sandbox.window = {
    getSelection() {
      return { toString() { return "BBB"; } };
    }
  };
  page.sandbox.document = { activeElement: null };
  page.command("toggle-Append");
  await settle();
  assert.equal(page.clipboard.text, "AAABBB");

  const field = loadBackground({
    clipboard: "AAA",
    callInjected: true,
    platform: "Linux x86_64",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0"
  });
  field.sandbox.window = {
    getSelection() {
      return { toString() { return ""; } };
    }
  };
  field.sandbox.document = {
    activeElement: {
      value: "xxBBByy",
      selectionStart: 2,
      selectionEnd: 5
    }
  };
  field.command("toggle-Append-With-New-Line");
  await settle();
  assert.equal(field.clipboard.text, "AAA\nBBB");

  const collapsed = loadBackground({ clipboard: "AAA", callInjected: true });
  collapsed.sandbox.window = {
    getSelection() {
      return { toString() { return ""; } };
    }
  };
  collapsed.sandbox.document = {
    activeElement: {
      value: "leave-me",
      selectionStart: 3,
      selectionEnd: 3
    }
  };
  collapsed.command("toggle-Append");
  await settle();
  assert.equal(collapsed.clipboard.text, "");
  assert.equal(collapsed.notifications.length, 1);
});

test("a shortcut with no selection clears the clipboard and notifies", async () => {
  const bg = loadBackground({ clipboard: "AAA", selection: "" });
  bg.command("toggle-Append");
  await settle();
  assert.equal(bg.clipboard.text, "");
  assert.equal(bg.notifications.length, 1);
  assert.equal(bg.notifications[0].title, "AddMoreTextToClipboard");
  assert.equal(bg.notifications[0].message, "Clear Clipboard!");
  assert.equal(
    bg.notifications[0].iconUrl,
    "moz-extension://test-id/icons/icon-addmoretexttoclipboard-64.png"
  );
  assert.equal(bg.errors.length, 0);
});

test("a shortcut leaves the clipboard alone when the page cannot be read", async () => {
  const rejected = loadBackground({ clipboard: "AAA", scriptError: new Error("about: page") });
  rejected.command("toggle-Append");
  await settle();
  assert.equal(rejected.clipboard.text, "AAA");
  assert.equal(rejected.notifications.length, 0);

  const noTab = loadBackground({ clipboard: "AAA", tabs: [] });
  noTab.command("toggle-Append-With-New-Line");
  await settle();
  assert.equal(noTab.clipboard.text, "AAA");
  assert.equal(noTab.scriptCalls.length, 0);

  const badResult = loadBackground({ clipboard: "AAA", injectionError: { message: "cross origin" } });
  badResult.command("toggle-Append");
  await settle();
  assert.equal(badResult.clipboard.text, "AAA");

  const queryFailed = loadBackground({ clipboard: "AAA", queryError: new Error("no window") });
  queryFailed.command("toggle-Append");
  await settle();
  assert.equal(queryFailed.clipboard.text, "AAA");
});

test("an unknown command does nothing", async () => {
  const bg = loadBackground({ clipboard: "AAA" });
  bg.command("toggle-something-else");
  await settle();
  assert.equal(bg.queries.length, 0);
  assert.equal(bg.clipboard.text, "AAA");
});

test("clipboard failures are logged and a later append still runs", async () => {
  const thrown = loadBackground({ clipboard: "AAA", readMode: "throw" });
  thrown.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  await settle();
  assert.equal(thrown.clipboard.text, "AAA");
  assert.match(String(thrown.errors[0][0]), /clipboard read failed/);

  thrown.clipboard.readMode = "ok";
  thrown.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  await settle();
  assert.equal(thrown.clipboard.text, "AAABBB");

  const rejected = loadBackground({ clipboard: "AAA", readMode: "reject" });
  rejected.click({ menuItemId: MENU_APPEND_WITH_NEWLINE, selectionText: "BBB" });
  await settle();
  assert.equal(rejected.clipboard.text, "AAA");
  assert.match(String(rejected.errors[0][0]), /clipboard append failed/);

  const writeRejected = loadBackground({ clipboard: "AAA", writeMode: "reject" });
  writeRejected.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  await settle();
  assert.equal(writeRejected.clipboard.text, "AAA");
  assert.match(String(writeRejected.errors[0][0]), /clipboard append failed/);

  const notText = loadBackground({ clipboard: "AAA", readMode: "non-string" });
  notText.click({ menuItemId: MENU_APPEND, selectionText: "BBB" });
  await settle();
  assert.equal(notText.clipboard.text, "AAA");
  assert.match(String(notText.errors[0][0]), /did not return text/);
  assert.equal(notText.writes.length, 0);
});

test("clearing logs a clipboard or notification failure", async () => {
  const writeFailed = loadBackground({ clipboard: "AAA", selection: "", writeMode: "reject" });
  writeFailed.command("toggle-Append");
  await settle();
  assert.equal(writeFailed.clipboard.text, "AAA");
  assert.equal(writeFailed.notifications.length, 0);
  assert.match(String(writeFailed.errors[0][0]), /clipboard clear failed/);

  const notifyFailed = loadBackground({
    clipboard: "AAA",
    selection: "",
    notificationError: new Error("no permission")
  });
  notifyFailed.command("toggle-Append");
  await settle();
  assert.equal(notifyFailed.clipboard.text, "");
  assert.match(String(notifyFailed.errors[0][0]), /notification failed/);

  notifyFailed.clipboard.writeMode = "throw";
  notifyFailed.command("toggle-Append");
  await settle();
  assert.match(String(notifyFailed.errors[1][0]), /clipboard clear failed/);
});
