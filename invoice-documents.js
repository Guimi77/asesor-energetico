/* Private invoice PDF archive. Structured history remains the source of truth. */
(() => {
  'use strict';
  const BUCKET = 'invoice-originals';
  const MAX_SIZE = 20 * 1024 * 1024;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const norm = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const active = () => window.ibtSupabase && ['admin','staff','client'].includes(window.ibtCurrentProfile?.role);
  const archiveError = (reason) => ({ status:'error', reason });
  async function findInvoice(parsed) {
    const db = window.ibtSupabase;
    // The shared history RPC compares the 20-character CUPS identity:
    // many supply master records carry optional two-character extensions.
    const cupsBase = norm(parsed?.cups).slice(0, 20);
    if (!/^ES[A-Z0-9]{18}$/.test(cupsBase)) throw Error('CUPS no válido para archivar');
    const { data: supplies, error: supplyError } = await db.from('supplies')
      .select('id,cups').like('cups_key', cupsBase + '%');
    if (supplyError) throw supplyError;
    if (supplies?.length !== 1) throw Error('Suministro no identificado de forma unívoca');
    const { data: invoices, error } = await db.from('invoices')
      .select('id,supply_id,invoice_number,billing_start,billing_end,superseded_by')
      .eq('supply_id', supplies[0].id)
      .eq('invoice_number', parsed.invoiceNumber)
      .eq('billing_start', parsed.period.start)
      .eq('billing_end', parsed.period.end)
      .is('superseded_by', null);
    if (error) throw error;
    if (invoices?.length !== 1) throw Error('Factura no localizada o vínculo ambiguo: no se almacena el PDF');
    return invoices[0].id;
  }
  async function fingerprint(file) {
    const bytes = await file.arrayBuffer();
    const prefix = new TextDecoder().decode(bytes.slice(0, 5));
    if (prefix !== '%PDF-') throw Error('El archivo no tiene una cabecera PDF válida');
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function archive(file, parsed) {
    if (!active()) return archiveError('Sesión no autorizada');
    if (!file || file.size < 5 || file.size > MAX_SIZE) return archiveError('Tamaño PDF no permitido (máximo 20 MB)');
    try {
      const db = window.ibtSupabase;
      const invoiceId = await findInvoice(parsed);
      const sha256 = await fingerprint(file);
      const path = invoiceId + '/' + sha256 + '.pdf';
      const { data: already, error: readError } = await db.from('invoice_documents')
        .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
      if (readError) throw readError;
      if (already?.length) return { status:'existing', invoiceId, id:already[0].id };
      const { error: uploadError } = await db.storage.from(BUCKET).upload(
        path, file, { contentType:'application/pdf', upsert:false, cacheControl:'0' }
      );
      if (uploadError) {
        // A concurrent operation may have finished the link in the meantime.
        const { data: concurrent, error: checkError } = await db.from('invoice_documents')
          .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
        if (!checkError && concurrent?.length) return { status:'existing', invoiceId, id:concurrent[0].id };
        // A prior upload whose metadata write failed leaves the immutable object in Storage.
        // Recover ONLY from an already-existing-object error. The database trigger verifies
        // that this object was uploaded by the current authenticated user.
        const code = String(uploadError.statusCode ?? uploadError.status ?? uploadError.code ?? '');
        const message = String(uploadError.message ?? '');
        if (code !== '409' && !/resource already exists|object already exists|duplicate/i.test(message)) throw uploadError;
      }
      const { data: userData, error: userError } = await db.auth.getUser();
      if (userError || !userData?.user?.id) throw (userError || Error('Sesión caducada'));
      const { data: saved, error: metadataError } = await db.from('invoice_documents')
        .insert({ invoice_id:invoiceId, sha256, object_path:path,
          original_filename:String(file.name || 'factura.pdf').slice(0,255),
          size_bytes:file.size, content_type:'application/pdf', uploaded_by:userData.user.id })
        .select('id').single();
      if (metadataError) {
        // Two concurrent uploads may legitimately race to insert the same metadata row.
        if (String(metadataError.code || '') === '23505') {
          const { data: duplicate, error: duplicateError } = await db.from('invoice_documents')
            .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
          if (!duplicateError && duplicate?.length) return { status:'existing', invoiceId, id:duplicate[0].id };
        }
        throw metadataError;
      }
      return { status:'stored', invoiceId, id:saved.id };
    } catch (error) {
      console.warn('Archivo privado de factura: no guardado', error);
      return archiveError(String(error?.message || 'Error al guardar el PDF'));
    }
  }
  async function download(doc) {
    if (!active()) throw Error('Acceso denegado');
    const { data, error } = await window.ibtSupabase.storage.from(BUCKET).download(doc.object_path);
    if (error) throw error;
    const blob = new Blob([data], { type:'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (String(doc.original_filename || '').replace(/[\/\\]/g, '_') || 'factura.pdf');
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  let docs = [];
  async function reload() {
    const panel = $('#invoiceArchivePanel'), content = $('#invoiceArchiveContent');
    if (!panel || !content || !active()) return;
    content.textContent = 'Cargando documentos autorizados…';
    const db = window.ibtSupabase;
    const { data, error } = await db.from('invoice_documents')
      .select('id,invoice_id,object_path,original_filename,created_at')
      .order('created_at', { ascending:false }).limit(300);
    if (error) { content.textContent = 'No se pudo consultar el archivo privado: ' + error.message; return; }
    docs = data || [];
    if (!docs.length) { content.textContent = 'Todavía no hay PDFs originales archivados para esta cuenta.'; return; }
    const ids = [...new Set(docs.map(x => x.invoice_id))];
    const { data: invoices, error: invoiceError } = await db.from('invoices')
      .select('id,invoice_number,supply_id').in('id', ids);
    if (invoiceError) { content.textContent = 'No se pudo comprobar el vínculo de facturas.'; return; }
    const supplyIds = [...new Set((invoices || []).map(x => x.supply_id))];
    let supplies = [];
    if (supplyIds.length) {
      const { data, error: supplyError } = await db.from('supplies')
        .select('id,cups,supply_name').in('id', supplyIds);
      if (supplyError) { content.textContent = 'No se pudo comprobar el suministro.'; return; }
      supplies = data || [];
    }
    const byInvoice = new Map((invoices || []).map(x => [x.id,x]));
    const bySupply = new Map(supplies.map(x => [x.id,x]));
    content.innerHTML = docs.map(doc => {
      const invoice = byInvoice.get(doc.invoice_id);
      const supply = bySupply.get(invoice?.supply_id);
      // The invoices SELECT policy intentionally hides superseded invoices.
      // Document RLS authorizes their originals independently. Never hide an
      // authorized PDF merely because its invoice detail is not selectable.
      const displayNumber = invoice?.invoice_number || 'Factura anterior archivada';
      const displayCups = supply?.cups || '';
      const filterText = [displayNumber, displayCups, supply?.supply_name, doc.original_filename].filter(Boolean).join(' ');
      return '<div class="invoice-archive-entry" data-filter="' + esc(filterText.toLowerCase()) +
        '" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #ddd">' +
        '<span><strong>' + esc(displayNumber) + '</strong>' + (displayCups ? ' · ' + esc(displayCups) : '') +
        ' · ' + esc(doc.original_filename) + '</span>' +
        '<button type="button" class="secondary" data-document-id="' + esc(doc.id) + '">Descargar PDF</button></div>';
    }).join('') || 'No se han encontrado documentos vinculados.';
    filter();
  }
  function filter() {
    const q = String($('#invoiceArchiveSearch')?.value || '').trim().toLowerCase();
    document.querySelectorAll('#invoiceArchiveContent .invoice-archive-entry').forEach(el => {
      el.hidden = !!q && !el.dataset.filter.includes(q);
    });
  }
  function mount() {
    if ($('#invoiceArchivePanel')) return;
    const host = $('#facturasView');
    if (!host) return;
    const panel = document.createElement('section');
    panel.className = 'card';
    panel.id = 'invoiceArchivePanel';
    panel.style.marginTop = '14px';
    panel.innerHTML = '<div class="section-head"><div><p class="eyebrow">Documentos confidenciales</p>' +
      '<h2>Facturas PDF originales</h2></div><button id="invoiceArchiveRefresh" class="secondary" type="button">Actualizar</button></div>' +
      '<p>Solo se muestran facturas de suministros autorizados para tu cuenta.</p>' +
      '<input id="invoiceArchiveSearch" placeholder="Buscar por CUPS, factura o archivo" ' +
      'aria-label="Buscar facturas PDF" style="width:100%;margin-bottom:10px" />' +
      '<div id="invoiceArchiveContent" aria-live="polite"></div>';
    host.append(panel);
    $('#invoiceArchiveRefresh').addEventListener('click', reload);
    $('#invoiceArchiveSearch').addEventListener('input', filter);
    $('#invoiceArchiveContent').addEventListener('click', async event => {
      const button = event.target.closest('button[data-document-id]');
      if (!button) return;
      const doc = docs.find(x => x.id === button.dataset.documentId);
      if (!doc) return;
      button.disabled = true;
      try { await download(doc); }
      catch (error) { alert('No se pudo descargar la factura: ' + String(error?.message || error)); }
      finally { button.disabled = false; }
    });
    reload();
  }
  function activate() {
    if (!active()) {
      docs = [];
      $('#invoiceArchivePanel')?.remove();
      return;
    }
    mount();
    reload();
  }
  window.IBTInvoiceDocuments = { archive, reload, activate, bucket:BUCKET };
  window.addEventListener('ibt-role-changed', activate);
  window.addEventListener('xtra-history-updated', reload);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', activate, { once:true });
  else activate();
})();
