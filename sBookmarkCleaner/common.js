// common.js - shared by the popup, options and report pages.

function initI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const message = chrome.i18n.getMessage(el.getAttribute('data-i18n'));
    if (message && el.children.length === 0) el.textContent = message;
  });
}

// Theme: load the saved theme, toggle it, and follow changes from other pages.
chrome.storage.local.get(['theme'], (result) => {
  document.body.setAttribute('data-theme', result.theme || 'dark');
});

// Optional chaining: a missing element must not abort the page script.
document.querySelector('.theme-toggle')?.addEventListener('click', () => {
  const newTheme = document.body.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  document.body.setAttribute('data-theme', newTheme);
  chrome.storage.local.set({ theme: newTheme });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.theme) {
    document.body.setAttribute('data-theme', changes.theme.newValue);
  }
});

document.getElementById('btn-options')?.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});
