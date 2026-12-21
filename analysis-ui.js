(() => {
  'use strict';

  const INTERNAL_ROLES = new Set(['admin','staff']);
  const ALL_CLIENTS = '__all__';
  const INVOICE_BATCH_SIZE = 8;
  const PAGE_SIZE = 100;
  const timedOut=error=>error?.code==='57014'||/statement timeout/i.test(String(error?.message||''));
  const PHONE_DISPLAY = '661 728 397';
  const PHONE_LINK = '661728397';
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const activeStatus = (value) => {
    const status = String(value || 'active').trim().toUpperCase();
    return status === 'ACTIVE' || status === 'ACTIVO' || status.startsWith('ACTIVO ·');
  };

  const state = {
    clients: [],
    holders: [],
    supplies: [],
    records: [],
    clientId: '',
    loading: false,
    loadToken: 0,
  };

  function ensureView() {
    let view = $('#analisisView');
    if (!view) {
      view = document.createElement('div');
      view.id = 'analisisView';
      view.className = 'app-view hidden';
      const users = $('#usersView');
      if (users?.parentNode) users.parentNode.insertBefore(view, users);
      else document.querySelector('.app-shell')?.appendChild(view);
    }
    if (!view.dataset.analysisShell) {
      view.dataset.analysisShell = '1';
      view.innerHTML = `
        <div class="analysis-app energy-review">
          <section class="card analysis-head energy-review-banner">
            <div>
              <p class="eyebrow">Diagnóstico energético</p>
              <h2>Qué merece atención</h2>
              <p>Te mostramos solo los puntos que conviene revisar. No hacemos una propuesta económica ni calculamos ahorros automáticamente.</p>
            </div>
            <div id="analysisClientControl"></div>
          </section>
          <div id="analysisContent"><div class="analysis-loading">Cargando análisis…</div></div>
        </div>`;
    }
    return view;
  }

  function bindNav() {
    const link = document.querySelector('.sidebar nav a[data-view="analisis"]') || [...document.querySelectorAll('.sidebar nav a')].find(a => String(a.textContent || '').trim().includes('Análisis'));
    if (!link || link.dataset.analysisBound === '1') return;
    link.dataset.analysisBound = '1';
    link.dataset.view = 'analisis';
    link.addEventListener('click', () => {
      document.querySelectorAll('.app-view').forEach(view => view.classList.add('hidden'));
      ensureView().classList.remove('hidden');
      document.querySelectorAll('.sidebar nav a').forEach(a => a.classList.toggle('active', a === link));
      if ($('#pageTitle')) $('#pageTitle').textContent = 'Análisis';
      if ($('#pageSubtitle')) $('#pageSubtitle').textContent = 'Qué merece atención y por qué conviene revisarlo.';
      if ($('#pageEyebrow')) $('#pageEyebrow').textContent = 'Diagnóstico energético';
      initialize();
    });
  }

  // The full portfolio is still included, but each request is bounded like
  // Histórico. Keep a deterministic order so repeated dates cannot drop rows.
  async function readPages(makeQuery, request, accepts = () => true, shrinkOnTimeout = true) {
    const rows = [], seen = new Set();
    let offset = 0, size = PAGE_SIZE;
    while (request.current()) {
      let query = makeQuery().order('id', {ascending:true}).range(offset, offset + size - 1);
      if (typeof query.abortSignal === 'function') query = query.abortSignal(request.signal);
      const {data, error} = await query;
      if (!request.current()) return [];
      if (error) {
        if (shrinkOnTimeout && timedOut(error) && size > 10) {
          size = Math.max(10, Math.floor(size / 2));
          continue;
        }
        throw error;
      }
      if (!Array.isArray(data)) throw Error('Resultado incompleto de Análisis.');
      for (const row of data) {
        if (!row?.id || !accepts(row) || seen.has(row.id)) throw Error('Resultado incoherente de Análisis.');
        seen.add(row.id);
        rows.push(row);
      }
      if (data.length < size) return rows;
      offset += data.length;
    }
    return [];
  }
  async function loadClients(request) {
    return readPages(() => request.db.from('clients').select('id,name,status').order('name'),request);
  }

  async function loadScope(clientId, request) {
    const supabase = request.db;
    const allClients = clientId === ALL_CLIENTS && INTERNAL_ROLES.has(window.ibtCurrentProfile?.role);
    const holders = await readPages(() => {
      const q=supabase.from('holders').select('id,client_id,legal_name,status').order('legal_name');
      return allClients ? q : q.eq('client_id', clientId);
    },request,row=>allClients||row.client_id===clientId);
    if (!request.current()) return;
    const holderIds = holders.map(h => h.id);
    const allowedHolders = new Set(holderIds);
    const supplyQuery=()=>supabase.from('supplies').select('id,holder_id,cups,supply_name,address,city,province,current_tariff,status').order('cups');
    let supplies = [];
    if (holderIds.length && allClients) {
      // Preserve the established behavior for unlinked/retired holders.
      supplies = (await readPages(supplyQuery,request)).filter(s=>allowedHolders.has(s.holder_id));
    } else if (holderIds.length) {
      const batchSize = 120; // Only the light supply metadata query uses this group size.
      for (let offset=0; offset<holderIds.length && request.current(); offset+=batchSize) {
        const batch=holderIds.slice(offset,offset+batchSize);
        supplies.push(...await readPages(()=>supplyQuery().in('holder_id',batch),request,s=>batch.includes(s.holder_id)));
      }
    }
    if (!request.current()) return;

    const activeSupplies = supplies.filter(s => activeStatus(s.status));
    const supplyIds = [...new Set(activeSupplies.map(s => s.id))];
    const records = [];
    const invoiceSelect = `
      id,supply_id,invoice_number,billing_start,billing_end,billing_days,tariff,
      consumption_kwh,energy_cost_eur,excess_cost_eur,reactive_cost_eur,total_eur,
      validation_status,reading_status,
      invoice_power_periods(period,contracted_kw),
      invoice_maximeters(period,maximeter_kw,reliable,source),
      invoice_excesses(period,excess_kw,amount_eur),
      invoice_reactive(period,reactive_kvarh,amount_eur)
    `;
    async function readInvoiceBatch(batch) {
      try {
        return await readPages(() => supabase.from('invoices').select(invoiceSelect)
          .in('supply_id',batch).order('billing_start',{ascending:true}),request,row=>batch.includes(row.supply_id),batch.length===1);
      } catch (error) {
        if (!request.current()) return [];
        if (!timedOut(error) || batch.length===1) throw error;
        const split = Math.ceil(batch.length / 2);
        return (await readInvoiceBatch(batch.slice(0,split))).concat(await readInvoiceBatch(batch.slice(split)));
      }
    }
    for (let offset=0; offset<supplyIds.length && request.current(); offset+=INVOICE_BATCH_SIZE) {
      records.push(...await readInvoiceBatch(supplyIds.slice(offset,offset+INVOICE_BATCH_SIZE)));
    }
    if (!request.current()) return;
    if (new Set(records.map(r=>r.id)).size!==records.length) throw Error('Análisis ha recibido facturas repetidas.');
    records.sort((a,b) => String(a.billing_start || '').localeCompare(String(b.billing_start || ''))
      || String(a.id).localeCompare(String(b.id)));
    state.holders = holders;
    state.supplies = supplies;
    state.records = records;
  }

  function clientControl() {
    const host = $('#analysisClientControl');
    if (!host) return;
    const role = window.ibtCurrentProfile?.role;
    const current = state.clients.find(c => c.id === state.clientId) || state.clients[0];
    if (INTERNAL_ROLES.has(role)) {
      const options = [
        `<option value="${ALL_CLIENTS}" ${state.clientId===ALL_CLIENTS?'selected':''}>Todos los clientes</option>`,
        ...state.clients.map(c => `<option value="${esc(c.id)}" ${c.id===state.clientId?'selected':''}>${esc(c.name)}</option>`)
      ].join('');
      host.innerHTML = `<div class="analysis-client-select"><label>Cliente<select id="analysisClient">${options}</select></label></div>`;
      $('#analysisClient')?.addEventListener('change', event => {
        state.clientId = event.target.value;
        refresh({replace:true});
      });
    } else {
      host.innerHTML = `<div class="analysis-client-select"><label>Cliente<div class="analysis-client-fixed">${esc(current?.name || 'Cliente')}</div></label></div>`;
    }
  }

  function fallbackPlain(item) {
    if (item.type === 'excess') return {title:'Estás pagando penalizaciones por superar la potencia contratada',summary:'Hemos detectado cargos por exceso de potencia.',recommendation:'Conviene revisar cuándo se producen los picos.',badge:'Revisar',badgeDetail:item.amount ? `${Number(item.amount).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})} €` : ''};
    if (item.type === 'reactive') return {title:'Estás pagando un coste adicional por energía reactiva',summary:'Hemos detectado cargos por energía reactiva.',recommendation:'Conviene revisar su origen y la compensación existente.',badge:'Revisar',badgeDetail:item.amount ? `${Number(item.amount).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})} €` : ''};
    if (item.type === 'power') return {title:'La potencia contratada podría estar por encima del uso observado',summary:'La demanda registrada se ha mantenido baja respecto a la potencia contratada.',recommendation:'Conviene revisar el histórico completo antes de plantear cambios.',badge:'Estudiar',badgeDetail:''};
    if (item.type === 'reading-quality') return {title:'Faltan datos fiables de consumo en algunas facturas',summary:'Hay periodos cuyo consumo no debe interpretarse todavía como real.',recommendation:'Conviene revisar las lecturas antes de sacar conclusiones.',badge:'Revisar datos',badgeDetail:''};
    if (item.type === 'consumption-up' || item.type === 'consumption-down') return {title:'El consumo ha cambiado de forma importante',summary:'Los últimos periodos se alejan claramente del comportamiento anterior.',recommendation:'Conviene confirmar qué ha cambiado en el uso del suministro.',badge:'Revisar',badgeDetail:''};
    return {title:item.title || 'Hay algo que merece revisión',summary:'Hemos detectado un comportamiento que conviene revisar.',recommendation:'Conviene revisar el suministro con más detalle.',badge:'Revisar',badgeDetail:''};
  }

  function plain(item) {
    try { return window.IBTHumanLanguage?.plain?.(item) || fallbackPlain(item); }
    catch (_) { return fallbackPlain(item); }
  }

  function card(item, priority, supplyMap, holderMap, clientMap, showClient) {
    const supply = supplyMap.get(item.supplyId);
    const holder = holderMap.get(supply?.holder_id);
    const client = clientMap.get(holder?.client_id);
    const copy = plain(item);
    const name = supply?.supply_name || supply?.address || 'Suministro';
    const identity = [showClient ? client?.name : '', holder?.legal_name, supply?.cups].filter(Boolean).join(' · ');
    return `<article class="analysis-item ${priority?'analysis-item-priority':''}" data-supply-id="${esc(item.supplyId || '')}"><div class="analysis-item-top"><div><h3>${esc(copy.title)}</h3><span class="analysis-identity">${esc(name)}${identity ? ` · ${esc(identity)}` : ''}</span><p class="analysis-summary">${esc(copy.summary)}</p><p class="analysis-check"><strong>Qué conviene revisar:</strong> ${esc(copy.recommendation)}</p></div><div class="analysis-badge">${esc(copy.badge || 'Revisar')}${copy.badgeDetail ? `<span>${esc(copy.badgeDetail)}</span>` : ''}</div></div></article>`;
  }

  function groupItemsByClient(priority, other, supplyMap, holderMap, clientMap) {
    const groups = new Map();
    const add = (item, kind) => {
      const supply = supplyMap.get(item.supplyId);
      const holder = holderMap.get(supply?.holder_id);
      const client = clientMap.get(holder?.client_id);
      const clientId = client?.id || holder?.client_id || '__unknown__';
      if (!groups.has(clientId)) groups.set(clientId, { id:clientId, name:client?.name || 'Cliente sin identificar', priority:[], other:[], supplyIds:new Set() });
      const group = groups.get(clientId);
      group[kind].push(item);
      if (item.supplyId) group.supplyIds.add(item.supplyId);
    };
    priority.forEach(item => add(item, 'priority'));
    other.forEach(item => add(item, 'other'));
    return [...groups.values()].sort((a,b) =>
      b.priority.length - a.priority.length ||
      (b.priority.length + b.other.length) - (a.priority.length + a.other.length) ||
      a.name.localeCompare(b.name, 'es', {sensitivity:'base'})
    );
  }

  function renderAllClients(priority, other, supplyMap, holderMap, clientMap) {
    const groups = groupItemsByClient(priority, other, supplyMap, holderMap, clientMap);
    if (!groups.length) return '<section class="card analysis-section"><div class="analysis-empty">No hemos detectado avisos claros con los datos disponibles.</div></section>';
    return `<section class="analysis-client-groups">${groups.map(group => {
      const total = group.priority.length + group.other.length;
      const priorityBlock = group.priority.length
        ? `<div class="analysis-client-subsection"><div class="analysis-client-subsection-head"><strong>Revisar primero</strong><span>${group.priority.length} ${group.priority.length===1?'aviso':'avisos'}</span></div><div class="analysis-list">${group.priority.map(item => card(item,true,supplyMap,holderMap,clientMap,false)).join('')}</div></div>`
        : '';
      const otherBlock = group.other.length
        ? `<div class="analysis-client-subsection"><div class="analysis-client-subsection-head"><strong>Otros avisos</strong><span>${group.other.length} ${group.other.length===1?'aviso':'avisos'}</span></div><div class="analysis-list">${group.other.map(item => card(item,false,supplyMap,holderMap,clientMap,false)).join('')}</div></div>`
        : '';
      return `<details class="card analysis-client-group" open><summary><span class="analysis-client-group-title"><strong>${esc(group.name)}</strong></span><span class="analysis-client-group-counts">${group.priority.length ? `<span class="is-priority">${group.priority.length} prioritario${group.priority.length===1?'':'s'}</span>` : ''}<span>${group.supplyIds.size} CUPS</span><span>${total} ${total===1?'aviso':'avisos'}</span></span></summary><div class="analysis-client-group-body">${priorityBlock}${otherBlock}</div></details>`;
    }).join('')}</section>`;
  }

  function renderContact() {
    const title = '¿Quieres que revisemos alguno de estos puntos?';
    if (window.ibtCurrentProfile?.role !== 'client') {
      return `<section class="card analysis-cta"><div><h2>${title}</h2><p>Llámanos y estudiaremos el caso contigo antes de plantear cualquier cambio.</p></div><a class="analysis-call" href="tel:${PHONE_LINK}">Llamar · ${PHONE_DISPLAY}</a></section>`;
    }
    const phone = '34636078960', email = 'energia@electricabt.com';
    return `<section class="card analysis-cta analysis-customer-contact" aria-labelledby="analysisContactTitle">
      <div class="analysis-contact-intro">
        <img src="assets/energia-bt-lateral.jpg?v=fb457adaa405" alt="Energía BT" width="154" height="60">
        <div><h2 id="analysisContactTitle">${title}</h2><p>Escríbenos o llámanos y revisaremos tu caso contigo.</p></div>
      </div>
      <div class="analysis-contact-actions">
        <a class="analysis-contact-chat" href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer"><span>WhatsApp</span> <span>+34 636 07 89 60</span></a>
        <a href="mailto:${email}">${email}</a>
        <a href="tel:+${phone}">Llamar</a>
      </div>
    </section>`;
  }

  function render() {
    const host = $('#analysisContent');
    if (!host) return;
    const activeSupplies = state.supplies.filter(s => activeStatus(s.status));
    const validRecords = state.records.filter(r => r.validation_status === 'valid');
    let result;
    try {
      result = window.IBTHistoryRecommendations?.build({records:window.IBTHistoryMaximeterEstimates?.withoutSuspect(state.records)??state.records, supplies:activeSupplies, holders:state.holders}) || {items:[]};
    } catch (error) {
      console.error('No se pudo preparar el análisis', error);
      host.innerHTML = '<div class="analysis-error">No se ha podido preparar el análisis. El histórico sigue disponible.</div>';
      return;
    }
    const items = Array.isArray(result.items) ? result.items : [];
    const priority = items.filter(item => item.type === 'excess' || item.type === 'reactive').sort((a,b) => (Number(b.amount)||0) - (Number(a.amount)||0));
    const other = items.filter(item => item.type !== 'excess' && item.type !== 'reactive').sort((a,b) => {
      const order = {'reading-quality':0,'power':1,'consumption-up':2,'consumption-down':2,'zero-consumption':3};
      return (order[a.type] ?? 9) - (order[b.type] ?? 9) || Math.abs(Number(b.changeRatio)||0) - Math.abs(Number(a.changeRatio)||0);
    });
    const supplyMap = new Map(activeSupplies.map(s => [s.id,s]));
    const holderMap = new Map(state.holders.map(h => [h.id,h]));
    const clientMap = new Map(state.clients.map(c => [c.id,c]));
    const allClients = state.clientId === ALL_CLIENTS && INTERNAL_ROLES.has(window.ibtCurrentProfile?.role);
    const inactive = state.supplies.length - activeSupplies.length;
    const findingsHtml = allClients
      ? renderAllClients(priority, other, supplyMap, holderMap, clientMap)
      : `${priority.length ? `<section class="card analysis-section"><div class="analysis-section-head"><div><h2>Revisar primero</h2><p>Son cargos que ya aparecen en las facturas. Aquí solo señalamos dónde merece la pena mirar.</p></div><span class="analysis-count">${priority.length} ${priority.length===1?'aviso':'avisos'}</span></div><div class="analysis-list">${priority.map(item => card(item,true,supplyMap,holderMap,clientMap,false)).join('')}</div></section>` : ''}
      <section class="card analysis-section"><div class="analysis-section-head"><div><h2>También conviene revisar</h2><p>Cambios, lecturas o patrones que merecen comprobación antes de sacar conclusiones.</p></div><span class="analysis-count">${other.length} ${other.length===1?'aviso':'avisos'}</span></div><div class="analysis-list">${other.length ? other.map(item => card(item,false,supplyMap,holderMap,clientMap,false)).join('') : '<div class="analysis-empty">No hemos detectado otros avisos claros con los datos disponibles.</div>'}</div></section>`;

    host.innerHTML = `
      <section class="analysis-kpis">
        <article class="card analysis-kpi" data-tone="active"><small>Suministros activos</small><strong>${activeSupplies.length}</strong><span>puntos incluidos en el diagnóstico actual</span></article>
        <article class="card analysis-kpi" data-tone="done"><small>Facturas revisadas</small><strong>${validRecords.length}</strong><span>registros históricos validados</span></article>
        <article class="card analysis-kpi" data-tone="pending"><small>Revisar primero</small><strong>${priority.length}</strong><span>avisos con cargos detectados en las facturas</span></article>
        <article class="card analysis-kpi" data-tone="total"><small>Otros avisos</small><strong>${other.length}</strong><span>cambios o datos que conviene comprobar</span></article>
      </section>
      ${inactive ? `<p class="analysis-note"><strong>${inactive}</strong> suministro${inactive===1?'':'s'} inactivo${inactive===1?'':'s'} se mantiene${inactive===1?'':'n'} en el histórico, pero no genera${inactive===1?'':'n'} avisos actuales.</p>` : ''}
      ${findingsHtml}
      ${renderContact()}`;
  }

  let loadingRequest=null;
  const sessionKey=()=>{
    const profile=window.ibtCurrentProfile;
    return profile?.role&&profile.active!==false?JSON.stringify([profile.id,profile.role]):'';
  };
  function beginRequest(){
    loadingRequest?.controller.abort();
    const db=window.ibtSupabase, key=sessionKey(), token=++state.loadToken;
    state.sessionKey=key;
    const controller=new AbortController();
    const current=()=>!!key&&token===state.loadToken&&key===sessionKey()&&db===window.ibtSupabase&&!controller.signal.aborted;
    loadingRequest={db,key,controller,signal:controller.signal,current};
    return loadingRequest;
  }
  function finishRequest(request){
    if(loadingRequest===request){loadingRequest=null;state.loading=false;}
  }
  function showLoadError(host,error,retry){
    if(!host)return;
    const text=timedOut(error)
      ?'La consulta de Análisis ha tardado demasiado. Puedes reintentar o seleccionar un cliente.'
      :'No se ha podido cargar el análisis completo. Puedes reintentar.';
    host.innerHTML=`<div class="analysis-error" role="status"><p>${text}</p><button class="secondary" type="button" id="analysisRetry">Reintentar</button></div>`;
    $('#analysisRetry')?.addEventListener('click',retry);
  }
  async function refresh({replace=false} = {}) {
    if (!state.clientId || !sessionKey() || (state.loading&&!replace)) return;
    const host = $('#analysisContent');
    if (host) host.innerHTML = '<div class="analysis-loading">Preparando análisis…</div>';
    state.loading = true;
    const request = beginRequest();
    try {
      await loadScope(state.clientId, request);
      if (request.current()) render();
    } catch (error) {
      if(request.current()){console.error('Carga de análisis', error);showLoadError(host,error,()=>void refresh({replace:true}));}
    } finally { finishRequest(request); }
  }

  async function initialize() {
    ensureView();
    bindNav();
    if (!window.ibtSupabase || !sessionKey() || loadingRequest?.current()) return;
    const host = $('#analysisContent');
    if (host) host.innerHTML = '<div class="analysis-loading">Cargando análisis…</div>';
    state.loading = true;
    const request = beginRequest();
    try {
      const clients = await loadClients(request);
      if (!request.current()) return;
      state.clients = clients;
      if (!state.clients.length) {
        if(host)host.innerHTML = '<div class="analysis-empty">No hay ningún cliente asignado a esta cuenta.</div>';
        return;
      }
      const internal = INTERNAL_ROLES.has(window.ibtCurrentProfile?.role);
      if (internal) {
        if (!state.clientId || (state.clientId !== ALL_CLIENTS && !state.clients.some(c => c.id === state.clientId))) state.clientId = ALL_CLIENTS;
      } else if (!state.clientId || !state.clients.some(c => c.id === state.clientId)) {
        state.clientId = state.clients[0].id;
      }
      clientControl();
      finishRequest(request);
      await refresh();
    } catch (error) {
      if(request.current()){console.error('Inicialización de análisis', error);showLoadError(host,error,()=>void initialize());}
    } finally { finishRequest(request); }
  }

  window.addEventListener('ibt-role-changed', () => {
    bindNav();
    const key=sessionKey();
    if(state.sessionKey!==key){
      state.sessionKey=key;
      loadingRequest?.controller.abort();
      loadingRequest=null;
      state.loadToken++;
      state.loading=false;
      state.clients=[];state.holders=[];state.supplies=[];state.records=[];state.clientId='';
      $('#analysisClientControl')?.replaceChildren();
      $('#analysisContent')?.replaceChildren();
    }
    if (key&&!$('#analisisView')?.classList.contains('hidden')) initialize();
  });
  window.addEventListener('supply-lifecycle-loaded', () => {
    if (!$('#analisisView')?.classList.contains('hidden')) refresh();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { bindNav(); ensureView(); });
  else { bindNav(); ensureView(); }

  window.IBTAnalysisUI = Object.freeze({initialize,refresh});
})();