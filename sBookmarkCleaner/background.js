// background.js

let scanState = {
  isScanning: false,
  mode: null,      // 'broken' or 'duplicates'
  total: 0,
  currentIndex: 0, // Pointer for resume capability
  broken: [],      // Array of { id, title, url, status, path }
  duplicates: {},  // Object map: url -> Array of { id, title, path }
  lastScanDateBroken: null,
  lastScanDateDuplicates: null
};

// Array of { id, title, url, path } to be checked. Saved once per scan under
// its own 'scanQueue' key: rewriting it with every checkpoint filled storage.
let queue = [];

// Runtime flag to prevent double-processing in the same SW instance
let isProcessing = false;

// Initialization Promise
let stateReadyResolve;
const stateReady = new Promise(resolve => stateReadyResolve = resolve);

// Initialize state from storage
chrome.storage.local.get(['scanState', 'scanQueue'], (result) => {
  try {
    if (result.scanState) {
      // Merge saved state with defaults to ensure new fields exist
      const { queue: legacyQueue, ...savedState } = result.scanState;
      scanState = { ...scanState, ...savedState };
      queue = result.scanQueue || legacyQueue || [];
      // Upgrade from 1.3 and earlier, which kept the queue inside scanState:
      // move it to its own key so a paused scan can still be resumed.
      if (legacyQueue) chrome.storage.local.set({ scanState, scanQueue: queue });

      // If we were scanning, we might want to auto-resume or just reset to paused.
      // For now, let's just load it.
    }
  } catch (e) {
    console.error("Error restoring state:", e);
  } finally {
    stateReadyResolve();
  }
});

// Alarm Listener - acts as a heartbeat
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'scanKeepAlive') {
    // Wait for state to be ready before checking if we should resume
    stateReady.then(() => {
      if (scanState.isScanning && !isProcessing) {
          console.log("Alarm triggered resume.");
          processQueue();
      }
    });
  }
});

// Listen for messages. Every handler waits for the saved state to load: after
// the service worker restarts, acting on the empty defaults would save them
// over the stored scan results.
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  stateReady.then(() => handleMessage(request)).then(sendResponse);
  return true; // Async response
});

async function handleMessage(request) {
  if (request.action === 'startBrokenScan') {
    startScan('broken');
    return { started: true };
  } else if (request.action === 'startDuplicateScan') {
    startScan('duplicates');
    return { started: true };
  } else if (request.action === 'startSort') {
    return { success: await startSort() };
  } else if (request.action === 'resumeScan') {
    resumeScan();
    return { resumed: true };
  } else if (request.action === 'pauseScan') {
    scanState.isScanning = false;
    await chrome.storage.local.set({ scanState });
    return { paused: true };
  } else if (request.action === 'cancelScan') {
    await cancelScan();
    return { cancelled: true };
  } else if (request.action === 'clearReport') {
    await clearReport();
    return { cleared: true };
  } else if (request.action === 'getStatus') {
    return {
      isScanning: scanState.isScanning,
      mode: scanState.mode,
      total: queue.length,
      checked: scanState.currentIndex,
      broken: scanState.broken,
      duplicates: scanState.duplicates,
      lastScanDateBroken: scanState.lastScanDateBroken,
      lastScanDateDuplicates: scanState.lastScanDateDuplicates
    };
  } else if (request.action === 'openReport') {
    chrome.tabs.create({ url: 'report.html' });
  } else if (request.action === 'deleteBookmarks') {
    return deleteBookmarks(request.ids);
  } else if (request.action === 'recheckBookmarks') {
    return recheckBookmarks(request.ids);
  } else if (request.action === 'ignoreBookmarks') {
    await ignoreBookmarks(request.ids);
    return { success: true };
  }
}

// --- Core Scanning Logic ---

async function startSort(scope = null) {
  try {
    // When invoked without an explicit scope (e.g. the manual "Sort Bookmarks"
    // button), honor the user's configured sortScope instead of silently
    // defaulting to 'parent' and ignoring a 'recursive' preference.
    if (scope === null) {
      const settings = await chrome.storage.local.get(['sortScope']);
      scope = settings.sortScope || 'parent';
    }
    const tree = await chrome.bookmarks.getTree();
    // tree[0] is the root. Its children are "Bookmarks Bar", "Other Bookmarks", etc.
    // We usually want to sort the contents of those roots.
    // If scope is 'recursive', we go deep.
    // If scope is 'parent', we only sort the immediate children of the main roots (level 1).
    
    // Actually, tree[0] children are the roots. We iterate them.
    if (tree[0].children) {
      for (const root of tree[0].children) {
        await sortTree(root, scope === 'recursive');
      }
    }
    return true;
  } catch (e) {
    console.error("Sort error:", e);
    return false;
  }
}

async function startScan(mode) {
  // Mark the scan active AND reset per-scan state immediately, so getStatus
  // reflects the new scan right away. Auto-sort (below) can take several
  // seconds; without this the popup polls a stale/idle state, never starts its
  // progress interval, and the scan looks dead.
  scanState.isScanning = true;
  scanState.mode = mode;
  scanState.total = 0;
  scanState.currentIndex = 0;
  queue = [];
  if (mode === 'broken') {
    scanState.broken = [];
    scanState.lastScanDateBroken = null;
  } else if (mode === 'duplicates') {
    scanState.duplicates = {};
    scanState.lastScanDateDuplicates = null;
  }
  await chrome.storage.local.set({ scanState, scanQueue: queue });

  // 1. Get Settings
  const settings = await chrome.storage.local.get(['scanTimeout', 'autoSort', 'sortScope']);
  const timeout = settings.scanTimeout || 5000;
  // Store the resolved timeout (persists across resumes).
  scanState.timeout = timeout;

  try {
    // 2. Build the queue BEFORE auto-sort so `total` is known up front.
    // Auto-sort can take several seconds; without an early total the popup
    // shows a frozen "0 / 0" at 0% the whole time. Sorting only reorders
    // siblings, so the captured ids/urls/paths stay valid regardless of order.
    const tree = await chrome.bookmarks.getTree();
    buildQueue(tree[0]);

    // For broken-link scans only http(s) URLs can be fetched. Drop the rest so
    // `total` reflects what is actually checked — ftp:/file:/chrome:/javascript:
    // bookmarks were previously queued and counted but silently never checked.
    if (mode === 'broken') {
      queue = queue.filter(item => /^https?:\/\//i.test(item.url));
    }

    scanState.total = queue.length;
    await chrome.storage.local.set({ scanState, scanQueue: queue });

    // 3. Create the keep-alive alarm BEFORE the long-running auto-sort, so a
    // service-worker termination mid-sort can still resume the scan.
    chrome.alarms.create('scanKeepAlive', { periodInMinutes: 0.5 });

    // 4. Auto Sort if requested
    if (settings.autoSort) {
      await startSort(settings.sortScope || 'parent');
    }

    // 5. Process Queue
    processQueue();

  } catch (error) {
    console.error("Scan initialization error:", error);
    scanState.isScanning = false;
    await chrome.storage.local.set({ scanState });
    chrome.alarms.clear('scanKeepAlive');
  }
}

function resumeScan() {
  if (isProcessing) return; // Already running locally
  if (scanState.currentIndex >= queue.length) return; // Already done

  scanState.isScanning = true;
  chrome.storage.local.set({ scanState }); 
  
  // Ensure alarm exists
  chrome.alarms.create('scanKeepAlive', { periodInMinutes: 0.5 });
  
  processQueue();
}

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;

  try {
    // Loop from currentIndex to end
    while (scanState.currentIndex < queue.length) {
      if (!scanState.isScanning) break; // Paused/Stopped by user

      const item = queue[scanState.currentIndex];

      if (scanState.mode === 'duplicates') {
        // 1. Check Duplicates (key on a normalized URL so trivial differences
        // such as a trailing slash still group as duplicates).
        const dupKey = normalizeUrl(item.url);
        if (scanState.duplicates[dupKey]) {
          scanState.duplicates[dupKey].push({
            id: item.id,
            title: item.title,
            path: item.path
          });
        } else {
          scanState.duplicates[dupKey] = [{
            id: item.id,
            title: item.title,
            path: item.path
          }];
        }
      } else if (scanState.mode === 'broken') {
        // 2. Check Validity (http/https only)
        if (item.url.startsWith('http')) {
           try {
            // Use stored timeout or default
            const timeout = scanState.timeout || 5000;
            const status = await checkUrl(item.url, timeout);
            // Offline: stop without advancing; the keep-alive alarm retries
            // this item every 30 s until the connection is back.
            if (status === 'Offline') break;
            if (isBroken(status)) {
              scanState.broken.push({
                id: item.id,
                title: item.title,
                url: item.url,
                status: status,
                path: item.path
              });
            }
          } catch (err) {
            scanState.broken.push({
              id: item.id,
              title: item.title,
              url: item.url,
              status: 'DNS Error',
              path: item.path
            });
          }
        }
      }

      // Advance
      scanState.currentIndex++;

      // Checkpoint every 20 items. Duplicate scans never await, so they finish
      // in one go; checkpointing their growing map only cost storage writes.
      if (scanState.mode === 'broken' && scanState.currentIndex % 20 === 0) {
        await chrome.storage.local.set({ scanState });
      }
    }
  } catch (err) {
    console.error("Process Queue Error:", err);
  } finally {
    isProcessing = false;
    
    // If finished
    if (scanState.currentIndex >= queue.length && scanState.isScanning) {
      completeScan();
    } else if (!scanState.isScanning) {
        // Paused manually
        chrome.alarms.clear('scanKeepAlive');
    }
  }
}

async function cancelScan() {
  scanState.isScanning = false;
  queue = [];
  scanState.total = 0;
  scanState.currentIndex = 0;
  scanState.mode = null;
  // We do NOT clear the results found so far, so the user can see them.
  // But we might want to clear them if "Cancel" implies "Abort and discard".
  // However, usually in scanners you want to keep what you found.
  // The 'clearReport' function handles clearing data.

  await chrome.storage.local.set({ scanState, scanQueue: queue });
  chrome.alarms.clear('scanKeepAlive');
}

async function clearReport() {
  scanState.broken = [];
  scanState.duplicates = {};
  scanState.lastScanDateBroken = null;
  scanState.lastScanDateDuplicates = null;
  
  // If scanning, we should probably stop?
  if (scanState.isScanning) {
    await cancelScan();
  }
  
  await chrome.storage.local.set({ scanState });
}

async function completeScan() {
  if (scanState.mode === 'duplicates') {
      // Prune duplicates
      for (const url in scanState.duplicates) {
        if (scanState.duplicates[url].length <= 1) {
          delete scanState.duplicates[url];
        }
      }
      scanState.lastScanDateDuplicates = Date.now();
  } else if (scanState.mode === 'broken') {
      scanState.lastScanDateBroken = Date.now();
  }

  scanState.isScanning = false;
  scanState.mode = null;
  
  await chrome.storage.local.set({ scanState });
  chrome.alarms.clear('scanKeepAlive');
}
// --- Helpers ---

async function sortTree(node, recursive = true) {
  if (node.children) {
    // If it's the root (0), we don't sort it itself, we sort its children (processed in startSort)
    // But here we are passed a node.
    
    const folders = node.children.filter(child => child.children);
    const bookmarks = node.children.filter(child => !child.children);

    folders.sort((a, b) => a.title.localeCompare(b.title));
    bookmarks.sort((a, b) => a.title.localeCompare(b.title));

    const sortedChildren = [...folders, ...bookmarks];
    for (let i = 0; i < sortedChildren.length; i++) {
      const child = sortedChildren[i];
      // Always move into the target position: after the first move, the live
      // index of siblings shifts, so the snapshot's child.index is stale and
      // can no longer be trusted to decide whether a move is needed.
      if (node.id !== '0') {
         await chrome.bookmarks.move(child.id, { index: i, parentId: node.id });
      }
      
      // Recurse only if requested
      if (recursive && child.children) {
        await sortTree(child, true);
      }
    }
  }
}

function buildQueue(node, path = []) {
  if (node.children) {
    const newPath = node.title ? [...path, node.title] : path;
    for (const child of node.children) {
      buildQueue(child, newPath);
    }
  } else if (node.url) {
    queue.push({
      id: node.id,
      title: node.title,
      url: node.url,
      path: path.join(' > ')
    });
  }
}

// Normalize a URL for duplicate detection: lowercase scheme/host (URL does
// this) and ignore a single trailing slash so that e.g. "https://example.com"
// and "https://example.com/" are treated as the same bookmark. Query strings
// and #fragments are kept: web apps route on them (Gmail #inbox vs #label/Work).
function normalizeUrl(url) {
  try {
    const u = new URL(url);
    let path = u.pathname;
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return `${u.protocol}//${u.host}${path}${u.search}${u.hash}`;
  } catch (e) {
    return url;
  }
}

async function checkUrl(url, timeout = 5000) {
  const commonHeaders = {
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache'
  };

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  const fetchOptions = {
    method: 'HEAD',
    redirect: 'follow',
    // Don't attach the user's cookies to liveness probes: it leaks which sites
    // are bookmarked, and an authenticated 200 can mask a publicly-broken link.
    credentials: 'omit',
    headers: commonHeaders,
    signal: controller.signal
  };

  try {
    let response = await fetch(url, fetchOptions);
    clearTimeout(id);
    
    if (response.status === 403 || response.status === 405) {
      // Retry with GET if HEAD fails
      const controller2 = new AbortController();
      const id2 = setTimeout(() => controller2.abort(), timeout);
      response = await fetch(url, { ...fetchOptions, method: 'GET', signal: controller2.signal });
      clearTimeout(id2);
    }
    return response.ok ? 200 : response.status;
  } catch (e) {
    clearTimeout(id);
    // A dropped connection says nothing about the link; the caller retries.
    if (!navigator.onLine) return 'Offline';
    if (e.name === 'AbortError') {
      return 'Timeout';
    }
    return 'DNS Error';
  }
}

// Only definitive failures are listed (and offered for deletion). Auth walls
// (401/403), rate limits (429), server errors (5xx) and timeouts are usually
// temporary or need a login, so those links are treated as alive.
function isBroken(status) {
  return status === 404 || status === 410 || status === 'DNS Error';
}

// --- CRUD Operations ---

async function recheckBookmarks(ids) {
  const results = { fixed: [], stillBroken: [] };
  const itemsToCheck = scanState.broken.filter(b => ids.includes(b.id));
  
  for (const item of itemsToCheck) {
    try {
      const status = await checkUrl(item.url);
      if (status === 200) {
        scanState.broken = scanState.broken.filter(b => b.id !== item.id);
        results.fixed.push(item.id);
      } else {
        if (status !== 'Offline') item.status = status;
        results.stillBroken.push(item.id);
      }
    } catch (err) {
      item.status = 'DNS Error';
      results.stillBroken.push(item.id);
    }
  }
  await chrome.storage.local.set({ scanState });
  return results;
}

async function ignoreBookmarks(ids) {
  scanState.broken = scanState.broken.filter(b => !ids.includes(b.id));
  await chrome.storage.local.set({ scanState });
}

async function deleteBookmarks(ids) {
  const results = { success: [], failed: [] };
  for (const id of ids) {
    try {
      await chrome.bookmarks.remove(id);
      results.success.push(id);
      scanState.broken = scanState.broken.filter(b => b.id !== id);
      
      // Update duplicates
      for (const url in scanState.duplicates) {
        scanState.duplicates[url] = scanState.duplicates[url].filter(d => d.id !== id);
        if (scanState.duplicates[url].length <= 1) delete scanState.duplicates[url];
      }
    } catch (e) {
      results.failed.push(id);
    }
  }
  await chrome.storage.local.set({ scanState });
  return results;
}

chrome.bookmarks.onRemoved.addListener((id) => stateReady.then(() => {
  let stateChanged = false;
  const initialBrokenCount = scanState.broken.length;
  scanState.broken = scanState.broken.filter(b => b.id !== id);
  if (scanState.broken.length !== initialBrokenCount) stateChanged = true;

  for (const url in scanState.duplicates) {
    const initialLen = scanState.duplicates[url].length;
    scanState.duplicates[url] = scanState.duplicates[url].filter(d => d.id !== id);
    if (scanState.duplicates[url].length !== initialLen) {
      stateChanged = true;
      if (scanState.duplicates[url].length <= 1) delete scanState.duplicates[url];
    }
  }
  if (stateChanged) chrome.storage.local.set({ scanState });
}));

// --- Lifecycle Handlers ---

function pauseScanOnRestart() {
  // Wait for init to finish so we have the loaded scanState
  stateReady.then(() => {
    if (scanState.isScanning) {
      console.log("Browser/Extension restart detected. Pausing active scan.");
      // Update global state in memory
      scanState.isScanning = false;
      // Persist to storage
      chrome.storage.local.set({ scanState });
      // Kill the heartbeat (user must manually resume)
      chrome.alarms.clear('scanKeepAlive');
    }
  });
}

chrome.runtime.onStartup.addListener(pauseScanOnRestart);
chrome.runtime.onInstalled.addListener(pauseScanOnRestart);