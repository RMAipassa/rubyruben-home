const form = document.querySelector('#servers');
const notice = document.querySelector('#notice');

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

async function loadServers() {
  const response = await fetch('/api/admin/servers');
  const servers = await response.json();
  form.innerHTML = servers.map((server) => `<label><span><strong>${escapeHtml(server.name)}</strong><small>${escapeHtml(server.game)}${server.port ? ` · local port ${server.port}` : ''}</small></span><input name="${escapeHtml(server.id)}" value="${escapeHtml(server.publicAddress || '')}" placeholder="Public address, for example ark.rubyruben.nl"></label>`).join('');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const updates = Object.fromEntries(new FormData(form));
  const response = await fetch('/api/admin/servers', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updates) });
  notice.textContent = response.ok ? 'Saved. The public portal is updated.' : 'Unable to save addresses.';
});

loadServers().catch(() => { form.innerHTML = '<p>Unable to read AMP servers.</p>'; });
