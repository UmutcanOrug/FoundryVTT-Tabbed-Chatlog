## Complete chat export and speaker portraits for Foundry VTT v13

As GM, open **Configure Settings → Module Settings → Tabbed Chatlog**.

- **Export All IC Chat (HTML)** downloads one browser-ready archive with a scene index.
- **Export IC Chat by Scene (ZIP)** downloads one HTML file per scene and a shared index. Extract the ZIP and open `index.html`.
- **Export Complete Chat Log (HTML)** saves a single chronological file with IC, OOC, rolls, and private messages the GM can see.

The two IC options include public IC chat and emotes in chronological order within each scene. Messages without a scene and messages from deleted scenes remain available in their own sections.

All three exports preserve speaker portraits and their dimensions. When older messages have no rendered portrait, the export uses available token, actor or player artwork. HTML archives embed reusable images once so repeated portraits take up less space. External assets that the browser cannot download retain their original URL.

## Installation

- [Foundry v13.351+ manifest for Tabbed Chatlog 1.7.4](https://github.com/UmutcanOrug/FoundryVTT-Tabbed-Chatlog/releases/download/v13-1.7.4/module.json)
- [Automatic compatibility manifest for Tabbed Chatlog 1.8.2](https://raw.githubusercontent.com/UmutcanOrug/FoundryVTT-Tabbed-Chatlog/maintenance/v13/automatic/module.json)

The export options are available on v13 through either distribution. The automatic package continues to load implementation 1.7.1 on Foundry v14. If upgrading from an older version-specific manifest, install once via the new v13 manifest. On Forge, use **Bazaar → Custom Modules → Install via Manifest URL**.
