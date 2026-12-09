![sRedditHighlighter Banner](./images/marquee.png)

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Language: JavaScript](https://img.shields.io/badge/Language-JavaScript-F7DF1E.svg)
![Version: 1.5.1](https://img.shields.io/badge/Version-1.5.1-green.svg)

sRedditHighlighter automatically tracks and highlights any new comments added to a thread since your last visit. It works across `old.reddit.com`, `new.reddit.com`, `sh.reddit.com`, and `www.reddit.com`.

## Key Features

*   **Smart Highlighting**: Instantly see which comments are new when you return to a discussion.
*   **Broad Compatibility**: Full support for `old.reddit.com`, `new.reddit.com`, `sh.reddit.com`, and `www.reddit.com`.
*   **Keyboard & Icon Navigation**: Press `W` for next new comment or `Q` for previous (looping, skipping collapsed threads), or click the toolbar icon to jump to the next new reply.
*   **Automatic Tracking**: Saves each thread's visit checkpoint when the thread loads.
*   **Clean Integration**: Customizable light and dark highlight colors that blend with the Reddit UI.
*   **Local Storage**: Uses Chrome storage to keep your visit history locally on your device.

## Quick Start

### Install from Chrome Web Store
1. Visit the [Chrome Web Store](https://chrome.google.com/webstore) (Coming Soon).
2. Click **Add to Chrome**.

### Manual Installation
1. Download this repository as a ZIP and extract it.
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the extension folder.

## Overview

This extension is built with Manifest V3 and uses content scripts to dynamically inject highlighting logic into Reddit pages. It stores thread metadata locally using the `chrome.storage` API, ensuring that your data never leaves your device and your privacy is protected.

## FAQ

**Q: Does this work on the "Redesign" of Reddit?**
A: Yes, it is designed to work on both the original old Reddit and the newer redesign layouts.

**Q: Can I change the highlight color?**
A: You can check the extension options to see available customization settings for the UI.

**Q: Does it highlight my own new comments?**
A: It highlights any comments that appear after your previous recorded visit time for that specific thread.

**Q: Will it slow down Reddit?**
A: No, the script only runs when you open a comment thread and finishes its work in milliseconds.

**Q: Does it share my Reddit activity?**
A: No. All thread visit data is stored locally in your browser and is never uploaded to any servers.

## License

MIT License
