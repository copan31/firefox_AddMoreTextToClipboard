# AddMoreTextToClipboard

Firefox add-on that appends the selected text to the clipboard instead of replacing it.

This is a new AMO listing, re-published from a new account because the old AMO account became inaccessible. The add-on id changed from `addmoretexttoclipboard@kppk05.sakura.ne.jp` to `addmoretexttoclipboard@copan31.github.io`. Users of the old listing should install this one. Settings and shortcuts do not carry over automatically.

Firefox Add-ons: https://addons.mozilla.org/ja/firefox/addon/addmoretexttoclipboard-copan31/

Previous listing: https://addons.mozilla.org/firefox/addon/addmoretexttoclipboard/

Version **3.1.2**. The copy on addons.mozilla.org is `3.0.2resigned1` (a re-signed 3.0.2). This repository was at 3.0.1 until 3.1.0.

3.1.2 changes the suggested macOS shortcuts to Control+C and Control+Shift+C. Option+C types a character (ç on a US keyboard), so that key is a poor default. Windows and Linux stay on Alt+C and Alt+Shift+C.

3.1.0 never changed the clipboard. `browser.contextMenus.create()` returns the new menu id immediately (a string or number). It does not return a Promise. 3.1.0 called `.catch` on that id, which threw `TypeError: browser.contextMenus.create(...).catch is not a function` and stopped the background script before the menu and the shortcut were wired up. 3.1.1 creates the menus without `.catch`. If creating a menu fails, or if a later clipboard read or write fails, the message is written with `console.error` (about:debugging → Inspect). Clipboard read and write still use `navigator.clipboard`.

Add-on id: `addmoretexttoclipboard@copan31.github.io`  
Requires Firefox 142 or newer.

`homepage_url` is the GitHub repository. `web-ext lint` rejects an addons.mozilla.org address there (`RESTRICTED_HOMEPAGE_URL`); the 3.0.1 manifest used that address, so `npx web-ext lint` already failed before these changes. The previous listing is [AddMoreTextToClipboard on AMO](https://addons.mozilla.org/firefox/addon/addmoretexttoclipboard/).

Firefox 142 is the floor because `data_collection_permissions` must be declared for current AMO submissions, and the linter checks that key against Firefox for Android 142 even when the add-on does not set `gecko_android`. There is no `gecko_android` key, so AMO keeps this desktop-only: the shortcut and the context menu are desktop UI, and the last signed build was not offered on modern Firefox for Android. `scripting.executeScript()` itself has been available to Manifest V2 since Firefox 102.

## Usage

1. Select text (in the page, or inside a text field).
2. Append it:
   - **Alt+C** (Windows/Linux) or **Control+C** (macOS) — append
   - **Alt+Shift+C** (Windows/Linux) or **Control+Shift+C** (macOS) — append on a new line
   - Context menu **Append** / **Append with newline**
3. To clear the clipboard, press either shortcut while nothing is selected. The add-on writes an empty clipboard and shows a notification, "Clear Clipboard!".

On macOS the defaults are now Control+C and Control+Shift+C, because Option+C types a character like ç. Shortcuts can be changed via `about:addons` > gear > **Manage Extension Shortcuts**.

The context menu is only offered when something is selected, so it does not clear the clipboard.

## Permissions

| Permission | Why it is requested |
| --- | --- |
| `activeTab` | The keyboard shortcut grants temporary access to the tab you are using. The add-on injects a one-shot script there to read the selection, then that access ends when you leave the page. |
| `scripting` | Runs that one-shot script via `scripting.executeScript()`. It does not, by itself, allow reading every website. |
| `contextMenus` | Adds **Append** and **Append with newline**. The click handler uses `info.selectionText`, so the menu path does not inject a script. |
| `notifications` | Shows "Clear Clipboard!" after a shortcut clears the clipboard. |
| `clipboardWrite` | Writes the combined text (and the empty string used to clear) from the background page. With this permission, `navigator.clipboard.writeText()` does not depend on transient user activation, which a background page does not have. |
| `clipboardRead` | **Still required.** Appending is a read-modify-write: the add-on must read the text already on the clipboard, join the selection, and write the result. Without `clipboardRead`, `readText()` in the background page is rejected (Firefox 147 and later may instead show a Paste prompt, which would break the shortcut). The text is used only for that join. It is not stored or sent anywhere. |

There is no host permission and no content script registered for `*://*/*`. The previous content script was only there so the shortcut could ask the page for its selection. The shortcut now injects that read on demand. The context menu already received the selection from Firefox.

`clipboardRead` and `clipboardWrite` are used only after you press a shortcut or choose a menu item. Firefox still shows them as install-time permissions because the permission itself is not limited to a gesture.

The script runs in the **background page**, which is a secure `moz-extension:` context. `navigator.clipboard` does not work from a content script on `http:` pages, so reading the clipboard inside the page would fail on plain HTTP even with the permissions.

## Clipboard and newlines

`document.execCommand("paste")` / `"copy"` has been removed. The background page calls `navigator.clipboard.readText()` and `writeText()`.

The line inserted by **Append with newline**:

- Windows: `\r\n`
- macOS, Linux, and everything else Firefox runs on: `\n`

macOS has used LF since Mac OS X. The previous code returned classic Mac OS CR (`\r`) whenever `navigator.platform` contained `"mac"`. In current apps that CR returns the cursor to column 0, so the next appended line overwrites the previous one.

## What each path can see

- **Context menu.** Firefox passes `info.selectionText` from the frame where the menu was opened, including a selection inside a text field. Whitespace and newlines are kept. Firefox caps this string at 16,384 characters.
- **Keyboard shortcut.** A script runs in the top frame of the active tab only (same as the old content script, which did not set `all_frames`). It uses `window.getSelection()`, and if that is empty it reads the focused text field when that field reports numeric `selectionStart` and `selectionEnd`. A collapsed caret is an empty selection, so the shortcut clears the clipboard. The result is not capped at 16,384 characters. A cross-origin iframe is out of reach without a host permission; open the context menu inside that frame instead. On pages the add-on cannot script (`about:`, the add-ons manager, and similar), the shortcut does nothing and does not clear the clipboard.

## Why this stays on Manifest V2

Manifest V3 was not adopted. Firefox still runs Manifest V2, and for this add-on V3 is not a cleaner result:

- The clipboard calls need a real extension page. Firefox does not implement background service workers (`background.service_worker` is unsupported). A V3 background would still be an event page with `background.scripts`. `clipboardRead` works in that page, and it does not work in a service worker, so V3 would not move the clipboard code anywhere new.
- V3 event pages are unloaded when idle. Context menus then have to be created from `runtime.onInstalled` and must not be created again on every wake. The V2 background page is persistent, so the two menus can be created when that page loads.
- Dropping the all-sites content script does not need V3. `activeTab` plus `scripting.executeScript()` has been available to Manifest V2 since Firefox 102. The manifest floor is Firefox 142 for the data-collection key, as described above.

## Data collection

The add-on does not collect or transmit data. `browser_specific_settings.gecko.data_collection_permissions.required` is `["none"]`.

## Check

From this directory:

```bash
node --test
npx web-ext lint
```

`node --test` loads the background script in Node with a small Firefox stand-in: `contextMenus.create()` returns a number, not a Promise. That is the same mistake that stopped 3.1.0, so the test fails if the script throws while starting or if Append / the shortcut does not update the fake clipboard. `web-ext lint` reports 0 errors and 0 warnings on this version. GitHub Actions runs both on pull requests.

Load an unpacked copy in `about:debugging` → **This Firefox** → **Load Temporary Add-on** → `manifest.json`.

## 日本語

選択した文字列を、クリップボードの中身を置き換えずに後ろへ足す Firefox アドオンです。

これは新しい AMO 掲載です。旧 AMO アカウントにアクセスできなくなったため、新しいアカウントから再公開します。アドオン ID は `addmoretexttoclipboard@kppk05.sakura.ne.jp` から `addmoretexttoclipboard@copan31.github.io` に変わりました。旧掲載を使っている場合は、こちらをインストールしてください。設定とショートカットは自動では引き継がれません。

Firefox Add-ons: https://addons.mozilla.org/ja/firefox/addon/addmoretexttoclipboard-copan31/

以前の掲載: https://addons.mozilla.org/firefox/addon/addmoretexttoclipboard/

バージョンは **3.1.2** です。3.1.2 は macOS の既定ショートカットを Control+C と Control+Shift+C に変更しました。Option+C は ç のような文字入力になるためです。3.1.0 は起動の直後に止まっていて、メニューもショートカットもクリップボードを変えませんでした。メニュー登録の戻り値は Promise ではないのに `.catch` を呼んでいたのが原因です。3.1.1 はその呼び出しをやめ、失敗したときは `console.error` に残します。同じ止まり方は `node --test` が検出します。

### 使い方

1. ページ上、またはテキスト欄の文字列を選択します。
2. 次のいずれかで追加します。
   - **Alt+C**（Windows / Linux）または **Control+C**（macOS）: そのまま追加
   - **Alt+Shift+C**（Windows / Linux）または **Control+Shift+C**（macOS）: 改行してから追加
   - 右クリックメニューの **Append** / **Append with newline**
3. 何も選択していないときにショートカットを押すと、クリップボードを空にして "Clear Clipboard!" と通知します。メニューは選択があるときだけ出るので、メニューからは消去しません。

macOS の既定は Control+C と Control+Shift+C です。Option+C は ç のような文字入力になるためです。ショートカットは about:addons > 歯車 > **Manage Extension Shortcuts** から変更できます。

### 権限

- `activeTab` と `scripting`: ショートカットを押したときだけ、今のタブにスクリプトを一度注入して選択文字列を読みます。すべてのサイトへ常駐するコンテンツスクリプトは削除しました。
- `contextMenus`: メニューは Firefox が渡す `info.selectionText` を使います。この経路ではスクリプトを注入しません。
- `notifications`: クリップボードを空にしたときの通知です。
- `clipboardWrite`: 結合した文字列（消去するときは空文字）をバックグラウンドページから書き込みます。
- `clipboardRead`: **残しています。** 追加するには、今のクリップボードを読んで選択文字列を連結し、書き戻す必要があるためです。この権限がないと、バックグラウンドページの `readText()` は拒否されます（Firefox 147 以降は Paste の確認が出る場合があり、ショートカットが成立しません）。読んだ文字列は連結にだけ使い、保存も送信もしません。

対応バージョンは Firefox 142 以降です。`data_collection_permissions` を現在の AMO 向けに書くと、Android 向けキーを置かなくてもリンターが Firefox for Android 142 を基準に確認するためです。`gecko_android` は置いていません。ショートカットとコンテキストメニューはデスクトップ向けで、署名済みの直前の版も新しい Firefox for Android には出ていませんでした。`scripting.executeScript()` 自体は Manifest V2 の Firefox 102 から使えます。

`homepage_url` は GitHub リポジトリです。addons.mozilla.org をホームページにすると `web-ext lint` が `RESTRICTED_HOMEPAGE_URL` で失敗します。3.0.1 のマニフェストも同じ URL だったため、変更前から lint はエラーになります。以前の掲載は https://addons.mozilla.org/firefox/addon/addmoretexttoclipboard/ です。

クリップボード API は安全なコンテキストでしか動きません。`http:` ページのコンテンツスクリプトからは使えないので、読み書きは `moz-extension:` のバックグラウンドページで行います。

### 改行

Windows は `\r\n`、macOS を含むその他は `\n` です。以前の macOS 向け `\r`（旧 Mac OS の改行）は、現在のアプリでは行が重なって見えるためやめました。

### Manifest V2 のまま

Firefox の Manifest V3 バックグラウンドはサービスワーカーではなくイベントページです。`clipboardRead` はサービスワーカーでは使えません。V3 にしてもクリップボード処理の置き場所は変わらず、メニュー登録だけがイベントページ向けの手続きになります。常駐コンテンツスクリプトをやめるのに V3 は不要なので、Manifest V2 のままにしています。
