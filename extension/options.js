const input = document.getElementById('app');
chrome.storage.sync.get('app').then(({ app }) => { input.value = app || 'https://inspiration.biinome.app'; });
document.getElementById('save').addEventListener('click', async () => {
  await chrome.storage.sync.set({ app: input.value.trim() });
  document.getElementById('msg').textContent = 'Enregistré.';
});
