/* Exportación integral de datos energéticos. Se ejecuta en el navegador autenticado.
   Los contactos e IBAN se leen exclusivamente mediante RPC internas con control de sesión.
   No contiene claves privilegiadas ni genera documentos en el servidor público. */
(() => {
  'use strict';

  const TABLES = [
    ['clients','Clientes'],
    ['holders','Titulares'],
    ['supplies','Suministros'],
    ['invoices','Facturas'],
    ['invoice_energy_periods','Energía periodos'],
    ['invoice_power_periods','Potencia periodos'],
    ['invoice_maximeters','Maxímetros'],
    ['invoice_excesses','Excesos'],
    ['invoice_reactive','Reactiva'],
    ['invoice_adjustments','Ajustes'],
    ['invoice_tax_lines','Impuestos'],
    ['invoice_distributor_rights','Derechos'],
    ['invoice_compensation_periods','Compensaciones'],
    ['invoice_pricing_assessments','Precios analizados'],
    ['invoice_documents','Documentos metadatos'],
    ['incidents','Incidencias'],
    ['recommendations','Recomendaciones'],
    ['supply_events','Eventos suministros'],
    ['supply_work_items','Gestiones'],
    ['audit_log','Auditoría']
  ];
  const EMPTY = Object.freeze({});
  const normalize = value => String(value ?? '').trim();
  const safe = value => {
    if (value == null) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    const valueStr = typeof value === 'object' ? JSON.stringify(value) : String(value);
    // Impedir que un valor procedente de la BD se ejecute como fórmula de Excel.
    return /^\s*[=+@\-]/.test(valueStr) || /^[\t\r\n]/.test(valueStr) ? "'" + valueStr : valueStr;
  };
  const fullName = item => normalize(item?.alias || item?.name);
  const titleMap = {
    id:'ID',client_id:'ID cliente',holder_id:'ID titular',supply_id:'ID suministro',
    invoice_id:'ID factura',portfolio_id:'ID grupo',cups:'CUPS',
    bank_account:'IBAN / Cuenta bancaria',email:'Correo electrónico',phone:'Teléfono'
  };
  const title = key => titleMap[key] || key.replace(/_/g,' ').replace(/^\w/,l=>l.toUpperCase());

  const REQUEST_TIMEOUT_MS = 30000;
  let activeExport = null;
  const failIfAborted = signal => {
    if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
  };
  async function limitedRequest(promise, signal, label) {
    failIfAborted(signal);
    let timer;
    let onAbort;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Tiempo de espera agotado consultando ' + label)), REQUEST_TIMEOUT_MS);
    });
    const abort = new Promise((_, reject) => {
      onAbort = () => reject(new Error('Exportación cancelada por el usuario.'));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([Promise.resolve(promise), timeout, abort]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }
  async function allRows(db, table, signal) {
    const rows = [];
    const size = 500;
    const key = table === 'invoice_pricing_assessments' ? 'invoice_id' : 'id';
    for (let offset=0; ;offset+=size) {
      failIfAborted(signal);
      const query=db.from(table).select('*').order(key).range(offset,offset+size-1);
      const {data,error} = await limitedRequest(
        typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query,
        signal, table + ' (filas ' + (offset+1) + ' a ' + (offset+size) + ')'
      );
      if (error) throw new Error('No se puede leer ' + table + ': ' + error.message);
      if (!Array.isArray(data)) throw new Error('Respuesta inválida en ' + table);
      rows.push(...data);
      if (data.length < size) break;
      if (offset >= 100000) throw new Error('Exportación excesivamente grande: ' + table);
    }
    const ids = rows.map(x=>x[key]);
    if (new Set(ids).size !== ids.length) throw new Error('Se han encontrado IDs repetidos en ' + table);
    const countQuery=db.from(table).select(key,{head:true,count:'exact'});
    const {count,error}=await limitedRequest(
      typeof countQuery.abortSignal === 'function' ? countQuery.abortSignal(signal) : countQuery,
      signal, 'recuento ' + table
    );
    if (error || count == null || count !== rows.length) {
      throw new Error('El total de ' + table + ' no coincide: ' + rows.length + '/' + (count ?? '?') + '. No se genera un Excel parcial.');
    }
    return rows;
  }
  async function verifiedTables(db, signal, progress) {
    const tables = {};
    let next = 0;
    let completed = 0;
    async function worker() {
      while (next < TABLES.length) {
        failIfAborted(signal);
        const [table,label] = TABLES[next++];
        progress('Leyendo ' + label + ' (' + completed + '/' + TABLES.length + ')');
        tables[table] = await allRows(db,table,signal);
        completed++;
        progress('Leídas ' + completed + '/' + TABLES.length + ' tablas');
      }
    }
    try {
      await Promise.all(Array.from({length:3}, () => worker()));
    } catch (error) {
      throw error;
    }
    failIfAborted(signal);
    return tables;
  }
  async function privateData(db, signal, progress) {
    const requests = [
      ['get_internal_billing_profiles','Datos de contacto privados'],
      ['get_internal_aliases','Alias privados'],
      ['get_internal_supply_portfolios','Agrupaciones comerciales']
    ];
    const result = {};
    for (const [rpc,label] of requests) {
      progress('Leyendo ' + label + '…');
      const {data,error} = await limitedRequest(db.rpc(rpc),signal,label);
      if (error || !data || data.ok === false) {
        throw new Error('No se puede recuperar ' + label + ': ' + (error?.message || data?.reason || 'sin autorización'));
      }
      result[rpc] = data;
    }
    const contacts=result.get_internal_billing_profiles;
    if (!contacts.holders || !contacts.supplies || !contacts.legacy_clients) {
      throw new Error('Faltan apartados de contacto en la respuesta privada');
    }
    const aliases=result.get_internal_aliases;
    if (!aliases.clients || !aliases.supplies) throw new Error('No se han recuperado los alias completos');
    const groups=result.get_internal_supply_portfolios;
    if (!Array.isArray(groups.groups) || typeof groups.members !== 'object') {
      throw new Error('No se han recuperado las agrupaciones completas');
    }
    return {contacts,aliases,groups};
  }
  function ensureLinks(t,secret) {
    const clients=new Set(t.clients.map(x=>x.id));
    const holders=new Set(t.holders.map(x=>x.id));
    const supplies=new Set(t.supplies.map(x=>x.id));
    if (t.holders.some(h=>!clients.has(h.client_id)) || t.supplies.some(s=>!holders.has(s.holder_id))) {
      throw new Error('El maestro contiene relaciones incompletas entre clientes, titulares o suministros');
    }
    for (const [key,set] of [
      [Object.keys(secret.contacts.holders),holders],
      [Object.keys(secret.contacts.supplies),supplies],
      [Object.keys(secret.contacts.legacy_clients),clients],
      [Object.keys(secret.aliases.clients),clients],
      [Object.keys(secret.aliases.supplies),supplies],
      [Object.keys(secret.groups.members),supplies]
    ]) if (key.some(id=>!set.has(id))) {
      throw new Error('Hay datos privados sin maestro relacionado. No se omitirán silenciosamente.');
    }
    for (const [table,key,ids] of [
      ['invoices','supply_id',supplies],
      ['supply_events','supply_id',supplies],
      ['supply_work_items','supply_id',supplies]
    ]) if (t[table].some(x=>x[key] && !ids.has(x[key]))) {
      throw new Error('Relaciones incompletas en ' + table);
    }
    const invoiceIds=new Set(t.invoices.map(x=>x.id));
    const detailTables=TABLES.map(x=>x[0]).filter(x=>x.startsWith('invoice_'));
    for (const table of detailTables) {
      if (t[table].some(x=>x.invoice_id && !invoiceIds.has(x.invoice_id))) {
        throw new Error('Detalle de factura sin cabecera en ' + table);
      }
    }
  }
  const technicalColumns = new Set([
    'ID cliente','ID titular','ID suministro','ID grupo','Origen potencias',
    'Notas cliente','Notas titular','Notas suministro',
    'Creación cliente','Actualización cliente','Creación titular','Actualización titular',
    'Creación suministro','Actualización suministro'
  ]);
  const allMainHeaders = [
    'ID cliente','Cliente / grupo','Alias cliente','Tipo cliente','NIF cliente','Referencia cliente','Estado cliente',
    'Email cliente','Teléfono cliente','IBAN cliente',
    'ID titular','Titular','NIF titular','Estado titular','Email titular','Teléfono titular','IBAN titular',
    'ID suministro','Nombre suministro','Alias suministro','CUPS','Dirección','Localidad','Provincia','Código postal',
    'Comercializadora actual','Comercializadora manual','Distribuidora','Tarifa','Contrato','Estado suministro',
    'Email propio suministro','Teléfono propio suministro','IBAN propio suministro',
    'Email efectivo','Origen email','Teléfono efectivo','Origen teléfono','IBAN efectivo','Origen IBAN',
    'Grupo comercial','Alias grupo','ID grupo',
    'P1 (kW)','P2 (kW)','P3 (kW)','P4 (kW)','P5 (kW)','P6 (kW)',
    'Máxima potencia contratable (kW)','Origen potencias',
    'Notas cliente','Notas titular','Notas suministro',
    'Creación cliente','Actualización cliente','Creación titular','Actualización titular','Creación suministro','Actualización suministro'
  ];
  const mainHeaders = allMainHeaders.filter(label => !technicalColumns.has(label));
  function strength(raw,index) {
    const value=raw?.['P'+index] ?? raw?.['p'+index] ?? null;
    return value==null || value==='' ? '' : Number.isFinite(Number(value)) ? Number(value) : safe(value);
  }
  function mainRows(t,secret) {
    const hByC=new Map(),sByH=new Map();
    t.holders.forEach(h=>{if(!hByC.has(h.client_id))hByC.set(h.client_id,[]);hByC.get(h.client_id).push(h);});
    t.supplies.forEach(s=>{if(!sByH.has(s.holder_id))sByH.set(s.holder_id,[]);sByH.get(s.holder_id).push(s);});
    const rows=[];
    const groupsById=new Map(secret.groups.groups.map(g=>[g.id,g]));
    const one=(c,h,s)=>{
      const cc=secret.contacts.legacy_clients[c?.id] || EMPTY;
      const hc=secret.contacts.holders[h?.id] || EMPTY;
      const sc=secret.contacts.supplies[s?.id] || EMPTY;
      const source=field=>sc[field] ? 'Suministro' : hc[field] ? 'Titular' : cc[field] ? 'Cliente' : 'Sin datos';
      const effective=field=>sc[field] || hc[field] || cc[field] || '';
      const group=groupsById.get(secret.groups.members[s?.id]) || EMPTY;
      const data=[
        c?.id,c?.name,secret.aliases.clients[c?.id],c?.client_type,c?.tax_id,c?.reference,c?.status,
        cc.email,cc.phone,cc.bank_account,
        h?.id,h?.legal_name,h?.tax_id,h?.status,hc.email,hc.phone,hc.bank_account,
        s?.id,s?.supply_name,secret.aliases.supplies[s?.id],s?.cups,s?.address,s?.city,s?.province,s?.postal_code,
        s?.current_retailer,s?.manual_retailer,s?.current_distributor,s?.current_tariff,s?.current_contract_number,s?.status,
        sc.email,sc.phone,sc.bank_account,
        effective('email'),source('email'),effective('phone'),source('phone'),effective('bank_account'),source('bank_account'),
        group.name,group.alias,group.id,
        ...[1,2,3,4,5,6].map(i=>strength(s?.contracted_power_kw,i)),
        s?.max_contractable_power_kw,s?.power_profile_source,
        c?.notes,h?.notes,s?.notes,
        c?.created_at,c?.updated_at,h?.created_at,h?.updated_at,s?.created_at,s?.updated_at
      ];
      if(data.length!==allMainHeaders.length)throw new Error('Columnas de cartera incoherentes');
      rows.push(data.filter((_,index)=>!technicalColumns.has(allMainHeaders[index])).map(safe));
    };
    for(const c of t.clients) {
      const holders=hByC.get(c.id) || [];
      if(!holders.length)one(c,null,null);
      for(const h of holders) {
        const supplies=sByH.get(h.id) || [];
        if(!supplies.length)one(c,h,null);
        for(const s of supplies)one(c,h,s);
      }
    }
    return rows.sort((a,b)=>[a[1],a[11],a[20]].join('|').localeCompare([b[1],b[11],b[20]].join('|'),'es'));
  }
  function sheet(wb,name,headers,rows) {
    const ws=window.XLSX.utils.aoa_to_sheet([headers,...rows]);
    ws['!autofilter']={ref:ws['!ref']};
    ws['!cols']=headers.map(h=>({wch:Math.min(45,Math.max(14,h.length+3))}));
    ws['!freeze']={xSplit:0,ySplit:1};
    headers.forEach((_,i)=>{
      const cell=ws[window.XLSX.utils.encode_cell({r:0,c:i})];
      if(cell)cell.s={font:{bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'17365D'}},alignment:{wrapText:true}};
    });
    window.XLSX.utils.book_append_sheet(wb,ws,name);
  }
  function records(wb,name,rows,preferred=[]) {
    const keys=[...new Set([...preferred,...rows.flatMap(row=>Object.keys(row))])];
    if(!keys.length)keys.push('id');
    sheet(wb,name,keys.map(title),rows.map(row=>keys.map(key=>safe(row[key]))));
  }
  function contactRows(secret) {
    const rows=[];
    for (const [kind,map] of [
      ['Cliente',secret.contacts.legacy_clients],
      ['Titular',secret.contacts.holders],
      ['Suministro',secret.contacts.supplies]
    ]) for(const [id,d] of Object.entries(map)) {
      rows.push({tipo:kind,id,correo:d.email,telefono:d.phone,iban:d.bank_account});
    }
    return rows;
  }
  function buildWorkbook(t,secret) {
    const wb=window.XLSX.utils.book_new();
    sheet(wb,'Cartera para análisis',mainHeaders,mainRows(t,secret));
    for(const [table,label] of TABLES) records(wb,label,t[table]);
    records(wb,'Contactos privados',contactRows(secret),['tipo','id','correo','telefono','iban']);
    records(wb,'Alias clientes',Object.entries(secret.aliases.clients).map(([client_id,alias])=>({client_id,alias})));
    records(wb,'Alias suministros',Object.entries(secret.aliases.supplies).map(([supply_id,alias])=>({supply_id,alias})));
    records(wb,'Grupos comerciales',secret.groups.groups);
    records(wb,'Miembros grupos',Object.entries(secret.groups.members).map(([supply_id,portfolio_id])=>({supply_id,portfolio_id})));
    const desc=[
      ['Exportación','Cartera energética completa: datos maestros, contactos privados, histórico y detalle almacenado.'],
      ['Fecha UTC',new Date().toISOString()],
      ['Fuente','Supabase · asesor-energetico · datos accesibles a la sesión administradora'],
      ['Documentos','Solo metadatos de PDFs guardados. Los binarios de documentos no se incluyen en este Excel.'],
      ['Sin datos','Celda vacía significa no disponible; nunca se interpreta como cero real.'],
      ['Cliente / titular / CUPS','La primera hoja es para análisis y oculta IDs, notas internas y marcas de tiempo. Las hojas de detalle conservan las relaciones originales para trazabilidad.'],
      ['Confidencialidad','Archivo con IBAN y datos personales: guardar en ubicación privada y no compartir sin autorización.'],
      ...TABLES.map(([key,label])=>['Registros: '+label,t[key].length]),
      ['Registros: Contactos privados',contactRows(secret).length],
      ['Registros: Grupos comerciales',secret.groups.groups.length]
    ];
    sheet(wb,'Información', ['Concepto','Detalle'],desc.map(row=>row.map(safe)));
    return wb;
  }
  function checkCarteraRelations(t,secret) {
    const clients=new Set(t.clients.map(r=>r.id));
    const holders=new Set(t.holders.map(r=>r.id));
    const supplies=new Set(t.supplies.map(r=>r.id));
    if(t.holders.some(r=>!clients.has(r.client_id)) || t.supplies.some(r=>!holders.has(r.holder_id))) {
      throw new Error('Relaciones incompletas entre cliente, titular y suministro.');
    }
    const checks=[
      [secret.contacts.legacy_clients,clients],
      [secret.contacts.holders,holders],
      [secret.contacts.supplies,supplies],
      [secret.aliases.clients,clients],
      [secret.aliases.supplies,supplies],
      [secret.groups.members,supplies]
    ];
    for(const [items,ids] of checks) if(Object.keys(items).some(id=>!ids.has(id))) {
      throw new Error('Existen contactos o grupos sin entidad vinculada. No se descargará información incompleta.');
    }
  }
  async function exportNow(button) {
    if(activeExport) {activeExport.abort();button.textContent='Cancelando…';return;}
    if(window.ibtCurrentProfile?.role!=='admin' || window.ibtCurrentProfile.active===false) {
      window.alert('Solo un administrador activo puede exportar contactos e IBAN.');return;
    }
    const db=window.ibtSupabase;
    if(!db || typeof window.XLSX?.writeFile!=='function') {
      window.alert('No está disponible la sesión o la librería XLSX.');return;
    }
    const controller=new AbortController();
    activeExport=controller;
    const status=document.getElementById('portfolioExportProgress') || document.createElement('span');
    status.id='portfolioExportProgress';
    status.setAttribute('role','status');
    status.setAttribute('aria-live','polite');
    status.style.cssText='display:inline-block;max-width:290px;font-size:12px;margin-left:8px;vertical-align:middle;white-space:normal';
    if(!status.parentElement)button.insertAdjacentElement('afterend',status);
    const progress=message=>{status.textContent=message;};
    button.textContent='Cancelar exportación';
    button.disabled=false;
    try {
      const secret=await privateData(db,controller.signal,progress);
      const tables={};
      // Solo 3 tablas maestras. Nunca leer facturas ni historico.
      for(const table of ['clients','holders','supplies']) {
        progress('Leyendo '+table+'…');
        tables[table]=await allRows(db,table,controller.signal);
      }
      failIfAborted(controller.signal);
      progress('Verificando cartera…');
      checkCarteraRelations(tables,secret);
      progress('Generando Excel de clientes y suministros…');
      await new Promise(resolve=>setTimeout(resolve,0));
      failIfAborted(controller.signal);
      const wb=window.XLSX.utils.book_new();
      sheet(wb,'Cartera para análisis',mainHeaders,mainRows(tables,secret));
      const filename='ELECTRICA_BT_Cartera_Clientes_'+new Date().toISOString().slice(0,10)+'.xlsx';
      window.XLSX.writeFile(wb,filename);
      progress('Excel generado. Revisa las descargas del navegador.');
    } catch(error) {
      const wasCancelled=controller.signal.aborted;
      if(!wasCancelled)controller.abort();
      progress(error?.message||'Error al exportar');
      console.error('Error en exportación de cartera',error);
      if(!wasCancelled)window.alert('Exportación cancelada; no se ha generado un Excel incompleto: '+(error?.message||'error desconocido'));
    } finally {
      activeExport=null;
      button.disabled=false;
      button.textContent='Exportar cartera a Excel';
    }
  }
  function initialize() {
    const container=document.querySelector('#clientesView .master-buttons');
    if(!container)return;
    const button=document.getElementById('exportClientPortfolio') || document.createElement('button');
    button.id='exportClientPortfolio';
    button.type='button';
    button.className='secondary';
    button.textContent='Exportar cartera a Excel';
    const refresh=()=>{button.hidden=window.ibtCurrentProfile?.role!=='admin';};
    if(!button.parentElement)container.appendChild(button);
    if(!button.dataset.fullExportBound) {
      button.addEventListener('click',()=>exportNow(button));
      button.dataset.fullExportBound='true';
      window.addEventListener('ibt-role-changed',refresh);
    }
    refresh();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});
  else initialize();
})();