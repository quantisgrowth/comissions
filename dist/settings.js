let mySettings=null,photoDraft=null;
async function loadPersonalSettings() {
  const person = currentUser;
  try {
    const data = await api('settings-load');
    if (person === currentUser && activeSettingsSection() === 'profile') {
      mySettings = data;
      render();
    }
  } catch (error) {
    if (person === currentUser && activeSettingsSection() === 'profile') {
      personalSettingsError = error.message;
      render();
    }
  }
}

function personalSettingsContent() {
  const d = mySettings;
  if (!d) return `<h1 tabindex="-1">Meu perfil</h1>${personalSettingsError
    ? `<p role="alert">${esc(personalSettingsError)}</p>${btn('Tentar novamente',"openSettingsSection('profile')")}`
    : '<p role="status">Carregando perfil…</p>'}`;
  const p = d.profile || {}, jobs = (d.jobs || []).filter(j => j.active || j.id === p.job_title_id);
  return `<h1 tabindex="-1">Meu perfil</h1>${!d.ready?'<div class="notice">O cadastro pessoal aguarda a execução do SQL de configurações no Supabase. A alteração de senha já está disponível.</div>':''}<div class="settings-layout"><section class="settings-details"><form id="personalSettingsForm"><div class="formgrid">${field('full_name','Nome completo',p.full_name||user().name,'text','required maxlength="180"')}${field('cpf','CPF',p.cpf||'','text','maxlength="14" inputmode="numeric"')}${field('contact_email','E-mail de contato',p.contact_email||'','email','maxlength="254"')}${field('phone','Telefone / WhatsApp',p.phone||'','tel','maxlength="30"')}${select('job_title_id','Cargo',[['','Não informado'],...jobs.map(j=>[j.id,j.name+(j.active?'':' (inativo)')])],p.job_title_id||'')}</div><h3>Dados para recebimento</h3><div class="formgrid">${[['bank_name','Banco'],['bank_agency','Agência'],['bank_account','Conta com dígito'],['bank_holder','Titular da conta'],['pix_key','Chave Pix']].map(([key,label])=>field(key,label,p[key]||'','text','maxlength="180"')).join('')}</div><p class="small">O cargo descreve sua função. As empresas e permissões são definidas pelo administrador.</p> ${d.ready?'<div class="actions"><button type="submit" class="btn">Salvar perfil</button></div>':''}</form></section><section class="settings-account"><h3>Foto de perfil</h3><img id="profilePhoto" src="${esc(d.photo||'')}" alt="Sua foto" ${d.photo?'':'hidden'} class="profile-photo"><p class="small photo-intro">JPG ou PNG · até 2 MB. Recomendado: imagem quadrada de pelo menos 512 × 512 px. O recorte será salvo em 512 × 512 px.</p>${d.ready?'<label class="photo-select">Selecionar foto<input type="file" id="photoInput" accept="image/jpeg,image/png" onchange="prepareMyPhoto(this.files[0])"></label><div id="photoEditor" hidden><h3>Recortar foto</h3><canvas id="photoCanvas" width="512" height="512" aria-label="Prévia do recorte da foto"></canvas><label>Zoom<input id="photoZoom" type="range" min="1" max="3" value="1" step="0.01" oninput="paintPhotoCrop()"></label><label>Posição horizontal<input id="photoX" type="range" min="0" max="100" value="50" oninput="paintPhotoCrop()"></label><label>Posição vertical<input id="photoY" type="range" min="0" max="100" value="50" oninput="paintPhotoCrop()"></label><p id="photoDimensions" class="small"></p><div class="actions"><button type="button" class="btn secondary" onclick="cancelPhotoCrop()">Cancelar recorte</button><button type="button" class="btn" id="savePhoto" onclick="saveMyPhoto()">Salvar e confirmar foto</button></div></div><p id="photoFeedback" role="status" aria-live="polite"></p>':''}<div class="settings-access"><h3>Acesso</h3><p>E-mail de acesso: <strong>${esc(d.loginEmail||user().email)}</strong></p><p class="small">O e-mail de contato não altera o login. Para trocar o e-mail de acesso, solicite ao administrador.</p><div class="actions">${isAdmin()?btn('Gerenciar cargos','openJobSettings()',true):''}${btn('Alterar senha','openPasswordSettings()',true)}</div></div></section></div>`;
}

async function savePersonalSettings(event) {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const fields = new FormData(event.currentTarget);
    const keys = ['full_name','cpf','contact_email','phone','job_title_id','bank_name','bank_agency','bank_account','bank_holder','pix_key'];
    await api('settings-save', {profile:Object.fromEntries(keys.map(key => [key, fields.get(key) || '']))});
    if (activeSettingsSection() !== 'profile') return;
    const refreshed = await api('load');
    if (activeSettingsSection() !== 'profile') return;
    const previous = {page, company};
    applyCloudResult(refreshed, false);
    page = previous.page;
    company = previous.company;
    await loadPersonalSettings();
    toast('Dados pessoais atualizados.');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}
async function prepareMyPhoto(file){if(!file)return;try{if(!['image/jpeg','image/png'].includes(file.type)||file.size>2097152||!file.size)throw Error('Envie JPG ou PNG de até 2 MB.');const editor=document.getElementById('photoEditor');const image=await createImageBitmap(file);if(!editor?.isConnected){image.close();return;}if(photoDraft?.image)photoDraft.image.close();photoDraft={image};document.getElementById('photoEditor').hidden=false;document.getElementById('photoZoom').value=1;document.getElementById('photoX').value=50;document.getElementById('photoY').value=50;document.getElementById('photoDimensions').textContent=`Original: ${image.width} × ${image.height} px · ${(file.size/1024).toFixed(0)} KB. Ajuste o recorte e confirme para salvar.`;document.getElementById('photoFeedback').textContent='Foto selecionada. Ainda não foi salva.';paintPhotoCrop();}catch(e){toast(e.message);}}
function photoCropRect(width,height,zoom,x,y){const side=Math.min(width,height)/Math.max(1,Math.min(3,zoom));return {side,x:(width-side)*Math.max(0,Math.min(100,x))/100,y:(height-side)*Math.max(0,Math.min(100,y))/100};}
function paintPhotoCrop(){if(!photoDraft)return;const image=photoDraft.image,rect=photoCropRect(image.width,image.height,Number(document.getElementById('photoZoom').value),Number(document.getElementById('photoX').value),Number(document.getElementById('photoY').value));const canvas=document.getElementById('photoCanvas'),context=canvas.getContext('2d');context.clearRect(0,0,512,512);context.drawImage(image,rect.x,rect.y,rect.side,rect.side,0,0,512,512);}
function cancelPhotoCrop(){if(photoDraft?.saving)return;if(photoDraft?.image)photoDraft.image.close();photoDraft=null;document.getElementById('photoEditor').hidden=true;document.getElementById('photoInput').value='';document.getElementById('photoFeedback').textContent='Recorte cancelado. Sua foto foi mantida.';}
async function saveMyPhoto(){if(!photoDraft||photoDraft.saving)return;const draft=photoDraft,button=document.getElementById('savePhoto'),feedback=document.getElementById('photoFeedback');draft.saving=true;const editor=button.closest('.settings-content'),lockedButtons=Array.from(editor.querySelectorAll('button')),input=editor.querySelector('#photoInput'),canvas=editor.querySelector('#photoCanvas');lockedButtons.forEach(b=>b.disabled=true);button.disabled=true;input.disabled=true;try{const file=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));if(!file)throw Error('Não foi possível preparar a foto.');feedback.textContent='Salvando foto…';const upload=await api('photo-begin',{contentType:file.type,size:file.size});const response=await fetch(upload.url,{method:'PUT',headers:{'Content-Type':file.type,'x-upsert':'false'},body:file});if(!response.ok)throw Error('Não foi possível enviar a foto. Tente novamente.');await api('photo-finish');const refreshed=await api('settings-load');if(editor.isConnected){mySettings.photo=refreshed.photo;const image=editor.querySelector('#profilePhoto');image.src=refreshed.photo;image.hidden=false;draft.saving=false;cancelPhotoCrop();feedback.textContent='Foto salva e confirmada.';}}catch(e){feedback.textContent=e.message;}finally{draft.saving=false;if(!editor.isConnected&&photoDraft===draft){draft.image.close();photoDraft=null;}lockedButtons.forEach(b=>b.disabled=false);input.disabled=false;}}
async function openJobSettings(){if(!isAdmin())return;try{const d=await api('settings-load');if(!d.ready)return toast('Execute o SQL de configurações primeiro.');show(`<h2>Cargos da equipe</h2><p>Disponíveis para seleção nas configurações pessoais.</p><ul>${d.jobs.map(j=>`<li style="margin:12px 0">${esc(j.name)} · ${j.active?'Ativo':'Inativo'} ${btn(j.active?'Desativar':'Ativar',`toggleJob('${actionId(j.id)}',${!j.active})`,true)}</li>`).join('')||'<li>Nenhum cargo cadastrado.</li>'}</ul><form>${field('name','Novo cargo','','text','required minlength="2" maxlength="100"')}${actions()}</form>`,async f=>{await api('job-save',{name:f.get('name')});await openJobSettings();});}catch(e){toast(e.message);}}
async function toggleJob(id,active){const job=mySettings?.jobs?.find(j=>j.id===id);try{const d=await api('settings-load'),j=d.jobs.find(j=>j.id===id);if(!j)throw Error('Cargo não encontrado.');await api('job-save',{id,name:j.name,active});await openJobSettings();}catch(e){toast(e.message);}}
function openPasswordSettings(){show(`<h2>Alterar senha</h2><form>${field('currentPassword','Senha atual','','password','required autocomplete="current-password"')}${field('newPassword','Nova senha','','password','required minlength="12" maxlength="128" autocomplete="new-password"')}${field('confirmPassword','Confirmar nova senha','','password','required minlength="12" maxlength="128" autocomplete="new-password"')}<p class="small">Use pelo menos 12 caracteres. A senha é enviada somente ao serviço de autenticação.</p>${actions()}</form>`,async f=>{const password=f.get('newPassword');if(password!==f.get('confirmPassword'))throw Error('As senhas não coincidem.');const session=await authRequest('token?grant_type=password',{email:mySettings?.loginEmail||user().email,password:f.get('currentPassword')});const response=await fetch(CLOUD_URL+'/auth/v1/user',{method:'PUT',headers:{apikey:CLOUD_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({password})});const result=await response.json();if(!response.ok)throw Error(result.msg||result.message||'Não foi possível alterar a senha.');cloudSession=session;localStorage.setItem('comissions-auth-session',JSON.stringify(session));document.getElementById('modal').close();toast('Senha alterada.');});}

const settingsSections = {
  profile: ['Meu perfil', 'users'],
  company: ['Dados da empresa', 'company', 'Propostas'],
  users: ['Usuários e acessos', 'users', 'Usuários e acessos'],
  units: ['Unidades', 'company', 'Empresas'],
  products: ['Produtos e regras', 'products', 'Produtos e regras'],
  teams: ['Times comerciais', 'users', 'Produtos e regras'],
  catalog: ['Catálogo das propostas', 'products', 'Propostas'],
  contracts: ['Modelos de contratos', 'contract', 'Propostas'],
  proposals: ['Modelos de propostas', 'proposal', 'Propostas'],
  automations: ['Automações', 'automations', 'Automações']
};
let selectedSettingsSection = null, personalSettingsError = '', profileReturnPage = null;
const settingsModules = new Set(['Usuários e acessos','Empresas','Produtos e regras','Automações']);

function isSettingsModule(module) { return settingsModules.has(module); }

function availableSettingsSections() {
  return Object.entries(settingsSections).filter(([key, [, , module]]) =>
    (!module || accessibleModules().includes(module)) &&
    (module !== 'Propostas' || proposalManager()) &&
    (key !== 'teams' || canManage(module)) &&
    (key !== 'units' || allowed().length > 0)
  );
}

function activeSettingsSection() {
  const available = new Map(availableSettingsSections());
  const selected = available.get(selectedSettingsSection);
  if (selected && (selectedSettingsSection === 'profile' ? page === profileReturnPage : page === selected[2])) {
    return selectedSettingsSection;
  }
  if (page === 'Produtos e regras' && available.has('teams') && productsActiveTab === 'teams') return 'teams';
  return [...available].find(([, [, , module]]) => settingsModules.has(page) && module === page)?.[0] || null;
}

function leaveSettings() {
  selectedSettingsSection = null;
  mySettings = null;
  if (photoDraft && !photoDraft.saving) {
    photoDraft.image.close();
    photoDraft = null;
  }
}

function openMySettings() { openSettingsSection('profile'); }

function openSettingsSection(key) {
  const section = new Map(availableSettingsSections()).get(key);
  if (!section) return;
  leaveSettings();
  selectedSettingsSection = key;
  moduleLanding = null;
  query = '';
  if (key === 'profile') {
    profileReturnPage = page;
    personalSettingsError = '';
  } else {
    page = section[2];
    if (page === 'Produtos e regras') productsActiveTab = key === 'teams' ? 'teams' : 'catalog';
    if (page === 'Propostas') proposalTab = key === 'catalog' ? 'catalog' : 'brand';
  }
  render();
  document.querySelector('.settings-content h1')?.focus();
  if (key === 'profile') loadPersonalSettings();
}

function renderCompanyDocumentSettings(section) {
  const heading = `<h1 tabindex="-1">${settingsSections[section][0]}</h1>`;
  const cid = proposalCompany();
  if (!cid) return heading + '<p>Selecione uma empresa no menu principal para editar seus dados e modelos.</p>';
  if (proposalData.company !== cid) queueMicrotask(() => fetchProposals());
  if (proposalData.company !== cid || proposalData.loading) return heading + '<p role="status">Carregando configurações da empresa…</p>';
  if (proposalData.error) return heading + `<p role="alert">${esc(proposalData.error)}</p>${btn('Tentar novamente','fetchProposals(true)')}`;
  const row = proposalData.catalog.find(item => item.kind === 'brand');
  const brand = currentProposalBrand();
  const fieldFor = (name,label,type='text',attrs='') => field(name,label,brand[name] || '',type,attrs);
  const fields = {
    company: () => `<p>Dados comerciais utilizados nos documentos desta unidade.</p><div class="formgrid">
      ${fieldFor('name','Nome da marca','text','required')}${fieldFor('email','E-mail comercial','email')}
      ${fieldFor('phone','Telefone / WhatsApp','tel')}${fieldFor('website','Site')}
      ${fieldFor('logo','URL do logotipo (HTTPS)','url')}${fieldFor('color','Cor de destaque','color')}
    </div>`,
    proposals: () => `<div class="formgrid">${fieldFor('headline','Título de capa')}${fieldFor('subtitle','Subtítulo')}${fieldFor('cover','URL da imagem de capa (HTTPS)','url')}</div>
      <p class="small">Use uma linha por tópico e separe o título da descrição com |.</p>
      ${proposalText('benefits','Benefícios',brand.benefits)}${proposalText('resources','Recursos da solução',brand.resources)}
      ${proposalText('implementation','Etapas da implantação',brand.implementation)}${proposalText('terms','Condições e limites do escopo',brand.terms)}
      ${proposalText('closing','Próximo passo',brand.closing,2)}`,
    contracts: () => `<p>Estas cláusulas preenchem os novos contratos em elaboração desta empresa.</p>
      <div class="field"><label for="settingsContractClauses">Cláusulas padrão</label>
      <textarea id="settingsContractClauses" name="contractClauses" rows="12" maxlength="12000">${esc(row?.data.contractClauses || '')}</textarea></div>`
  };
  return heading + `<form id="companyDocumentSettings" class="panel settings-editor" data-section="${section}">
    ${fields[section]()}<p role="alert" hidden></p><div class="actions"><button type="submit" class="btn">Salvar</button></div>
  </form>`;
}

async function saveCompanyDocumentSettings(event) {
  event.preventDefault();
  const form = event.currentTarget, button = event.submitter, cid = proposalCompany();
  if (!cid || !proposalManager() || proposalData.company !== cid) return;
  const row = proposalData.catalog.find(item => item.kind === 'brand');
  const fields = Object.fromEntries(new FormData(form));
  const data = {
    ...proposalM.brand({...currentProposalBrand(), ...fields}),
    contractClauses: fields.contractClauses ?? row?.data.contractClauses ?? ''
  };
  button.disabled = true;
  try {
    await proposalApi({action:'catalog-save',company:cid,id:row?.id,version:row?.version,kind:'brand',data});
    if (proposalCompany() === cid) await fetchProposals(true);
    toast('Configurações da empresa salvas.');
  } catch (error) {
    const feedback = form.querySelector('[role="alert"]');
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    button.disabled = false;
  }
}

function applySidebarPreference(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  const toggle = document.getElementById('sidebarToggle');
  const label = collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral';
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
}

function toggleSidebar() {
  const collapsed = !document.body.classList.contains('sidebar-collapsed');
  applySidebarPreference(collapsed);
  localStorage.setItem('comissions-sidebar-collapsed', String(collapsed));
}

function renderSettingsWorkspace() {
  const section = activeSettingsSection();
  const sidebar = document.querySelector('body > aside');
  const footer = sidebar.querySelector('footer');
  footer.innerHTML = `<button type="button" class="sidebar-settings ${section ? 'active' : ''}" onclick="openMySettings()"
    aria-label="Configurações" title="Configurações" ${section ? 'aria-current="page"' : ''}>${ComissionsIcons.svg('settings',18)}<span>Configurações</span></button>`;
  if (!section) return;
  const root = document.getElementById('app');
  const layout = document.createElement('div');
  layout.className = 'settings-workspace';
  const menu = document.createElement('nav');
  menu.className = 'settings-navigation';
  menu.setAttribute('aria-label', 'Seções de configurações');
  menu.innerHTML = `<strong>Configurações</strong>` + availableSettingsSections().map(([key,[label,icon]]) =>
    `<button type="button" ${key === section ? 'aria-current="page"' : ''} onclick="openSettingsSection('${key}')">
      ${ComissionsIcons.svg(icon,18)}<span>${label}</span></button>`).join('');
  const content = document.createElement('div');
  content.className = 'settings-content';
  if (section === 'profile') content.innerHTML = personalSettingsContent();
  else if (['company','contracts','proposals'].includes(section)) content.innerHTML = renderCompanyDocumentSettings(section);
  else {
    root.querySelector(':scope > .demo-back')?.remove();
    content.append(...root.childNodes);
  }
  layout.append(menu,content);
  root.replaceChildren(layout);
  content.querySelector('#personalSettingsForm')?.addEventListener('submit',savePersonalSettings);
  content.querySelector('#companyDocumentSettings')?.addEventListener('submit',saveCompanyDocumentSettings);
}

if (typeof document !== 'undefined') {
  const settingsBaseRender = render;
  render = function () {
    settingsBaseRender();
    if (cloudReady) renderSettingsWorkspace();
  };
  applySidebarPreference(localStorage.getItem('comissions-sidebar-collapsed') === 'true');
}
