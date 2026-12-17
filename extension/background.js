// Stilla clipper: right-click an image › "Ajouter à Stilla" › a board (or "Nouveau board").
// Everything happens in the background, without opening a tab: the extension downloads
// the image (sites often forbid pages from doing so), uploads it to the Stilla API of the
// Biinome ERP and adds it to the board. The ✓ on the Stilla icon says it worked.
// The API is reached with the person's Stilla session: from an open Stilla tab when there
// is one (always signed in like the page), otherwise straight from the extension.
// Uses the `chrome` API, which Safari also exposes.

const DEFAULT_APP = 'https://inspiration.biinome.app';
const ROOT = 'stilla-add-image';

async function appUrl() {
  const { app } = await chrome.storage.sync.get('app');
  return (app || DEFAULT_APP).replace(/\/+$/, '');
}

// ---- Right-click menu: one entry per board of the signed-in account ----

let building = Promise.resolve();
function buildMenu() {
  building = building.then(async () => {
    const { boards = [], signedOut = false } = await chrome.storage.local.get(['boards', 'signedOut']);
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({ id: ROOT, title: 'Ajouter à Stilla', contexts: ['image'] });
    if (signedOut) {
      chrome.contextMenus.create({ id: 'login', parentId: ROOT, title: 'Se connecter à Stilla…', contexts: ['image'] });
      return;
    }
    for (const b of boards.slice(0, 30)) {
      chrome.contextMenus.create({ id: 'board:' + b.id, parentId: ROOT, title: b.name || 'Sans titre', contexts: ['image'] });
    }
    if (boards.length) chrome.contextMenus.create({ id: 'sep', parentId: ROOT, type: 'separator', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'board:new', parentId: ROOT, title: 'Nouveau board (nom de la page)', contexts: ['image'] });
  }).catch((e) => console.warn('Stilla: menu', e));
  return building;
}

async function setBoards(boards, signedOut = false) {
  const clean = boards.filter((b) => b && typeof b.id === 'string').map((b) => ({ id: b.id, name: String(b.name ?? '') }));
  const old = await chrome.storage.local.get(['boards', 'signedOut']);
  if (JSON.stringify(old.boards) === JSON.stringify(clean) && !!old.signedOut === signedOut) return;
  await chrome.storage.local.set({ boards: clean, signedOut });
  await buildMenu();
}

/** Asks the API for the boards of whoever is signed in. */
async function refreshBoards() {
  try {
    const r = await callApi(listBoards, []);
    if (r.status === 401) await setBoards([], true);
    else if (r.ok) await setBoards(r.boards, false);
  } catch (e) {
    console.warn('Stilla: board list', e);
  }
}

chrome.runtime.onInstalled.addListener(() => buildMenu().then(refreshBoards));
chrome.runtime.onStartup.addListener(() => buildMenu().then(refreshBoards));

chrome.runtime.onMessage.addListener((msg) => {
  // An open Stilla tab tells us its list whenever it changes (new board, renamed, signed in or out).
  if (msg?.type === 'stilla-boards' && Array.isArray(msg.boards)) setBoards(msg.boards, false);
  else if (msg?.type === 'stilla-signed-out') setBoards([], true);
});

// Whenever an app tab loads, follow its board list.
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete' || !tab.url) return;
  const app = await appUrl();
  if (!tab.url.startsWith(app + '/')) return;
  chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (window.__stillaSync) return;
      window.__stillaSync = true;
      window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data) return;
        if (e.data.type === 'stilla-boards') chrome.runtime.sendMessage({ type: 'stilla-boards', boards: e.data.boards });
        else if (e.data.type === 'stilla-signed-out') chrome.runtime.sendMessage({ type: 'stilla-signed-out' });
      });
    },
  }).catch(() => { /* not allowed on this tab */ });
  refreshBoards();
});

// ---- Clipping ----

chrome.action.onClicked.addListener(async () => {
  chrome.tabs.create({ url: (await appUrl()) + '/#/' });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = String(info.menuItemId);
  if (id === 'login') { chrome.tabs.create({ url: (await appUrl()) + '/#/' }); return; }
  if (!info.srcUrl) return;
  if (id.startsWith('board:') && id !== 'board:') clipImage(info, tab, id.slice(6));
});

async function clipImage(info, tab, board) {
  chrome.action.setBadgeText({ text: '…' });
  const clip = { src: info.srcUrl, page: info.pageUrl || tab?.url || '', title: (tab?.title || '').trim() };
  try {
    clip.dataUrl = await toDataUrl(info.srcUrl);
  } catch (e) {
    // Kept as a link to the original image.
    console.warn('Stilla: image not downloaded', e);
  }
  let r;
  try {
    r = await callApi(addToBoard, [clip, board]);
  } catch (e) {
    r = { ok: false, error: String(e) };
  }
  if (r.ok) {
    chrome.action.setBadgeText({ text: '✓' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
    // Open Stilla tabs show the new photo (and the new board) without a reload.
    notifyAppTabs();
    refreshBoards();
  } else if (r.status === 401) {
    chrome.action.setBadgeText({ text: '' });
    await setBoards([], true);
    chrome.tabs.create({ url: (await appUrl()) + '/#/' });
  } else {
    console.warn('Stilla: clip failed', r);
    chrome.action.setBadgeText({ text: '!' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 6000);
  }
}

async function appTabs() {
  const app = await appUrl();
  return (await chrome.tabs.query({})).filter((t) => t.url && t.url.startsWith(app + '/'));
}

async function notifyAppTabs() {
  for (const t of await appTabs()) {
    chrome.scripting.executeScript({
      target: { tabId: t.id },
      func: () => window.postMessage({ type: 'stilla-reload' }, location.origin),
    }).catch(() => {});
  }
}

/**
 * Runs an API function in an open Stilla tab (same origin, signed in like the page);
 * without one, runs it here against the app's address.
 * The functions are self-contained: they are sent to the tab as source code.
 */
async function callApi(fn, args) {
  for (const t of await appTabs()) {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: fn, args: ['', ...args] });
      if (res && res.result) return res.result;
    } catch { /* tab not reachable: try the next, then the background */ }
  }
  return fn(await appUrl(), ...args);
}

async function listBoards(base) {
  const res = await fetch(base + '/stilla/api/boards', { credentials: 'include' });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, boards: (await res.json()).boards.map((b) => ({ id: b.id, name: b.name })) };
}

/** Uploads the image and places it to the right of what is on the board ('new' = a new board named after the page). */
async function addToBoard(base, clip, boardId) {
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const api = async (path, init = {}) => {
    const res = await fetch(base + '/stilla/api' + path, { credentials: 'include', ...init });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'HTTP ' + res.status), { status: res.status });
    return data;
  };
  const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[x % 62]).join('');
  try {
    let blob = null;
    if (clip.dataUrl) blob = await (await fetch(clip.dataUrl)).blob();
    let blobId = clip.src;
    let w = 360, h = 270;
    if (blob) {
      try {
        const bmp = await createImageBitmap(blob);
        w = bmp.width; h = bmp.height;
        bmp.close?.();
      } catch { /* keep the default size */ }
      const form = new FormData();
      form.append('file', blob, 'photo.' + ((blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')));
      blobId = (await api('/photos', { method: 'POST', headers: { 'X-Stilla': '1' }, body: form })).id;
    } else if (/^https?:/.test(clip.src)) {
      // The site would not hand the image over: the Stilla server downloads it instead.
      try { blobId = (await api('/photos/import', json({ url: clip.src }))).id; } catch { /* kept as a link */ }
    }
    const scale = Math.min(1, 360 / Math.max(w, h));
    const size = { w: Math.round(w * scale), h: Math.round(h * scale) };

    const newId = rid(10);
    const item = { id: rid(10), type: 'photo', blobId, ...size, z: 1 };
    let board;
    // Someone may be editing the board right now: on a conflict, take their version and try again.
    for (let attempt = 0; ; attempt++) {
      const { boards } = await api('/boards');
      board = boards.find((b) => b.id === boardId) || (boardId === 'new' ? boards.find((b) => b.id === newId) : null);
      if (!board) {
        if (boardId !== 'new') throw Object.assign(new Error('Board introuvable'), { status: 404 });
        board = { id: newId, name: (clip.title || 'Nouveau board').slice(0, 60), items: [], share_token: null, share_mode: 'comment', version: null };
      }
      const shapes = board.items.filter((i) => typeof i.x === 'number' && typeof i.w === 'number' && i.id !== item.id);
      item.x = shapes.length ? Math.round(Math.max(...shapes.map((s) => s.x + s.w)) + 40) : 200;
      item.y = shapes.length ? Math.round(Math.min(...shapes.map((s) => s.y))) : 200;
      item.z = Math.max(0, ...shapes.map((s) => s.z || 0)) + 1;
      try {
        await api('/boards/save', json({
          id: board.id, name: board.name, items: [...board.items.filter((i) => i.id !== item.id), item],
          share_token: board.share_token, share_mode: board.share_mode, updated_at: new Date().toISOString(),
          base_version: board.version ?? null,
        }));
        break;
      } catch (e) {
        if (e.status !== 409 || attempt >= 3) throw e;
      }
    }
    return { ok: true, board: board.name };
  } catch (e) {
    return { ok: false, status: e.status || 0, error: String(e.message || e) };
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
