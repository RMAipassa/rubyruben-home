const http = require('node:http');
const path = require('node:path');
const { readFile, readdir } = require('node:fs/promises');

const port = Number(process.env.PORT || 3333);
const publicDirectory = path.join(__dirname, 'public');
const ampInstancesDirectory = process.env.AMP_INSTANCES_DIRECTORY || 'C:\\AMPDatastore\\Instances';
const publicAddresses = {
  cobblemon01: 'cobblemon.rubyruben.nl',
};
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function parseKeyValueFile(contents) {
  return Object.fromEntries(contents.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith('#') || !line.includes('=')) return [];
    const separator = line.indexOf('=');
    return [[line.slice(0, separator), line.slice(separator + 1)]];
  }));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function renderServers(servers) {
  if (servers.length === 0) return '<p class="note">No AMP game instances found.</p>';
  return servers.map((server) => {
    const address = server.publicAddress;
    const description = address ? `Public address ready${server.port ? ` · local port ${server.port}` : ''}` : `Local-only${server.port ? ` · local port ${server.port}` : ''}`;
    return `<article class="server-card">
      <div class="online"><i></i>${address ? 'PUBLIC' : 'LOCAL ONLY'}</div>
      <div class="server-copy"><span>${escapeHtml(server.game)}</span><h3>${escapeHtml(server.name)}</h3><p>${escapeHtml(description)}</p></div>
      <div class="connect">${address ? `<code>${escapeHtml(address)}</code>` : '<span class="pending">PUBLIC TUNNEL NOT CONFIGURED</span>'}</div>
    </article>`;
  }).join('');
}

async function discoverServers() {
  const instances = await readdir(ampInstancesDirectory, { withFileTypes: true });
  const servers = await Promise.all(instances.filter((entry) => entry.isDirectory()).map(async (entry) => {
    const instanceDirectory = path.join(ampInstancesDirectory, entry.name);
    const config = parseKeyValueFile(await readFile(path.join(instanceDirectory, 'AMPConfig.conf'), 'utf8'));
    const module = config['AMP.AppModule'];
    if (!module || module === 'ADSModule') return null;

    const moduleConfig = parseKeyValueFile(await readFile(path.join(instanceDirectory, `${module}.kvp`), 'utf8'));
    const isMinecraft = module === 'MinecraftModule';
    const displayName = config['AMP.FriendlyName'] || entry.name;
    const gameName = isMinecraft ? 'Minecraft Java' : moduleConfig['App.DisplayName'] || module;
    const gamePort = isMinecraft ? moduleConfig['Minecraft.PortNumber'] : moduleConfig['App.PrimaryApplicationPortRef'] ? JSON.parse(moduleConfig['App.Ports'] || '[]').find((portInfo) => portInfo.Ref === moduleConfig['App.PrimaryApplicationPortRef'])?.Port : null;

    return {
      id: entry.name,
      name: displayName,
      game: gameName,
      port: gamePort || null,
      publicAddress: publicAddresses[entry.name] || null,
    };
  }));

  return servers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

http.createServer(async (request, response) => {
  const requestPath = new URL(request.url, `http://${request.headers.host}`).pathname;
  if (requestPath === '/api/servers') {
    try {
      const servers = await discoverServers();
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(servers));
    } catch (error) {
      console.error('Unable to discover AMP servers:', error.message);
      response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Unable to read AMP server configuration.' }));
    }
    return;
  }

  if (requestPath === '/') {
    try {
      const [template, servers] = await Promise.all([
        readFile(path.join(publicDirectory, 'index.html'), 'utf8'),
        discoverServers(),
      ]);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(template.replace('<!-- SERVER_LIST -->', renderServers(servers)));
    } catch (error) {
      console.error('Unable to render portal:', error.message);
      response.writeHead(500).end('Unable to load the home portal.');
    }
    return;
  }

  const relativePath = requestPath.replace(/^\/+/, '');
  const filePath = path.resolve(publicDirectory, relativePath);

  if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const file = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    response.end(file);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Ruby Ruben home is listening on http://localhost:${port}`);
});
