# Equicord Safari Userscript

An experimental compatibility loader that runs the Equicord web build in Safari through the [Userscripts](https://github.com/quoid/userscripts) extension.

> [!WARNING]
> This project is unofficial. The Equicord team does not support Safari browser extensions. Equicord also states that client modifications are against Discord's Terms of Service. Use this project at your own risk.

![Equicord running in Safari through Userscripts](assets/demo.png)

## What it does

It loads the current official Equicord web build in Discord on Safari. It restores Equicord's settings, plugins, themes, storage, and external requests.

## How it works

Safari applies Discord's Content Security Policy to normal userscript page injection. A content-context script can run, but it cannot directly patch Discord's JavaScript environment.

This loader:

- starts in the Userscripts content context;
- reuses Discord's page-script nonce;
- injects an embedded official Equicord web build into the page context;
- bridges storage and `GM_xmlhttpRequest`;
- recovers Discord's Webpack loader if Equicord misses early startup;
- attaches late Equicord styles and settings.

## Install

1. Install and enable [Userscripts for Safari](https://github.com/quoid/userscripts).
2. Download [`dist/Equicord-Safari.user.js`](dist/Equicord-Safari.user.js).
3. Put the file in your Userscripts scripts directory.
4. Open the Userscripts toolbar popup and refresh its script list.
5. Close all Discord tabs and reopen them, or restart Safari.
6. Equicord should now be successfully loaded.

## Build

Node.js 22 or later is required. The build has no package dependencies.

```sh
npm run build
npm test
```

The builder downloads the current official userscript from the [Equicord build archive](https://github.com/Equicord/Equibuilds), validates expected integration points, and writes:

- `dist/Equicord-Safari.user.js`
- `dist/build-info.json`

Set `EQUICORD_USERSCRIPT_URL` to build from another Equicord userscript URL.

## Maintenance

Discord and Equicord can change their internal Webpack code. The build fails when a required source marker changes, instead of silently generating a broken loader.

The preferred contribution target is Equicord's `dev` branch. This repository remains an unofficial compatibility project unless the Equicord team adopts the implementation.

## License

GPL-3.0-or-later. The generated userscript contains Equicord code and remains under the GNU General Public License.
