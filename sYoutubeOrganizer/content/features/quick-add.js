(function () {
  'use strict';

  const app = globalThis.__SYP_CONTENT__;
  const { state, api } = app;

  api.getDropdownStyles = function getDropdownStyles(isDark) {
    const bg = isDark ? '#1a1a1e' : '#f8f8fa';
    const borderC = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
    const txt = isDark ? '#e4e4e8' : '#1a1a1e';
    const txtSub = isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.38)';
    const hoverBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
    const shadow = isDark
      ? '0 8px 40px rgba(0,0,0,0.55), 0 2px 8px rgba(0,0,0,0.3)'
      : '0 8px 40px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)';

    return `
      @keyframes syp-dd-in {
        from { opacity: 0; transform: scale(0.96) translateY(-6px); }
        to { opacity: 1; transform: scale(1) translateY(0); }
      }
      .syp-dropdown {
        position: absolute;
        top: calc(100% + 8px);
        left: 0;
        width: 272px;
        background: ${bg};
        backdrop-filter: blur(16px) saturate(140%);
        -webkit-backdrop-filter: blur(16px) saturate(140%);
        border: 1px solid ${borderC};
        border-radius: 14px;
        box-shadow: ${shadow};
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
        font-size: 13px;
        color: ${txt};
        overflow: hidden;
        z-index: 9999;
        animation: syp-dd-in 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        transform-origin: top left;
      }
      .syp-dd-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px 8px;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: ${txtSub};
      }
      .syp-dd-add-btn {
        width: 20px;
        height: 20px;
        border: 1.5px solid ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'};
        border-radius: 6px;
        background: transparent;
        color: ${txtSub};
        font-size: 14px;
        line-height: 1;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
        padding: 0;
      }
      .syp-dd-add-btn:hover {
        border-color: ${isDark ? '#6ab4ff' : '#2568c4'};
        color: ${isDark ? '#6ab4ff' : '#2568c4'};
        background: ${isDark ? 'rgba(74,158,255,0.08)' : 'rgba(37,104,196,0.06)'};
      }
      .syp-dd-add-btn:active { opacity: 0.7; }
      .syp-dd-list {
        max-height: 220px;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'} transparent;
        padding: 0 6px;
      }
      .syp-dd-list::-webkit-scrollbar { width: 4px; }
      .syp-dd-list::-webkit-scrollbar-track { background: transparent; }
      .syp-dd-list::-webkit-scrollbar-thumb {
        background: ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'};
        border-radius: 4px;
      }
      .syp-dd-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 7px 10px;
        border-radius: 8px;
        cursor: pointer;
        transition: background 0.12s ease;
        position: relative;
      }
      .syp-dd-item[hidden] { display: none; }
      .syp-dd-item:hover {
        background: ${hoverBg};
      }
      .syp-dd-item input[type="checkbox"] {
        position: absolute;
        opacity: 0;
        width: 0;
        height: 0;
        pointer-events: none;
      }
      .syp-dd-check {
        width: 18px;
        height: 18px;
        border-radius: 6px;
        border: 1.5px solid ${isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.2)'};
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
      }
      .syp-dd-item input:focus-visible + .syp-dd-check {
        outline: 2px solid #4a9eff;
        outline-offset: 2px;
      }
      .syp-dd-check svg {
        width: 10px;
        height: 10px;
        opacity: 0;
        transform: scale(0.5);
        transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
      }
      .syp-dd-item.checked .syp-dd-check {
        border-color: transparent;
      }
      .syp-dd-item.checked .syp-dd-check svg {
        opacity: 1;
        transform: scale(1);
      }
      .syp-dd-color {
        width: 3px;
        height: 18px;
        border-radius: 2px;
        flex-shrink: 0;
        opacity: 0.7;
        transition: opacity 0.15s, height 0.15s;
      }
      .syp-dd-item:hover .syp-dd-color,
      .syp-dd-item.checked .syp-dd-color {
        opacity: 1;
      }
      .syp-dd-name {
        flex: 1;
        font-size: 13px;
        font-weight: 450;
        letter-spacing: -0.01em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .syp-dd-group-row {
        display: flex;
        align-items: center;
        margin: 2px 0;
      }
      .syp-dd-group-row > .syp-dd-item {
        flex: 0 1 auto;
        min-width: 0;
        margin: 0;
      }
      .syp-dd-group-toggle {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 7px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        cursor: pointer;
        color: ${txtSub};
        font: inherit;
        transition: background 0.12s ease, color 0.12s ease;
      }
      .syp-dd-group-toggle:hover,
      .syp-dd-group-toggle:focus-visible {
        background: ${hoverBg};
        color: ${txt};
        outline: none;
      }
      .syp-dd-group-caret {
        display: grid;
        place-items: center;
        flex-shrink: 0;
        transition: transform 0.15s ease;
      }
      .syp-dd-group-caret svg {
        width: 10px;
        height: 10px;
      }
      .syp-dd-group-caret.open {
        transform: rotate(90deg);
      }
      .syp-dd-group-count {
        font-size: 10px;
        opacity: 0.7;
      }
      .syp-dd-item--sub {
        margin-left: 14px;
      }
      .syp-dd-item--confirm {
        cursor: default;
        justify-content: flex-end;
      }
      .syp-dd-confirm-btn {
        border: none;
        border-radius: 6px;
        background: #cc0000;
        color: #fff;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        padding: 5px 10px;
        cursor: pointer;
        flex-shrink: 0;
      }
      .syp-dd-confirm-btn:disabled {
        opacity: 0.6;
        cursor: default;
      }
      .syp-dd-confirm-cancel {
        border: none;
        background: transparent;
        color: ${txtSub};
        cursor: pointer;
        font-size: 13px;
        padding: 5px 6px;
        flex-shrink: 0;
      }
      .syp-dd-inline-input {
        flex: 1;
        min-width: 0;
        padding: 0;
        border: none;
        background: transparent;
        color: ${txt};
        font-family: inherit;
        font-size: 13px;
        font-weight: 450;
        letter-spacing: -0.01em;
        outline: none;
        caret-color: ${isDark ? '#6ab4ff' : '#2568c4'};
      }
      .syp-dd-inline-input::placeholder {
        color: ${txtSub};
      }
      .syp-dd-sep {
        height: 1px;
        background: ${borderC};
        margin: 6px 16px;
      }
      .syp-dd-empty {
        padding: 20px 16px;
        color: ${txtSub};
        font-size: 12px;
        text-align: center;
        line-height: 1.5;
      }
      .syp-dd-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 16px;
        cursor: pointer;
        color: ${txtSub};
        font-size: 12px;
        font-weight: 500;
        transition: color 0.12s;
      }
      .syp-dd-footer:hover {
        color: ${txt};
      }
      .syp-dd-footer svg {
        width: 14px;
        height: 14px;
        transition: transform 0.15s ease;
      }
      .syp-dd-footer:hover svg {
        transform: translateX(2px);
      }
    `;
  };

  api.renderDropdownHTML = function renderDropdownHTML(handle) {
    if (!state.data) return '';
    const playlistsByOrder = Object.values(state.data.playlists || {}).sort((a, b) => a.order - b.order);
    const assignments = api.getChannelAssignments(handle);

    const checkSvg = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5L4.2 7.5L8 3"/></svg>';
    const arrowSvg = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l5 4-5 4"/></svg>';

    // Checkboxes always represent direct assignments. The caret beside a
    // parent only expands its subgroup rows.
    const renderItem = (pl, isSub = false, groupId = '', hidden = false) => {
      const isChecked = assignments.includes(pl.id);
      return `<label class="syp-dd-item${isChecked ? ' checked' : ''}${isSub ? ' syp-dd-item--sub' : ''}"${groupId ? ` data-group-child="${groupId}"` : ''}${hidden ? ' hidden' : ''}>
        <input type="checkbox" data-playlist="${pl.id}" ${isChecked ? 'checked' : ''}>
        <span class="syp-dd-check" style="${isChecked ? `background:${pl.color}; border-color:transparent;` : ''}">${checkSvg}</span>
        <span class="syp-dd-color" style="background:${pl.color}"></span>
        <span class="syp-dd-name">${api.escapeHtml(pl.name)}</span>
      </label>`;
    };

    let listHtml = '';
    if (playlistsByOrder.length === 0) {
      listHtml += '<div class="syp-dd-empty">No playlists yet.<br>Hit + to create one.</div>';
    }
    for (const pl of playlistsByOrder) {
      if (pl.parentId) continue;
      const children = playlistsByOrder.filter((candidate) => candidate.parentId === pl.id);
      if (children.length === 0) {
        listHtml += renderItem(pl);
        continue;
      }
      // Groups collapse by default, but the parent assignment remains visible.
      const isOpen = state.quickAddExpandedGroups.has(pl.id);
      listHtml += `<div class="syp-dd-group-row">
        ${renderItem(pl)}
        <button type="button" class="syp-dd-group-toggle" data-group-toggle="${pl.id}" aria-expanded="${isOpen}" aria-label="${isOpen ? 'Hide' : 'Show'} subgroups for ${api.escapeHtml(pl.name)}">
          <span class="syp-dd-group-caret${isOpen ? ' open' : ''}">${arrowSvg}</span>
          <span class="syp-dd-group-count">${children.length}</span>
        </button>
      </div>`;
      for (const child of children) {
        listHtml += renderItem(child, true, pl.id, !isOpen);
      }
    }

    let html = '<div class="syp-dropdown">';
    html += '<div class="syp-dd-header"><span>Playlists</span><button class="syp-dd-add-btn" data-action="add-inline" title="New playlist">+</button></div>';
    html += '<div class="syp-dd-list">';
    html += listHtml;
    html += '</div>';

    html += '<div class="syp-dd-sep"></div>';
    html += `<div class="syp-dd-footer" data-action="manage">Manage playlists ${arrowSvg}</div>`;
    html += '</div>';
    return html;
  };

  // --- Subscription-aware assignment ---
  //
  // Assigning a playlist on a channel the user is not subscribed to must be
  // an explicit "Subscribe & add" action, never a silent side effect: click
  // YouTube's native control, wait for it to confirm the subscription, and
  // only then save the assignment.

  api.getQuickAddSubscriptionScope = function getQuickAddSubscriptionScope() {
    if (state.currentPage === 'channel') {
      const actionsContainer = app.pages.channel?.getVisibleChannelActionsContainer?.(state.quickAddHandle);
      return actionsContainer ? app.pages.channel.getChannelHeaderScope(actionsContainer) : null;
    }
    if (state.currentPage === 'video') {
      return app.pages.video?.getVisibleVideoSubscribeButton?.() || null;
    }
    return null;
  };

  // Swaps a dropdown row for an explicit confirmation row. The replacement
  // is a div (not a label) so clicking its buttons cannot toggle the hidden
  // checkbox and re-enter the change handler.
  api.showSubscribeConfirmRow = function showSubscribeConfirmRow(item, { onConfirm, onCancel }) {
    if (!item || !item.isConnected) {
      onCancel();
      return;
    }

    const confirmRow = document.createElement('div');
    confirmRow.className = 'syp-dd-item syp-dd-item--confirm';
    confirmRow.innerHTML = `
      <button type="button" class="syp-dd-confirm-btn">Subscribe &amp; Add</button>
      <button type="button" class="syp-dd-confirm-cancel" title="Cancel">&#10005;</button>
    `;
    item.replaceWith(confirmRow);

    confirmRow.querySelector('.syp-dd-confirm-btn').addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onConfirm(confirmRow.querySelector('.syp-dd-confirm-btn'));
    });
    confirmRow.querySelector('.syp-dd-confirm-cancel').addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    });
  };

  // Runs the subscribe-then-assign sequence. Resolves true only when the
  // subscription was confirmed AND the assignment was saved. `isStale` must
  // guard every step: the initiating handle is retained across awaits, so a
  // navigation away from the page must abort polling and rerendering rather
  // than read the new page's subscription control.
  api.runSubscribeAndAssign = async function runSubscribeAndAssign({
    getScope, handle, channelName, playlistId, playlistName, confirmButton, isStale
  }) {
    const stale = () => (typeof isStale === 'function' ? isStale() : false);
    if (stale()) return false;

    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.textContent = 'Subscribing...';
    }

    if (!api.triggerSubscribeControl(getScope())) {
      if (!stale()) {
        api.showPageToast('Could not find the YouTube subscribe button. Nothing was changed.', 'error');
      }
      return false;
    }

    const confirmed = await api.awaitSubscriptionState(getScope, 'subscribed', { isStale: stale });
    if (!confirmed) {
      if (!stale()) {
        api.showPageToast(`YouTube did not confirm the subscription. "${playlistName}" was not changed.`, 'error');
      }
      return false;
    }

    try {
      try {
        await api.sendMsg({ type: 'REGISTER_CHANNEL', handle, name: channelName, subscribed: true });
      } catch (error) {
        console.warn('SYO failed to record confirmed subscription state', error);
      }
      await api.sendMsg({
        type: 'ASSIGN_CHANNEL_PLAYLIST',
        handle,
        name: channelName,
        playlistId,
        assign: true
      });
      if (!stale()) {
        api.showPageToast(`Subscribed and added to ${playlistName}`, 'success');
      }
      return true;
    } catch (error) {
      // The subscription itself succeeded; only the local save failed.
      api.handleActionError(error, 'Subscribed, but saving the playlist assignment failed.');
      return false;
    }
  };

  // Collapsible group headers in the dropdown. `rerender` is the owning
  // surface's full re-render (the dropdown is rebuilt from state).
  api.attachDropdownGroupToggles = function attachDropdownGroupToggles(shadowRoot) {
    if (!shadowRoot) return;
    shadowRoot.querySelectorAll('[data-group-toggle]').forEach((el) => {
      const activate = () => {
        const id = el.dataset.groupToggle;
        const expanded = state.quickAddExpandedGroups;
        const isOpen = !expanded.has(id);
        if (isOpen) expanded.add(id);
        else expanded.delete(id);
        el.setAttribute('aria-expanded', String(isOpen));
        const label = el.getAttribute('aria-label');
        if (label) el.setAttribute('aria-label', label.replace(/^(Show|Hide)/, isOpen ? 'Hide' : 'Show'));
        el.querySelector('.syp-dd-group-caret')?.classList.toggle('open', isOpen);
        shadowRoot.querySelectorAll('[data-group-child]').forEach((row) => {
          if (row.dataset.groupChild === id) row.hidden = !isOpen;
        });
      };
      el.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        activate();
      });
    });
  };

  api.setPlaylistItemCheckedState = function setPlaylistItemCheckedState(item, playlistId, isChecked) {
    if (!item) return;

    const input = item.querySelector('input[data-playlist]');
    if (input) input.checked = isChecked;

    item.classList.toggle('checked', isChecked);

    const check = item.querySelector('.syp-dd-check');
    if (!check) return;

    const playlist = state.data?.playlists?.[playlistId];
    check.style.background = isChecked && playlist?.color ? playlist.color : '';
    check.style.borderColor = isChecked ? 'transparent' : '';
  };

  // @handles match case-insensitively, so a stored '@foo' covers '@Foo'.
  api.getChannelAssignments = function getChannelAssignments(handle) {
    const channelPlaylists = state.data?.channelPlaylists || {};
    return channelPlaylists[globalThis.SYPSharedCore.findStoredHandleKey(channelPlaylists, handle)] || [];
  };

  api.getTopLevelAssignmentCount = function getTopLevelAssignmentCount(handle) {
    const playlists = state.data?.playlists || {};
    const familyIds = new Set();
    for (const playlistId of api.getChannelAssignments(handle)) {
      const playlist = playlists[playlistId];
      if (!playlist) continue;
      familyIds.add(playlist.parentId && playlists[playlist.parentId] ? playlist.parentId : playlistId);
    }
    return familyIds.size;
  };

  api.updatePlaylistTriggerBadge = function updatePlaylistTriggerBadge(shadowRoot, handle) {
    const trigger = shadowRoot?.getElementById?.('syp-trigger');
    if (!trigger) return;

    trigger.textContent = '+ Playlist';

    const assignedCount = api.getTopLevelAssignmentCount(handle);
    if (assignedCount <= 0) return;

    trigger.append(document.createTextNode(' '));
    const badge = document.createElement('span');
    badge.className = 'syp-badge';
    badge.textContent = String(assignedCount);
    trigger.appendChild(badge);
  };

  api.syncPlaylistDropdownState = function syncPlaylistDropdownState(shadowRoot, handle) {
    if (!shadowRoot) return;

    api.updatePlaylistTriggerBadge(shadowRoot, handle);

    const assignments = new Set(api.getChannelAssignments(handle));
    shadowRoot.querySelectorAll('input[data-playlist]').forEach((cb) => {
      const playlistId = cb.dataset.playlist;
      if (!playlistId) return;
      api.setPlaylistItemCheckedState(cb.closest('.syp-dd-item'), playlistId, assignments.has(playlistId));
    });
  };

  api.attachInlineCreateListener = function attachInlineCreateListener(shadowRoot, onCreated) {
    const addBtn = shadowRoot.querySelector('[data-action="add-inline"]');
    if (!addBtn) return;
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const list = shadowRoot.querySelector('.syp-dd-list');
      if (!list || list.querySelector('.syp-dd-inline-input')) return;

      const empty = list.querySelector('.syp-dd-empty');
      if (empty) empty.style.display = 'none';

      const colors = ['#4a9eff', '#5cb85c', '#f39c12', '#d9534f', '#8e44ad', '#1abc9c', '#e74c3c', '#3498db'];
      const color = colors[Math.floor(Math.random() * colors.length)];

      const row = document.createElement('div');
      row.className = 'syp-dd-item';
      row.innerHTML = `
        <span class="syp-dd-check" style="border-color:transparent; background:${color};">
          <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0;"><path d="M2 5.5L4.2 7.5L8 3"/></svg>
        </span>
        <span class="syp-dd-color" style="background:${color}; opacity:1;"></span>
        <input type="text" class="syp-dd-inline-input" placeholder="Playlist name..." autofocus>
      `;
      list.appendChild(row);

      const input = row.querySelector('input');
      input.focus();
      list.scrollTop = list.scrollHeight;

      let settled = false;

      const commit = async () => {
        if (settled) return;
        const name = input.value.trim();
        if (!name) {
          discard();
          return;
        }
        settled = true;
        try {
          await api.sendMsg({ type: 'CREATE_PLAYLIST', name, color });
          state.data = await api.sendMsg({ type: 'GET_ALL_DATA' });
          api.buildLookupMaps();
          onCreated();
        } catch (error) {
          settled = false;
          api.handleActionError(error, 'Could not create the playlist.');
        }
      };

      const discard = () => {
        if (settled) return;
        settled = true;
        row.remove();
        const emptyEl = list.querySelector('.syp-dd-empty');
        if (emptyEl && list.children.length <= 1) emptyEl.style.display = '';
      };

      // The shadow root is open, so typing here would otherwise reach
      // YouTube's document-level hotkeys (mute, fullscreen, seek, ...).
      ['keypress', 'keyup'].forEach((type) => {
        input.addEventListener(type, (event) => event.stopPropagation());
      });
      input.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          void commit();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          discard();
        }
      });
      input.addEventListener('blur', () => {
        setTimeout(discard, 120);
      });
    });
  };

  api.attachDropdownListeners = function attachDropdownListeners(handle, channelName) {
    if (!state.quickAddShadow) return;

    state.quickAddShadow.querySelectorAll('input[data-playlist]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const playlistId = cb.dataset.playlist;
        const item = cb.closest('.syp-dd-item');
        if (!playlistId || !item) return;

        if (cb.checked) {
          const subscriptionState = api.getSubscriptionState(api.getQuickAddSubscriptionScope());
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
            // Everything below survives awaits, so pin the initiating
            // navigation context: a SPA navigation mid-flow must abort
            // polling and rerendering instead of acting on the new page.
            // The URL and handle checks matter because the router's cleanup
            // (which bumps initGeneration) is debounced by 80ms with a
            // 500ms poll fallback — the live scope lookup could otherwise
            // resolve the NEXT page's subscribe control inside that window.
            // Host identity only guards rendering: YouTube legitimately
            // replaces the channel header after a successful subscription.
            const startGen = state.initGeneration;
            const startShadow = state.quickAddShadow;
            const startHandle = handle;
            const startHost = state.quickAddHost;
            const startUrl = window.location.href;
            const isActionStale = () => (
              startGen !== state.initGeneration ||
              state.quickAddHandle !== startHandle ||
              window.location.href !== startUrl
            );
            const isUiStale = () => (
              isActionStale() ||
              state.quickAddShadow !== startShadow ||
              !startHost?.isConnected
            );
            const scopedGetScope = () => (
              isActionStale() ? null : api.getQuickAddSubscriptionScope()
            );
            api.showSubscribeConfirmRow(item, {
              onConfirm: async (confirmButton) => {
                await api.runSubscribeAndAssign({
                  getScope: scopedGetScope,
                  handle: startHandle,
                  channelName,
                  playlistId,
                  playlistName,
                  confirmButton,
                  isStale: isActionStale
                });
                try {
                  state.data = await api.sendMsg({ type: 'GET_ALL_DATA' });
                  api.buildLookupMaps();
                } catch (error) {
                  api.handleActionError(error);
                }
                // Never render the old channel's UI into a replaced Shadow
                // DOM; the new page owns it now.
                if (isUiStale()) return;
                api.renderQuickAddButton(handle, channelName);
              },
              onCancel: () => {
                if (!isUiStale()) api.renderQuickAddButton(handle, channelName);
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
          api.syncPlaylistDropdownState(state.quickAddShadow, handle);
        } catch (error) {
          api.handleActionError(error);
          api.setPlaylistItemCheckedState(item, playlistId, !cb.checked);
        }
      });
    });

    state.quickAddShadow.querySelectorAll('[data-action="manage"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void api.sendMsg({ type: 'OPEN_OPTIONS' }).catch((error) => api.handleActionError(error));
      });
    });

    api.attachDropdownGroupToggles(state.quickAddShadow);

    api.attachInlineCreateListener(state.quickAddShadow, () => {
      api.renderQuickAddButton(handle, channelName);
    });
  };

  api.renderQuickAddButton = function renderQuickAddButton(handle, channelName) {
    if (!state.quickAddShadow) return;
    if (state.quickAddHost) state.quickAddHost.style.zIndex = state.quickAddOpen ? '9999' : '2000';
    const isDark = document.documentElement.hasAttribute('dark');
    // When the page measured a native sibling button, match its height so
    // the trigger aligns with YouTube's own controls.
    const triggerHeight = Number.isFinite(state.quickAddTriggerHeightPx)
      ? `height: ${state.quickAddTriggerHeightPx}px;`
      : '';

    state.quickAddShadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .syp-qa-trigger {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 8px 16px;
          ${triggerHeight}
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
        <button class="syp-qa-trigger" id="syp-trigger">+ Playlist${(() => {
          const count = api.getTopLevelAssignmentCount(handle);
          return count > 0 ? ` <span class="syp-badge">${count}</span>` : '';
        })()}</button>
        ${state.quickAddOpen ? api.renderDropdownHTML(handle) : ''}
      </div>
    `;

    const trigger = state.quickAddShadow.getElementById('syp-trigger');
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      state.quickAddOpen = !state.quickAddOpen;
      api.renderQuickAddButton(handle, channelName);
    });

    if (state.quickAddOpen) {
      api.attachDropdownListeners(handle, channelName);

      const closeHandler = (event) => {
        const path = event.composedPath();
        if (path.includes(state.quickAddHost)) return;
        api.clearDocumentCloseListener(state.quickAddCloseState);
        state.quickAddOpen = false;
        api.renderQuickAddButton(handle, channelName);
      };
      api.armDocumentCloseListener(state.quickAddCloseState, closeHandler);
    } else {
      api.clearDocumentCloseListener(state.quickAddCloseState);
    }
  };

  api.getQuickAddChannelName = function getQuickAddChannelName() {
    if (!state.quickAddHandle) return null;

    if (state.currentPage === 'channel') {
      const actionsContainer = app.pages.channel?.getVisibleChannelActionsContainer?.(state.quickAddHandle);
      if (actionsContainer) {
        return app.pages.channel?.getChannelPageName?.(actionsContainer, state.quickAddHandle) || state.quickAddHandle;
      }
    }

    if (state.currentPage === 'video') {
      return app.pages.video?.getCurrentChannelName?.() || state.quickAddHandle;
    }

    return state.quickAddHandle;
  };

  api.scheduleQuickAddRefresh = function scheduleQuickAddRefresh() {
    if (!state.quickAddHandle || !state.quickAddShadow || !state.quickAddHost?.isConnected) return;
    clearTimeout(state.quickAddRefreshTimer);
    state.quickAddRefreshTimer = setTimeout(() => {
      state.quickAddRefreshTimer = null;
      api.updateQuickAddState();
    }, 150);
  };

  api.updateQuickAddState = function updateQuickAddState() {
    if (!state.quickAddHandle || !state.quickAddShadow || !state.quickAddHost?.isConnected) return;

    if (state.quickAddOpen && state.quickAddShadow.querySelector('.syp-dropdown')) {
      api.syncPlaylistDropdownState(state.quickAddShadow, state.quickAddHandle);
      return;
    }

    const name = api.getQuickAddChannelName();
    api.renderQuickAddButton(state.quickAddHandle, name || state.quickAddHandle);
  };
})();
