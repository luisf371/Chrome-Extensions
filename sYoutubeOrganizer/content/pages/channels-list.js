(function () {
  'use strict';

  const app = globalThis.__SYP_CONTENT__;
  const { state, api, pages } = app;
  // Rows re-render each time more load in; remember what was already sent
  // so each channel is registered once per visit, not once per batch.
  const sentRegistrations = new Map();

  async function initChannelsListPage(gen) {
    sentRegistrations.clear();
    try {
      await api.loadData();
    } catch (error) {
      console.warn('SYO failed to load channels list data', error);
      return;
    }
    if (!state.data || gen !== state.initGeneration) return;
    // Hidden renderers left over from an earlier page must not be picked.
    const getVisibleRenderer = () => Array.from(document.querySelectorAll('ytd-channel-renderer'))
      .find(api.isVisibleElement) || null;
    const el = await api.waitForElement(getVisibleRenderer);
    if (!el || gen !== state.initGeneration) return;
    injectChannelListButtons();
    if (!observeChannelsList(el)) return;
    state.initSucceeded = true;
  }

  function injectChannelListButtons() {
    const renderers = document.querySelectorAll('ytd-channel-renderer');
    renderers.forEach((renderer) => {
      const buttonsDiv = renderer.querySelector('#buttons');
      if (!buttonsDiv) return;

      const channelLink = renderer.querySelector('a.channel-link[href*="/@"]')
        || renderer.querySelector('a.channel-link[href*="/channel/"]');
      if (!channelLink) return;
      const handle = api.extractHandleFromUrl(channelLink.getAttribute('href') || '');
      if (!handle) return;

      const nameEl = renderer.querySelector('ytd-channel-name yt-formatted-string');
      const channelName = nameEl?.textContent?.trim() || handle;

      const subscribeBtn = renderer.querySelector('#subscribe-button');
      if (!subscribeBtn) return;
      // Fail closed: skip rows whose subscription state is undeterminable
      // and drop stale hosts if a re-render left one behind.
      const subscriptionState = api.getSubscriptionState(renderer);
      if (subscriptionState === 'unknown') {
        renderer.querySelectorAll('.syp-host').forEach((el) => el.remove());
        return;
      }

      registerChannelRow(handle, channelName, subscriptionState === 'subscribed');

      const existingHost = renderer.querySelector('.syp-host');
      if (existingHost) {
        // Re-sorting the list reuses rows for other channels: rebind the
        // button so it never shows or assigns the previous channel.
        if (existingHost.dataset.handle !== handle && existingHost.shadowRoot) {
          existingHost.dataset.handle = handle;
          if (state.activeChannelListDropdown?.host === existingHost) state.activeChannelListDropdown = null;
          renderChannelListButton(existingHost.shadowRoot, existingHost, handle, channelName, false);
        }
        return;
      }

      const host = document.createElement('div');
      host.className = 'syp-host';
      host.dataset.handle = handle;
      host.style.cssText = 'all: initial; display: block; margin-top: 6px; position: relative; z-index: 2000;';
      subscribeBtn.appendChild(host);

      const shadow = host.attachShadow({ mode: 'open' });
      renderChannelListButton(shadow, host, handle, channelName, false);
    });
  }

  function registerChannelRow(handle, channelName, subscribed) {
    // A handle-only fallback must not replace a stored real name.
    const name = channelName !== handle ? channelName : null;
    const stored = state.data?.channels?.[handle];
    if (stored && stored.subscribed === subscribed && (name === null || stored.name === name)) return;
    const signature = `${subscribed}|${name}`;
    if (sentRegistrations.get(handle) === signature) return;
    sentRegistrations.set(handle, signature);

    void api.sendMsg({
      type: 'REGISTER_CHANNEL',
      handle,
      ...(name !== null ? { name } : {}),
      subscribed
    }).catch((error) => {
      sentRegistrations.delete(handle);
      console.warn('SYO failed to register channel list channel', error);
    });
  }

  function renderChannelListButton(shadow, host, handle, channelName, isOpen) {
    host.style.zIndex = isOpen ? '9999' : '2000';
    const isDark = document.documentElement.hasAttribute('dark');
    const assignedCount = api.getTopLevelAssignmentCount(handle);

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .syp-qa-trigger {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 8px 16px;
          border-radius: 18px;
          border: none;
          background: ${isDark ? '#272727' : '#f2f2f2'};
          color: ${isDark ? '#f1f1f1' : '#0f0f0f'};
          cursor: pointer;
          font-family: 'Roboto', 'Arial', sans-serif;
          font-size: 14px;
          font-weight: 500;
        }
        .syp-qa-trigger:hover {
          background: ${isDark ? '#3a3a3a' : '#e0e0e0'};
        }
        .syp-qa-trigger .syp-badge {
          background: #4a9eff;
          color: #fff;
          font-size: 11px;
          padding: 1px 6px;
          border-radius: 10px;
          font-weight: 600;
        }
        ${api.getDropdownStyles(isDark)}
      </style>
      <div style="position: relative; display: inline-block;">
        <button class="syp-qa-trigger" id="syp-trigger">
          + Playlist${assignedCount > 0 ? ` <span class="syp-badge">${assignedCount}</span>` : ''}
        </button>
        ${isOpen ? api.renderDropdownHTML(handle) : ''}
      </div>
    `;

    const trigger = shadow.getElementById('syp-trigger');
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();

      if (state.activeChannelListDropdown && state.activeChannelListDropdown.shadow !== shadow) {
        const prev = state.activeChannelListDropdown;
        state.activeChannelListDropdown = null;
        renderChannelListButton(prev.shadow, prev.host, prev.handle, prev.channelName, false);
      }

      const nowOpen = !isOpen;
      state.activeChannelListDropdown = nowOpen ? { shadow, host, handle, channelName } : null;
      renderChannelListButton(shadow, host, handle, channelName, nowOpen);
    });

    if (isOpen) {
      shadow.querySelectorAll('input[data-playlist]').forEach((cb) => {
        cb.addEventListener('change', async () => {
          const playlistId = cb.dataset.playlist;
          const item = cb.closest('.syp-dd-item');
          if (!playlistId || !item) return;

          const getScope = () => host.closest('ytd-channel-renderer');

          if (cb.checked) {
            const subscriptionState = api.getSubscriptionState(getScope());
            if (subscriptionState === 'unknown') {
              api.setPlaylistItemCheckedState(item, playlistId, false);
              cb.checked = false;
              api.showPageToast('Could not determine the subscription state. Reload the page and try again.', 'error');
              return;
            }
            if (subscriptionState === 'unsubscribed') {
              // Revert the optimistic check: the assignment is only saved
              // after the explicit Subscribe & add confirmation succeeds.
              api.setPlaylistItemCheckedState(item, playlistId, false);
              const playlistName = state.data?.playlists?.[playlistId]?.name || 'playlist';
              // The flow survives awaits: abort if SPA cleanup removed this
              // row's host OR YouTube recycled the still-connected renderer
              // for a different channel — otherwise the subscribe click and
              // the saved assignment would hit two different channels.
              const startHandle = handle;
              const isStale = () => {
                if (!host.isConnected) return true;
                const renderer = host.closest('ytd-channel-renderer');
                if (!renderer) return true;
                const link = renderer.querySelector('a.channel-link[href*="/@"]')
                  || renderer.querySelector('a.channel-link[href*="/channel/"]');
                const currentHandle = link
                  ? api.extractHandleFromUrl(link.getAttribute('href') || '')
                  : null;
                return currentHandle !== startHandle;
              };
              const scopedGetScope = () => (isStale() ? null : getScope());
              api.showSubscribeConfirmRow(item, {
                onConfirm: async (confirmButton) => {
                  await api.runSubscribeAndAssign({
                    getScope: scopedGetScope,
                    handle,
                    channelName,
                    playlistId,
                    playlistName,
                    confirmButton,
                    isStale
                  });
                  try {
                    state.data = await api.sendMsg({ type: 'GET_ALL_DATA' });
                    api.buildLookupMaps();
                  } catch (error) {
                    api.handleActionError(error);
                  }
                  if (isStale()) return;
                  state.activeChannelListDropdown = { shadow, host, handle, channelName };
                  renderChannelListButton(shadow, host, handle, channelName, true);
                },
                onCancel: () => {
                  if (isStale()) return;
                  state.activeChannelListDropdown = { shadow, host, handle, channelName };
                  renderChannelListButton(shadow, host, handle, channelName, true);
                }
              });
              return;
            }
          }

          api.setPlaylistItemCheckedState(item, playlistId, cb.checked);

          try {
            await api.sendMsg({
              type: 'ASSIGN_CHANNEL_PLAYLIST',
              handle,
              name: channelName,
              playlistId,
              assign: cb.checked
            });
            state.data = await api.sendMsg({ type: 'GET_ALL_DATA' });
            api.buildLookupMaps();
            state.activeChannelListDropdown = { shadow, host, handle, channelName };
            api.syncPlaylistDropdownState(shadow, handle);
          } catch (error) {
            api.handleActionError(error);
            api.setPlaylistItemCheckedState(item, playlistId, !cb.checked);
          }
        });
      });

      shadow.querySelectorAll('[data-action="manage"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          void api.sendMsg({ type: 'OPEN_OPTIONS' }).catch((error) => api.handleActionError(error));
        });
      });

      api.attachDropdownGroupToggles(shadow);

      api.attachInlineCreateListener(shadow, () => {
        state.activeChannelListDropdown = { shadow, host, handle, channelName };
        renderChannelListButton(shadow, host, handle, channelName, true);
      });

      const closeHandler = (event) => {
        const path = event.composedPath();
        if (path.includes(host)) return;
        api.clearDocumentCloseListener(state.channelListCloseState);
        state.activeChannelListDropdown = null;
        renderChannelListButton(shadow, host, handle, channelName, false);
      };
      api.armDocumentCloseListener(state.channelListCloseState, closeHandler);
    } else if (!state.activeChannelListDropdown) {
      // The close listener is shared by all rows: a closed row must not drop
      // the one that belongs to another row's open dropdown.
      api.clearDocumentCloseListener(state.channelListCloseState);
    }
  }

  function refreshChannelListButtons() {
    document.querySelectorAll('ytd-channel-renderer').forEach((renderer) => {
      const host = renderer.querySelector('.syp-host');
      if (!host || !host.shadowRoot) return;

      const channelLink = renderer.querySelector('a.channel-link[href*="/@"]')
        || renderer.querySelector('a.channel-link[href*="/channel/"]');
      if (!channelLink) return;
      const handle = api.extractHandleFromUrl(channelLink.getAttribute('href') || '');
      if (!handle) return;

      const nameEl = renderer.querySelector('ytd-channel-name yt-formatted-string');
      const channelName = nameEl?.textContent?.trim() || handle;

      const isOpen = state.activeChannelListDropdown?.handle === handle;
      if (isOpen) {
        host.dataset.handle = handle;
        state.activeChannelListDropdown = { shadow: host.shadowRoot, host, handle, channelName };
        api.syncPlaylistDropdownState(host.shadowRoot, handle);
        return;
      }
      // A closed button for the same channel only needs its count updated;
      // rebuilding every row on each change is slow on long lists.
      if (host.dataset.handle === handle) {
        api.updatePlaylistTriggerBadge(host.shadowRoot, handle);
        return;
      }
      host.dataset.handle = handle;
      renderChannelListButton(host.shadowRoot, host, handle, channelName, false);
    });
  }

  // Observes the list that holds the given (visible) channel row, so a stale
  // hidden list from another page is never watched. Returns false when no
  // container is found so init can retry.
  function observeChannelsList(renderer) {
    const sectionList = renderer.closest('ytd-section-list-renderer')
      || renderer.closest('ytd-browse[page-subtype="channels"]');
    const container = sectionList?.querySelector('#contents');
    if (!container) return false;

    state.channelsListObserver = new MutationObserver(() => {
      clearTimeout(state.channelsListDebounceTimer);
      state.channelsListDebounceTimer = setTimeout(() => {
        injectChannelListButtons();
      }, 200);
    });

    state.channelsListObserver.observe(container, { childList: true, subtree: true });
    return true;
  }

  pages.channelsList = {
    init: ({ gen }) => initChannelsListPage(gen),
    refreshChannelListButtons
  };
})();
