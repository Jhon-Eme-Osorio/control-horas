// ============================================================
// Control de Horas e Ingresos — app.js (parte 1 de 2)
// Lógica: configuración, cálculo de horas, Supabase Auth,
// sesión y roles. Las acciones de botones van en la parte 2.
// ============================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ---------- Configuración ----------
const SUPABASE_URL = 'https://gpdpmynuilbhrcexvauu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_RtUbpBqopaax0O0fwbMCbw_eZjVjiMD';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Tarifas por hora según modo
const RATES = { empresa: 7.50, cuenta: 12.00 };

// Rol actual del usuario ('admin' | 'viewer'), null si no se ha cargado
let currentRole = null;

// ---------- Referencias al DOM ----------
const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const loginForm = document.getElementById('login-form');
const loginEmail = document.getElementById('login-email');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');
const userRoleLabel = document.getElementById('user-role-label');

// ============================================================
// Cálculo de horas
// ============================================================
function calculateHours(start, end, mode) {
  const diffMs = end - start;
  let totalMinutes = Math.round(diffMs / (1000 * 60));
  if (totalMinutes <= 0) return 0;
  if (mode === 'cuenta') {
    const hoursPart = Math.floor(totalMinutes / 60);
    const minsPart = totalMinutes % 60;
    let extraFraction = 0.0;
    if (minsPart >= 16 && minsPart <= 45) extraFraction = 0.5;
    else if (minsPart > 45) extraFraction = 1.0;
    return hoursPart + extraFraction;
  } else {
    const remainder = totalMinutes % 60;
    if (remainder >= 45 && remainder <= 59) totalMinutes += (60 - remainder);
    return totalMinutes / 60;
  }
}

// ============================================================
// Login / Logout (Supabase Auth)
// ============================================================
function showLogin(message = '') {
  appScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  loginPassword.value = '';
  if (message) {
    loginError.textContent = message;
    loginError.classList.remove('hidden');
  } else {
    loginError.classList.add('hidden');
  }
}

function showApp() {
  loginScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');
}

async function handleLogin(event) {
  event.preventDefault();
  loginError.classList.add('hidden');

  const email = loginEmail.value.trim();
  const password = loginPassword.value;
  if (!email || !password) {
    showLogin('Introduce email y contraseña.');
    return;
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    showLogin('Credenciales incorrectas. Inténtalo de nuevo.');
    return;
  }

  // onAuthStateChange se encargará de mostrar la app
}

async function handleLogout() {
  await supabase.auth.signOut();
  currentRole = null;
  appReady = false; // permite recargar datos al volver a iniciar sesión
  showLogin();
}

// ============================================================
// Rol del usuario (tabla profiles: admin | viewer)
// ============================================================
async function loadUserRole(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('user_id', userId)
    .single();

  if (error || !data) {
    currentRole = 'viewer';
  } else {
    currentRole = data.role === 'admin' ? 'admin' : 'viewer';
  }
  applyRoleUI();
}

function applyRoleUI() {
  const isAdmin = currentRole === 'admin';

  if (userRoleLabel) {
    userRoleLabel.textContent = isAdmin ? 'Administrador' : 'Solo lectura';
  }

  // Si es viewer, ocultar los botones de acción (modificar fichajes,
  // borrar historial, importar, fichaje manual, etc.)
  const viewerHiddenIds = [
    'open-manual-btn',
    'clear-all-btn',
    'import-btn',
  ];
  viewerHiddenIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !isAdmin);
  });
}

// ============================================================
// Gestión de sesión
// ============================================================
async function initSession() {
  const { data } = await supabase.auth.getSession();
  const session = data?.session ?? null;

  if (session) {
    await loadUserRole(session.user.id);
    showApp();
    initApp();
  } else {
    showLogin();
  }
}

supabase.auth.onAuthStateChange(async (_event, session) => {
  if (session) {
    await loadUserRole(session.user.id);
    showApp();
    initApp();
  } else {
    currentRole = null;
    showLogin();
  }
});

// ---------- Eventos (solo login/logout; botones en parte 2) ----------
loginForm.addEventListener('submit', handleLogin);
document.getElementById('logout-btn').addEventListener('click', handleLogout);

// ============================================================
// PARTE 2 — Acciones, renderizado, recibo, import/export, realtime
// ============================================================

let history = [];
let clients = [];
let currentMode = 'empresa';
let selectedClient = '';
let amountsVisible = true;
let appReady = false;

const $ = (id) => document.getElementById(id);

// ---------- Guard: viewer nunca escribe ----------
function requireAdmin() {
  if (currentRole !== 'admin') {
    alert('Tu rol (solo lectura) no permite realizar esta acción.');
    return false;
  }
  return true;
}

// ---------- Utilidades ----------
const fmtMoney = (n) =>
  Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const fmtHours = (h) =>
  `${Number(h || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 })} h`;
const todayStr = () => new Date().toISOString().slice(0, 10);

// ---------- Sesión de fichaje (localStorage) ----------
function getActiveSession() {
  try { return JSON.parse(localStorage.getItem('active_session')); }
  catch { return null; }
}
function setActiveSession(data) {
  localStorage.setItem('active_session', JSON.stringify(data));
}

function updateClockUI() {
  const actionBtn = $('action-btn');
  const statusText = $('status-text');
  const s = getActiveSession();
  if (s) {
    const t = new Date(s.start).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    statusText.textContent = `Fichado: ${s.client} (${s.mode}) desde las ${t}`;
    actionBtn.textContent = '■ Fichar salida';
    actionBtn.classList.remove('bg-green-600', 'hover:bg-green-700');
    actionBtn.classList.add('bg-red-600', 'hover:bg-red-700');
  } else {
    statusText.textContent = 'Pulsa para fichar';
    actionBtn.textContent = '▶ Fichar entrada';
    actionBtn.classList.remove('bg-red-600', 'hover:bg-red-700');
    actionBtn.classList.add('bg-green-600', 'hover:bg-green-700');
  }
}

async function toggleClock() {
  if (!requireAdmin()) return;
  const session = getActiveSession();

  if (!session) {
    if (!selectedClient) { alert('Selecciona un cliente antes de fichar.'); return; }
    setActiveSession({ client: selectedClient, mode: currentMode, start: new Date().toISOString() });
    updateClockUI();
    return;
  }

  const start = new Date(session.start);
  const end = new Date();
  const hours = calculateHours(start, end, session.mode);
  if (hours <= 0) {
    localStorage.removeItem('active_session');
    updateClockUI();
    alert('El turno debe durar al menos un minuto.');
    return;
  }

  const { data: userRes } = await supabase.auth.getUser();
  const { error } = await supabase.from('records').insert({
    user_id: userRes?.user?.id,
    client: session.client,
    mode: session.mode,
    date: start.toISOString().slice(0, 10),
    start_time: session.start,
    end_time: end.toISOString(),
    hours,
    earnings: hours * RATES[session.mode],
    paid: false,
    locked: false,
  });
  if (error) { alert('Error al guardar: ' + error.message); return; }
  localStorage.removeItem('active_session');
  updateClockUI();
}

// ---------- Modo Empresa / Cuenta ----------
function setMode(mode) {
  currentMode = mode;
  const on = 'flex items-center justify-center gap-2 rounded-xl border-2 font-semibold py-2.5 transition-colors';
  $('btn-mode-empresa').className = `${on} ${mode === 'empresa'
    ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-500'}`;
  $('btn-mode-cuenta').className = `${on} ${mode === 'cuenta'
    ? 'border-purple-600 bg-purple-50 text-purple-700' : 'border-gray-200 bg-white text-gray-500'}`;
}

// ---------- Clientes ----------
function renderClientSelects() {
  const selects = [
    { el: $('client-select'), placeholder: 'Selecciona un cliente…' },
    { el: $('manual-client-select'), placeholder: 'Selecciona un cliente…' },
    { el: $('client-filter'), placeholder: 'Todos los clientes' },
  ];
  selects.forEach(({ el, placeholder }) => {
    if (!el) return;
    const prev = el.value;
    el.innerHTML = `<option value="">${placeholder}</option>` +
      clients.map((c) => `<option value="${c.name}">${c.name}</option>`).join('');
    if ([...el.options].some((o) => o.value === prev)) el.value = prev;
  });
}

async function loadClients() {
  const { data } = await supabase.from('clients').select('name').order('name');
  clients = data || [];
  renderClientSelects();
}

function initAddClientUI() {
  const clientSelect = $('client-select');
  if (!clientSelect || $('add-client-toggle-btn')) return;
  const wrap = clientSelect.parentElement;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'add-client-toggle-btn';
  btn.textContent = '➕ Añadir cliente nuevo';
  btn.className = 'w-full mt-1 text-sm text-blue-700 border border-dashed border-blue-300 rounded-lg py-1.5 hover:bg-blue-50';

  const row = document.createElement('div');
  row.id = 'new-client-row';
  row.className = 'hidden flex gap-2 mt-1';
  row.innerHTML = `
    <input type="text" id="new-client-input" placeholder="Nombre del cliente"
      class="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
    <button type="button" id="new-client-save"
      class="bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 rounded-lg">Guardar</button>`;

  btn.addEventListener('click', () => row.classList.toggle('hidden'));
  wrap.append(btn, row);

  $('new-client-save').addEventListener('click', async () => {
    if (!requireAdmin()) return;
    const input = $('new-client-input');
    const name = input.value.trim();
    if (!name) return;
    const { data: userRes } = await supabase.auth.getUser();
    const { error } = await supabase.from('clients').insert({ user_id: userRes?.user?.id, name });
    if (error && !String(error.message).includes('duplicate')) {
      alert('Error al guardar cliente: ' + error.message); return;
    }
    input.value = '';
    row.classList.add('hidden');
    await loadClients();
    $('client-select').value = name;
    selectedClient = name;
    $('current-client-name').textContent = name;
  });
}

// ---------- Modal: fichaje manual ----------
function openManualModal() {
  $('manual-date').value = todayStr();
  $('manual-client-name').textContent =
    $('manual-client-select').value || 'Ningún cliente seleccionado';
  $('manual-modal').classList.remove('hidden');
}

function closeManualModal() {
  $('manual-modal').classList.add('hidden');
}

async function saveManualRecord() {
  if (!requireAdmin()) return;
  const mode = $('manual-mode').value;
  const client = $('manual-client-select').value;
  const date = $('manual-date').value;
  const startTime = $('manual-start').value;
  const endTime = $('manual-end').value;
  if (!client || !date || !startTime || !endTime) {
    alert('Completa cliente, fecha, inicio y fin.');
    return;
  }

  const start = new Date(`${date}T${startTime}`);
  const end = new Date(`${date}T${endTime}`);
  const hours = calculateHours(start, end, mode);
  if (hours <= 0) { alert('El turno debe durar al menos un minuto.'); return; }

  const { data: userRes } = await supabase.auth.getUser();
  const { error } = await supabase.from('records').insert({
    user_id: userRes?.user?.id,
    client,
    mode,
    date,
    start_time: start.toISOString(),
    end_time: end.toISOString(),
    hours,
    earnings: hours * RATES[mode],
    paid: false,
    locked: false,
  });
  if (error) { alert('Error al guardar: ' + error.message); return; }
  closeManualModal();
  await loadRecords();
  renderAll();
}

// ---------- Pagado / desbloquear / borrar ----------
async function togglePaid(id, isPaid) {
  if (!requireAdmin()) return;
  const rec = history.find((r) => String(r.id) === String(id));
  if (!rec || rec.locked) return; // bloqueado ⇒ no editable
  const newPaid = !isPaid;
  const { error } = await supabase.from('records')
    .update({ paid: newPaid, locked: newPaid }) // pagado ⇒ locked
    .eq('id', id);
  if (error) { alert('Error al actualizar: ' + error.message); return; }
  await loadRecords();
  renderAll();
}

async function unlockRecord(id) {
  if (!requireAdmin()) return; // solo admin
  if (!confirm('¿Desbloquear este registro? Podrás editarlo o borrarlo.')) return;
  const { error } = await supabase.from('records')
    .update({ locked: false })
    .eq('id', id);
  if (error) { alert('Error al desbloquear: ' + error.message); return; }
  await loadRecords();
  renderAll();
}

async function deleteRecord(id) {
  if (!requireAdmin()) return;
  const rec = history.find((r) => String(r.id) === String(id));
  if (rec && rec.locked) {
    alert('Este registro está bloqueado (pagado). Desbloquéalo antes de borrarlo.');
    return;
  }
  if (!confirm('¿Borrar este registro?')) return;
  const { error } = await supabase.from('records').delete().eq('id', id);
  if (error) { alert('Error al borrar: ' + error.message); return; }
  await loadRecords();
  renderAll();
}

async function clearAll() {
  if (!requireAdmin()) return;
  if (!confirm('¿Borrar TODOS tus registros? Esta acción no se puede deshacer.')) return;
  const { data: userRes } = await supabase.auth.getUser();
  const { error } = await supabase.from('records')
    .delete()
    .eq('user_id', userRes?.user?.id);
  if (error) { alert('Error al borrar: ' + error.message); return; }
  localStorage.removeItem('active_session');
  await loadRecords();
  renderAll();
}

// ---------- Carga y filtrado de registros ----------
async function loadRecords() {
  const { data, error } = await supabase
    .from('records')
    .select('*')
    .order('date', { ascending: false });
  if (error) { console.error('loadRecords:', error.message); history = []; return; }
  history = data || [];
}

// Filtra por el mes del selector (formato YYYY-MM; '' = todos)
function filteredByMonth() {
  const month = $('month-filter').value;
  if (!month) return history;
  return history.filter((r) => (r.date || '').startsWith(month));
}

// ---------- Resumen del mes ----------
function renderSummary() {
  const recs = filteredByMonth();
  let empH = 0, empM = 0, ctaH = 0, ctaM = 0;
  for (const r of recs) {
    const h = Number(r.hours) || 0;
    const m = Number(r.earnings) || 0;
    if (r.mode === 'empresa') { empH += h; empM += m; }
    else { ctaH += h; ctaM += m; }
  }
  $('hours-empresa').textContent = fmtHours(empH);
  $('total-empresa').textContent = amountsVisible ? fmtMoney(empM) : '••••';
  $('hours-cuenta').textContent = fmtHours(ctaH);
  $('total-cuenta').textContent = amountsVisible ? fmtMoney(ctaM) : '••••';
  $('total-global').textContent = amountsVisible
    ? fmtMoney(empM + ctaM)
    : '••••';
}

// ---------- Pendientes de cobro (all-time, agrupados por cliente) ----------
function renderPending() {
  const byClient = {};
  let grandTotal = 0;
  for (const r of history) {
    if (r.paid) continue;
    const c = r.client || 'Sin cliente';
    const m = Number(r.earnings) || 0;
    byClient[c] = (byClient[c] || 0) + m;
    grandTotal += m;
  }
  const entries = Object.entries(byClient).sort((a, b) => b[1] - a[1]);

  const list = $('pending-list');
  list.innerHTML = '';
  if (!entries.length) {
    list.innerHTML =
      '<li class="py-3 text-sm text-gray-400">No hay pendientes de cobro 🎉</li>';
  } else {
    for (const [client, amount] of entries) {
      const li = document.createElement('li');
      li.className = 'flex items-center justify-between py-2.5';
      const name = document.createElement('span');
      name.className = 'text-sm text-gray-700';
      name.textContent = client;
      const money = document.createElement('span');
      money.className = 'text-sm font-bold text-orange-600';
      money.textContent = amountsVisible ? fmtMoney(amount) : '••••';
      li.append(name, money);
      list.append(li);
    }
  }
  $('pending-total').textContent = amountsVisible ? fmtMoney(grandTotal) : '••••';
}

// ---------- Detalle por cliente (all-time) ----------
function renderClientDetail() {
  const filter = $('client-filter').value;
  const recs = filter
    ? history.filter((r) => r.client === filter)
    : history;
  let hours = 0, pending = 0, paid = 0;
  for (const r of recs) {
    hours += Number(r.hours) || 0;
    if (r.paid) paid += Number(r.earnings) || 0;
    else pending += Number(r.earnings) || 0;
  }
  $('client-total-hours').textContent = fmtHours(hours);
  $('client-pending-money').textContent = amountsVisible ? fmtMoney(pending) : '••••';
  $('client-paid-money').textContent = amountsVisible ? fmtMoney(paid) : '••••';
}

// ---------- Historial ----------
function renderHistory() {
  const list = $('history-list');
  list.innerHTML = '';
  const recs = filteredByMonth();
  const isAdmin = currentRole === 'admin';

  if (!recs.length) {
    list.innerHTML =
      '<li class="py-3 text-sm text-gray-400">Sin registros este mes.</li>';
    return;
  }

  for (const r of recs) {
    const li = document.createElement('li');
    li.className = 'py-3 flex flex-col gap-2';

    // Fila superior: cliente + fecha + badge de modo
    const top = document.createElement('div');
    top.className = 'flex items-center justify-between gap-2';

    const left = document.createElement('div');
    left.className = 'min-w-0';
    const name = document.createElement('p');
    name.className = 'text-sm font-semibold text-gray-800 truncate';
    name.textContent = r.client || 'Sin cliente';
    const sub = document.createElement('p');
    sub.className = 'text-xs text-gray-500';
    sub.textContent = `${r.date} · ${fmtHours(r.hours)}`;
    left.append(name, sub);

    const badge = document.createElement('span');
    badge.className =
      'shrink-0 text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded-full ' +
      (r.mode === 'empresa'
        ? 'bg-blue-100 text-blue-700'
        : 'bg-purple-100 text-purple-700');
    badge.textContent = r.mode === 'empresa' ? 'Empresa' : 'Cuenta';

    top.append(left, badge);

    // Fila inferior: dinero + acciones
    const bottom = document.createElement('div');
    bottom.className = 'flex items-center justify-between gap-2';

    const money = document.createElement('span');
    money.className = 'text-sm font-bold text-gray-700';
    money.textContent = amountsVisible
      ? fmtMoney(r.earnings)
      : '••••';
    bottom.append(money);

    if (isAdmin) {
      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1.5';

      if (r.paid) {
        const paidBadge = document.createElement('span');
        paidBadge.className =
          'text-[10px] font-bold uppercase px-2 py-1 rounded-full bg-green-100 text-green-700';
        paidBadge.textContent = r.locked ? 'Pagado 🔒' : 'Pagado';
        actions.append(paidBadge);
        if (!r.locked) {
          // Desbloqueado ⇒ permite volver a marcarlo como pendiente (alterna)
          const unpayBtn = document.createElement('button');
          unpayBtn.type = 'button';
          unpayBtn.className =
            'text-[11px] font-medium text-amber-700 border border-amber-200 hover:bg-amber-50 px-2 py-1 rounded-lg';
          unpayBtn.textContent = 'Marcar pendiente';
          unpayBtn.addEventListener('click', () => togglePaid(r.id, true));
          actions.append(unpayBtn);
        }
      } else {
        const payBtn = document.createElement('button');
        payBtn.type = 'button';
        payBtn.className =
          'text-[11px] font-medium text-green-700 border border-green-200 hover:bg-green-50 px-2 py-1 rounded-lg';
        payBtn.textContent = 'Marcar pagado';
        payBtn.addEventListener('click', () => togglePaid(r.id, false));
        actions.append(payBtn);
      }

      if (r.locked) {
        const unlockBtn = document.createElement('button');
        unlockBtn.type = 'button';
        unlockBtn.className =
          'text-[11px] font-medium text-gray-600 border border-gray-300 hover:bg-gray-50 px-2 py-1 rounded-lg';
        unlockBtn.textContent = 'Desbloquear';
        unlockBtn.addEventListener('click', () => unlockRecord(r.id));
        actions.append(unlockBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className =
        'text-[11px] font-medium text-red-600 border border-red-200 hover:bg-red-50 px-2 py-1 rounded-lg disabled:opacity-40';
      delBtn.textContent = 'Borrar';
      delBtn.disabled = !!r.locked;
      delBtn.addEventListener('click', () => deleteRecord(r.id));
      actions.append(delBtn);

      bottom.append(actions);
    }

    li.append(top, bottom);
    list.append(li);
  }
}

// ---------- Renderizado global ----------
function renderAll() {
  renderSummary();
  renderPending();
  renderClientDetail();
  renderHistory();
}

// ============================================================
// PARTE 3 — Recibo, import/export, privacidad, realtime, init
// ============================================================

// ---------- Recibo imprimible por cliente y mes ----------
function generarRecibo(cliente, mes) {
  const recs = history
    .filter((r) => (r.client || 'Sin cliente') === cliente)
    .filter((r) => (mes ? (r.date || '').startsWith(mes) : true))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  if (!recs.length) {
    alert('No hay registros para ese cliente en el mes seleccionado.');
    return;
  }

  let totalH = 0, totalM = 0;
  const filas = recs.map((r) => {
    const h = Number(r.hours) || 0;
    const m = Number(r.earnings) || 0;
    totalH += h;
    totalM += m;
    return `<tr>
      <td>${r.date}</td>
      <td>${r.mode === 'empresa' ? 'Empresa' : 'Cuenta'}</td>
      <td style="text-align:right">${fmtHours(h)}</td>
      <td style="text-align:right">${fmtMoney(m)}</td>
    </tr>`;
  }).join('');

  const mesLabel = mes
    ? new Date(mes + '-02T00:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
    : 'Todos los periodos';

  const win = window.open('', '_blank', 'width=800,height=900');
  if (!win) { alert('Permite ventanas emergentes para generar el recibo.'); return; }
  win.document.write(`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>Recibo — ${cliente}</title>
<style>
  body { font-family: system-ui, sans-serif; padding: 32px; color: #111; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p.sub { color: #555; margin: 0 0 20px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border-bottom: 1px solid #ddd; padding: 8px 6px; text-align: left; }
  th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
  tfoot td { font-weight: 700; border-top: 2px solid #111; border-bottom: none; }
  .total { margin-top: 16px; font-size: 15px; font-weight: 700; text-align: right; }
</style></head><body>
<h1>Recibo de horas — ${cliente}</h1>
<p class="sub">Periodo: ${mesLabel} · Emitido el ${todayStr()}</p>
<table>
  <thead><tr><th>Fecha</th><th>Modalidad</th><th style="text-align:right">Horas</th><th style="text-align:right">Importe</th></tr></thead>
  <tbody>${filas}</tbody>
  <tfoot><tr><td colspan="2">Total</td><td style="text-align:right">${fmtHours(totalH)}</td><td style="text-align:right">${fmtMoney(totalM)}</td></tr></tfoot>
</table>
<script>window.onload = function () { window.print(); };<\/script>
</body></html>`);
  win.document.close();
}

$('receipt-btn').addEventListener('click', () => {
  const cliente = $('client-filter').value;
  if (!cliente) { alert('Selecciona un cliente en el filtro de cliente.'); return; }
  generarRecibo(cliente, $('month-filter').value);
});

// ---------- Exportar / importar JSON ----------
$('export-btn').addEventListener('click', () => {
  const data = {
    exportedAt: new Date().toISOString(),
    clients,
    records: history,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `control-horas-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

$('import-btn').addEventListener('click', () => {
  if (!requireAdmin()) return;
  $('import-file').click();
});

$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = ''; // permite reimportar el mismo archivo
  if (!file || !requireAdmin()) return;

  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    alert('El archivo no es un JSON válido.');
    return;
  }
  const recs = Array.isArray(data) ? data : data.records;
  const cls = Array.isArray(data) ? [] : data.clients;
  if (!Array.isArray(recs) || !recs.length) {
    alert('El archivo no contiene registros.');
    return;
  }

  const { data: userRes } = await supabase.auth.getUser();
  const uid = userRes?.user?.id;
  if (!uid) return;

  // Inserta clientes nuevos antes que los registros
  for (const c of cls || []) {
    if (c?.name) {
      await supabase.from('clients').insert({ user_id: uid, name: c.name });
    }
  }

  const rows = recs.map((r) => ({
    user_id: uid,
    client: r.client,
    mode: r.mode === 'cuenta' ? 'cuenta' : 'empresa',
    date: r.date,
    start_time: r.start_time || null,
    end_time: r.end_time || null,
    hours: Number(r.hours) || 0,
    earnings: Number(r.earnings) || 0,
    paid: !!r.paid,
    locked: !!r.locked,
  }));

  const { error } = await supabase.from('records').insert(rows);
  if (error) { alert('Error al importar: ' + error.message); return; }

  await loadClients();
  await loadRecords();
  renderAll();
  alert(`Se importaron ${rows.length} registros.`);
});

// ---------- Privacidad (ojito) ----------
$('privacy-btn').addEventListener('click', () => {
  amountsVisible = !amountsVisible;
  const icon = $('eye-icon');
  if (icon) {
    // Truco simple: atenuar el icono cuando los importes están ocultos
    icon.classList.toggle('opacity-30', !amountsVisible);
  }
  renderAll();
});

// ============================================================
// PARTE 3b — Listeners de UI (fichaje, modo, modal, filtros)
// ============================================================

// Fichaje entrada/salida
$('action-btn').addEventListener('click', () => { toggleClock(); });

// Modo empresa / cuenta
$('btn-mode-empresa').addEventListener('click', () => { setMode('empresa'); });
$('btn-mode-cuenta').addEventListener('click', () => { setMode('cuenta'); });

// Registro manual (modal)
$('open-manual-btn').addEventListener('click', openManualModal);
$('manual-cancel-btn').addEventListener('click', closeManualModal);
$('manual-save-btn').addEventListener('click', saveManualRecord);

// Borrar todo (solo admin; applyRoleUI lo oculta para viewer)
$('clear-all-btn').addEventListener('click', clearAll);

// ---------- Filtros ----------
// Select principal de cliente (fichaje)
$('client-select').addEventListener('change', (e) => {
  selectedClient = e.target.value;
  $('current-client-name').textContent = selectedClient || 'Ningún cliente seleccionado';
});

// Select de cliente dentro del modal manual (mantiene el texto en vivo)
$('manual-client-select').addEventListener('change', (e) => {
  $('manual-client-name').textContent = e.target.value || 'Ningún cliente seleccionado';
});

// Filtro de mes y de cliente ⇒ re-renderizar todo
$('month-filter').addEventListener('change', renderAll);
$('client-filter').addEventListener('change', renderAll);

// ============================================================
// PARTE 3c — Realtime e inicialización
// ============================================================

// Realtime: si otra sesión/pestaña modifica registros, recargar y re-renderizar
supabase
  .channel('records-changes')
  .on('postgres_changes',
    { event: '*', schema: 'public', table: 'records' },
    async () => {
      await loadRecords();
      renderAll();
    })
  .subscribe();

// Carga inicial de datos (clientes + registros) y primer render
async function initApp() {
  if (appReady) return;
  appReady = true;
  initAddClientUI();
  await loadClients();
  await loadRecords();
  renderAll();
}

// ---------- Arranque ----------
initSession();