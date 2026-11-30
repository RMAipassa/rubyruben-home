const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { mkdir, readFile, readdir, rename, rm, writeFile } = require('node:fs/promises');
const readline = require('node:readline/promises');

const port = Number(process.env.PORT || 3333);
const publicDirectory = path.join(__dirname, 'public');
const ampInstancesDirectory = process.env.AMP_INSTANCES_DIRECTORY || 'C:\\AMPDatastore\\Instances';
const dataDirectory = process.env.RUBYRUBEN_HOME_DATA || path.join(process.env.ProgramData || __dirname, 'rubyruben-home');
const addressesPath = path.join(dataDirectory, 'public-addresses.json');
const projectSettingsPath = path.join(dataDirectory, 'project-settings.json');
const adminPasswordPath = path.join(dataDirectory, 'admin-password.json');
const ampCredentialsPath = path.join(dataDirectory, 'amp-credentials.json');
const defaultPublicAddresses = {
  cobblemon01: 'cobblemon.rubyruben.nl',
};
const defaultProjectUrls = {
  Daymark01: 'https://daymark.rubyruben.nl',
  'quietleaf-service01': 'https://quietleaf.rubyruben.nl',
  tcgscanner01: 'https://tcg.rubyruben.nl',
};
const appRunnerNames = new Set(['Node.js App Runner', 'Python App Runner']);
const builtInProjects = [
  { id: 'f1', name: 'F1 Predictions', url: 'https://f1.rubyruben.nl', color: '#e43f32', description: 'Friends leagues, race picks, and the championship chase.' },
  { id: 'darts', name: 'Dartcounter', url: 'https://darts.rubyruben.nl', color: '#16885e', description: 'Run matches, join a lobby, and keep the scoreboard moving.' },
];
const projectColorPattern = /^#[0-9a-f]{6}$/i;
const maxProjectDescriptionLength = 200;
let projectSettingsWrite = Promise.resolve();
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
    const description = `${server.status}${address ? ' · public address ready' : ' · local-only'}${server.port ? ` · local port ${server.port}` : ''}`;
    return `<article class="server-card">
      <div class="online status-${server.status.toLowerCase().replaceAll(' ', '-')}"><i></i>${escapeHtml(server.status)}</div>
      <div class="server-copy"><span>${escapeHtml(server.game)}</span><h3>${escapeHtml(server.name)}</h3><p>${escapeHtml(description)}</p></div>
      <div class="connect">${address ? `<code>${escapeHtml(address)}</code>` : '<span class="pending">PUBLIC TUNNEL NOT CONFIGURED</span>'}</div>
    </article>`;
  }).join('');
}

function getProjectUrl(address) {
  try {
    const url = new URL(address);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

function getProjects(instances, settings) {
  const ampProjects = instances.filter((instance) => instance.isProject).map((instance) => {
    const url = getProjectUrl(instance.publicAddress);
    return {
      id: instance.id,
      name: instance.name,
      url,
      color: '#4ed8da',
      description: url ? instance.game : 'Public website unavailable',
    };
  });
  return [...builtInProjects, ...ampProjects].map((project) => {
    const saved = settings[project.id];
    return {
      ...project,
      color: typeof saved?.color === 'string' && projectColorPattern.test(saved.color) ? saved.color : project.color,
      description: typeof saved?.description === 'string' ? saved.description : project.description,
    };
  });
}

function getProjectTextColor(color) {
  const channels = color.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16) / 255);
  const [red, green, blue] = channels.map((channel) => (
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ));
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance >= 0.179 ? '#000' : '#fff';
}

function renderProjects(projects) {
  return projects.map((project, index) => {
    const isBuiltIn = index < builtInProjects.length;
    const card = `class="project${isBuiltIn ? '' : ' project-amp'}" style="--project-color:${project.color};--project-text:${getProjectTextColor(project.color)}"`;
    const number = isBuiltIn ? `<span>${String(index + 1).padStart(2, '0')}</span>` : '';
    const description = project.description ? `<small>${escapeHtml(project.description)}</small>` : '';
    const copy = `${number}<div><strong>${escapeHtml(project.name)}</strong>${description}</div>`;
    return project.url
      ? `<a ${card} href="${escapeHtml(project.url)}">${copy}<b aria-hidden="true">&nearr;</b></a>`
      : `<article ${card}>${copy}</article>`;
  }).join('');
}

async function getProjectSettings() {
  try {
    return JSON.parse(await readFile(projectSettingsPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function saveProjectSettings(updates) {
  const save = projectSettingsWrite.then(async () => {
    const settings = { ...await getProjectSettings(), ...updates };
    await mkdir(dataDirectory, { recursive: true });
    const temporaryPath = `${projectSettingsPath}.${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
      await rename(temporaryPath, projectSettingsPath);
    } finally {
      await rm(temporaryPath, { force: true });
    }
  });
  projectSettingsWrite = save.catch(() => {});
  return save;
}

async function getPublicAddresses() {
  try {
    return { ...defaultProjectUrls, ...JSON.parse(await readFile(addressesPath, 'utf8')) };
  } catch {
    return { ...defaultProjectUrls, ...defaultPublicAddresses };
  }
}

async function savePublicAddresses(addresses) {
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(addressesPath, `${JSON.stringify(addresses, null, 2)}\n`, 'utf8');
}

async function getAmpCredentials() {
  return JSON.parse(await readFile(ampCredentialsPath, 'utf8'));
}

async function getAmpStatuses() {
  try {
    const credentials = await getAmpCredentials();
    const loginResponse = await fetch('http://127.0.0.1:8080/API/Core/Login', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: credentials.username, password: credentials.password, token: '', rememberMe: false }),
    });
    const token = loginResponse.headers.get('authorization');
    if (!token) throw new Error('AMP login did not return a session token.');

    const instancesResponse = await fetch('http://127.0.0.1:8080/API/ADSModule/GetInstances', {
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: token, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const groups = await instancesResponse.json();
    const stateNames = { 0: 'Idle', 20: 'Running', 50: 'Sleeping', 60: 'Idle' };
    return new Map(groups.flatMap((group) => group.AvailableInstances || []).map((instance) => [
      instance.InstanceName,
      instance.Running ? (stateNames[instance.AppState] || 'Offline') : 'Offline',
    ]));
  } catch (error) {
    console.error('Unable to read AMP instance statuses:', error.message);
    return new Map();
  }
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

async function setAmpCredentials() {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const username = await prompt.question('AMP admin username: ');
  const password = await prompt.question('AMP admin password: ');
  prompt.close();
  if (!username || !password) throw new Error('AMP username and password are required.');
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(ampCredentialsPath, `${JSON.stringify({ username, password })}\n`, 'utf8');
  console.log('AMP credentials saved.');
}

async function discoverServers() {
  const [publicAddresses, ampStatuses] = await Promise.all([getPublicAddresses(), getAmpStatuses()]);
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
    const isProject = module === 'GenericModule' && appRunnerNames.has(gameName);
    const gamePort = isMinecraft ? moduleConfig['Minecraft.PortNumber'] : moduleConfig['App.PrimaryApplicationPortRef'] ? JSON.parse(moduleConfig['App.Ports'] || '[]').find((portInfo) => portInfo.Ref === moduleConfig['App.PrimaryApplicationPortRef'])?.Port : null;

    return {
      id: entry.name,
      name: displayName,
      game: gameName,
      ...(isProject ? { isProject: true } : {}),
      port: gamePort || null,
      publicAddress: publicAddresses[entry.name] || null,
      status: ampStatuses.get(entry.name) || 'Unavailable',
    };
  }));

  return servers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

const setupCommands = {
  'set-admin-password': setAdminPassword,
  'set-amp-credentials': setAmpCredentials,
};

if (setupCommands[process.argv[2]]) {
  setupCommands[process.argv[2]]().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  http.createServer(async (request, response) => {
    const requestPath = new URL(request.url, `http://${request.headers.host}`).pathname;
    if (requestPath === '/admin' || requestPath === '/api/admin/servers' || requestPath === '/api/admin/projects') {
      if (!await isAdmin(request)) {
        response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Ruby Ruben admin", charset="UTF-8"' }).end('Authentication required.');
        return;
      }
      if (requestPath === '/admin') {
        const page = await readFile(path.join(publicDirectory, 'admin.html'));
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page);
        return;
      }
      if (requestPath === '/api/admin/projects') {
        try {
          if (request.method === 'GET') {
            const [instances, settings] = await Promise.all([discoverServers(), getProjectSettings()]);
            const projects = getProjects(instances, settings);
            response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(projects));
            return;
          }
          if (request.method === 'PUT') {
            const updates = await readJson(request).catch(() => null);
            if (!updates || typeof updates !== 'object' || Array.isArray(updates) || Object.entries(updates).some(([id, project]) =>
              !/^[a-z0-9_-]+$/i.test(id) || typeof project?.color !== 'string' || !projectColorPattern.test(project.color) ||
              typeof project.description !== 'string' || project.description.length > maxProjectDescriptionLength
            )) {
              response.writeHead(400).end('Provide a color and a description of up to 200 characters for each project.');
              return;
            }
            await saveProjectSettings(updates);
            response.writeHead(204).end();
            return;
          }
          response.writeHead(405, { Allow: 'GET, PUT' }).end();
        } catch (error) {
          console.error('Unable to manage project settings:', error.message);
          response.writeHead(500).end('Unable to manage project settings.');
        }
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
          else if (Object.hasOwn(defaultProjectUrls, id)) addresses[id] = null;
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
        response.end(JSON.stringify(servers.filter((server) => !server.isProject)));
      } catch (error) {
        console.error('Unable to discover AMP servers:', error.message);
        response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: 'Unable to read AMP server configuration.' }));
      }
      return;
    }

    if (requestPath === '/') {
      try {
        const [template, servers, settings] = await Promise.all([
          readFile(path.join(publicDirectory, 'index.html'), 'utf8'),
          discoverServers(),
          getProjectSettings(),
        ]);
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end(template
          .replace('<!-- PROJECT_LIST -->', () => renderProjects(getProjects(servers, settings)))
          .replace('<!-- SERVER_LIST -->', () => renderServers(servers.filter((server) => !server.isProject))));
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
