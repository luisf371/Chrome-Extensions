![sYoutubePlaylist Banner](./images/marquee.png)

![Language: JavaScript](https://img.shields.io/badge/Language-JavaScript-F7DF1E.svg)
![Version: 0.7](https://img.shields.io/badge/Version-0.7-7C3AED.svg)

🌍 **Supported Languages:** English, Spanish, French, Japanese, Portuguese (Brazil), Chinese (Simplified)

# sYoutubePlaylist

Organize your YouTube subscriptions into custom playlist groups and subgroups, and filter your subscriptions feed directly inside YouTube.

## Key Features

*   **Groups and Subgroups**: Create top-level playlists and nested subgroups, drag to reorder playlists, and inspect uncategorized subscribed channels.
*   **Subscriptions Feed Filter Bar**: Filter `/feed/subscriptions` inline using include/exclude toggles, sole-selection (`Ctrl`/`Command` + click), subgroup carets, and saved filter preferences.
*   **In-Place Quick-Add**: Assign channels to playlists directly from channel pages, watch pages, and the `/feed/channels` list, with inline playlist creation.
*   **Import and Export**: Back up your playlists and channel assignments locally, or import and merge without creating duplicate `@handle` entries.
*   **Local-Only State**: All playlists and assignments are stored locally in Chrome storage with no Google account OAuth or external servers.

## Quick Start

### Install from Chrome Web Store
1. Visit the [Chrome Web Store](https://chrome.google.com/webstore) (Coming Soon).
2. Click **Add to Chrome**.

### Manual Installation
1. Download this repository as a ZIP file and extract it.
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** in the top right.
4. Click **Load unpacked** and select the `sYoutubeOrganizer` folder.

## Permissions

*   **`storage`**: Saves playlists, channel assignments, and filter preferences locally in your browser.
*   **`https://www.youtube.com/*`**: Renders the subscriptions filter bar and channel quick-add controls inside YouTube.

## Development Checks

```bash
cd sYoutubeOrganizer
npm test
```

## From the Maker

Check out other extensions at [tekky.cc](https://tekky.cc).
