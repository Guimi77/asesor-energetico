/* Private invoice PDF archive. Structured history remains the source of truth. */
(() => {
  'use strict';
  const BUCKET = 'invoice-originals';
  const MAX_SIZE = 20 * 1024 * 1024;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const active = () => window.ibtSupabase && ['admin','staff','client'].includes(window.ibtCurrentProfile?.role);
  const archiveError = (reason) => ({ status:'error', reason });
  async function findInvoice(parsed, savedResult) {
    // The backend has already identified and persisted the invoice.
    // CUPS suffixes (e.g. 0F) are NOT evidence of validity and must
    // never drive document ownership or server authorization.
    const invoiceId = String(savedResult?.invoice_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoiceId)) {
      throw Error('El histórico no ha confirmado la identidad de la factura; PDF pendiente');
    }
    const { data: invoices, error } = await window.ibtSupabase.from('invoices')
      .select('id,invoice_number,billing_start,billing_end,superseded_by')
      .eq('id', invoiceId).limit(2);
    if (error) throw error;
    if (invoices?.length !== 1 || invoices[0].superseded_by) {
      throw Error('Factura histórica no accesible o sustituida; PDF pendiente');
    }
    const row = invoices[0];
    if (row.invoice_number !== parsed?.invoiceNumber ||
        row.billing_start !== parsed?.period?.start ||
        row.billing_end !== parsed?.period?.end) {
      throw Error('Los datos de la factura no coinciden con el histórico validado');
    }
    return row.id;
  }
  async function fingerprint(file) {
    const bytes = await file.arrayBuffer();
    const prefix = new TextDecoder().decode(bytes.slice(0, 5));
    if (prefix !== '%PDF-') throw Error('El archivo no tiene una cabecera PDF válida');
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function archive(file, parsed, savedResult) {
    if (!active()) return archiveError('Sesión no autorizada');
    if (!file || file.size < 5 || file.size > MAX_SIZE) return archiveError('Tamaño PDF no permitido (máximo 20 MB)');
    try {
      const db = window.ibtSupabase;
      const invoiceId = await findInvoice(parsed, savedResult);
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
  // Administrative purges write a transactional outbox. The Storage API is the
  // only supported way to remove the physical PDFs; never DELETE storage.objects
  // with SQL. A failed operation stays queued for a later retry.
  let cleanupBusy = false;
  async function cleanupPending() {
    if (window.ibtCurrentProfile?.role !== 'admin' || !window.ibtSupabase) {
      return { status:'skipped', removed:0, failed:0 };
    }
    if (cleanupBusy) return { status:'busy', removed:0, failed:0 };
    cleanupBusy = true;
    const db = window.ibtSupabase;
    let removed = 0, failed = 0, pending = 0;
    try {
      const {data:jobs,error} = await db.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return {status:'not_installed',removed,failed};
        throw error;
      }
      for (const job of jobs || []) {
        const item = String(job.object_path || '');
        const segments = item.split('/');
        if (segments.length !== 2 ||
            !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(segments[0]) ||
            !/^[0-9a-f]{64}[.]pdf$/.test(segments[1])) {
          failed++; continue;
        }
        try {
          const {error:deleteError} = await db.storage.from(BUCKET).remove([item]);
          if (deleteError) throw deleteError;
          // The backend verifies the object is absent before closing the job.
          const {data:ack,error:ackError} = await db.rpc('admin_confirm_invoice_file_deletion',{p_object_path:item});
          if (ackError || !ack?.ok) throw (ackError || Error(ack?.reason || 'No se confirmó la eliminación física'));
          removed++;
        } catch (e) {
          failed++;
          console.warn('Documento pendiente de eliminación', e);
          try {
            await db.rpc('admin_note_invoice_file_deletion_failure',{
              p_object_path:item,p_error:String(e?.message || e).slice(0,200)
            });
          } catch (noteError) {
            console.warn('No se pudo anotar el fallo de limpieza',noteError);
          }
        }
      }
      pending = (jobs || []).length === 50 ? 1 : failed;
      return {status:failed || pending ? 'pending' : 'complete', removed, failed, pending};
    } catch (e) {
      console.warn('Limpieza de documentos pendiente', e);
      return {status:'error',removed,failed,pending,reason:String(e?.message || e)};
    } finally { cleanupBusy=false; }
  }
  let docs = [], nextOffset = 0;
  const PAGE_SIZE = 100;
  async function reload(options) {
    const append = options?.append === true;
    const panel = $('#invoiceArchivePanel'), content = $('#invoiceArchiveContent');
    if (!panel || !content || !active()) return;
    if (!append) { docs = []; nextOffset = 0; content.textContent = 'Cargando documentos autorizados…'; }
    const db = window.ibtSupabase;
    const { data, error } = await db.from('invoice_documents')
      .select('id,invoice_id,object_path,original_filename,created_at')
      .order('created_at', { ascending:false }).order('id', { ascending:false })
      .range(nextOffset, nextOffset + PAGE_SIZE - 1);
    if (error) { content.textContent = 'No se pudo consultar el archivo privado: ' + error.message; return; }
    const page = data || [];
    if (!page.length && !append) {
      content.textContent = 'Todavía no hay PDFs originales archivados para esta cuenta.';
      const more=$('#invoiceArchiveMore'); if(more)more.hidden=true;
      return;
    }
    docs = append ? docs.concat(page) : page;
    nextOffset = docs.length;
    const more=$('#invoiceArchiveMore'); if(more)more.hidden=page.length<PAGE_SIZE;
    if (!page.length) return;
    const ids = [...new Set(page.map(x => x.invoice_id))];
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
    const entries = page.map(doc => {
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
    }).join('');
    if (append) content.insertAdjacentHTML('beforeend', entries);
    else content.innerHTML = entries || 'No se han encontrado documentos vinculados.';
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
      '<h2>Facturas PDF originales</h2></div><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button id="invoiceArchiveCleanup" class="secondary" type="button">Reintentar borrados de PDF</button>' +
      '<button id="invoiceArchiveRefresh" class="secondary" type="button">Actualizar</button></div></div>' +
      '<p>Solo se muestran facturas de suministros autorizados para tu cuenta.</p>' +
      '<input id="invoiceArchiveSearch" placeholder="Buscar por CUPS, factura o archivo" ' +
      'aria-label="Buscar facturas PDF" style="width:100%;margin-bottom:10px" />' +
      '<div id="invoiceArchiveContent" aria-live="polite"></div>' +
      '<button id="invoiceArchiveMore" class="secondary" type="button" hidden>Cargar más facturas</button>';
    host.append(panel);
    const retry=$('#invoiceArchiveCleanup');
    retry.hidden=window.ibtCurrentProfile?.role!=='admin';
    retry.addEventListener('click',async()=>{
      if(window.ibtCurrentProfile?.role!=='admin')return;
      retry.disabled=true;
      try{
        const result=await cleanupPending();
        alert(result.status==='complete'
          ? 'Limpieza verificada. PDF eliminados: '+result.removed+'.'
          : 'Eliminación de PDF pendiente: '+result.failed+' fallidos. Reintenta más tarde.');
      }finally{retry.disabled=false}
    });
    $('#invoiceArchiveRefresh').addEventListener('click',()=>reload());
    $('#invoiceArchiveMore').addEventListener('click',()=>reload({append:true}));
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
    const retry=$('#invoiceArchiveCleanup');
    if(retry)retry.hidden=window.ibtCurrentProfile?.role!=='admin';
    reload();
  }
  window.IBTInvoiceDocuments = { archive, reload, activate, cleanupPending, bucket:BUCKET };
  window.addEventListener('ibt-role-changed', activate);
  window.addEventListener('xtra-history-updated', reload);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', activate, { once:true });
  else activate();
})();
