// SuperAdmin Platform Backoffice Controller
// Handles segregated login and tenant management for platform administrators.

const CLOUD_URL=globalThis.COMISSIONS_CONFIG.supabaseUrl;
const CLOUD_KEY=globalThis.COMISSIONS_CONFIG.publishableKey;
const ADMIN_SESSION_KEY=globalThis.COMISSIONS_CONFIG.environment==='production'?'comissions-superadmin-session':'comissions-superadmin-session-'+new URL(CLOUD_URL).hostname;

let adminSession = null;
let adminProfile = null;
let tenantsList = [];
const paymentLabels={unknown:'Não informado',current:'Em dia',pending:'Aguardando pagamento',trial:'Período de teste',overdue:'Inadimplente',cancelled:'Cancelado'};
const brl=v=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function filterAdminTenants(){const q=document.getElementById('tenantSearch').value.trim().toLowerCase(),status=document.getElementById('tenantPaymentFilter').value;document.querySelectorAll('[data-tenant-row]').forEach(row=>{row.hidden=!(row.dataset.tenantRow.includes(q)&&(!status||row.dataset.payment===status));});}

try {
  adminSession = JSON.parse(localStorage.getItem(ADMIN_SESSION_KEY));
} catch {}

async function adminAuthRequest(path, body) {
  const response = await fetch(CLOUD_URL + '/auth/v1/' + path, {
    method: 'POST',
    headers: { apikey: CLOUD_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.msg || result.error_description || result.message || 'Falha na autenticação.');
  return result;
}

async function adminApi(action, extra = {}) {
  if (adminSession && adminSession.expires_at < Date.now() / 1000 + 60) {
    adminSession = await adminAuthRequest('token?grant_type=refresh_token', { refresh_token: adminSession.refresh_token });
    localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession));
  }
  
  // A administração da plataforma depende exclusivamente da autorização do servidor.
  if (!adminSession) throw Error('Entre novamente.');
  const response = await fetch(CLOUD_URL + '/functions/v1/comissions-api', {
    method: 'POST',
    headers: { apikey: CLOUD_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminSession.access_token },
    body: JSON.stringify({ action, ...extra })
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Erro na requisição administrativa.');
  return result;
}

function toggleAdminPassword(id, button) {
  const input = document.getElementById(id);
  if (!input) return;
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  button.textContent = visible ? 'Ocultar' : 'Mostrar';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', (visible ? 'Ocultar' : 'Mostrar') + ' senha');
}

function renderAdminLogin(error = '') {
  const root = document.getElementById('adminRoot');
  root.innerHTML = `
    <div class="admin-auth-container">
      <div class="admin-auth-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:750; font-size:20px; color:white;">Comissions ↗</span>
          <span class="badge-superadmin">SuperAdmin</span>
        </div>
        <h1>Retaguarda SaaS</h1>
        <div class="admin-auth-notice">
          Área restrita exclusivamente à administração da plataforma. Para acessar vendas, contratos e comissões da sua empresa, utilize o portal do cliente.
        </div>
        <form id="adminLoginForm">
          <div class="field" style="margin-bottom:14px;">
            <label for="admEmail">E-mail do Administrador da Plataforma</label>
            <input id="admEmail" name="email" type="email" required autocomplete="username" placeholder="admin@quantisgrowth.com">
          </div>
          <div class="field" style="margin-bottom:16px;">
            <div class="field-header">
              <label for="admPass" style="margin-bottom:0;">Senha</label>
              <a href="#forgot" class="forgot-link" onclick="event.preventDefault(); renderAdminForgot();">Esqueci minha senha</a>
            </div>
            <div class="password-control">
              <input id="admPass" name="password" type="password" required autocomplete="current-password" placeholder="••••••••••••">
              <button type="button" aria-label="Mostrar senha" aria-pressed="false" onclick="toggleAdminPassword('admPass', this)">Mostrar</button>
            </div>
          </div>
          ${error ? `<div class="error-msg" role="alert">${escapeHtml(error)}</div>` : ''}
          <button type="submit" class="btn" id="btnAdminSubmit">Entrar no Backoffice</button>
        </form>
        <a href="index.html" class="portal-link">← Ir para o Portal de Empresas & Vendedores</a>
      </div>
    </div>
  `;

  document.getElementById('adminLoginForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnAdminSubmit');
    btn.disabled = true;
    btn.textContent = 'Autenticando…';
    const form = new FormData(e.target);
    try {
      const session = await adminAuthRequest('token?grant_type=password', {
        email: form.get('email'),
        password: form.get('password')
      });
      adminSession = session;
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));

      // Verificar privilégios de SuperAdmin no backend
      const check = await adminApi('admin-check');
      if (!check.superadmin) {
        throw Error('Acesso negado: seu usuário não possui privilégios de SuperAdmin.');
      }
      adminProfile = check.profile;
      await loadAdminDashboard();
    } catch (err) {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      adminSession = null;
      renderAdminLogin(err.message);
    }
  };
}

async function loadAdminDashboard() {
  try {
    const res = await adminApi('admin-tenants-list');
    tenantsList = res.tenants || [];
    renderDashboardView();
  } catch (err) {
    if (err.message.includes('Acesso restrito')) {
      renderAdminLogin(err.message);
    } else {
      alert('Erro ao carregar tenants: ' + err.message);
    }
  }
}

function renderDashboardView() {
  const root = document.getElementById('adminRoot');
  const totalTenants = tenantsList.length;
  const activeTenants = tenantsList.filter(t => t.active).length;
  const totalUsers = tenantsList.reduce((acc, t) => acc + (t.activeUsersCount || 0), 0);
  const overdue=tenantsList.filter(t=>t.admin_settings?.payment_status==='overdue').length;
  const mrr=tenantsList.filter(t=>t.active&& !['trial','cancelled'].includes(t.admin_settings?.payment_status)).reduce((s,t)=>s+(Number(t.admin_settings?.monthly_amount)||0)*(1-(Number(t.admin_settings?.discount_percent)||0)/100),0);

  root.innerHTML = `
    <header>
      <div class="brand-admin">
        <span>Comissions ↗</span>
        <span class="badge-superadmin">SaaS Backoffice</span>
      </div>
      <div class="user-info">
        <span>${escapeHtml(adminProfile?.email || 'SuperAdmin')}</span>
        <button class="btn btn-secondary" onclick="logoutAdmin()">Sair</button>
      </div>
    </header>

    <main>
      <div class="page-title">
        <div>
          <h1>Empresas Clientes (Tenants)</h1>
          <p class="subtitle">Gerencie os clientes contratantes do SaaS e provisione novos administradores.</p>
        </div>
        <button class="btn" onclick="openTenantModal()">+ Nova Empresa Cliente</button>
      </div>

      <div class="metrics">
        <div class="card">
          <label>Total de Clientes</label>
          <div class="val">${totalTenants}</div>
        </div>
        <div class="card">
          <label>Clientes Ativos</label>
          <div class="val">${activeTenants}</div>
        </div>
        <div class="card">
          <label>Usuários Ativos na Plataforma</label>
          <div class="val">${totalUsers}</div>
        </div>
        <div class="card"><label>MRR contratado estimado</label><div class="val">${brl(mrr)}</div></div>
        <div class="card"><label>Clientes inadimplentes</label><div class="val">${overdue}</div></div>
      </div>

      <div class="tenant-filter"><div class="field"><label for="tenantSearch">Pesquisar empresas</label><input id="tenantSearch" oninput="filterAdminTenants()" placeholder="Nome, CNPJ ou identificador"></div><div class="field"><label for="tenantPaymentFilter">Situação financeira</label><select id="tenantPaymentFilter" onchange="filterAdminTenants()"><option value="">Todos</option>${Object.entries(paymentLabels).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></div></div>

      <div class="panel">
        <table>
          <thead>
            <tr>
              <th>Empresa / Tenant</th>
              <th>Identificador (Slug)</th>
              <th>Plano</th>
              <th>Usuários Ativos</th>
              <th>Status</th>
              <th>Pagamento</th>
              <th>Criada em</th>
              <th style="text-align:right;">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${tenantsList.length ? tenantsList.map(t => `
              <tr data-tenant-row="${escapeHtml([t.name,t.slug,t.document_cnpj].filter(Boolean).join(' ').toLowerCase())}" data-payment="${escapeHtml(t.admin_settings?.payment_status||'unknown')}">
                <td><strong>${escapeHtml(t.name)}</strong></td>
                <td><code>${escapeHtml(t.slug)}</code></td>
                <td><span class="plan-pill">${escapeHtml(t.plan)}</span></td>
                <td>${t.activeUsersCount || 0} / ${t.usersCount || 0}</td>
                <td><span class="status-pill ${t.active ? 'status-active' : 'status-inactive'}">${t.active ? 'Ativo' : 'Suspenso'}</span></td>
                <td><span class="status-pill ${t.admin_settings?.payment_status==='overdue'?'status-inactive':''}">${escapeHtml(paymentLabels[t.admin_settings?.payment_status]||paymentLabels.unknown)}</span></td>
                <td>${new Date(t.created_at).toLocaleDateString('pt-BR')}</td>
                <td style="text-align:right;">
                  <div class="actions-cell" style="justify-content:flex-end;">
                    <button class="btn btn-secondary" style="font-size:12px; padding:6px 10px;" onclick="openInviteOwnerModal('${t.id}', '${escapeJs(t.name)}')">Convidar Admin</button>
                    <button class="btn btn-secondary" style="font-size:12px; padding:6px 10px;" onclick="openTenantModal('${t.id}')">Editar</button>
                  </div>
                </td>
              </tr>
            `).join('') : `
              <tr>
                <td colspan="8" style="text-align:center; padding:32px; color:var(--text-muted);">
                  Nenhuma empresa cliente cadastrada. Clique em "+ Nova Empresa Cliente" para iniciar.
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    </main>
  `;
}

async function openTenantModal(id = null) {
  const modal = document.getElementById('adminModal');
  let detail={administrators:[],audit:[]};
  if(id){try{detail=await adminApi('admin-tenant-detail',{tenantId:id});}catch(e){alert('Não foi possível carregar a empresa: '+e.message);return;}}
  const t = detail.tenant || { name: '', slug: '', legal_name: '', document_cnpj: '', plan: 'standard', active: true };
  const s=t.admin_settings||{},val=k=>escapeHtml(String(s[k]??''));
  let logoChanged=false,logoValue=t.admin_logo||null,sourceImage=null;
  
  modal.innerHTML = `
    <h2>${id ? 'Editar Empresa Cliente' : 'Nova Empresa Cliente (Tenant)'}</h2>
    <p class="subtitle" style="margin-bottom:18px;">Cadastre os dados da organização para liberar o acesso ao sistema.</p>
    <form id="tenantForm" data-edit="${Boolean(id)}">
      <section class="tenant-editor-section">
        <h3>Identificação da empresa</h3>
      <div class="formgrid">
        <div class="field">
          <label for="tName">Nome da Empresa</label>
          <input id="tName" name="name" value="${escapeHtml(t.name)}" required minlength="2" maxlength="150">
        </div>
        <div class="field">
          <label for="tSlug">Identificador Único (Slug na URL)</label>
          <input id="tSlug" name="slug" value="${escapeHtml(t.slug)}" required minlength="2" maxlength="64" pattern="[a-z0-9][a-z0-9_\x5c-]{1,63}" autocomplete="off" spellcheck="false">
          <small class="field-help">Use letras minúsculas, números, hífens e sublinhados. Alterar o identificador pode afetar links personalizados futuros.</small>
        </div>
        <div class="field">
          <label for="tLegal">Razão Social (Opcional)</label>
          <input id="tLegal" name="legal_name" value="${escapeHtml(t.legal_name || '')}">
        </div>
        <div class="field">
          <label for="tCnpj">CNPJ (Opcional)</label>
          <input id="tCnpj" name="document_cnpj" value="${escapeHtml(t.document_cnpj || '')}" placeholder="00.000.000/0000-00">
        </div>
      </div>
      </section>
      <section class="tenant-editor-section">
        <h3>Assinatura e acesso</h3>
        <div class="formgrid">
        <div class="field">
          <label for="tPlan">Plano de Assinatura</label>
          <select id="tPlan" name="plan">
            <option value="standard" ${t.plan === 'standard' ? 'selected' : ''}>Standard</option>
            <option value="pro" ${t.plan === 'pro' ? 'selected' : ''}>Pro</option>
            <option value="enterprise" ${t.plan === 'enterprise' ? 'selected' : ''}>Enterprise</option>
          </select>
        </div>
        <div class="field">
          <label for="tActive">Status</label>
          <select id="tActive" name="active">
            <option value="yes" ${t.active ? 'selected' : ''}>Ativo</option>
            <option value="no" ${!t.active ? 'selected' : ''}>Suspenso</option>
          </select>
        </div>
      </div>
      </section>
      <section class="tenant-editor-section">
        <h3>Financeiro e condições comerciais</h3><p class="field-help">Controle manual da assinatura do Comissions. Não suspende automaticamente o acesso.</p>
        <div class="formgrid">
          <div class="field"><label for="tPayment">Status do pagamento</label><select id="tPayment" name="payment_status">${Object.entries(paymentLabels).map(([key,label])=>`<option value="${key}" ${(s.payment_status||'unknown')===key?'selected':''}>${label}</option>`).join('')}</select></div>
          <div class="field"><label for="tMonthly">Mensalidade equivalente (R$)</label><input id="tMonthly" name="monthly_amount" type="number" min="0" max="10000000" step="0.01" value="${val('monthly_amount')}"></div>
          <div class="field"><label for="tDiscount">Desconto (%)</label><input id="tDiscount" name="discount_percent" type="number" min="0" max="100" step="0.01" value="${val('discount_percent')}"></div>
          <div class="field"><label for="tCycle">Periodicidade</label><select id="tCycle" name="billing_cycle"><option value="monthly">Mensal</option><option value="annual" ${s.billing_cycle==='annual'?'selected':''}>Anual</option></select></div>
          <div class="field"><label for="tContractDate">Data de contratação</label><input id="tContractDate" name="contract_date" type="date" value="${val('contract_date')}"></div>
          <div class="field"><label for="tDue">Próximo vencimento</label><input id="tDue" name="next_due" type="date" value="${val('next_due')}"></div>
          <div class="field"><label for="tContact">Contato responsável</label><input id="tContact" name="contact_name" maxlength="150" value="${val('contact_name')}"></div>
          <div class="field"><label for="tContactEmail">E-mail comercial/financeiro</label><input id="tContactEmail" name="contact_email" type="email" maxlength="254" value="${val('contact_email')}"></div>
          <div class="field"><label for="tLimit">Limite de usuários contratado (informativo)</label><input id="tLimit" name="user_limit" type="number" min="0" max="100000" step="1" value="${val('user_limit')}"></div>
          <div class="field"><label for="tNotes">Observações administrativas</label><textarea id="tNotes" name="notes" maxlength="2000" rows="3">${val('notes')}</textarea></div>
        </div>
      </section>
      <section class="tenant-editor-section"><h3>Identidade visual — logotipo</h3><p class="field-help">PNG, JPEG ou WebP, até 2 MB. Saída PNG: 512 × 512 px (quadrado) ou 600 × 240 px (horizontal). Recorte e prévia antes de salvar.</p>
        <div class="logo-editor"><div><img id="tenantLogoPreview" alt="Prévia do logotipo" ${logoValue?`src="${escapeHtml(logoValue)}"`:'hidden'}><canvas id="tenantLogoCanvas" hidden></canvas><p id="logoInfo" class="field-help">${logoValue?'Logotipo cadastrado.':'Nenhum logotipo cadastrado.'}</p></div><div class="field"><label for="logoFile">Selecionar imagem</label><input id="logoFile" type="file" accept="image/png,image/jpeg,image/webp"><div id="logoCropControls" hidden><label for="logoFormat">Proporção</label><select id="logoFormat"><option value="square">Quadrado — 512 × 512</option><option value="wide">Horizontal — 600 × 240</option></select><label for="logoZoom">Zoom</label><input id="logoZoom" type="range" min="1" max="3" step="0.01" value="1"><label for="logoX">Posição horizontal</label><input id="logoX" type="range" min="0" max="100" value="50"><label for="logoY">Posição vertical</label><input id="logoY" type="range" min="0" max="100" value="50"></div><button type="button" id="removeLogo" class="btn btn-secondary">Remover logo</button></div></div>
      </section>
      ${id?`<section class="tenant-editor-section"><h3>Administradores da empresa</h3><p class="field-help">O reset envia e-mail ao titular do acesso; nenhuma senha ou link de recuperação é exibido aqui.</p><div class="admin-owner-list">${detail.administrators.length?detail.administrators.map(a=>`<div class="admin-owner"><div><strong>${escapeHtml(a.name)}</strong><div>${escapeHtml(a.email)}</div><small class="field-help">${a.active?(a.activated?'Ativo':'Convite pendente'):'Inativo'} · Último acesso: ${a.lastAccess?escapeHtml(new Date(a.lastAccess).toLocaleString('pt-BR')):'Não registrado'}</small></div>${a.canReset?`<button type="button" class="btn btn-secondary" data-recover="${escapeHtml(a.id)}">Reset de senha</button>`:a.active&&!a.activated?`<button type="button" class="btn btn-secondary" data-renew="${escapeHtml(a.id)}">Renovar convite</button>`:''}</div>`).join(''):'<p>Nenhum administrador cadastrado.</p>'}</div><button type="button" class="btn btn-secondary" id="newTenantAdmin">Convidar administrador</button></section><section class="tenant-editor-section"><h3>Auditoria recente</h3>${detail.audit.length?detail.audit.map(a=>`<div class="audit-line"><span>${escapeHtml(a.action)}</span><small>${escapeHtml(new Date(a.created_at).toLocaleString('pt-BR'))}</small>${a.admin_details?`<small>${escapeHtml([a.admin_details.plan,a.admin_details.payment_status, a.admin_details.logo_changed?'Logo alterado':''].filter(Boolean).join(' · '))}</small>`:''}</div>`).join(''):'<p>Sem registros administrativos.</p>'}</section>`:''}
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('adminModal').close()">Cancelar</button>
        <button type="submit" class="btn">Salvar Empresa</button>
      </div>
    </form>
  `;

  const canvas=document.getElementById('tenantLogoCanvas'),preview=document.getElementById('tenantLogoPreview'),info=document.getElementById('logoInfo');
  function cropLogo(){if(!sourceImage)return;const wide=document.getElementById('logoFormat').value==='wide';canvas.width=wide?600:512;canvas.height=wide?240:512;const z=Number(document.getElementById('logoZoom').value),scale=Math.max(canvas.width/sourceImage.width,canvas.height/sourceImage.height)*z,w=sourceImage.width*scale,h=sourceImage.height*scale,x=(canvas.width-w)*Number(document.getElementById('logoX').value)/100,y=(canvas.height-h)*Number(document.getElementById('logoY').value)/100;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(sourceImage,x,y,w,h);logoValue=canvas.toDataURL('image/png');logoChanged=true;preview.src=logoValue;preview.hidden=false;info.textContent=`${canvas.width} × ${canvas.height} px · ${(Math.ceil((logoValue.length-22)*3/4)/1048576).toFixed(2)} MB`;
  }
  document.getElementById('logoFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024){alert('Escolha uma imagem PNG, JPEG ou WebP de até 2 MB.');e.target.value='';return;}const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(img.width*img.height>25000000)throw Error('Imagem muito grande. Reduza as dimensões.');sourceImage=img;document.getElementById('logoCropControls').hidden=false;cropLogo();}catch(err){alert(err.message||'Imagem inválida.');}finally{URL.revokeObjectURL(url);}};
  for(const key of ['logoFormat','logoZoom','logoX','logoY'])document.getElementById(key).oninput=cropLogo;
  document.getElementById('removeLogo').onclick=()=>{sourceImage=null;logoValue=null;logoChanged=true;preview.hidden=true;preview.removeAttribute('src');document.getElementById('logoFile').value='';document.getElementById('logoCropControls').hidden=true;info.textContent='Nenhum logotipo cadastrado.';};
  if(id){document.getElementById('newTenantAdmin').onclick=()=>{if(confirm('Fechar edição e convidar administrador? Alterações não salvas serão descartadas.')){modal.close();openInviteOwnerModal(id,t.name);}};modal.querySelectorAll('[data-recover]').forEach(b=>b.onclick=async()=>{const a=detail.administrators.find(a=>a.id===b.dataset.recover);if(!a||!confirm('Enviar link de recuperação ao e-mail '+a.email+'?'))return;b.disabled=true;try{await adminApi('admin-owner-recovery',{tenantId:id,profileId:a.id});alert('Solicitação de recuperação enviada.');}catch(e){alert(e.message);}finally{b.disabled=false;}});modal.querySelectorAll('[data-renew]').forEach(b=>b.onclick=async()=>{const a=detail.administrators.find(a=>a.id===b.dataset.renew);if(!a||!confirm('Renovar convite de '+a.email+' e descartar alterações não salvas?'))return;b.disabled=true;try{const result=await adminApi('admin-tenant-owner-invite',{tenantId:id,name:a.name,email:a.email});showGeneratedInvite(result,t.name);}catch(e){alert(e.message);}finally{b.disabled=false;}});}

  if (!id) document.getElementById('tName').addEventListener('input', e => {
    document.getElementById('tSlug').value = e.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0,64);
  });
  document.getElementById('tenantForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const slug = String(f.get('slug')).trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(slug)) return alert('Informe um identificador válido (2 a 64 caracteres).');
    if (tenantsList.some(row => row.id !== id && row.slug === slug)) return alert('Já existe uma empresa com este identificador.');
    if (id && slug !== t.slug && !confirm('Alterar o identificador da empresa de "' + t.slug + '" para "' + slug + '"? Os usuários e registros permanecem vinculados, mas links personalizados podem mudar.')) return;
    const payload = {
      id,
      name: f.get('name'),
      slug,
      legal_name: f.get('legal_name'),
      document_cnpj: f.get('document_cnpj'),
      plan: f.get('plan'),
      active: f.get('active') === 'yes',
      admin_settings:Object.fromEntries(['payment_status','monthly_amount','discount_percent','billing_cycle','contract_date','next_due','user_limit','contact_name','contact_email','notes'].map(k=>[k,f.get(k)])),
      ...(logoChanged?{admin_logo:logoValue}:{})
    };
    try {
      await adminApi('admin-tenant-save', { tenant: payload });
      modal.close();
      await loadAdminDashboard();
    } catch (err) {
      alert('Erro ao salvar: ' + err.message);
    }
  };

  applyModalFormLayout(modal);
  modal.showModal();
}

function openInviteOwnerModal(tenantId, tenantName) {
  const modal = document.getElementById('adminModal');
  modal.innerHTML = `
    <h2>Convidar Administrador da Empresa</h2>
    <p class="subtitle" style="margin-bottom:18px;">Empresa: <strong>${escapeHtml(tenantName)}</strong></p>
    <p style="font-size:13px; color:var(--text-muted); margin-bottom:16px;">
      Este convite concederá perfil de <strong>Administrador da Empresa</strong> (Tenant Admin), permitindo que o cliente configure seus produtos, filiais, times comerciais e convide seus vendedores.
    </p>
    <form id="inviteOwnerForm">
      <div class="formgrid">
        <div class="field">
          <label for="ownName">Nome do Administrador</label>
          <input id="ownName" name="name" required placeholder="Ex.: Maria Souza">
        </div>
        <div class="field">
          <label for="ownEmail">E-mail Corporativo</label>
          <input id="ownEmail" name="email" type="email" required placeholder="maria@cliente.com">
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('adminModal').close()">Cancelar</button>
        <button type="submit" class="btn">Gerar Link de Ativação</button>
      </div>
    </form>
  `;

  document.getElementById('inviteOwnerForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const res = await adminApi('admin-tenant-owner-invite', {
        tenantId,
        name: f.get('name'),
        email: f.get('email')
      });
      showGeneratedInvite(res, tenantName);
    } catch (err) {
      alert('Erro ao gerar convite: ' + err.message);
    }
  };

  applyModalFormLayout(modal);
  modal.showModal();
}

function showGeneratedInvite(res, tenantName) {
  const modal = document.getElementById('adminModal');
  modal.innerHTML = `
    <h2>Convite Gerado com Sucesso!</h2>
    <p class="subtitle">Administrador criado para <strong>${escapeHtml(tenantName)}</strong></p>
    <div style="background:#132133; border:1px solid var(--border); border-radius:8px; padding:16px; margin:20px 0;">
      <p style="margin:0 0 8px; font-size:13px;"><strong>${escapeHtml(res.profile?.name)}</strong> (${escapeHtml(res.profile?.email)})</p>
      <p style="margin:0; font-size:12px; color:var(--text-muted);">Link de uso único válido por 24 horas.</p>
      <input id="inviteUrlField" readonly value="${escapeHtml(res.url)}" style="width:100%; margin-top:12px; background:#0b1320; border:1px solid var(--border); color:white; border-radius:6px;">
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="navigator.clipboard.writeText(document.getElementById('inviteUrlField').value); this.textContent='Copiado!';">Copiar Link de Convite</button>
      <button type="button" class="btn btn-secondary" onclick="document.getElementById('adminModal').close(); loadAdminDashboard();">Fechar</button>
    </div>
  `;
}

function renderAdminForgot(error = '') {
  const root = document.getElementById('adminRoot');
  root.innerHTML = `
    <div class="admin-auth-container">
      <div class="admin-auth-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:750; font-size:20px; color:white;">Comissions ↗</span>
          <span class="badge-superadmin">SuperAdmin</span>
        </div>
        <h1>Recuperar Senha</h1>
        <p class="subtitle" style="margin-bottom:20px;">Informe o e-mail do administrador para receber o link de redefinição de senha.</p>
        <form id="adminForgotForm">
          <div class="field" style="margin-bottom:16px;">
            <label for="admRecoverEmail">E-mail do Administrador</label>
            <input id="admRecoverEmail" name="email" type="email" required autocomplete="email" placeholder="admin@quantisgrowth.com">
          </div>
          ${error ? `<div class="error-msg" role="alert">${escapeHtml(error)}</div>` : ''}
          <button type="submit" class="btn" id="btnForgotSubmit">Enviar link de recuperação</button>
          <button type="button" class="btn btn-secondary" style="width:100%; margin-top:8px;" onclick="renderAdminLogin()">Voltar ao login</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('adminForgotForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnForgotSubmit');
    btn.disabled = true;
    btn.textContent = 'Enviando link…';
    const email = new FormData(e.target).get('email');
    try {
      const redirectUrl = window.location.origin + window.location.pathname;
      const resp = await fetch(CLOUD_URL + '/auth/v1/recover', {
        method: 'POST',
        headers: { apikey: CLOUD_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, redirect_to: redirectUrl })
      });
      const res = await resp.json();
      if (!resp.ok) throw Error(res.msg || res.message || res.error_description || 'Erro ao solicitar recuperação.');
      
      const root = document.getElementById('adminRoot');
      root.innerHTML = `
        <div class="admin-auth-container">
          <div class="admin-auth-box">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-weight:750; font-size:20px; color:white;">Comissions ↗</span>
              <span class="badge-superadmin">SuperAdmin</span>
            </div>
            <h1>Link Enviado!</h1>
            <p class="subtitle" style="margin-bottom:16px;">Enviamos as instruções para <strong>${escapeHtml(email)}</strong>.</p>
            <div class="admin-auth-notice">
              Verifique sua caixa de entrada e a pasta de spam. Ao clicar no link do e-mail, você retornará para definir a nova senha de administrador.
            </div>
            <button class="btn" onclick="renderAdminLogin()">Voltar ao login</button>
          </div>
        </div>
      `;
    } catch (err) {
      renderAdminForgot(err.message);
    }
  };
}

function renderAdminReset(accessToken, error = '') {
  const root = document.getElementById('adminRoot');
  root.innerHTML = `
    <div class="admin-auth-container">
      <div class="admin-auth-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:750; font-size:20px; color:white;">Comissions ↗</span>
          <span class="badge-superadmin">SuperAdmin</span>
        </div>
        <h1>Nova Senha SuperAdmin</h1>
        <p class="subtitle" style="margin-bottom:20px;">Defina uma nova senha para o acesso à retaguarda (mínimo de 12 caracteres).</p>
        <form id="adminResetForm">
          <div class="field" style="margin-bottom:14px;">
            <label for="admNewPass">Nova Senha</label>
            <div class="password-control">
              <input id="admNewPass" name="newPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="••••••••••••">
              <button type="button" aria-label="Mostrar senha" aria-pressed="false" onclick="toggleAdminPassword('admNewPass', this)">Mostrar</button>
            </div>
          </div>
          <div class="field" style="margin-bottom:16px;">
            <label for="admConfirmPass">Confirme a Nova Senha</label>
            <div class="password-control">
              <input id="admConfirmPass" name="confirmPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="••••••••••••">
              <button type="button" aria-label="Mostrar senha" aria-pressed="false" onclick="toggleAdminPassword('admConfirmPass', this)">Mostrar</button>
            </div>
          </div>
          ${error ? `<div class="error-msg" role="alert">${escapeHtml(error)}</div>` : ''}
          <button type="submit" class="btn" id="btnResetSubmit">Salvar Nova Senha</button>
          <button type="button" class="btn btn-secondary" style="width:100%; margin-top:8px;" onclick="history.replaceState(null, '', location.pathname); renderAdminLogin();">Cancelar</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('adminResetForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnResetSubmit');
    btn.disabled = true;
    btn.textContent = 'Salvando senha…';
    const f = new FormData(e.target);
    const p1 = f.get('newPassword');
    const p2 = f.get('confirmPassword');
    if (!accessToken) {
      return renderAdminReset(accessToken, 'Token de recuperação ausente ou expirado. Solicite um novo link.');
    }
    if (p1 !== p2) {
      return renderAdminReset(accessToken, 'As senhas digitadas não coincidem.');
    }
    try {
      const resp = await fetch(CLOUD_URL + '/auth/v1/user', {
        method: 'PUT',
        headers: {
          apikey: CLOUD_KEY,
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ password: p1 })
      });
      const res = await resp.json();
      if (!resp.ok) throw Error(res.msg || res.message || res.error_description || 'Não foi possível redefinir a senha.');
      
      history.replaceState(null, '', location.pathname);
      const root = document.getElementById('adminRoot');
      root.innerHTML = `
        <div class="admin-auth-container">
          <div class="admin-auth-box">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-weight:750; font-size:20px; color:white;">Comissions ↗</span>
              <span class="badge-superadmin">SuperAdmin</span>
            </div>
            <h1>Senha Atualizada!</h1>
            <p class="subtitle" style="margin-bottom:20px;">Sua nova senha de administrador foi salva com sucesso.</p>
            <button class="btn" onclick="renderAdminLogin()">Fazer Login Agora</button>
          </div>
        </div>
      `;
    } catch (err) {
      renderAdminReset(accessToken, err.message);
    }
  };
}

function logoutAdmin() {
  localStorage.removeItem(ADMIN_SESSION_KEY);
  adminSession = null;
  adminProfile = null;
  renderAdminLogin();
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escapeJs(s) {
  return String(s || '').replace(/['"\\]/g, '\\$&');
}

// Inicialização
(async () => {
  const hash = new URLSearchParams(location.hash.slice(1));
  const search = new URLSearchParams(location.search);
  if (hash.get('type') === 'recovery' || search.get('type') === 'recovery') {
    const token = hash.get('access_token') || search.get('access_token');
    return renderAdminReset(token);
  }
  if (!adminSession) {
    return renderAdminLogin();
  }
  try {
    const check = await adminApi('admin-check');
    if (!check.superadmin) {
      throw Error('Acesso negado: seu usuário não possui privilégios de SuperAdmin.');
    }
    adminProfile = check.profile;
    await loadAdminDashboard();
  } catch (e) {
    renderAdminLogin(e.message);
  }
})();

