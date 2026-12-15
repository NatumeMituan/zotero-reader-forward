# Reader Forward Button (Zotero Extension)

Adds a **Forward** navigation button (`#navigateForward`) immediately next to the built-in **Back** button (`#navigateBack`) in the Zotero reader toolbar (Zotero 7–10).

## Features

- Placed directly after the **Back** button in the reader toolbar.
- Uses a horizontally mirrored version of Zotero's native Back arrow SVG, inheriting light/dark theme styling and disabled appearance.
- Reactively enables/disables based on `canNavigateForward` (and falls back to lightweight polling if internal state hooks are unavailable).
- Reuses Zotero's localized **Forward** label from `#go-menuitem-forward` for the button tooltip.

## Installation

1. Open Zotero.
2. Go to **Tools → Plugins**.
3. Click the **gear icon** in the top-right corner and select **Install Plugin From File...**.
4. Select `dist/zotero-reader-forward.xpi`.

## Development

- **Run unit tests:**
  ```bash
  node --test
  ```
- **Rebuild `.xpi` package:**
  ```bash
  node build.mjs
  ```
