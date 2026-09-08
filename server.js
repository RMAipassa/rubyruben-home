const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { mkdir, readFile, readdir, writeFile } = require('node:fs/promises');
const readline = require('node:readline/promises');

const port = Number(process.env.PORT || 3333);
const publicDirectory = path.join(__dirname, 'public');
const ampInstancesDirectory = process.env.AMP_INSTANCES_DIRECTORY || 'C:\\AMPDatastore\\Instances';
const dataDirectory = process.env.RUBYRUBEN_HOME_DATA || path.join(process.env.ProgramData || __dirname, 'rubyruben-home');
const addressesPath = path.join(dataDirectory, 'public-addresses.json');
const adminPasswordPath = path.join(dataDirectory, 'admin-password.json');
const defaultPublicAddresses = {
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

async function getPublicAddresses() {
  try {
    return JSON.parse(await readFile(addressesPath, 'utf8'));
  } catch {
    return defaultPublicAddresses;
  }
}

async function savePublicAddresses(addresses) {
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(addressesPath, `${JSON.stringify(addresses, null, 2)}\n`, 'utf8');
}

async function isAdmin(request) {
  try {
    const credentials = request.headers.authorization;
    if (!credentials?.startsWith('Basic ')) return false;
    const decoded = Buffer.from(credentials.slice(6), 'base64').toString('utf8');
    const password = decoded.slice(decoded.indexOf(':') + 1);
    const stored = JSON.parse(await readFile(adminPasswordPath, 'utf8'));
    const candidate = crypto.scryptSync(password || '', stored.salt, 64);
    return crypto.timingSafeEqual(candidate, Buffer.from(stored.hash, 'hex'));
  } catch {
    return false;
  }
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}

async function setAdminPassword() {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const password = await prompt.question('New portal admin password: ');
  prompt.close();
  if (password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(adminPasswordPath, `${JSON.stringify({ salt, hash })}\n`, 'utf8');
  console.log('Portal admin password saved.');
}

async function discoverServers() {
  const publicAddresses = await getPublicAddresses();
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

if (process.argv[2] === 'set-admin-password') {
  setAdminPassword().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  http.createServer(async (request, response) => {
    const requestPath = new URL(request.url, `http://${request.headers.host}`).pathname;
    if (requestPath === '/admin' || requestPath === '/api/admin/servers') {
      if (!await isAdmin(request)) {
        response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Ruby Ruben admin", charset="UTF-8"' }).end('Authentication required.');
        return;
      }
      if (requestPath === '/admin') {
        const page = await readFile(path.join(publicDirectory, 'admin.html'));
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page);
        return;
      }
      if (request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(await discoverServers()));
        return;
      }
      if (request.method === 'PUT') {
        const updates = await readJson(request);
        const addresses = await getPublicAddresses();
        for (const [id, address] of Object.entries(updates)) {
          if (typeof address === 'string' && address.trim()) addresses[id] = address.trim();
          else delete addresses[id];
        }
        await savePublicAddresses(addresses);
        response.writeHead(204).end();
        return;
      }
      response.writeHead(405).end();
      return;
    }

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
    if (relativePath === 'admin.html') {
      response.writeHead(404).end('Not found');
      return;
    }
    if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    try {
      const file = await readFile(filePath);
      response.writeHead(200, { 'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      response.end(file);
    } catch {
      response.writeHead(404).end('Not found');
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`Ruby Ruben home is listening on http://localhost:${port}`);
  });
}
