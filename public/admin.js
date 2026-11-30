const form = document.querySelector('#servers');
const notice = document.querySelector('#notice');
const projectsForm = document.querySelector('#projects');
const saveProjectsButton = document.querySelector('#save-projects');
const projectNotice = document.querySelector('#project-notice');
let projects = [];

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

async function loadServers() {
  const response = await fetch('/api/admin/servers');
  const servers = await response.json();
  form.innerHTML = servers.map((server) => {
    const placeholder = server.isProject ? 'https://example.rubyruben.nl' : 'ark.rubyruben.nl';
    return `<label><span><strong>${escapeHtml(server.name)}</strong><small>${escapeHtml(server.game)}${server.port ? ` · local port ${server.port}` : ''}</small></span><input name="${escapeHtml(server.id)}" value="${escapeHtml(server.publicAddress || '')}" placeholder="${placeholder}"></label>`;
  }).join('');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const updates = Object.fromEntries(new FormData(form));
  const response = await fetch('/api/admin/servers', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updates) });
  notice.textContent = response.ok ? 'Saved. The public portal is updated.' : 'Unable to save addresses.';
});

loadServers().catch(() => { form.innerHTML = '<p>Unable to read AMP servers.</p>'; });

async function loadProjects() {
  const response = await fetch('/api/admin/projects');
  if (!response.ok) throw new Error('Unable to load project cards.');
  projects = await response.json();
  projectsForm.innerHTML = projects.map((project) => {
    const id = escapeHtml(project.id);
    return `<fieldset>
      <legend>${escapeHtml(project.name)}</legend>
      <label>Background color <input type="color" name="${id}-color" value="${escapeHtml(project.color)}"></label>
      <label>Description <input name="${id}-description" value="${escapeHtml(project.description)}" maxlength="200"></label>
    </fieldset>`;
  }).join('');
  saveProjectsButton.disabled = false;
}

projectsForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(projectsForm);
  const updates = Object.fromEntries(projects.flatMap((project) => {
    const color = data.get(`${project.id}-color`);
    const description = data.get(`${project.id}-description`);
    if (color === project.color && description === project.description) return [];
    return [[project.id, { color, description }]];
  }));
  if (Object.keys(updates).length === 0) {
    projectNotice.textContent = 'No changes to save.';
    return;
  }
  saveProjectsButton.disabled = true;
  try {
    const response = await fetch('/api/admin/projects', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (response.ok) {
      projects = projects.map((project) => ({ ...project, ...updates[project.id] }));
    }
    projectNotice.textContent = response.ok ? 'Project cards updated.' : await response.text();
  } catch {
    projectNotice.textContent = 'Unable to save project cards.';
  } finally {
    saveProjectsButton.disabled = false;
  }
});

loadProjects().catch(() => { projectsForm.textContent = 'Unable to load project cards.'; });
