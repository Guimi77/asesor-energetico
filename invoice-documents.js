/* Private invoice PDF archive. Structured history remains the source of truth. */
(() => {
  'use strict';
  const BUCKET = 'invoice-originals';
  const MAX_SIZE = 20 * 1024 * 1024;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const active = () => window.ibtSupabase && ['admin','staff','client'].includes(window.ibtCurrentProfile?.role);
  const archiveError = (reason) => ({ status:'error', reason });
  async function findInvoice(parsed, savedResult, supplyId=null) {
    // The backend has already identified and persisted the invoice.
    // CUPS suffixes (e.g. 0F) are NOT evidence of validity and must
    // never drive document ownership or server authorization.
    const invoiceId = String(savedResult?.invoice_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoiceId)) {
      throw Error('El histórico no ha confirmado la identidad de la factura; PDF pendiente');
    }
    const { data: invoices, error } = await window.ibtSupabase.from('invoices')
      .select('id,supply_id,invoice_number,billing_start,billing_end,superseded_by')
      .eq('id', invoiceId).limit(2);
    if (error) throw error;
    if (invoices?.length !== 1 || invoices[0].superseded_by) {
      throw Error('Factura histórica no accesible o sustituida; PDF pendiente');
    }
    const row = invoices[0];
    if ((supplyId && row.supply_id !== supplyId) || row.invoice_number !== parsed?.invoiceNumber ||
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
  async function archive(file, parsed, savedResult, guard=null) {
    const current=()=>!guard||guard.stillAuthorized();
    const pending=()=>({status:'pending'});
    if (!current()) return pending();
    if (!active()) return archiveError('Sesión no autorizada');
    if (guard&&(!guard.actor||!guard.supplyId)) return archiveError('Identidad de archivo no confirmada');
    if (!file || file.size < 5 || file.size > MAX_SIZE) return archiveError('Tamaño PDF no permitido (máximo 20 MB)');
    try {
      const db = window.ibtSupabase;
      const invoiceId = await findInvoice(parsed, savedResult, guard?.supplyId);
      if (!current()) return pending();
      const sha256 = await fingerprint(file);
      if (!current()) return pending();
      const path = invoiceId + '/' + sha256 + '.pdf';
      const { data: already, error: readError } = await db.from('invoice_documents')
        .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
      if (!current()) return pending();
      if (readError) throw readError;
      if (already?.length) return { status:'existing', invoiceId, id:already[0].id };
      if (guard) {
        const {data,error} = await db.auth.getUser();
        if (!current() || error || data?.user?.id !== guard.actor) return pending();
      }
      const { error: uploadError } = await db.storage.from(BUCKET).upload(
        path, file, { contentType:'application/pdf', upsert:false, cacheControl:'0' }
      );
      if (!current()) return pending();
      if (uploadError) {
        // A concurrent operation may have finished the link in the meantime.
        const { data: concurrent, error: checkError } = await db.from('invoice_documents')
          .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
        if (!current()) return pending();
        if (!checkError && concurrent?.length) return { status:'existing', invoiceId, id:concurrent[0].id };
        // A prior upload whose metadata write failed leaves the immutable object in Storage.
        // Recover ONLY from an already-existing-object error. The database trigger verifies
        // that this object was uploaded by the current authenticated user.
        const code = String(uploadError.statusCode ?? uploadError.status ?? uploadError.code ?? '');
        const message = String(uploadError.message ?? '');
        if (code !== '409' && !/resource already exists|object already exists|duplicate/i.test(message)) throw uploadError;
      }
      const { data: userData, error: userError } = await db.auth.getUser();
      if (!current() || (guard && userData?.user?.id !== guard.actor)) return pending();
      if (userError || !userData?.user?.id) throw (userError || Error('Sesión caducada'));
      const { data: saved, error: metadataError } = await db.from('invoice_documents')
        .insert({ invoice_id:invoiceId, sha256, object_path:path,
          original_filename:String(file.name || 'factura.pdf').slice(0,255),
          size_bytes:file.size, content_type:'application/pdf', uploaded_by:userData.user.id })
        .select('id').single();
      if (!current()) return pending();
      if (metadataError) {
        // Two concurrent uploads may legitimately race to insert the same metadata row.
        if (String(metadataError.code || '') === '23505') {
          const { data: duplicate, error: duplicateError } = await db.from('invoice_documents')
            .select('id').eq('invoice_id', invoiceId).eq('sha256', sha256).limit(1);
          if (!current()) return pending();
          if (!duplicateError && duplicate?.length) return { status:'existing', invoiceId, id:duplicate[0].id };
        }
        throw metadataError;
      }
      return { status:'stored', invoiceId, id:saved.id };
    } catch (error) {
      if (!current()) return pending();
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

  // Removing a PDF and deleting a historical invoice are NEVER the same action.
  // Both server endpoints recheck active admin privileges independently of UI.
  const isAdmin = () => window.ibtCurrentProfile?.role === 'admin' && !!window.ibtSupabase;
  const deletionBlockers = Object.freeze({
    pdf_documents_or_cleanup_pending:'Hay PDF asociados o borrados físicos pendientes. Los documentos se gestionan por separado.',
    history_reviews_linked:'Hay revisiones históricas vinculadas a esta factura.',
    rectification_chain_linked:'La factura forma parte de una cadena de rectificación.',
    incidents_linked:'Hay incidencias vinculadas a esta factura.',
    recommendations_linked:'Hay recomendaciones vinculadas a esta factura.'
  });
  const button = (label, cls) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = cls || 'secondary';
    node.textContent = label;
    return node;
  };
  async function adminRemovePdfOnly(invoiceId, doc) {
    if (!isAdmin()) throw Error('Acceso de administración denegado');
    if (!window.confirm('¿Eliminar SOLO el archivo PDF «' + doc.original_filename +
       '»? Los consumos, importes, gráficas y datos del histórico NO se borrarán.')) return {status:'cancelled'};
    const typed = window.prompt('Escribe el nombre EXACTO del archivo PDF para confirmar:', '');
    if (typed !== doc.original_filename) return {status:'cancelled'};
    const reason = window.prompt('Motivo del borrado del PDF (mínimo 8 caracteres):', '');
    if (!reason || reason.trim().length < 8) return {status:'cancelled'};
    const { data, error } = await window.ibtSupabase.rpc('admin_remove_invoice_pdf_only_v1',{
      p_invoice_id:doc.invoice_id,
      p_document_id:doc.id,
      p_confirm_filename:typed,
      p_reason:reason.trim()
    });
    if (error) throw error;
    if (data?.reason === 'verified_external_backup_required') {
      return {status:'blocked', reason:'Este PDF no tiene una copia cifrada externa verificada recientemente. No se ha borrado ningún documento ni dato histórico.'};
    }
    if (!data?.ok || data.mode !== 'pdf_unlinked_cleanup_pending')
      throw Error('La base de datos no confirmó el borrado del PDF: ' + (data?.reason || 'error'));
    // The metadata was removed transactionally and no ordinary user can now
    // download that object. The physical delete may be retried independently.
    const cleanup = await cleanupPending();
    return {status:cleanup.status==='complete' ? 'removed' : 'queued', cleanup};
  }
  async function adminRemoveHistoryOnly(invoiceId) {
    if (!isAdmin()) throw Error('Acceso de administración denegado');
    const { data:preview, error:previewError } = await window.ibtSupabase.rpc(
      'admin_preview_invoice_history_removal_v1',{p_invoice_id:invoiceId});
    if (previewError) throw previewError;
    if (!preview?.ok) throw Error('No se pudo identificar la factura histórica');
    if (!preview.can_delete) {
      return { status:'blocked', reasons:(preview.blockers || []).map(
        code => deletionBlockers[code] || 'Existe una relación histórica pendiente de revisión.'
      ) };
    }
    const desc = preview.invoice_number + ' · ' + (preview.billing_start || 'sin fecha') +
      ' a ' + (preview.billing_end || 'sin fecha');
    if (!window.confirm('ELIMINAR DATOS DEL HISTÓRICO de la factura ' + desc +
       '?\n\nSe eliminarán los consumos, importes y detalle energético de esta factura. NO se borran PDF automáticamente. Solo se permite si previamente no queda ningún archivo vinculado.\n\nSe conservará una auditoría privada.')) {
      return {status:'cancelled'};
    }
    const typed = window.prompt('Escribe exactamente el NÚMERO DE FACTURA para confirmar:', '');
    if (typed !== preview.invoice_number) return {status:'cancelled'};
    const reason = window.prompt('Motivo de eliminar estos datos históricos (mínimo 8 caracteres):', '');
    if (!reason || reason.trim().length < 8) return {status:'cancelled'};
    if (!window.confirm('ÚLTIMA CONFIRMACIÓN: ¿Eliminar los datos históricos de ' +
       preview.invoice_number + '? Esto modificará los cálculos y gráficas del suministro.')) {
      return {status:'cancelled'};
    }
    if (!isAdmin()) throw Error('Los permisos de administración han cambiado');
    const {data,error} = await window.ibtSupabase.rpc('admin_remove_invoice_history_only_v1',{
      p_invoice_id:invoiceId,
      p_confirm_number:typed,
      p_expected_signature:preview.signature,
      p_reason:reason.trim()
    });
    if (error) throw error;
    if (!data?.ok || data.mode !== 'historic_invoice_deleted') {
      return {status:'blocked',reasons:[data?.reason==='confirmation_or_preview_stale'
        ? 'La factura cambió durante la confirmación. Actualiza el histórico e inténtalo de nuevo.'
        : 'No se ha eliminado la factura. Hay relaciones o documentación que revisar.']};
    }
    window.dispatchEvent(new CustomEvent('xtra-history-saved',{detail:{mode:'admin_invoice_history_deleted'}}));
    return {status:'removed'};
  }
  function showAdminActions(invoiceId, docs, host) {
    if (!isAdmin()) return;
    const pane = document.createElement('details');
    pane.className = 'history-admin-deletion';
    const heading = document.createElement('summary');
    heading.textContent = 'Administrar PDF y datos históricos';
    pane.append(heading);
    const pdfSection = document.createElement('div');
    pdfSection.className = 'history-admin-deletion-section';
    const pdfTitle = document.createElement('strong');
    pdfTitle.textContent = 'PDF originales (sin borrar histórico)';
    pdfSection.append(pdfTitle);
    if (!docs.length) {
      const note = document.createElement('small');
      note.textContent = 'No hay PDF archivados para este periodo.';
      pdfSection.append(note);
    }
    const feedback = document.createElement('small');
    feedback.className = 'history-pdf-note';
    for (const doc of docs) {
      const row = document.createElement('div');
      row.className = 'history-admin-document-row';
      const name = document.createElement('span');
      name.textContent = doc.original_filename + ' · ' + (doc.invoice_number || 'Factura');
      const remove = button('Eliminar este PDF','secondary history-admin-delete-pdf');
      remove.addEventListener('click',async()=>{
        if (remove.disabled || !isAdmin()) return;
        remove.disabled = true;
        feedback.textContent = '';
        try {
          const outcome = await adminRemovePdfOnly(invoiceId,doc);
          if (outcome.status === 'blocked') {
            feedback.textContent = outcome.reason;
          } else if (outcome.status==='removed' || outcome.status==='queued') {
            await showForPeriod(invoiceId,host);
            // The refresh deliberately hides the removed PDF and leaves the
            // historical energy period intact.
            const message = document.createElement('small');
            message.className = 'history-pdf-note';
            message.textContent = outcome.status==='removed'
              ? 'PDF eliminado; los datos históricos permanecen.'
              : 'PDF desvinculado; eliminación física pendiente para reintento. Los datos históricos permanecen.';
            host.append(message);
          }
        } catch (error) {
          console.warn('Borrado aislado del PDF no confirmado',error);
          feedback.textContent = 'No se pudo confirmar el borrado del PDF. No se han tocado los datos históricos.';
        } finally { remove.disabled = false; }
      });
      row.append(name,remove);
      pdfSection.append(row);
    }
    pdfSection.append(feedback);
    const historySection = document.createElement('div');
    historySection.className = 'history-admin-deletion-section';
    const historyTitle = document.createElement('strong');
    historyTitle.textContent = 'Datos energéticos del histórico (sin borrado automático de PDF)';
    const desc = document.createElement('small');
    desc.textContent = 'Solo una factura. Bloqueado si tiene PDF, rectificaciones, incidencias u otras relaciones.';
    const erase = button('Eliminar datos de esta factura','secondary history-admin-delete-history');
    const result = document.createElement('small');
    result.className = 'history-pdf-note';
    erase.addEventListener('click',async()=>{
      if (erase.disabled || !isAdmin()) return;
      erase.disabled = true;
      result.textContent = '';
      try {
        const outcome=await adminRemoveHistoryOnly(invoiceId);
        if (outcome.status==='blocked') {
          result.textContent = 'Operación bloqueada: '+outcome.reasons.join(' ');
        } else if (outcome.status==='removed') {
          host.replaceChildren();
          host.textContent='Datos de la factura eliminados del histórico; otros periodos y suministros conservados.';
        }
      } catch (error) {
        console.warn('Borrado del histórico rechazado',error);
        result.textContent='No se ha eliminado el histórico: error de autorización o validación.';
      } finally { erase.disabled = false; }
    });
    historySection.append(historyTitle,desc,erase,result);
    pane.append(pdfSection,historySection);
    host.append(pane);
  }

  async function showCopiesForPeriod(invoiceId, host) {
    if (!host) return;
    const token = ++periodRequest;
    const profile = window.ibtCurrentProfile;
    const db = window.ibtSupabase;
    const session = () => token === periodRequest && host.isConnected !== false &&
      profile === window.ibtCurrentProfile && db === window.ibtSupabase && active() && profile?.active !== false;
    host.replaceChildren();
    host.textContent = 'Comprobando copia sin datos bancarios…';
    try {
      if (!session() || !UUID.test(String(invoiceId || ''))) throw Error('Factura no autorizada');
      const {data,error} = await db.rpc('list_invoice_period_safe_copies',{p_invoice_id:invoiceId});
      if (!session()) return;
      if (error || !Array.isArray(data)) throw Error('Copia no disponible');
      host.replaceChildren();
      if (!data.length) {
        host.textContent = 'No hay una copia informativa disponible para este periodo.';
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary history-pdf-download';
      button.textContent = data.length === 1 ? 'Descargar copia sin datos bancarios' : 'Descargar copias sin datos bancarios ('+data.length+' PDF · ZIP)';
      const feedback = document.createElement('small');
      feedback.className = 'history-pdf-note';
      feedback.setAttribute('role','status');
      button.addEventListener('click',async()=>{
        if (button.disabled || !session()) return;
        button.disabled = true;
        feedback.textContent = 'Preparando copia informativa…';
        try{
          if (!window.IBTInvoiceSafeCopy?.build) throw Error('Generador de copias no disponible');
          const files = data.map((record,i)=>({
            name:'Copia_informativa_'+String(i+1).padStart(3,'0')+'.pdf',
            blob:window.IBTInvoiceSafeCopy.build(record)
          }));
          if (files.length === 1) {
            if (!session()) return;
            saveBlob(files[0].blob,files[0].name);
          } else {
            if (typeof window.JSZip !== 'function') throw Error('Generador ZIP no disponible');
            const zip = new window.JSZip();
            files.forEach(file=>zip.file(file.name,file.blob));
            const archive = await zip.generateAsync({type:'blob',compression:'STORE'});
            if (!session()) return;
            saveBlob(archive,'Copias_informativas_del_periodo.zip');
          }
          if (session()) feedback.textContent = 'Copia informativa descargada. No sustituye a la factura original.';
        }catch{
          if (session()) feedback.textContent = 'No se pudo generar la copia sin datos bancarios.';
        }finally{
          button.disabled = false;
        }
      });
      const note = document.createElement('small');
      note.className = 'history-pdf-note';
      note.textContent = 'PDF informativo del histórico; el original está reservado a administración.';
      host.append(button,note,feedback);
    }catch{
      if (session()) host.textContent = 'No se pudo consultar la copia sin datos bancarios.';
    }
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
        showAdminActions(invoiceId, docs, host);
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
      showAdminActions(invoiceId, docs, host);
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
    archive, listForPeriod, showForPeriod, showCopiesForPeriod, downloadPeriod, cleanupPending, adminRemovePdfOnly, adminRemoveHistoryOnly, activate, bucket:BUCKET
  };
  window.addEventListener('ibt-role-changed', activate);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activate, { once:true });
  } else activate();
})();
