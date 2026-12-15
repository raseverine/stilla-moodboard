// Stilla clipper: right-click an image › "Ajouter à Stilla".
// The extension downloads the image itself (sites often forbid other pages from
// doing so), opens the app's "Add to…" page and hands the image over to it.

// Uses the `chrome` API, which Safari also exposes, and no MAIN-world scripts
// (Safari lacks them): window.postMessage reaches the page from the isolated world.
const DEFAULT_APP = 'https://inspiration.biinome.app';

async function appUrl() {
  const { app } = await chrome.storage.sync.get('app');
  return (app || DEFAULT_APP).replace(/\/+$/, '');
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'stilla-add-image', title: 'Ajouter à Stilla', contexts: ['image'] });
});

chrome.action.onClicked.addListener(async () => {
  chrome.tabs.create({ url: (await appUrl()) + '/#/' });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'stilla-add-image' && info.srcUrl) clipImage(info, tab);
});

async function clipImage(info, tab) {
  const clip = { src: info.srcUrl, page: info.pageUrl || tab?.url || '', title: tab?.title || '' };
  try {
    clip.dataUrl = await toDataUrl(info.srcUrl);
  } catch (e) {
    // The app will try the address itself, or keep it as a link.
    console.warn('Stilla: image not downloaded', e);
  }
  const target = await chrome.tabs.create({ url: (await appUrl()) + '/#/clip' });
  handOver(target.id, clip);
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
