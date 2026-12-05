(function () {
  "use strict";

  const MENU_APPEND = "contextMenu_addmoretexttoclipboard";
  const MENU_APPEND_WITH_NEWLINE = "contextMenu_addmoretexttoclipboard_withline";

  // True while a clipboard update is in progress. A second trigger during
  // that window is ignored so two updates cannot overwrite each other.
  let isAppending = false;

  // contextMenus.create() returns the new menu id (a string or number) right
  // away. It does not return a Promise, so .catch() here throws TypeError
  // and the rest of this script never runs. Pass the optional callback and
  // read runtime.lastError there. A throw must not skip the listeners below.
  function onMenuCreated() {
    if (browser.runtime.lastError) {
      console.error(
        "AddMoreTextToClipboard: context menu was not created",
        browser.runtime.lastError
      );
    }
  }

  function createMenu(createProperties) {
    try {
      browser.contextMenus.create(createProperties, onMenuCreated);
    } catch (e) {
      console.error("AddMoreTextToClipboard: context menu was not created", e);
    }
  }

  createMenu({
    id: MENU_APPEND,
    title: "Append",
    contexts: ["selection"]
  });
  createMenu({
    id: MENU_APPEND_WITH_NEWLINE,
    title: "Append with newline",
    contexts: ["selection"]
  });

  browser.contextMenus.onClicked.addListener(function (info) {
    const withNewLine = info.menuItemId === MENU_APPEND_WITH_NEWLINE;
    if (info.menuItemId !== MENU_APPEND && !withNewLine) {
      return;
    }
    // Firefox provides the selection here (up to 16,384 characters). The
    // menu is only shown for a selection, so an empty value is not "clear".
    if (!info.selectionText) {
      return;
    }
    appendText(info.selectionText, withNewLine);
  });

  browser.commands.onCommand.addListener(function (command) {
    let withNewLine;
    if (command === "toggle-Append") {
      withNewLine = false;
    } else if (command === "toggle-Append-With-New-Line") {
      withNewLine = true;
    } else {
      return;
    }

    readActiveTabSelection().then(function (selectedText) {
      // null: the page could not be read (about:, add-ons manager, and so on).
      // Leave the clipboard alone, matching the old sendMessage failure path.
      if (selectedText === null) {
        return;
      }
      if (!selectedText) {
        clearClipboard();
        return;
      }
      appendText(selectedText, withNewLine);
    });
  });

  // Injected into the active tab. Must not close over the background page.
  function getPageSelection() {
    let selectedString = "";
    try {
      const selection = window.getSelection();
      if (selection) {
        selectedString = selection.toString();
      }
    } catch (e) {
      selectedString = "";
    }
    if (!selectedString && document.activeElement) {
      try {
        const active = document.activeElement;
        // Only a real text field exposes numeric selection offsets. A collapsed
        // caret (start === end) yields "", which the shortcut treats as "nothing
        // selected". Elements that merely have a value, such as a <select>, do not.
        if (typeof active.selectionStart === "number" && typeof active.selectionEnd === "number") {
          selectedString = active.value.substring(active.selectionStart, active.selectionEnd);
        }
      } catch (e) {
        // The focused element is not an input or textarea.
      }
    }
    return selectedString || "";
  }

  function readActiveTabSelection() {
    return browser.tabs.query({ currentWindow: true, active: true }).then(function (tabs) {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== "number") {
        return null;
      }
      return browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: getPageSelection
      }).then(function (results) {
        const injected = results && results[0];
        if (!injected || injected.error || typeof injected.result !== "string") {
          return null;
        }
        return injected.result;
      });
    }).catch(function () {
      return null;
    });
  }

  function appendText(selectedText, withNewLine) {
    if (isAppending) {
      return;
    }
    isAppending = true;

    // clipboardRead is required: appending means reading the current text
    // and writing it back with the selection added. The background page is
    // the secure context where readText()/writeText() work on http and https.
    let pending;
    try {
      pending = navigator.clipboard.readText();
    } catch (e) {
      console.error("AddMoreTextToClipboard: clipboard read failed", e);
      isAppending = false;
      return;
    }

    pending.then(function (current) {
      if (typeof current !== "string") {
        console.error("AddMoreTextToClipboard: clipboard read did not return text", current);
        return;
      }
      const next = withNewLine ? current + newLine() + selectedText : current + selectedText;
      return navigator.clipboard.writeText(next);
    }).catch(function (err) {
      console.error("AddMoreTextToClipboard: clipboard append failed", err);
    }).finally(function () {
      isAppending = false;
    });
  }

  function clearClipboard() {
    if (isAppending) {
      return;
    }
    isAppending = true;

    let pending;
    try {
      pending = navigator.clipboard.writeText("");
    } catch (e) {
      console.error("AddMoreTextToClipboard: clipboard clear failed", e);
      isAppending = false;
      return;
    }

    pending.then(function () {
      return browser.notifications.create({
        type: "basic",
        iconUrl: browser.runtime.getURL("icons/icon-addmoretexttoclipboard-64.png"),
        title: "AddMoreTextToClipboard",
        message: "Clear Clipboard!"
      }).catch(function (err) {
        console.error("AddMoreTextToClipboard: notification failed", err);
      });
    }).catch(function (err) {
      console.error("AddMoreTextToClipboard: clipboard clear failed", err);
    }).finally(function () {
      isAppending = false;
    });
  }

  // Windows still uses CRLF. macOS has used LF since Mac OS X; the old CR
  // ("\r") separator moved the cursor to column 0 and the next line
  // overwrote the previous one.
  function newLine() {
    const platform = (navigator.platform || "").toLowerCase();
    const userAgent = (navigator.userAgent || "").toLowerCase();
    if (platform.indexOf("win") === 0 || userAgent.indexOf("windows") !== -1) {
      return "\r\n";
    }
    return "\n";
  }
})();
