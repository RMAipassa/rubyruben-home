const serverList = document.querySelector('.server-list');

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

async function loadServers() {
  try {
    const response = await fetch('/api/servers');
    if (!response.ok) throw new Error('Server discovery failed');
    const servers = await response.json();
    serverList.innerHTML = servers.map((server) => {
      const address = server.publicAddress;
      const description = address ? `Public address ready${server.port ? ` · local port ${server.port}` : ''}` : `Local-only${server.port ? ` · local port ${server.port}` : ''}`;
      return `<article class="server-card">
        <div class="online"><i></i>${address ? 'PUBLIC' : 'LOCAL ONLY'}</div>
        <div class="server-copy"><span>${escapeHtml(server.game)}</span><h3>${escapeHtml(server.name)}</h3><p>${escapeHtml(description)}</p></div>
        <div class="connect">${address ? `<code>${escapeHtml(address)}</code><button type="button" data-address="${escapeHtml(address)}">COPY ADDRESS</button>` : '<span class="pending">PUBLIC TUNNEL NOT CONFIGURED</span>'}</div>
      </article>`;
    }).join('') || '<p class="note">No AMP game instances found.</p>';
  } catch {
    serverList.innerHTML = '<p class="note">Server list is temporarily unavailable.</p>';
  }
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-address]');
  if (!button) return;
  await navigator.clipboard.writeText(button.dataset.address);
  button.textContent = 'COPIED';
  window.setTimeout(() => { button.textContent = 'COPY ADDRESS'; }, 1800);
});

loadServers();
}
