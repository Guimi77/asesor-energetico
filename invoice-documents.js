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
  // Period documents are resolved by the backend using the selected invoice ID.
  // This includes rectified originals for the same supply and *exact* billing
  // dates, and excludes documents belonging to a different customer.
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const SHA_PDF = /^[0-9a-f]{64}[.]pdf$/i;
  let periodRequest = 0;
  async function listForPeriod(invoiceId) {
    if (!active() || !UUID.test(String(invoiceId || ''))) throw Error('Factura no autorizada');
    const { data, error } = await window.ibtSupabase.rpc(
      'list_invoice_period_documents', { p_invoice_id: invoiceId }
    );
    if (error) throw error;
    if (!Array.isArray(data)) throw Error('La consulta documental no ha devuelto una lista válida');
    const seen = new Set();
    for (const doc of data) {
      const parts = String(doc?.object_path || '').split('/');
      if (!doc?.id || !UUID.test(String(doc.invoice_id || '')) ||
          parts.length !== 2 || parts[0].toLowerCase() !== String(doc.invoice_id).toLowerCase() ||
          !SHA_PDF.test(parts[1]) || seen.has(doc.object_path)) {
        throw Error('El archivo documental contiene un vínculo incoherente');
      }
      seen.add(doc.object_path);
    }
    return data;
  }

  function safeFilePart(value) {
    return String(value || '').normalize('NFC')
      .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
      .replace(/^\.+/, '').trim().slice(0, 130) || 'factura';
  }
  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function downloadPeriod(docs) {
    if (!active() || !Array.isArray(docs) || !docs.length) throw Error('Ningún PDF autorizado para descargar');
    // Download EVERY document first; if one fails, never deliver a misleading partial ZIP.
    const files = [];
    for (const doc of docs) {
      const { data, error } = await window.ibtSupabase.storage.from(BUCKET).download(doc.object_path);
      if (error || !data) throw (error || Error('No se pudo descargar un PDF del periodo'));
      files.push({ doc, blob: data });
    }
    if (!active()) throw Error('La sesión ha cambiado durante la descarga');
    if (files.length === 1) {
      const name = safeFilePart(files[0].doc.original_filename);
      saveBlob(files[0].blob, /\.pdf$/i.test(name) ? name : name + '.pdf');
      return { status:'downloaded', count:1, type:'pdf' };
    }
    if (typeof window.JSZip !== 'function') throw Error('No está disponible el generador ZIP');
    const zip = new window.JSZip();
    files.forEach(({doc,blob}, i) => {
      const sourceName = safeFilePart(doc.original_filename);
      const filename = /\.pdf$/i.test(sourceName) ? sourceName : sourceName + '.pdf';
      const number = safeFilePart(doc.invoice_number || 'factura');
      zip.file(String(i + 1).padStart(3, '0') + '_' + number + '_' + filename, blob);
    });
    const archive = await zip.generateAsync({ type:'blob', compression:'STORE' });
    if (!active()) throw Error('La sesión ha cambiado durante la descarga');
    saveBlob(archive, 'Facturas_del_periodo_' + files.length + '_PDF.zip');
    return { status:'downloaded', count:files.length, type:'zip' };
  }

  async function showForPeriod(invoiceId, host) {
    if (!host) return;
    const token = ++periodRequest;
    host.replaceChildren();
    host.textContent = 'Comprobando PDF…';
    try {
      const docs = await listForPeriod(invoiceId);
      if (token !== periodRequest || host.isConnected === false) return;
      host.replaceChildren();
      if (!docs.length) {
        const note = document.createElement('small');
        note.className = 'history-pdf-note';
        note.textContent = 'PDF no archivado';
        host.append(note);
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary history-pdf-download';
      button.textContent = docs.length === 1
        ? 'Descargar factura PDF'
        : 'Descargar todas (' + docs.length + ' PDF · ZIP)';
      const feedback = document.createElement('small');
      feedback.className = 'history-pdf-note';
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        const originalLabel = button.textContent;
        button.textContent = 'Preparando descarga…';
        feedback.textContent = '';
        try {
          const result = await downloadPeriod(docs);
          feedback.textContent = result.count === 1 ? 'PDF descargado' : result.count + ' PDF incluidos en ZIP';
        } catch (error) {
          console.warn('Descarga del archivo privado no completada', error);
          feedback.textContent = 'No se pudieron descargar todos los PDF. Revisa la sesión o la conexión.';
        } finally {
          button.disabled = false;
          button.textContent = originalLabel;
        }
      });
      host.append(button, feedback);
    } catch (error) {
      if (token !== periodRequest || host.isConnected === false) return;
      console.warn('Consulta de documentos privados no disponible', error);
      host.replaceChildren();
      const note = document.createElement('small');
      note.className = 'history-pdf-note';
      note.textContent = 'No se pudo consultar el PDF';
      host.append(note);
    }
  }

  // Administrative retries belong in Settings, never in the invoice upload view.
  function mountAdminCleanup() {
    const previous = $('#invoiceArchiveMaintenance');
    if (window.ibtCurrentProfile?.role !== 'admin' || !window.ibtSupabase) {
      previous?.remove();
      return;
    }
    if (previous) return;
    const host = $('#settingsView');
    if (!host) return;
    const section = document.createElement('section');
    section.id = 'invoiceArchiveMaintenance';
    section.className = 'card';
    section.innerHTML =
      '<div class="section-head"><div><h2>Archivo documental</h2>' +
      '<p class="subtitle">Mantenimiento de borrados pendientes de PDF privados.</p></div>' +
      '<button class="secondary" type="button" id="invoiceArchiveCleanup">Reintentar borrados</button></div>' +
      '<div id="invoiceArchiveCleanupStatus" role="status" aria-live="polite"></div>';
    host.append(section);
    const button = $('#invoiceArchiveCleanup', section);
    const status = $('#invoiceArchiveCleanupStatus', section);
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = 'Comprobando eliminaciones pendientes…';
      try {
        const result = await cleanupPending();
        status.textContent = result.status === 'complete'
          ? 'Limpieza verificada. PDF eliminados: ' + result.removed + '.'
          : 'Eliminaciones pendientes o sin verificar: ' + result.failed + '.';
      } finally {
        button.disabled = false;
      }
    });
  }
  function activate() {
    ++periodRequest;
    mountAdminCleanup();
  }
  window.IBTInvoiceDocuments = {
    archive, listForPeriod, showForPeriod, downloadPeriod, cleanupPending, activate, bucket:BUCKET
  };
  window.addEventListener('ibt-role-changed', activate);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activate, { once:true });
  } else activate();
})();
