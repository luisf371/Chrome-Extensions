# Changelog

## [0.7] - Unreleased

### Changed & Improved
- **Adding a channel by hand**: the options page now asks for the channel's @handle or youtube.com/@handle link, and no longer accepts a channel ID or /channel/ link, because those channels never showed up in the subscriptions feed.
- **Long lists**: the subscriptions feed and the channels list update faster when you follow many channels.

### Fixed
- **Playlist assignments in the subscriptions feed**: channels now match even when the @handle uses different capital letters, so their videos show up under the right playlist.
- **Channels assigned from a /channel/ page**: these now appear in the subscriptions feed. Channels saved this way before are moved to their @handle, with their playlists kept, the next time you visit them.
- **Channels list page**: scrolling no longer re-saves every channel each time more rows load.
- **Channels list sorting**: after you change the sort order, each row's "+ Playlist" button now shows and changes the playlists of the channel in that row, not the one that was there before.
- **Import with Merge**: a channel whose @handle differs only in capital letters from one you already have is now combined with it instead of being listed twice.
