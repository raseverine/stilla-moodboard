// Stilla clipper: right-click an image › "Ajouter à Stilla" › a board (or "Nouveau board…").
// The extension downloads the image itself (sites often forbid other pages from
// doing so), opens the app's "Add to…" page and hands the image over to it.
// Uses the `chrome` API, which Safari also exposes, and no MAIN-world scripts
// (Safari lacks them): window.postMessage reaches the page from the isolated world.

const DEFAULT_APP = 'https://inspiration.biinome.app';
const ROOT = 'stilla-add-image';

async function appUrl() {
  const { app } = await chrome.storage.sync.get('app');
  return (app || DEFAULT_APP).replace(/\/+$/, '');
}

// ---- Right-click menu: one entry per board, kept in sync with the app ----

let building = Promise.resolve();
function buildMenu() {
  building = building.then(async () => {
    const { boards = [] } = await chrome.storage.local.get('boards');
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({ id: ROOT, title: 'Ajouter à Stilla', contexts: ['image'] });
    for (const b of boards.slice(0, 30)) {
      chrome.contextMenus.create({ id: 'board:' + b.id, parentId: ROOT, title: b.name || 'Sans titre', contexts: ['image'] });
    }
    if (boards.length) chrome.contextMenus.create({ id: 'sep', parentId: ROOT, type: 'separator', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'board:new', parentId: ROOT, title: 'Nouveau board…', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'board:', parentId: ROOT, title: boards.length ? 'Choisir dans Stilla…' : 'Choisir un board…', contexts: ['image'] });
  }).catch((e) => console.warn('Stilla: menu', e));
  return building;
}

chrome.runtime.onInstalled.addListener(buildMenu);
chrome.runtime.onStartup.addListener(buildMenu);

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'stilla-boards' && Array.isArray(msg.boards)) {
    const boards = msg.boards.filter((b) => b && typeof b.id === 'string').map((b) => ({ id: b.id, name: String(b.name ?? '') }));
    chrome.storage.local.get('boards').then(({ boards: old }) => {
      if (JSON.stringify(old) !== JSON.stringify(boards)) chrome.storage.local.set({ boards }).then(buildMenu);
    });
  } else if (msg?.type === 'stilla-clip-done' && sender.tab) {
    done(sender.tab.id, true);
  } else if (msg?.type === 'stilla-clip-error' && sender.tab) {
    done(sender.tab.id, false);
  }
});

// Whenever an app tab loads, read its board list (and follow later changes).
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete' || !tab.url) return;
  const app = await appUrl();
  if (!tab.url.startsWith(app + '/')) return;
  chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (window.__stillaSync) return;
      window.__stillaSync = true;
      const send = (boards) => chrome.runtime.sendMessage({ type: 'stilla-boards', boards });
      try {
        const saved = localStorage.getItem('stilla-boards');
        if (saved) send(JSON.parse(saved));
      } catch { /* ignore */ }
      window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data) return;
        const t = e.data.type;
        if (t === 'stilla-boards') send(e.data.boards);
        else if (t === 'stilla-clip-done' || t === 'stilla-clip-error') chrome.runtime.sendMessage({ type: t });
      });
    },
  }).catch(() => { /* not allowed on this tab */ });
});

// ---- Clipping ----

chrome.action.onClicked.addListener(async () => {
  chrome.tabs.create({ url: (await appUrl()) + '/#/' });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (!info.srcUrl) return;
  if (id === ROOT) clipImage(info, tab, '');
  else if (id.startsWith('board:')) clipImage(info, tab, id.slice(6));
});

/** Tabs adding to a known board open in the background; they come forward if something goes wrong. */
const pending = new Map();

async function clipImage(info, tab, board = '') {
  const clip = { src: info.srcUrl, page: info.pageUrl || tab?.url || '', title: tab?.title || '' };
  try {
    clip.dataUrl = await toDataUrl(info.srcUrl);
  } catch (e) {
    // The app will try the address itself, or keep it as a link.
    console.warn('Stilla: image not downloaded', e);
  }
  const direct = board && board !== 'new';
  const url = (await appUrl()) + '/#/clip' + (board ? '?board=' + encodeURIComponent(board) : '');
  const target = await chrome.tabs.create({ url, active: !direct, ...(tab?.index != null ? { index: tab.index + 1 } : {}) });
  if (direct) {
    chrome.action.setBadgeText({ text: '…' });
    // Not signed in, or slow: show the tab after a while.
    pending.set(target.id, setTimeout(() => done(target.id, false), 15000));
  }
  handOver(target.id, clip);
}

function done(tabId, ok) {
  if (!pending.has(tabId)) return;
  clearTimeout(pending.get(tabId));
  pending.delete(tabId);
  if (ok) {
    chrome.action.setBadgeText({ text: '✓' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
  } else {
    chrome.action.setBadgeText({ text: '' });
    chrome.tabs.update(tabId, { active: true }).catch(() => {});
  }
}

async function toDataUrl(url) {
  if (url.startsWith('data:')) return url;
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) throw new Error('not an image: ' + blob.type);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(bin)}`;
}

/** Waits for the app tab to load, then gives it the image through window.postMessage. */
function handOver(tabId, clip) {
  const onUpdated = (id, change) => {
    if (id !== tabId || change.status !== 'complete') return;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.scripting.executeScript({
      target: { tabId },
      args: [clip],
      func: (clip) => {
        const send = () => window.postMessage({ type: 'stilla-clip', ...clip }, location.origin);
        // The page asks for it once its "Add to…" screen is ready; answer every time.
        window.addEventListener('message', (e) => {
          if (e.source === window && e.data && e.data.type === 'stilla-clip-ready') send();
        });
        send();
      },
    });
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
}
