(() => {
  'use strict';

  const INTERNAL_ROLES = new Set(['admin', 'staff']);
  // Non-sensitive presentation reference. Verified against the project's
  // organization subscription in Supabase (Pro, December 2026).
  // Supabase billing cannot be safely read from a public browser client;
  // revise this configuration when the organization's subscription changes.
  // Pro includes 8 GiB of database DISK (not a hard 8 GB database-size cap).
  const PLAN_REFERENCE = Object.freeze({
    name: 'Pro',
    includedDiskBytes: 8 * 1024 ** 3,
    includedStorageBytes: 100 * 1024 ** 3
  });
  const $ = (selector) => document.querySelector(selector);
  let requestSerial = 0;

  function isInternal(profile) {
    return INTERNAL_ROLES.has(profile?.role);
  }

  function formatBytes(value) {
    const bytes = Number(value) || 0;
    if (bytes < 1024 * 1024) return (bytes / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' kB';
    if (bytes >= 1024 ** 3) {
      return (bytes / (1024 ** 3)).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' GB';
    }
    return (bytes / (1024 * 1024)).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' MB';
  }

  function ensureCard() {
    let card = $('#internalDbUsage');
    if (card) return card;
    const view = $('#settingsView');
    if (!view) return null;
    card = document.createElement('section');
    card.id = 'internalDbUsage';
    card.className = 'card internal-db-usage hidden';
    card.setAttribute('aria-live', 'polite');
    view.appendChild(card);
    return card;
  }

  function hideCard() {
    $('#internalDbUsage')?.classList.add('hidden');
  }

  function loadingMarkup() {
    return '<div class="internal-db-usage-head"><div><p class="eyebrow">Administración interna</p><h2>Uso de base de datos</h2><p>Calculando capacidad y registros almacenados…</p></div><span class="status">Solo admin / staff</span></div>';
  }

  function errorMarkup(message) {
    return '<div class="internal-db-usage-head"><div><p class="eyebrow">Administración interna</p><h2>Uso de base de datos</h2><p>No se pudo consultar el uso actual.</p></div><span class="status review">Solo admin / staff</span></div><p class="internal-db-usage-error">' + String(message || 'Error de consulta').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) + '</p>';
  }

  function render(card, data) {
    const databaseBytes = Number(data?.database_bytes) || 0;
    const publicBytes = Number(data?.public_schema_bytes) || 0;
    // An informative size comparison, NOT provisioned disk utilization.
    const pct = Math.min(100, databaseBytes / PLAN_REFERENCE.includedDiskBytes * 100);
    const diskLabel = formatBytes(PLAN_REFERENCE.includedDiskBytes);
    const storageLabel = formatBytes(PLAN_REFERENCE.includedStorageBytes);
    const clients = Number(data?.clients) || 0;
    const holders = Number(data?.holders) || 0;
    const supplies = Number(data?.supplies) || 0;
    const invoices = Number(data?.invoices) || 0;

    card.innerHTML = `
      <div class="internal-db-usage-head">
        <div>
          <p class="eyebrow">Administración interna</p>
          <h2>Uso de base de datos</h2>
          <p>Tamaño real de la base de datos · referencia de disco incluido en Supabase ${PLAN_REFERENCE.name}.</p>
        </div>
        <span class="status ok">Solo admin / staff</span>
      </div>
      <div class="internal-db-usage-grid">
        <div><small>Base de datos</small><strong>${formatBytes(databaseBytes)}</strong><span>Plan ${PLAN_REFERENCE.name} · ${diskLabel} de disco incluidos</span></div>
        <div><small>Datos de la app</small><strong>${formatBytes(publicBytes)}</strong><span>Esquema público estructurado</span></div>
        <div><small>Clientes</small><strong>${clients.toLocaleString('es-ES')}</strong><span>${holders.toLocaleString('es-ES')} titulares</span></div>
        <div><small>Suministros</small><strong>${supplies.toLocaleString('es-ES')}</strong><span>CUPS almacenados</span></div>
        <div><small>Facturas</small><strong>${invoices.toLocaleString('es-ES')}</strong><span>Histórico estructurado</span></div>
      </div>
      <div class="internal-db-usage-meter" role="progressbar" aria-label="Comparación orientativa del tamaño de la base de datos frente a ${diskLabel} de disco incluidos en el plan ${PLAN_REFERENCE.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(2)}">
        <span style="width:${pct.toFixed(2)}%"></span>
      </div>
      <p class="internal-db-usage-note">
        <strong>Plan ${PLAN_REFERENCE.name}:</strong> el tamaño de la base equivale aproximadamente al
        ${pct.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})}% de los ${diskLabel} de disco incluidos por proyecto.
        Este porcentaje no es una medición del uso físico del disco ni un límite rígido: Supabase puede ampliar el disco y facturar capacidad adicional.
        Los ${storageLabel} de Storage incluidos a nivel de organización para archivos PDF se contabilizan aparte.
        La referencia del plan es configuración de la aplicación, no una consulta automática de facturación.
      </p>
    `;
  }

  async function load(profile = window.ibtCurrentProfile) {
    const serial = ++requestSerial;
    if (!isInternal(profile)) {
      hideCard();
      return;
    }

    const card = ensureCard();
    if (!card) return;
    card.classList.remove('hidden');
    card.innerHTML = loadingMarkup();

    const supabase = window.ibtSupabase;
    if (!supabase?.rpc) {
      card.innerHTML = errorMarkup('Conexión con la base de datos no disponible.');
      return;
    }

    const { data, error } = await supabase.rpc('get_internal_database_usage');
    if (serial !== requestSerial) return;
    if (!isInternal(window.ibtCurrentProfile || profile)) {
      hideCard();
      return;
    }
    if (error) {
      console.warn('No se pudo consultar el uso de base de datos', error);
      card.innerHTML = errorMarkup(error.message);
      return;
    }
    render(card, data || {});
  }

  window.addEventListener('ibt-role-changed', event => {
    const profile = event.detail?.profile || null;
    if (!isInternal(profile)) hideCard();
    else void load(profile);
  });

  window.addEventListener('central-supabase-synced', () => {
    if (isInternal(window.ibtCurrentProfile)) void load(window.ibtCurrentProfile);
  });

  window.addEventListener('xtra-history-saved', () => {
    if (isInternal(window.ibtCurrentProfile)) void load(window.ibtCurrentProfile);
  });

  window.addEventListener('DOMContentLoaded', () => {
    if (isInternal(window.ibtCurrentProfile)) void load(window.ibtCurrentProfile);
  });

  window.IBTInternalDbUsage = Object.freeze({ reload: () => load(window.ibtCurrentProfile), isInternalRole: role => INTERNAL_ROLES.has(role) });
})();
