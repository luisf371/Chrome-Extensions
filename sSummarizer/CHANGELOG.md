# Changelog

## [2.1] - 2026-12-08

### Added

- **Clickable YouTube timestamps**: Time references like `[03:45]` or `(3:45)` in YouTube summaries now appear as clickable chips that jump the video player to that moment.
- **Per-provider saved credentials**: Each AI provider now saves its own API key and model separately, so switching between providers keeps your existing credentials and model intact.
- **Keyboard shortcut**: Summarize the active page with `Alt+Shift+S` (`Ctrl+Shift+S` on macOS), customizable in Chrome's extension shortcuts settings.
- **Local summary history**: Saves the last 25 page summaries locally by URL so reopening or refreshing a page shows the saved summary with a **Refresh** button and a **Clear History** option in Settings.
- **15-second YouTube timestamp grouping**: Groups YouTube transcript timestamps into 15-second blocks by default to lower token usage, with a **Group Timestamps (Every 15s)** toggle under YouTube settings to switch back to per-line timestamps.

### Changed & Improved

- **First-run setup check**: Summarizing without an API key now immediately shows a setup card with an **Open Settings** button instead of scraping the page first.

### Fixed

- **YouTube-only timestamp instructions**: Timestamp prompt instructions are no longer sent when summarizing non-YouTube pages.
- **Default command on selection**: Right-clicking selected text to summarize now applies your starred default slash command, matching toolbar-icon clicks.
- **Clean YouTube stop**: Stopping a YouTube summary during caption lookup no longer opens YouTube's transcript panel or waits two seconds.
- **Consistent Reddit comment limit**: Reddit **Max Comments** now consistently supports `1-500` across Settings, help text, and extraction.
