## IC chat export for Foundry VTT v13

As GM, open **Configure Settings → Module Settings → Tabbed Chatlog**.

- **Export All IC Chat (HTML)** downloads one browser-ready archive with a scene index.
- **Export IC Chat by Scene (ZIP)** downloads one HTML file per scene and a shared index. Extract the ZIP and open `index.html`.

Both options include public IC chat and emotes in chronological order within each scene. Rolls, OOC, blind messages and whispers are excluded. Messages without a scene and messages from deleted scenes remain available in their own sections.

The archive uses the game's rendered chat cards and preserves text formatting, typography and images the browser can download. Images blocked from download keep their original URL.

## Installation

- [Foundry v13.351+ manifest for Tabbed Chatlog 1.7.3](https://github.com/UmutcanOrug/FoundryVTT-Tabbed-Chatlog/releases/download/v13-1.7.3/module.json)
- [Automatic compatibility manifest for Tabbed Chatlog 1.8.1](https://raw.githubusercontent.com/UmutcanOrug/FoundryVTT-Tabbed-Chatlog/maintenance/v13/automatic/module.json)

The export options are available on v13 through either distribution. The automatic package continues to load implementation 1.7.1 on Foundry v14. If upgrading from an older version-specific manifest, install once via the new v13 manifest. On Forge, use **Bazaar → Custom Modules → Install via Manifest URL**.
