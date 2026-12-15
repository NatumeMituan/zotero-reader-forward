# Reader Forward Button (Zotero Extension)

Adds a **Forward** navigation button (`#navigateForward`) immediately next to the built-in **Back** button (`#navigateBack`) in the Zotero reader toolbar (Zotero 7–10).

## Features

- Placed directly after the **Back** button in the reader toolbar.
- Uses a horizontally mirrored version of Zotero's native Back arrow SVG, inheriting light/dark theme styling and disabled appearance.
- Reactively enables/disables based on `canNavigateForward` (and falls back to lightweight polling if internal state hooks are unavailable).
- Reuses Zotero's localized **Forward** label from `#go-menuitem-forward` for the button tooltip.

## Installation

1. Download `zotero-reader-forward.xpi` from the [GitHub Releases](https://github.com/NatumeMituan/zotero-reader-forward/releases) page (or build it locally with `node build.mjs`).
2. Open Zotero.
3. Go to **Tools → Plugins**.
4. Click the **gear icon** in the top-right corner and select **Install Plugin From File...**.
5. Select `zotero-reader-forward.xpi`.

## Development

- **Run unit tests:**
  ```bash
  node --test
  ```
- **Rebuild `.xpi` package:**
  ```bash
  node build.mjs
  ```

## Releasing a New Version

1. Bump `"version"` in `src/manifest.json` (the single source of truth) and commit to `main`.
2. Create and push a matching `vX.Y.Z` tag:
   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
3. GitHub Actions runs tests and builds `dist/zotero-reader-forward.xpi` on every branch push and pull request (uploading it as a build artifact), and publishes a GitHub Release `vX.Y.Z` with `zotero-reader-forward.xpi` attached when a `v*` tag is pushed.
