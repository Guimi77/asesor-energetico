(() => {
  'use strict';

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n = (v) => Number(v) || 0;
  const money = (v) => n(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const qty = (v, digits = 2) => n(v).toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const dateES = (v) => {
    if (!v) return '—';
    const [y,m,d] = String(v).slice(0,10).split('-');
    return y && m && d ? `${d}/${m}/${y}` : String(v);
  };
  const monthKey = (v) => String(v || '').slice(0,7);
  const monthLabel = (key) => {
    const [y,m] = String(key).split('-');
    const names = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    return y && m ? `${names[Number(m)-1] || m} ${String(y).slice(2)}` : key;
  };
  const searchKey = (v) => String(v ?? '').trim().toLocaleLowerCase('es-ES').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const searchMatch = (items, query, label) => {
    const q = searchKey(query);
    if (!q) return null;
    const exact = items.find(item => searchKey(label(item)) === q);
    if (exact) return exact;
    const matches = items.filter(item => searchKey(label(item)).includes(q));
    return matches.length === 1 ? matches[0] : null;
  };
  const clientLabel = c => c.alias && searchKey(c.alias)!==searchKey(c.name) ? c.name+' · '+c.alias : c.name;
  const searchClient = (query) => {
    const key=searchKey(query);
    if (!key) return null;
    const exact=state.clients.filter(c=>[c.name,c.alias,clientLabel(c)].some(v=>searchKey(v)===key));
    if (exact.length) return exact.length===1 ? exact[0] : null;
    const matches=state.clients.filter(c=>searchKey(clientLabel(c)).includes(key));
    return matches.length===1 ? matches[0] : null;
  };
  const supplySearchLabel = (s) => [s?.cups, s?.supply_name, s?.address, s?.city].map(v => String(v || '').trim()).filter(Boolean).join(' · ');
  const markSearch = (input, ok, message = '') => {
    if (!input) return;
    input.setAttribute('aria-invalid', ok ? 'false' : 'true');
    input.title = ok ? '' : message;
  };
  function closeSearchMenu(input, menu) {
    if (menu) menu.hidden = true;
    if (input) input.setAttribute('aria-expanded', 'false');
  }
  function closeAllSearchMenus(except = null) {
    $$('.history-combo-menu').forEach(menu => {
      if (menu === except) return;
      menu.hidden = true;
      const input = menu.closest('.history-combo')?.querySelector('.history-search-input');
      input?.setAttribute('aria-expanded', 'false');
    });
  }
  function renderSearchMenu(input, menu, items, label, activeId = '', { allLabel = '', showAll = false } = {}) {
    if (!input || !menu) return;
    const query = showAll ? '' : searchKey(input.value);
    const filtered = (items || []).filter(item => !query || searchKey(label(item)).includes(query));
    const allOption = allLabel
      ? `<button type="button" class="history-combo-option ${activeId ? '' : 'active'}" role="option" data-label="">${esc(allLabel)}</button>`
      : '';
    const options = filtered.slice(0, 250).map(item => {
      const text = label(item);
      const active = item.id === activeId ? ' active' : '';
      return `<button type="button" class="history-combo-option${active}" role="option" aria-selected="${item.id===activeId}" data-id="${esc(item.id)}" data-label="${esc(text)}">${esc(text)}</button>`;
    }).join('');
    menu.innerHTML = allOption + (options || '<div class="history-combo-empty">Sin coincidencias</div>');
    menu.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    closeAllSearchMenus(menu);
  }

  function renderMultiSearchMenu(input, menu, items, label, selectedIds = [], { allLabel = '', showAll = false } = {}) {
    if (!input || !menu) return;
    const selected = new Set(selectedIds || []);
    const query = showAll ? '' : searchKey(input.value);
    const filtered = (items || []).filter(item => !query || searchKey(label(item)).includes(query));
    const allOption = allLabel
      ? `<button type="button" class="history-combo-option multi ${selected.size ? '' : 'active'}" role="option" aria-selected="${selected.size ? 'false' : 'true'}" data-action="all"><span class="history-combo-check">${selected.size ? '' : '✓'}</span><span>${esc(allLabel)}</span></button>`
      : '';
    const options = filtered.slice(0, 250).map(item => {
      const text = label(item);
      const active = selected.has(item.id);
      return `<button type="button" class="history-combo-option multi${active ? ' active' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" data-id="${esc(item.id)}"><span class="history-combo-check">${active ? '✓' : ''}</span><span>${esc(text)}</span></button>`;
    }).join('');
    menu.innerHTML = allOption + (options || '<div class="history-combo-empty">Sin coincidencias</div>');
    menu.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    closeAllSearchMenus(menu);
  }

  const CHART_MIN_COVERAGE_RATIO = 0.8;

  const state = {
    role: null,
    clients: [],
    holders: [],
    supplies: [],
    records: [],
    currentClient: '',
    selectedHolders: [],
    selectedSupplies: [],
    initialized: false,
    loading: false,
    scopeLoading: false,
    refreshPending: false,
    loadedScope: null,
    exporting: false,
    archivedChanges: new Set(),
    changeReviewsReady: false,
    changeReviewsError: '',
    showArchivedChanges: false,
    changingReview: false,
  };

  const isInternal = role => ['admin','staff'].includes(role);
  const sessionKey = () => JSON.stringify([window.ibtCurrentProfile?.id,window.ibtCurrentProfile?.role,window.ibtCurrentProfile?.active]);
  let initRequest=0,lastSession=null;

  function clearClientScope() {
    state.currentClient='';
    state.holders=[];state.supplies=[];state.records=[];state.maximeterEvidence=[];state.maximeterEstimates=null;
    state.selectedHolders=[];state.selectedSupplies=[];
    state.loadedScope=null;
    renderHolderOptions();renderSupplyOptions();
    updateExportButton();
  }

  function showClientPrompt() {
    const host=$('#historyContent');
    if(host)host.innerHTML='<div class="history-empty">Selecciona un cliente para ver su histórico.</div>';
  }

  function exportScopeKey() {
    return JSON.stringify([
      window.ibtCurrentProfile?.id,
      window.ibtCurrentProfile?.role,
      state.currentClient,
      [...state.selectedHolders].sort(),
      [...state.selectedSupplies].sort(),
      $('#historyFrom')?.value || '',
      $('#historyTo')?.value || ''
    ]);
  }
  function updateExportButton() {
    const pdfBtn = $('#historyExportPdf');
    if (pdfBtn) pdfBtn.disabled = state.exporting || state.loading || state.scopeLoading || state.loadedScope !== exportScopeKey() || !state.records.length;
    const btn = $('#historyExportClient');
    if (btn) btn.disabled = state.exporting || state.loading || state.scopeLoading || state.loadedScope !== exportScopeKey() || !state.records.length;
  }
  // Lightweight evidence outside the selected dates, only for affected supplies.
  async function maximeterEvidence(records, from, current) {
    const engine=window.IBTHistoryMaximeterEstimates;
    if(!from||!engine)return [];
    const need=new Map(), out=[];
    for(const r of records){
      const start=engine.yearBefore(r.billing_start);
      if(!engine.suspect(r)||!start||start>=from)continue;
      if(!need.has(r.supply_id)||start<need.get(r.supply_id))need.set(r.supply_id,start);
    }
    for(const [id,start] of need){
      try{
        const supplied=[], seen=new Set(), pageSize=100;
        for(let offset=0;current();offset+=pageSize){
          const {data,error}=await window.ibtSupabase.from('invoices')
            .select('id,supply_id,tariff,billing_start,billing_end,validation_status,reading_status,superseded_by,invoice_power_periods(period,contracted_kw),invoice_maximeters(period,maximeter_kw,reliable,source)')
            .eq('supply_id',id).eq('tariff','3.0TD').eq('validation_status','valid').is('superseded_by',null)
            .gte('billing_end',start).lt('billing_end',from).order('billing_end').order('id').range(offset,offset+pageSize-1);
          if(!current())return [];
          if(error||!Array.isArray(data))throw Error('Referencias de maxímetro no disponibles.');
          for(const row of data){
            if(!row?.id||row.supply_id!==id||seen.has(row.id)||row.billing_end<start||row.billing_end>=from)
              throw Error('Referencias de maxímetro fuera de alcance.');
            seen.add(row.id);supplied.push(row);
          }
          if(data.length<pageSize){out.push(...supplied);break;}
        }
      }catch{ /* No partial supplemental evidence; the selected records remain usable. */ }
    }
    return out;
  }

  async function exportCurrentHistory() {
    const key = exportScopeKey();
    if (state.exporting || state.loading || state.scopeLoading || state.loadedScope !== key || !state.records.length) return;
    const status = $('#historyExportStatus');
    state.exporting = true;
    updateExportButton();
    if (status) status.textContent = 'Generando Excel de la selección...';
    try {
      if (!window.IBTHistoryClientExport) throw new Error('No se ha cargado el exportador. Recarga la página.');
      const input = structuredClone({client:state.clients.find(c=>c.id===state.currentClient), holders:state.holders, supplies:state.supplies, records:state.records, maximeterEvidence:state.maximeterEvidence, holderIds:[...state.selectedHolders], supplyIds:[...state.selectedSupplies], holderId:'', supplyId:'', from:$('#historyFrom')?.value || '', to:$('#historyTo')?.value || ''});
      const result = await window.IBTHistoryClientExport.exportSelection(input, {stillCurrent:()=>state.loadedScope===key && exportScopeKey()===key && !state.loading && !state.scopeLoading});
      if (status) status.textContent = result.records + ' periodos exportados en ' + result.files + ' libro(s).';
    } catch (error) {
      console.error('Exportación del histórico', error);
      if (status) status.textContent = error?.message || 'No se pudo generar el Excel.';
    } finally { state.exporting = false; updateExportButton(); }
  }

  async function exportPdfHistory() {
    const key = exportScopeKey();
    if (state.exporting || state.loading || state.scopeLoading || state.loadedScope !== key || !state.records.length) return;
    const status = $('#historyExportStatus');
    state.exporting = true; updateExportButton();
    if (status) status.textContent = 'Generando informes PDF por CUPS...';
    try {
      if (!window.IBTHistoryPdfReport) throw Error('No se ha cargado el generador de PDF.');
      const input = structuredClone({client:state.clients.find(c=>c.id===state.currentClient),holders:state.holders,supplies:state.supplies,records:state.records,maximeterEvidence:state.maximeterEvidence,holderIds:[...state.selectedHolders],supplyIds:[...state.selectedSupplies],from:$('#historyFrom')?.value || '',to:$('#historyTo')?.value || ''});
      const result = await window.IBTHistoryPdfReport.exportSelection(input,{stillCurrent:()=>state.loadedScope===key&&exportScopeKey()===key&&!state.loading&&!state.scopeLoading});
      if(status) status.textContent = result.files+' informes PDF preparados; '+result.records+' facturas incluidas.';
    } catch (error) {
      console.error('Informe PDF del histórico',error);
      if(status) status.textContent = error?.message || 'No se pudo generar el PDF.';
    } finally {state.exporting=false;updateExportButton();}
  }
  function injectStyles() {
    if ($('#historyUiStyles')) return;
    const style = document.createElement('style');
    style.id = 'historyUiStyles';
    style.textContent = `
      .history-app{display:grid;gap:16px}.history-toolbar{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1.05fr) minmax(0,1.7fr) minmax(0,.92fr) minmax(0,.92fr);column-gap:14px;row-gap:10px;align-items:end}.history-toolbar label{display:grid;gap:6px;min-width:0;font-size:12px;font-weight:700;color:#65758a}.history-toolbar select,.history-toolbar input{box-sizing:border-box;width:100%;min-width:0;padding:10px 12px;border:1px solid #dce4ed;border-radius:9px;background:#fff;color:#10233f}.history-combo{position:relative;min-width:0;width:100%;max-width:100%}.history-combo .history-search-input{padding-right:40px}.history-combo-toggle{position:absolute;right:4px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:7px;background:transparent;color:#65758a;font:700 15px/1 sans-serif;cursor:pointer}.history-combo-toggle:hover,.history-combo-toggle:focus-visible{background:#eef3f8;color:#10233f;outline:none}.history-combo-menu{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:100;max-height:300px;overflow:auto;padding:5px;border:1px solid #cfd9e5;border-radius:9px;background:#fff;box-shadow:0 10px 28px rgba(16,35,63,.16)}.history-combo-menu[hidden]{display:none}.history-combo-option{display:block;width:100%;padding:8px 10px;border:0;border-radius:6px;background:#fff;color:#10233f;text-align:left;font:inherit;line-height:1.25;cursor:pointer;white-space:normal}.history-combo-option:hover,.history-combo-option:focus-visible{background:#f1f5fb;outline:none}.history-combo-option.active{background:#eef1ff;color:#1834b8;font-weight:800}.history-combo-option.multi{display:grid;grid-template-columns:20px minmax(0,1fr);align-items:start;gap:7px}.history-combo-check{display:grid;place-items:center;width:18px;height:18px;margin-top:0;border:1px solid #b9c7d8;border-radius:4px;background:#fff;color:#1834b8;font-weight:900;line-height:1}.history-combo-option.multi.active .history-combo-check{border-color:#1834b8;background:#eef1ff}.history-combo-option.multi span:last-child{min-width:0;overflow-wrap:anywhere}.history-combo-empty{padding:10px;color:#65758a;font-weight:500}.history-search-input[aria-invalid="true"]{border-color:#b42318;box-shadow:0 0 0 2px rgba(180,35,24,.08)}.history-client-fixed{padding:10px 12px;border-radius:9px;background:#eef1ff;color:#1834b8;font-weight:800;border:1px solid #d9e0ff}.history-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}.history-kpi{padding:16px;border:1px solid #dce4ed;border-radius:12px;background:#fff}.history-kpi small{display:block;color:#65758a;margin-bottom:6px}.history-kpi strong{font-size:23px;color:#061b38}.history-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.history-chart{padding:16px;border:1px solid #dce4ed;border-radius:12px;background:#fff;min-height:245px}.history-chart h3{margin:0 0 4px}.history-chart p{margin:0 0 12px;color:#65758a;font-size:12px}.history-svg{width:100%;height:180px;display:block}.history-empty{padding:28px;text-align:center;color:#65758a}.history-table-wrap{overflow:auto}.history-table{width:100%;border-collapse:collapse;font-size:12px}.history-table th{position:sticky;top:0;background:#10233f;color:#fff;padding:10px 8px;text-align:left;white-space:nowrap}.history-table td{padding:9px 8px;border-bottom:1px solid #e7edf4;white-space:nowrap}.history-table tr:hover td{background:#f7f9fc}.history-detail-btn{border:1px solid #cfd9e5;background:#fff;border-radius:7px;padding:5px 8px;cursor:pointer}.history-events{display:grid;gap:8px}.history-event-actions{margin-top:8px}.history-event-actions button{padding:5px 10px;border:1px solid #007b73;border-radius:6px;background:#e1f5f0;color:#075650;cursor:pointer;font-weight:750}.history-event-archived{opacity:.78;border-style:dashed}.history-review-toolbar{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex-wrap:wrap;margin:0 0 10px}.history-review-toolbar button{padding:5px 10px}.history-review-note{color:#526678;font-size:12px}.history-review-error{color:#9d2620;font-size:12px;font-weight:700;margin:8px 0}.history-review-empty{padding:14px;color:#526678;text-align:center}.history-event{display:grid;grid-template-columns:110px 150px 1fr;gap:10px;padding:10px 12px;border:1px solid #e1e8f0;border-radius:9px;background:#fff}.history-event b{color:#1834b8}.history-section-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px}.history-scope{font-size:12px;color:#65758a}.history-detail{margin-top:14px;padding:14px;border:1px solid #dce4ed;border-radius:10px;background:#f8faff}.history-detail-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
      .history-detail-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:flex-end}
      .history-pdf-tools{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px}
      .history-pdf-download{font-size:12px;font-weight:650;white-space:nowrap;cursor:pointer}
      .history-pdf-download:disabled{opacity:.55;cursor:progress}
      .history-pdf-note{font-size:11px;color:#63788a}
      .history-admin-deletion{max-width:460px;margin:5px 0 0;padding:7px 10px;border:1px solid #d5e0e5;border-radius:8px;background:#f9fbfc}
      .history-admin-deletion summary{cursor:pointer;color:#536777;font-size:11px;font-weight:650}
      .history-admin-deletion[open]{min-width:min(400px,90vw);text-align:left}
      .history-admin-deletion-section{display:flex;flex-direction:column;align-items:flex-start;gap:7px;padding:10px 0}
      .history-admin-deletion-section + .history-admin-deletion-section{border-top:1px solid #d5e0e5}
      .history-admin-deletion-section strong{font-size:11px}
      .history-admin-deletion-section small{display:block;color:#63788a}
      .history-admin-document-row{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;font-size:11px}
      .history-admin-document-row span{overflow-wrap:anywhere;min-width:0}
      .history-admin-delete-pdf,.history-admin-delete-history{font-size:11px;white-space:normal;flex-shrink:0}
      .history-admin-delete-history{color:#982c2c;border-color:#dcaaaa}
      .history-admin-delete-pdf:disabled,.history-admin-delete-history:disabled{opacity:.55}

.history-mini-table{width:100%;border-collapse:collapse;font-size:12px}.history-mini-table th,.history-mini-table td{padding:6px 7px;border-bottom:1px solid #e3e9f0;text-align:right}.history-mini-table th:first-child,.history-mini-table td:first-child{text-align:left}.history-pill{display:inline-block;padding:3px 7px;border-radius:999px;background:#eef1ff;color:#1834b8;font-weight:700}.history-loading{padding:30px;text-align:center;color:#65758a}.history-error{padding:14px;border:1px solid #f1c6c1;background:#fff3f1;color:#8f1f17;border-radius:9px}.history-topline{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}.history-topline h2{margin:0}.history-topline p{margin:5px 0 0;color:#65758a}.history-badge{padding:7px 10px;border-radius:999px;background:#e7f5e9;color:#19742b;font-size:12px;font-weight:800}.history-mode-note{font-size:11px;color:#65758a;margin-top:4px}
      .history-data-note{margin:10px 0 0;padding:10px 12px;border-left:4px solid #b58232;border-radius:8px;background:#fffcf6;color:#10233f;font-size:12px;line-height:1.4}.history-data-note strong{margin-right:5px}.history-data-note-neutral{border-left-color:#8190a5;background:#f8fafc}
      @media(min-width:1400px){#historyContent .history-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
      @media(max-width:1100px){.history-toolbar{grid-template-columns:repeat(2,minmax(150px,1fr))}.history-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.history-grid{grid-template-columns:1fr}.history-detail-grid{grid-template-columns:1fr}.history-event{grid-template-columns:1fr}}
    `;
    document.head.appendChild(style);
  }

  function shell() {
    const view = $('#historicoView');
    if (!view) return null;
    if (!$('#historyApp', view)) {
      view.innerHTML = `
        <div id="historyApp" class="history-app">
          <section class="card history-controls-card">
            <div class="history-toolbar">
              <label id="historyClientLabel">Cliente<div id="historyClientControl"></div></label>
              <label>Titular<div class="history-combo"><input id="historyHolderSearch" class="history-search-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="historyHolderMenu" aria-expanded="false" placeholder="Todos los titulares · escribe para buscar"><button id="historyHolderToggle" class="history-combo-toggle" type="button" aria-label="Abrir lista de titulares" title="Abrir lista">▾</button><div id="historyHolderMenu" class="history-combo-menu" role="listbox" hidden></div></div></label>
              <label>CUPS<div class="history-combo"><input id="historySupplySearch" class="history-search-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="historySupplyMenu" aria-expanded="false" placeholder="Todos los CUPS · escribe para buscar"><button id="historySupplyToggle" class="history-combo-toggle" type="button" aria-label="Abrir lista de CUPS" title="Abrir lista">▾</button><div id="historySupplyMenu" class="history-combo-menu" role="listbox" hidden></div></div></label>
              <label>Desde<input id="historyFrom" type="date"></label>
              <label>Hasta<input id="historyTo" type="date"></label>
            </div>
            <div class="history-mode-note" id="historyModeNote"></div>
            <div class="history-actions">
              <button id="historyExportPdf" class="primary export" type="button" disabled>▤ Diagnóstico Facturación PDF</button>
              <button id="historyExportClient" class="primary export" type="button" disabled>▤ Excel cliente</button>
              <span id="historyExportStatus" class="history-scope" role="status" aria-live="polite"></span>
            </div>
          </section>
          <div id="historyContent"><div class="history-loading">Cargando histórico…</div></div>
        </div>`;
    }
    return $('#historyApp', view);
  }

  async function getClients(role=state.role) {
    const supabase = window.ibtSupabase;
    const { data, error } = await supabase.from('clients').select('id,name,status').order('name');
    if (error) throw error;
    const clients=data||[];
    if(!isInternal(role)||typeof supabase.rpc!=='function')return clients;
    try{
      const {data:aliases,error:aliasError}=await supabase.rpc('get_internal_aliases');
      if(!aliasError&&aliases?.clients&&typeof aliases.clients==='object'){
        return clients.map(c=>({...c,alias:Object.hasOwn(aliases.clients,c.id)&&typeof aliases.clients[c.id]==='string'?aliases.clients[c.id]:''}));
      }
    }catch{ /* Search by name remains available if private aliases cannot be loaded. */ }
    return clients;
  }

  async function loadClientScope(clientId) {
    const supabase = window.ibtSupabase;
    const session=sessionKey();
    const { data: holders, error: hErr } = await supabase.from('holders').select('id,client_id,legal_name,status').eq('client_id', clientId).order('legal_name');
    if (hErr) throw hErr;
    const holderIds = (holders || []).map(h => h.id);
    let supplies = [];
    if (holderIds.length) {
      const { data, error } = await supabase.from('supplies').select('id,holder_id,cups,supply_name,address,city,province,current_contract_number,current_tariff,contracted_power_kw,max_contractable_power_kw,status').in('holder_id', holderIds).order('cups');
      if (error) throw error;
      supplies = data || [];
    }
    if (session!==sessionKey()||clientId !== state.currentClient) return;
    // A holder with no linked supply has no energy history to select.
    // Preserve archived holders that DO have supplies, so old periods remain accessible.
    const linkedHolderIds = new Set(supplies.map(supply => supply.holder_id));
    state.holders = (holders || []).filter(holder => linkedHolderIds.has(holder.id));
    state.supplies = supplies;
    const validHolderIds = new Set(state.holders.map(h => h.id));
    state.selectedHolders = state.selectedHolders.filter(id => validHolderIds.has(id));
    const validSupplyIds = new Set(state.supplies.map(s => s.id));
    state.selectedSupplies = state.selectedSupplies.filter(id => validSupplyIds.has(id));
    renderHolderOptions();
    renderSupplyOptions();
  }

  async function applyClientSearch(input,selectedId='') {
    if(!isInternal(state.role)||!isInternal(window.ibtCurrentProfile?.role)||window.ibtCurrentProfile?.active===false||!input?.isConnected)return;
    const session=sessionKey();
    if(!selectedId&&!searchKey(input.value)){
      clearClientScope();
      state.scopeLoading=false;
      markSearch(input,true);
      showClientPrompt();
      return;
    }
    const match=selectedId?state.clients.find(c=>c.id===selectedId):searchClient(input.value);
    if (!match) {
      const current = state.clients.find(c => c.id === state.currentClient);
      if (input) input.value = current?.name || '';
      markSearch(input, false, 'Escribe un nombre o alias de cliente y selecciona una coincidencia.');
      return;
    }
    markSearch(input, true);
    if (input) input.value = match.name || '';
    if (match.id === state.currentClient) return;
    const clientId = match.id;
    state.currentClient = clientId;
    state.selectedHolders = [];
    state.selectedSupplies = [];
    state.scopeLoading = true;
    state.loadedScope = null;
    updateExportButton();
    try { await loadClientScope(clientId); }
    catch (error) {
      if (session===sessionKey()&&state.currentClient === clientId) {
        state.records = [];
        state.supplies = [];
        $('#historyContent').innerHTML = '<div class="history-error">No se pudo cargar el cliente: ' + esc(error?.message || error) + '</div>';
      }
      return;
    } finally {
      if (session===sessionKey()&&state.currentClient === clientId) {
        state.scopeLoading = false;
        updateExportButton();
      }
    }
    if (session===sessionKey()&&state.currentClient === clientId) await refreshRecords();
  }

  function renderClientControl() {
    const host = $('#historyClientControl');
    const note = $('#historyModeNote');
    if (!host) return;
    const internal = isInternal(state.role);
    if (internal) {
      const current = state.clients.find(c => c.id === state.currentClient);
      host.innerHTML = `<div class="history-combo"><input id="historyClientSearch" class="history-search-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="historyClientMenu" aria-expanded="false" value="${esc(current?.name || '')}" placeholder="Buscar cliente por nombre o alias"><button id="historyClientToggle" class="history-combo-toggle" type="button" aria-label="Abrir lista de clientes" title="Abrir lista">▾</button><div id="historyClientMenu" class="history-combo-menu" role="listbox" hidden></div></div>`;
      const input = $('#historyClientSearch');
      const menu = $('#historyClientMenu');
      const openMenu = (showAll = false) => renderSearchMenu(input, menu, state.clients, clientLabel, state.currentClient, { showAll });
      input?.addEventListener('input', () => { markSearch(input, true); openMenu(false); });
      input?.addEventListener('change', () => { closeSearchMenu(input, menu); void applyClientSearch(input); });
      input?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          closeSearchMenu(input, menu);
          void applyClientSearch(input);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          openMenu(true);
        } else if (e.key === 'Escape') {
          closeSearchMenu(input, menu);
        }
      });
      $('#historyClientToggle')?.addEventListener('click', e => {
        e.preventDefault();
        if (menu && !menu.hidden) {
          closeSearchMenu(input, menu);
          return;
        }
        input?.focus();
        openMenu(true);
      });
      const selectOption = e => {
        const option = e.target.closest('.history-combo-option');
        if (!option || menu.hidden) return;
        e.preventDefault();
        closeSearchMenu(input, menu);
        void applyClientSearch(input,option.dataset.id);
      };
      menu?.addEventListener('pointerdown', selectOption);
      menu?.addEventListener('click', selectOption);
      if (note) note.textContent = '';
    } else {
      const current = state.clients.find(x => x.id === state.currentClient) || state.clients[0];
      host.innerHTML = `<div class="history-client-fixed">${esc(current?.name || 'Cliente')}</div>`;
      if (note) note.textContent = 'Solo datos asignados a tu cuenta.';
    }
  }

  function renderHolderOptions() {
    const input = $('#historyHolderSearch');
    const menu = $('#historyHolderMenu');
    if (!input || !menu) return;
    const valid = new Set(state.holders.map(h => h.id));
    state.selectedHolders = state.selectedHolders.filter(id => valid.has(id));
    input.value = '';
    if (!state.selectedHolders.length) input.placeholder = 'Todos los titulares · escribe para buscar';
    else if (state.selectedHolders.length === 1) input.placeholder = holderById(state.selectedHolders[0])?.legal_name || '1 titular seleccionado';
    else input.placeholder = state.selectedHolders.length + ' titulares seleccionados';
    markSearch(input, true);
  }

  function visibleSupplies() {
    const selected = new Set(state.selectedHolders);
    if (!selected.size) return state.supplies;
    return state.supplies.filter(s => selected.has(s.holder_id));
  }

  function effectiveSupplies() {
    const list = visibleSupplies();
    const selected = new Set(state.selectedSupplies);
    if (!selected.size) return list;
    return list.filter(s => selected.has(s.id));
  }

  function renderSupplyOptions() {
    const input = $('#historySupplySearch');
    const menu = $('#historySupplyMenu');
    if (!input || !menu) return;
    const list = visibleSupplies();
    const valid = new Set(list.map(s => s.id));
    state.selectedSupplies = state.selectedSupplies.filter(id => valid.has(id));
    input.value = '';
    if (!state.selectedSupplies.length) input.placeholder = 'Todos los CUPS · escribe para buscar';
    else if (state.selectedSupplies.length === 1) {
      const one = list.find(s => s.id === state.selectedSupplies[0]);
      input.placeholder = one ? supplySearchLabel(one) : '1 CUPS seleccionado';
    } else input.placeholder = state.selectedSupplies.length + ' CUPS seleccionados';
    markSearch(input, true);
  }

  function toggleHolderSelection(id = '') {
    if (!id) state.selectedHolders = [];
    else {
      const selected = new Set(state.selectedHolders);
      if (selected.has(id)) selected.delete(id); else selected.add(id);
      state.selectedHolders = [...selected];
    }
    renderHolderOptions();
    renderSupplyOptions();
    void refreshRecords();
  }

  function toggleSupplySelection(id = '') {
    if (!id) state.selectedSupplies = [];
    else {
      const selected = new Set(state.selectedSupplies);
      if (selected.has(id)) selected.delete(id); else selected.add(id);
      state.selectedSupplies = [...selected];
    }
    renderSupplyOptions();
    void refreshRecords();
  }

  function applyHolderSearch(input) {
    const value = String(input?.value || '').trim();
    if (!value) return;
    if (searchKey(value) === searchKey('Todos los titulares')) {
      toggleHolderSelection('');
      return;
    }
    const match = searchMatch(state.holders, value, h => h.legal_name);
    if (!match) {
      markSearch(input, false, 'No hay una coincidencia única. Sigue escribiendo o selecciona un titular de la lista.');
      return;
    }
    markSearch(input, true);
    toggleHolderSelection(match.id);
  }

  function applySupplySearch(input) {
    const value = String(input?.value || '').trim();
    if (!value) return;
    if (searchKey(value) === searchKey('Todos los CUPS')) {
      toggleSupplySelection('');
      return;
    }
    const match = searchMatch(visibleSupplies(), value, supplySearchLabel);
    if (!match) {
      markSearch(input, false, 'No hay una coincidencia única. Busca por CUPS, nombre, dirección o localidad.');
      return;
    }
    markSearch(input, true);
    toggleSupplySelection(match.id);
  }

  // Keep the full history, including every period detail. A single query joining every
  // invoice in a large portfolio can exceed PostgREST's statement timeout.
  const HISTORY_SUPPLY_BATCH_SIZE = 8;
  const HISTORY_INVOICE_PAGE_SIZE = 100;
  async function fetchRecords(supplyIds) {
    if (!supplyIds.length) return [];
    const supabase = window.ibtSupabase;
    const from = $('#historyFrom')?.value;
    const to = $('#historyTo')?.value;
    const records = [];
    const ids = [...new Set(supplyIds)];
    const seen = new Set();
    for (let index = 0; index < ids.length; index += HISTORY_SUPPLY_BATCH_SIZE) {
      const batch = ids.slice(index, index + HISTORY_SUPPLY_BATCH_SIZE);
      let offset = 0;
      while (true) {
        let q = supabase.from('invoices').select(`
      id,supply_id,invoice_number,billing_start,billing_end,billing_days,tariff,retailer,distributor,
      source_holder_name,source_holder_tax_id,
      consumption_kwh,energy_cost_eur,power_cost_eur,excess_cost_eur,reactive_cost_eur,compensation_eur,
      social_bonus_eur,meter_rental_eur,distributor_charges_eur,electricity_tax_eur,vat_eur,igic_eur,
      other_cost_eur,total_eur,accounted_eur,difference_eur,average_total_eur_kwh,validation_status,validation_message,reading_status,reading_source_label,
      invoice_energy_periods(period,consumption_kwh,energy_cost_eur,unit_price_eur_kwh),
      invoice_power_periods(period,contracted_kw,billed_power_eur,unit_price_eur_kw_day),
      invoice_maximeters(period,maximeter_kw,reliable,source),
      invoice_excesses(period,excess_kw,amount_eur),
      invoice_reactive(period,reactive_kvarh,amount_eur),
      invoice_compensation_periods(period,exported_kwh,unit_price_eur_kwh,amount_eur,vat_rate_pct),
      invoice_adjustments(concept,amount_eur,category)
    `).in('supply_id', batch)
          .order('billing_start', { ascending: true })
          .order('id', { ascending: true });
        if (from) q = q.gte('billing_end', from);
        if (to) q = q.lte('billing_start', to);
        // Pagination is required: PostgREST otherwise returns at most its configured row limit.
        const { data, error } = await q.range(offset, offset + HISTORY_INVOICE_PAGE_SIZE - 1);
        if (error) throw error;
        if (!Array.isArray(data)) throw Error('La base de datos no devolvió un lote válido del histórico.');
        for (const invoice of data) {
          if (!invoice?.id || !batch.includes(invoice.supply_id) || seen.has(invoice.id)) {
            throw Error('El histórico ha devuelto facturas repetidas o fuera del grupo. No se mostrarán resultados incompletos.');
          }
          seen.add(invoice.id);
          records.push(invoice);
        }
        if (data.length < HISTORY_INVOICE_PAGE_SIZE) break;
        offset += HISTORY_INVOICE_PAGE_SIZE;
      }
    }
    // Preserve the established chronological view across all supply batches.
    records.sort((a, b) => String(a.billing_start || '').localeCompare(String(b.billing_start || ''))
      || String(a.id).localeCompare(String(b.id)));
    return records;
  }

  function supplyById(id) { return state.supplies.find(s => s.id === id); }
  function holderById(id) { return state.holders.find(h => h.id === id); }
  function holderForSupply(supply) { return holderById(supply?.holder_id); }
  function readingLabel(r) {
    const labels={actual:'Real confirmada',estimated:'Estimada',no_distributor_reading:'Sin lectura distribuidora',unknown:'No determinada'};
    const base=labels[r?.reading_status]||'No determinada';
    const source=String(r?.reading_source_label||'').trim();
    return source ? `${base} · ${source}` : base;
  }

  function aggregateMonthly(records) {
    const map = new Map();
    for (const r of records) {
      const key = monthKey(r.billing_end || r.billing_start);
      if (!key) continue;
      if (!map.has(key)) map.set(key, { key, kwh:0, eur:0, exportedKwh:0, compensationEur:0, hasCompensation:false, compensationDetailComplete:true });
      const x = map.get(key);
      x.kwh += n(r.consumption_kwh);
      x.eur += n(r.total_eur);
      const detail = Array.isArray(r.invoice_compensation_periods) ? r.invoice_compensation_periods : [];
      const compensation = n(r.compensation_eur);
      x.exportedKwh += detail.reduce((sum,item)=>sum+n(item.exported_kwh),0);
      x.compensationEur += compensation;
      if (detail.length || compensation !== 0) x.hasCompensation = true;
      if (compensation !== 0 && !detail.length) x.compensationDetailComplete = false;
    }
    return [...map.values()].sort((a,b) => a.key.localeCompare(b.key));
  }

  const missingDistributorReading = r => r?.reading_status === 'no_distributor_reading';
  const chartNumeric = v => v != null && String(v).trim() !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const chartConsumption = r => missingDistributorReading(r) ? null : (chartNumeric(r?.consumption_kwh) ? Number(r.consumption_kwh) : null);
  function billingSpanDays(r) {
    const explicit = Number(r?.billing_days);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const start=String(r?.billing_start||'').slice(0,10),end=String(r?.billing_end||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return null;
    const a=Date.parse(start+'T00:00:00Z'),b=Date.parse(end+'T00:00:00Z');
    if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return null;
    return Math.round((b-a)/86400000);
  }
  function shortPeriodDate(v,includeYear=false) {
    const m=String(v||'').slice(0,10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!m)return String(v||'');
    const names=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    return m[3]+' '+(names[Number(m[2])-1]||m[2])+(includeYear?' '+m[1].slice(2):'');
  }
  function realPeriodLabel(r) {
    const start=String(r?.billing_start||'').slice(0,10),end=String(r?.billing_end||'').slice(0,10);
    const sy=start.slice(0,4),ey=end.slice(0,4),withYear=sy&&ey&&sy!==ey;
    return shortPeriodDate(start,withYear)+' - '+shortPeriodDate(end,withYear);
  }
  function chartCadence(records) {
    const rows=(records||[]).filter(r=>r?.billing_start&&r?.billing_end);
    if(!rows.length)return'monthly';
    const supplies=new Set(rows.map(r=>r.supply_id).filter(Boolean));
    if(supplies.size>1)return'monthly';
    const days=rows.map(billingSpanDays).filter(v=>Number.isFinite(v)&&v>0);
    if(!days.length)return'monthly';
    if(days.every(v=>v>=20&&v<=40))return'monthly';
    const min=Math.min(...days),max=Math.max(...days);
    if(days.every(v=>v>=45&&v<=75)&&max-min<=10)return'bimonthly';
    return'irregular';
  }
  function chartPeriods(records) {
    return [...(records||[])].filter(r=>r?.billing_start&&r?.billing_end).sort((a,b)=>String(a.billing_start).localeCompare(String(b.billing_start))||String(a.billing_end).localeCompare(String(b.billing_end))).map((r,index)=>{
      const kwh=chartConsumption(r),eur=chartNumeric(r.total_eur)?Number(r.total_eur):null,days=billingSpanDays(r);
      const detail=Array.isArray(r.invoice_compensation_periods)?r.invoice_compensation_periods:[],compensation=chartNumeric(r.compensation_eur)?Number(r.compensation_eur):0;
      const exported=detail.length?detail.reduce((sum,item)=>sum+n(item.exported_kwh),0):(compensation!==0?null:0);
      return{
        key:'period:'+String(r.billing_start).slice(0,10)+':'+String(r.billing_end).slice(0,10)+':'+(r.id||index),
        label:realPeriodLabel(r),chartMode:'period',billingDays:days,
        kwh,eur,kwhPerDay:kwh!=null&&days?kwh/days:null,eurPerDay:eur!=null&&days?eur/days:null,
        exportedKwh:exported,compensationEur:chartNumeric(r.compensation_eur)?Number(r.compensation_eur):null,
        hasCompensation:detail.length>0||compensation!==0,compensationDetailComplete:compensation===0||detail.length>0,
        supplies:r.supply_id?1:0,supplySet:JSON.stringify(r.supply_id?[r.supply_id]:[]),records:1,
        missingKwh:kwh==null?1:0,missingEur:eur==null?1:0,zeroRecords:kwh===0?1:0
      };
    });
  }
  function chartSeries(records,from='',to='') {
    const cadence=chartCadence(records);
    if(cadence==='monthly')return{mode:'monthly',cadence,points:chartMonthly(records,from,to)};
    return{mode:'period',cadence,points:chartPeriods(records)};
  }
  function chartPointLabel(p) { return p?.label||monthLabel(p?.key); }
  function chartPointContext(p,field) {
    if(p?.chartMode!=='period'||!p?.billingDays)return'';
    if(field==='kwh'&&Number.isFinite(p.kwhPerDay))return ' · '+qty(p.kwhPerDay,2)+' kWh/día · '+p.billingDays+' días';
    if(field==='eur'&&Number.isFinite(p.eurPerDay))return ' · '+money(p.eurPerDay)+' €/día · '+p.billingDays+' días';
    return ' · '+p.billingDays+' días';
  }
  function renderChartCadence(series) {
    if(series?.mode!=='period')return'';
    const label=series.cadence==='bimonthly'?'Facturación bimestral.':'Facturación con cadencia irregular.';
    return '<div class="history-data-note history-data-note-neutral" role="status"><strong>'+label+'</strong>Cada punto representa el periodo real de la factura. No se reparten ni se inventan consumos o importes mensuales. El detalle de cada punto incluye el equivalente diario para comparar periodos de distinta duración.</div>';
  }

  // Coverage presentation: the existing totals and stored records stay unchanged.
  function chartMonthly(records, from = '', to = '') {
    const numeric = chartNumeric;
    const validMonth = k => /^\d{4}-(0[1-9]|1[0-2])$/.test(k);
    const groups = new Map();
    for (const r of records) {
      const key = monthKey(r.billing_end || r.billing_start);
      if (!validMonth(key)) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const totals = new Map(aggregateMonthly(records).map(p => [p.key, p]));
    const keys = [...groups.keys()].sort();
    if (!keys.length) return [];
    let first = keys[0], last = keys.at(-1);
    const fm = monthKey(from), tm = monthKey(to);
    if (validMonth(fm) && fm < first) first = fm;
    if (validMonth(tm) && tm > last) last = tm;
    const result = [];
    for (let key = first; key <= last;) {
      const rows = groups.get(key) || [], total = totals.get(key);
      const ids = [...new Set(rows.map(r => r.supply_id).filter(Boolean))].sort();
      const missingKwh = rows.filter(r => chartConsumption(r) === null).length;
      const missingEur = rows.filter(r => !numeric(r.total_eur)).length;
      // Preserve every verified contribution: an unread meter cannot erase consumption
      // measured for the other supplies in the portfolio.
      const knownKwhRows = rows.filter(r => chartConsumption(r) !== null);
      const knownCostRows = rows.filter(r => chartConsumption(r) !== null && numeric(r.total_eur));
      const knownKwh = knownKwhRows.length ? knownKwhRows.reduce((sum,r)=>sum+chartConsumption(r),0) : null;
      const pairedKwh = knownCostRows.reduce((sum,r)=>sum+chartConsumption(r),0);
      const pairedEur = knownCostRows.reduce((sum,r)=>sum+Number(r.total_eur),0);
      result.push({ key, kwh:knownKwh, eur:rows.length && !missingEur ? total.eur : null,
        // A ratio of total group spend to partial consumption is misleading.
        // Match exactly the same known-consumption invoices in numerator and denominator.
        costKwh:pairedKwh>0?pairedKwh:null,costEur:pairedKwh>0?pairedEur:null,
        exportedKwh: rows.length ? (total.compensationDetailComplete ? total.exportedKwh : null) : null,
        compensationEur: rows.length ? total.compensationEur : null,
        hasCompensation: !!total?.hasCompensation,
        supplies: ids.length, measuredSupplies:new Set(knownKwhRows.map(r=>r.supply_id)).size,
        supplySet: JSON.stringify(ids), records: rows.length, missingKwh, missingEur,
        zeroRecords: rows.filter(r => chartConsumption(r) === 0).length,
        chartReadingPartial:missingKwh>0 && knownKwhRows.length>0 });
      let y = Number(key.slice(0,4)), m = Number(key.slice(5,7)) + 1;
      if (m === 13) { y++; m = 1; }
      key = String(y).padStart(4,'0') + '-' + String(m).padStart(2,'0');
      if (result.length > 1200) throw Error('El intervalo supera 100 años. Revisa las fechas.');
    }
    return result;
  }

  // Optional comparison, NEVER added to measured totals or persisted.
  // Three earlier complete monthly invoices for the *same CUPS* are required.
  // Missing bills may also mean a later activation or a previous retailer.
  function portfolioCoverageEstimates(records, supplies, points) {
    if ((supplies||[]).length < 2) return [];
    const bySupply = new Map((supplies||[]).map(s=>[s.id,[]]));
    for (const r of records||[]) if (bySupply.has(r.supply_id)) bySupply.get(r.supply_id).push(r);
    return points.filter(p=>p.chartMode!=='period'&&p.records>0).map(p=>{
      let missingInvoices=0,unread=0,estimable=0,estimateKwh=0,estimateEur=0;
      for(const rows of bySupply.values()) {
        const current=rows.filter(r=>monthKey(r.billing_end||r.billing_start)===p.key);
        if(current.length && current.every(r=>chartConsumption(r)!==null&&chartNumeric(r.total_eur)))continue;
        if(current.length)unread++;else missingInvoices++;
        if(current.some(r=>chartConsumption(r)!==null))continue;
        const prior=rows.filter(r=>monthKey(r.billing_end||r.billing_start)<p.key &&
          !missingDistributorReading(r) && chartNumeric(r.consumption_kwh) && chartNumeric(r.total_eur) &&
          billingSpanDays(r)>=20 && billingSpanDays(r)<=40)
          .sort((a,b)=>String(b.billing_end).localeCompare(String(a.billing_end)));
        // Avoid multiple invoices from the same month biasing the average.
        const unique=new Map();
        for(const row of prior){const month=monthKey(row.billing_end);if(!unique.has(month))unique.set(month,row);}
        const sample=[...unique.values()].slice(0,3);
        if(sample.length<3)continue;
        estimable++;
        estimateKwh+=sample.reduce((sum,r)=>sum+Number(r.consumption_kwh),0)/3;
        estimateEur+=sample.reduce((sum,r)=>sum+Number(r.total_eur),0)/3;
      }
      return {key:p.key,expected:bySupply.size,present:p.supplies,missingInvoices,unread,estimable,
        estimateKwh,estimateEur,unestimable:missingInvoices+unread-estimable};
    }).filter(p=>p.missingInvoices||p.unread);
  }
  function renderPortfolioCoverageEstimate(records,supplies,points) {
    const rows=portfolioCoverageEstimates(records,supplies,points);
    if(!rows.length)return'';
    const recent=rows.slice(-6);
    const items=recent.map(p=>{
      const projected=p.estimable
        ?' · Referencia orientativa para '+p.estimable+' CUPS: '+qty(p.estimateKwh,0)+' kWh y '+money(p.estimateEur)+' €'
        :' · Sin base suficiente para calcular una referencia';
      return '<li>'+esc(monthLabel(p.key))+': '+p.present+' de '+p.expected+' CUPS con factura; '+p.unread+
        ' sin lectura fiable y '+p.missingInvoices+' sin factura.'+projected+
        (p.unestimable?' · '+p.unestimable+' CUPS sin estimación fiable':'')+'</li>';
    }).join('');
    return '<div class="history-data-note history-data-note-neutral" role="status"><strong>Cobertura parcial del histórico.</strong>'+
      'Las gráficas mantienen los consumos e importes reales conocidos, sin convertir ausencias en cero. Pueden faltar facturas por falta de lectura, alta posterior, comercializadora anterior u otros motivos aún no comprobados. '+
      'Las referencias siguientes son medias de las tres últimas facturas mensuales previas válidas del mismo CUPS, solo cuando existen; no son lecturas, facturación real ni previsiones garantizadas, y no se suman a las gráficas ni a los totales.'+
      '<ul>'+items+'</ul></div>';
  }

  function chartCoverageView(points, expected) {
    const total = Math.max(0, Number(expected) || 0);
    // Coverage is context, not a filter: every stored month with real data must remain visible.
    // A portfolio can gain/lose supplies over time, so low coverage must never erase historical periods.
    const prepared = points.map(p => ({...p, chartExcluded:false, chartPartial:false}));
    // Compare recent recorded coverage, as portfolio membership can change.
    const latest = prepared.at(-1);
    const previous = prepared.slice(Math.max(0, prepared.length - 4), -1);
    const reference = Math.max(0, ...previous.map(p => Number(p.supplies) || 0));
    if (total > 1 && latest && reference > 1 &&
        latest.supplies < reference * CHART_MIN_COVERAGE_RATIO &&
        latest.supplies < total * CHART_MIN_COVERAGE_RATIO) {
      latest.chartPartial = true;
    }
    return { points:prepared, threshold:total, expected:total, excluded:0, excludedPoints:[] };
  }

  function renderChartCoverage(points, expected, view = chartCoverageView(points, expected)) {
    if (!points.length) return '';
    const latest = points.at(-1);
    const latestPartial = expected > 1 && latest.supplies < view.threshold;
    if (latestPartial) {
      return `<div class="history-data-note" role="status"><strong>${esc(monthLabel(latest.key))}: datos parciales.</strong>${latest.supplies} de ${expected} suministros tienen datos registrados. Este mes todavía no se compara con los anteriores.${view.points.at(-1)?.chartPartial ? ' El tramo rojo discontinuo señala una comparación no fiable; los registros siguen disponibles en la tabla.' : ''}</div>`;
    }

    const comparableKeys = new Set(view.points.map(p => p.key));
    const interiorProblem = points.some((p,i) => {
      if (i === 0 || i === points.length - 1) return false;
      return !comparableKeys.has(p.key) || (p.missingKwh && !Number.isFinite(p.kwh)) || p.missingEur || p.supplies === 0;
    });
    if (interiorProblem) {
      return '<div class="history-data-note history-data-note-neutral"><strong>Hay un mes con datos incompletos.</strong>Los periodos sin datos suficientes quedan sin comparar para no mostrar una subida o bajada falsa; los totales medidos del resto del grupo no se eliminan.</div>';
    }

    if (expected === 1) {
      const missing = points.some(p => p.supplies === 0 || p.missingKwh || p.missingEur);
      if (missing) return '<div class="history-data-note history-data-note-neutral"><strong>Falta información en algún mes.</strong>Ese periodo no se usa para comparar la evolución.</div>';
    }
    return '';
  }

  function adaptiveChartScale(values) {
    const valid = values.filter(v => Number.isFinite(v));
    if (!valid.length) return { mode:'linear', min:0, max:1, forward:v=>v, inverse:v=>v };
    const low = Math.min(0, ...valid), high = Math.max(0, ...valid);
    const positives = valid.filter(v => v > 0);
    const minPositive = positives.length ? Math.min(...positives) : 0;
    const compressed = low >= 0 && minPositive > 0 && high / minPositive >= 12;
    if (compressed) {
      const maxT = Math.sqrt(high || 1);
      return { mode:'sqrt', min:0, max:maxT, forward:v=>Math.sqrt(Math.max(0,v)), inverse:v=>v*v };
    }
    const span = high - low || 1;
    return { mode:'linear', min:low, max:high || 1, forward:v=>v, inverse:v=>v };
  }

  function svgChart(points, field, formatter, { valueTransform = v => v } = {}) {
    if (!points.length) return '<div class="history-empty">No hay meses con cobertura suficiente para comparar.</div>';
    const vals = points.map(p => Number.isFinite(p[field]) ? valueTransform(p[field]) : null);
    const scale = adaptiveChartScale(vals.filter(v => v !== null));
    const span = scale.max - scale.min || 1;
    const tickFractions = [0,.25,.5,.75,1];
    const ticks = tickFractions.map(f => scale.inverse(scale.min + span * f));
    const padL = Math.max(102, ...ticks.map(v => formatter(v).length * 7 + 18));
    const W = Math.max(680, padL + 300), H = 192, padR = 40, padT = 12, padB = 40;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const coords = points.map((p,i) => ({ p, value: vals[i], x: padL + (points.length === 1 ? innerW / 2 : i * innerW / (points.length - 1)), y: vals[i] === null ? null : padT + innerH - (scale.forward(vals[i]) - scale.min) / span * innerH }));
    let connected = false;
    // Blue segments are comparable; a transition touching a partial point is red and dashed.
    const segments = coords.slice(1).map((c,i) => {
      const previous = coords[i];
      if (previous.y === null || c.y === null) return '';
      const partial = !!(previous.p.chartPartial || c.p.chartPartial || previous.p.chartReadingPartial || c.p.chartReadingPartial);
      return `<path d="M ${previous.x.toFixed(1)} ${previous.y.toFixed(1)} L ${c.x.toFixed(1)} ${c.y.toFixed(1)}" fill="none" stroke="${partial ? '#c62828' : '#1834b8'}" stroke-width="2.5"${partial ? ' stroke-dasharray="6 4" data-partial-segment="true"' : ''}/>`;
    }).join('');
    const guides = ticks.map((v,i) => { const y = padT + innerH - innerH * i / (ticks.length - 1); return `<line x1="${padL}" y1="${y}" x2="${W-padR}" y2="${y}" stroke="#e4eaf1"/><text class="history-axis-value" x="${padL-8}" y="${y+4}" text-anchor="end" font-size="12" fill="#65758a">${esc(formatter(v))}</text>`; }).join('');
    const labels = chartAxisLabels(coords, H);
    const dots = coords.map(c => {
      if (c.p.chartExcluded) return '';
      const coverage = Number.isInteger(c.p.supplies) ? ` · ${c.p.supplies} CUPS con registros · ${c.p.records} periodo(s)`+(c.p.chartReadingPartial?' · consumo parcial, faltan lecturas':'') : '';
      const label = esc(chartPointLabel(c.p) + ': ' + (c.p.chartPartial ? 'datos parciales, no comparables' : c.value === null ? 'sin datos completos' : formatter(c.value)) + chartPointContext(c.p,field) + coverage);
      return c.y === null ? `<text class="history-chart-missing" data-month="${esc(c.p.key)}" x="${c.x}" y="${padT+innerH-7}" text-anchor="middle" font-size="12" fill="#65758a">—<title>${label}</title></text>` : `<circle data-month="${esc(c.p.key)}" data-value="${c.value}" data-supplies="${c.p.supplies ?? ''}"${c.p.chartPartial ? ' data-partial="true"' : ''} cx="${c.x}" cy="${c.y}" r="${c.p.chartPartial ? '5' : '3.5'}" fill="${c.p.chartPartial ? '#c62828' : '#1834b8'}"><title>${label}</title></circle>`;
    }).join('');
    const scaleNote = '';
    const ariaLabel = ({kwh:'Consumo registrado por mes',eur:'Gasto registrado por mes',exportedKwh:'Excedentes compensados por mes',compensationEur:'Compensación económica por mes'})[field] || 'Evolución mensual';
    return `<svg class="history-svg" data-field="${esc(field)}" data-scale="${scale.mode}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${ariaLabel}">${guides}${segments}${dots}${labels}${scaleNote}</svg>`;
  }

  // Rendered with the other charts, from the same filtered numeric records.
  // No independent startup, DOM scraping, observer, timer or extra query.
  function svgCostChart(points) {
    if (!points.length) return '<div class="history-empty">No hay meses con cobertura suficiente para comparar.</div>';
    const pointLabel=p=>p?.label||monthLabel(p?.key);
    const pointContext=p=>p?.chartMode==='period'&&p?.billingDays?' · '+p.billingDays+' días':'';
    const W=680,H=192,padL=106,padR=40,padT=12,padB=40;
    const values=points.map(p=>{const kwh=Object.prototype.hasOwnProperty.call(p,'costKwh')?p.costKwh:p.kwh;const eur=Object.prototype.hasOwnProperty.call(p,'costEur')?p.costEur:p.eur;return Number.isFinite(kwh)&&kwh>0&&Number.isFinite(eur)?eur/kwh:null;});
    const valid=values.filter(v=>v!==null&&Number.isFinite(v));
    const max=Math.max(...valid,0.01),min=Math.min(...valid,0),span=Math.max(max-min,0.01);
    const innerW=W-padL-padR,innerH=H-padT-padB;
    const step=points.length>1?innerW/(points.length-1):innerW;
    const coords=points.map((p,i)=>{
      const value=values[i];
      return {p,value,x:padL+(points.length===1?innerW/2:i*step),y:value!==null&&Number.isFinite(value)?padT+innerH-(value-min)/span*innerH:null};
    });
    let connected=false;
    const segments=coords.slice(1).map((c,i)=>{
      const previous=coords[i];
      if(previous.y===null||c.y===null)return'';
      const partial=!!(previous.p.chartPartial||c.p.chartPartial||previous.p.chartReadingPartial||c.p.chartReadingPartial);
      return '<path d="M '+previous.x.toFixed(1)+' '+previous.y.toFixed(1)+' L '+c.x.toFixed(1)+' '+c.y.toFixed(1)+'" fill="none" stroke="'+(partial?'#c62828':'#1834b8')+'" stroke-width="2.5"'+(partial?' stroke-dasharray="6 4" data-partial-segment="true"':'')+'/>';
    }).join('');
    const guides=[0,.5,1].map(f=>{
      const value=min+span*f,y=padT+innerH-innerH*f;
      return '<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" stroke="#e4eaf1"/><text x="'+(padL-7)+'" y="'+(y+4)+'" text-anchor="end" font-size="11" fill="#65758a">'+esc(qty(value,4))+'</text>';
    }).join('');
    const labels=chartAxisLabels(coords,H);
    const dots=coords.map(c=>{
      if(c.p.chartExcluded)return'';
      return c.y===null?
        '<text class="history-cost-missing" data-month="'+esc(c.p.key)+'" x="'+c.x+'" y="'+(padT+innerH-7)+'" text-anchor="middle" font-size="12" fill="#65758a">—<title>'+esc(pointLabel(c.p))+': '+(c.p.chartPartial?'datos parciales, no comparables':'sin dato calculable de €/kWh')+'</title></text>':
        '<circle data-month="'+esc(c.p.key)+'" data-cost="'+c.value+'"'+(c.p.chartPartial?' data-partial="true"':'')+' cx="'+c.x+'" cy="'+c.y+'" r="'+(c.p.chartPartial?'5':'3.5')+'" fill="'+(c.p.chartPartial?'#c62828':'#1834b8')+'"><title>'+esc(pointLabel(c.p))+': '+esc(qty(c.value,4))+' €/kWh'+(c.p.chartPartial?' · dato parcial, no comparable':c.p.chartReadingPartial?' · €/kWh solo de facturas con consumo conocido':'')+pointContext(c.p)+(Number.isInteger(c.p.supplies)?' · '+c.p.supplies+' CUPS con registros · '+c.p.records+' periodo(s)':'')+'</title></circle>';
    }).join('');
    return '<svg class="history-svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Evolución del coste medio en euros por kilovatio hora">'+guides+segments+dots+labels+'</svg>';
  }

  function chartAxisLabels(coords, height) {
    // Keep a full year readable; thin only longer series, including both ends.
    const count = coords.length;
    const indices = count <= 12
      ? coords.map((_, i) => i)
      : [0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.round(i * (count - 1) / 7));
    return indices.map(i => {
      const c = coords[i], label = c.p?.label || monthLabel(c.p?.key);
      const parts = c.p?.chartMode === 'period' ? label.split(' - ') : [label];
      const split = parts.length === 2;
      const fontSize = split && count > 8 ? 10 : 11;
      const text = split
        ? `<tspan x="${c.x}" y="${height-17}">${esc(parts[0])}</tspan><tspan x="${c.x}" y="${height-4}">${esc('– ' + parts[1])}</tspan>`
        : esc(label);
      return `<text class="history-axis-label" data-point-index="${i}" x="${c.x}" y="${height-7}" text-anchor="middle" font-size="${fontSize}" fill="#65758a"><title>${esc(label)}</title>${text}</text>`;
    }).join('');
  }

  function historyChangeType(e) {
    return e.type === 'Cambio de potencia observado' ? 'power' : 'tariff';
  }

  // Source invoice IDs and supply UUID are stable across browsers and reloads.
  // Numbers/dates/display labels are intentionally excluded from review identity.
  function historyChangeKey(e) {
    return [e.supplyId,e.prev?.id,e.cur?.id,historyChangeType(e)].join('|');
  }

  async function loadHistoryChangeReviews(supplyIds) {
    const role = window.ibtCurrentProfile?.role;
    state.archivedChanges = new Set();
    state.changeReviewsReady = false;
    state.changeReviewsError = '';
    if (!['admin','staff'].includes(role)) return;
    if (!supplyIds.length) { state.changeReviewsReady = true; return; }
    try {
      const {data,error} = await window.ibtSupabase.rpc('get_history_change_reviews',{p_supply_ids:supplyIds});
      if (error) throw error;
      state.archivedChanges = new Set((data||[]).filter(item=>item.is_archived)
        .map(item=>[item.supply_id,item.previous_invoice_id,item.current_invoice_id,item.event_type].join('|')));
      state.changeReviewsReady = true;
    } catch(error) {
      console.error('No se pudieron obtener los cambios archivados',error);
      state.changeReviewsError = 'No se pudo consultar el estado de archivo. Los cambios siguen visibles y no pueden archivarse hasta recuperar la conexión.';
    }
  }

  async function setHistoryChangeArchived(e, archived) {
    if (state.changingReview || !state.changeReviewsReady) return;
    if (!['admin','staff'].includes(window.ibtCurrentProfile?.role)) return;
    const scope = exportScopeKey();
    state.changingReview = true;
    const key = historyChangeKey(e);
    try {
      const {data,error} = await window.ibtSupabase.rpc('set_history_change_review',{
        p_supply_id:e.supplyId,
        p_previous_invoice_id:e.prev.id,
        p_current_invoice_id:e.cur.id,
        p_event_type:historyChangeType(e),
        p_archive:archived
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.reason || 'review_write_rejected');
      // Do not apply a stale UI update to a different selected client/CUPS.
      if (scope !== exportScopeKey()) return;
      if (archived) state.archivedChanges.add(key);
      else state.archivedChanges.delete(key);
      state.changeReviewsError = '';
      render(state.records);
    } catch(error) {
      console.error('No se pudo guardar el archivo del cambio',error);
      state.changeReviewsError = 'No se pudo ' + (archived?'archivar':'restaurar') + ' el cambio. No se ha ocultado; comprueba la conexión.';
      render(state.records);
    } finally { state.changingReview = false; }
  }

  // Archive controls decorate the existing stable energy-change renderer, not its logic.
  function renderReviewedContractEvent(e) {
    let html = renderContractEvent(e);
    if (!state.changeReviewsReady || !['admin','staff'].includes(window.ibtCurrentProfile?.role)) return html;
    const archived = state.archivedChanges.has(historyChangeKey(e));
    const action = '<div class="history-event-actions"><button type="button" class="history-change-review" data-event-key="'+esc(historyChangeKey(e))+'">'+(archived?'Restaurar':'Archivar')+'</button></div>';
    if (archived) html = html.replace('class="history-event"','class="history-event history-event-archived"');
    return html.replace('</div></div>',action+'</div></div>');
  }

  function powerSignature(r) {
    return [...(r.invoice_power_periods || [])].sort((a,b)=>a.period-b.period).map(p => `P${p.period}:${n(p.contracted_kw).toFixed(3)}`).join('|');
  }

  function describePower(r) {
    const rows = [...(r.invoice_power_periods || [])].sort((a,b)=>a.period-b.period);
    return rows.length ? rows.map(p => `P${p.period} ${qty(p.contracted_kw,3)} kW`).join(' · ') : 'Sin potencia registrada';
  }

  function comparablePowers(record) {
    const map=new Map();
    for(const x of record.invoice_power_periods || []) {
      if(x.contracted_kw==null || String(x.contracted_kw).trim()==='')continue;
      const value=Number(x.contracted_kw), period=Number(x.period);
      if(!Number.isFinite(value)||value<0||!Number.isInteger(period)||period<1||period>6)continue;
      if(map.has(period) && map.get(period)!==value)map.set(period,null);
      else if(!map.has(period))map.set(period,value);
    }
    return map;
  }

  function detectedEvents(records) {
    const bySupply=new Map(),events=[];
    for(const r of records){
      if(!bySupply.has(r.supply_id))bySupply.set(r.supply_id,[]);
      bySupply.get(r.supply_id).push(r);
    }
    for(const [supplyId,list] of bySupply){
      list.sort((a,b)=>String(a.billing_start).localeCompare(String(b.billing_start)));
      for(let i=1;i<list.length;i++){
        const prev=list[i-1],cur=list[i];
        const before=String(prev.tariff||'').trim(),after=String(cur.tariff||'').trim();
        if(before&&after&&before!=='—'&&after!=='—'&&before!==after)
          events.push({date:cur.billing_start,type:'Cambio de tarifa observado',supplyId,prev,cur,changes:[{label:'Tarifa',before,after}]});
        const p0=comparablePowers(prev),p1=comparablePowers(cur),changes=[];
        for(const [period,value] of p1){
          const old=p0.get(period);
          if(old==null||value==null||Math.abs(value-old)<0.0005)continue;
          changes.push({label:'P'+period,before:old,after:value,delta:value-old});
        }
        changes.sort((a,b)=>a.label.localeCompare(b.label));
        if(changes.length)events.push({date:cur.billing_start,type:'Cambio de potencia observado',supplyId,prev,cur,changes});
      }
    }
    return events.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  }

  function renderContractEvent(e) {
    const s=supplyById(e.supplyId),h=holderForSupply(s);
    const name=s?.supply_name||s?.address||'Suministro';
    const rows=e.changes.map(c=>{
      const power=typeof c.delta==='number';
      const before=power?qty(c.before,3)+' kW':c.before;
      const after=power?qty(c.after,3)+' kW':c.after;
      const difference=power?(c.delta>0?'+':'')+qty(c.delta,3)+' kW':'Cambio de tarifa';
      return '<tr><td>'+esc(c.label)+'</td><td>'+esc(before)+'</td><td><strong>'+esc(after)+'</strong></td><td>'+esc(difference)+'</td></tr>';
    }).join('');
    const source=r=>esc(r.invoice_number||'Sin referencia')+' · '+dateES(r.billing_start)+' – '+dateES(r.billing_end);
    return '<div class="history-event"><div><small>Inicio del periodo posterior</small><br><strong>'+dateES(e.date)+'</strong></div><b>'+esc(e.type)+'</b><div><strong>'+esc(name)+'</strong><p class="history-scope">'+esc([h?.legal_name,s?.cups].filter(Boolean).join(' · '))+'</p><table class="history-mini-table"><thead><tr><th>Concepto</th><th>Antes</th><th>Después</th><th>Diferencia</th></tr></thead><tbody>'+rows+'</tbody></table><p class="history-scope">Registro anterior: '+source(e.prev)+'<br>Registro posterior: '+source(e.cur)+'</p></div></div>';
  }

  function rowDetail(r) {
    const energy = [...(r.invoice_energy_periods || [])].sort((a,b)=>a.period-b.period);
    const power = [...(r.invoice_power_periods || [])].sort((a,b)=>a.period-b.period);
    const max = [...(r.invoice_maximeters || [])].sort((a,b)=>a.period-b.period);
    const compensation = [...(r.invoice_compensation_periods || [])].sort((a,b)=>a.period-b.period);
    const adjustments = r.invoice_adjustments || [];
    const energyTable = energy.length ? `<table class="history-mini-table"><thead><tr><th>Periodo</th><th>kWh</th><th>€/kWh</th><th>Coste €</th></tr></thead><tbody>${energy.map(x=>`<tr><td>P${x.period}</td><td>${qty(x.consumption_kwh)}</td><td>${qty(x.unit_price_eur_kwh,6)}</td><td>${money(x.energy_cost_eur)}</td></tr>`).join('')}</tbody></table>` : '<div class="history-empty">Sin detalle P1-P6 de energía.</div>';
    const maxMap = new Map(max.map(x=>[x.period,x]));
    const derived=state.maximeterEstimates?.get(r.id);
    const maxCell=x=>{
      if(!derived)return maxMap.has(x.period)?qty(maxMap.get(x.period).maximeter_kw,3):'—';
      const e=derived[x.period];
      return e?qty(e.kw,3)+' <small>Estimada ('+e.months+' meses)</small>':'Sin dato';
    };
    const maxNote=derived?'<p class="history-scope">El maxímetro de factura coincide con la potencia contratada en P1–P6. La media usa meses anteriores con lecturas válidas. No es un pico medido.</p>':'';
    const powerTable = power.length ? `<table class="history-mini-table"><thead><tr><th>Periodo</th><th>Contratada kW</th><th>Maxímetro kW</th><th>Coste €</th></tr></thead><tbody>${power.map(x=>`<tr><td>P${x.period}</td><td>${qty(x.contracted_kw,3)}</td><td>${maxCell(x)}</td><td>${money(x.billed_power_eur)}</td></tr>`).join('')}</tbody></table>` : '<div class="history-empty">Sin detalle de potencia.</div>';
    const compensationTable = compensation.length ? `<table class="history-mini-table"><thead><tr><th>Periodo</th><th>Excedentes kWh</th><th>€/kWh</th><th>Compensación €</th><th>IVA %</th></tr></thead><tbody>${compensation.map(x=>`<tr><td>P${x.period}</td><td>${qty(x.exported_kwh)}</td><td>${qty(x.unit_price_eur_kwh,6)}</td><td>${money(x.amount_eur)}</td><td>${x.vat_rate_pct==null?'—':qty(x.vat_rate_pct,2)}</td></tr>`).join('')}</tbody></table>` : '<div class="history-empty">Sin detalle de compensación por excedentes.</div>';
    const extras = [
      ['Excesos', r.excess_cost_eur], ['Reactiva', r.reactive_cost_eur], ['Compensación', r.compensation_eur], ['Bono social', r.social_bonus_eur], ['Alquiler contador', r.meter_rental_eur], ['Derechos distribuidora', r.distributor_charges_eur], ['Impuesto electricidad', r.electricity_tax_eur], ['IVA', r.vat_eur], ['IGIC', r.igic_eur], ['Otros', r.other_cost_eur]
    ].filter(([,v])=>Math.abs(n(v))>0.0001);
    const extraHtml = `<div>${extras.map(([k,v])=>`<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid #e3e9f0"><span>${esc(k)}</span><strong>${money(v)} €</strong></div>`).join('') || '<div class="history-empty">Sin conceptos adicionales.</div>'}${adjustments.map(a=>`<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid #e3e9f0"><span>${esc(a.concept)}</span><strong>${money(a.amount_eur)} €</strong></div>`).join('')}</div>`;
    return `<div class="history-detail"><div class="history-section-head"><div><strong>${esc(r.invoice_number)}</strong> · ${dateES(r.billing_start)} – ${dateES(r.billing_end)}<div class="history-scope">Lectura: ${esc(readingLabel(r))}</div></div><div class="history-detail-actions"><span class="history-pill">${esc(r.tariff||'—')}</span><span class="history-pdf-tools" data-history-pdf-invoice="${esc(r.id)}" aria-live="polite"></span></div></div><div class="history-detail-grid"><div><h4>Energía por periodos</h4>${energyTable}</div><div><h4>Potencia y maxímetros</h4>${powerTable}${maxNote}</div><div><h4>Compensación de excedentes</h4>${compensationTable}</div><div><h4>Otros conceptos</h4>${extraHtml}</div></div></div>`;
  }

  function renderRecommendations(records) {
    try {
      return window.IBTHistoryRecommendations?.render({ records:window.IBTHistoryMaximeterEstimates?.withoutSuspect(records)??records, supplies:effectiveSupplies(), holders:state.holders }) || '';
    } catch (error) {
      console.error('No se pudieron preparar las recomendaciones', error);
      return '<section class="card"><h2>Recomendaciones</h2><p class="history-scope">No se pudieron calcular las propuestas. El histórico sigue disponible.</p></section>';
    }
  }

  function compensationScopeAllows(supplies) {
    const holderIds = new Set((supplies || []).map(s => s?.holder_id).filter(Boolean));
    return holderIds.size === 1;
  }

  function render(records) {
    const host = $('#historyContent');
    if (!host) return;
    const effective = effectiveSupplies();
    const expectedSupplies = effective.length;
    const series = chartSeries(records, $('#historyFrom')?.value, $('#historyTo')?.value);
    const coverageView = chartCoverageView(series.points, expectedSupplies);
    const chartPoints = coverageView.points;
    const totalKwh = records.reduce((s,r)=>s+(chartConsumption(r)??0),0);
    const totalEur = records.reduce((s,r)=>s+n(r.total_eur),0);
    const compensationRecords = records.filter(r => (Array.isArray(r.invoice_compensation_periods) && r.invoice_compensation_periods.length) || n(r.compensation_eur) !== 0);
    const hasCompensation = compensationRecords.length > 0;
    const compensationScopeAllowed = compensationScopeAllows(effective);
    const showCompensation = hasCompensation && compensationScopeAllowed;
    const mixedCompensationScope = hasCompensation && !compensationScopeAllowed;
    const compensationDetailComplete = compensationRecords.every(r => n(r.compensation_eur) === 0 || (Array.isArray(r.invoice_compensation_periods) && r.invoice_compensation_periods.length));
    const totalExportedKwh = compensationRecords.reduce((sum,r)=>sum+(r.invoice_compensation_periods||[]).reduce((s,item)=>s+n(item.exported_kwh),0),0);
    const totalCompensationEur = compensationRecords.reduce((sum,r)=>sum+n(r.compensation_eur),0);
    const knownForCost = records.filter(r=>chartConsumption(r)!==null&&chartNumeric(r.total_eur));
    const costKwh = knownForCost.reduce((s,r)=>s+chartConsumption(r),0);
    const costEur = knownForCost.reduce((s,r)=>s+Number(r.total_eur),0);
    const avg = costKwh>0 ? costEur/costKwh : null;
    const latestBySupply = new Map();
    for (const r of records) {
      const stamp = String(r.billing_end || r.billing_start || '');
      const previous = latestBySupply.get(r.supply_id);
      if (!previous || stamp > String(previous.billing_end || previous.billing_start || '')) latestBySupply.set(r.supply_id, r);
    }
    const latestTariffs = [...new Set([...latestBySupply.values()].map(r => String(r.tariff || '').trim()).filter(Boolean))];
    const latestTariff = latestTariffs.length === 1 ? latestTariffs[0] : latestTariffs.length > 1 ? 'Varias' : '—';
    const client = state.clients.find(c=>c.id===state.currentClient);
    const selectedHolderObjects = state.selectedHolders.map(holderById).filter(Boolean);
    const selectedSupplyObjects = state.selectedSupplies.map(supplyById).filter(Boolean);
    const scopeParts = [client?.name].filter(Boolean);
    if (selectedSupplyObjects.length === 1) {
      const supply = selectedSupplyObjects[0];
      const holder = holderForSupply(supply);
      if (holder?.legal_name) scopeParts.push(holder.legal_name);
      scopeParts.push(supply.cups || supply.supply_name || '1 CUPS');
    } else if (selectedSupplyObjects.length > 1) {
      scopeParts.push(selectedSupplyObjects.length + ' CUPS seleccionados');
    } else if (selectedHolderObjects.length === 1) {
      scopeParts.push(selectedHolderObjects[0].legal_name);
      if (expectedSupplies > 1) scopeParts.push(expectedSupplies + ' CUPS');
    } else if (selectedHolderObjects.length > 1) {
      scopeParts.push(selectedHolderObjects.length + ' titulares · ' + expectedSupplies + ' CUPS');
    }
    const scope = scopeParts.join(' → ') || 'Histórico';
    const events = detectedEvents(records);
    const archivedCount = events.filter(e=>state.archivedChanges.has(historyChangeKey(e))).length;
    const visibleEvents = state.showArchivedChanges ? events : events.filter(e=>!state.archivedChanges.has(historyChangeKey(e)));

    host.innerHTML = `
      <section class="history-kpis">
        <div class="history-kpi"><small>Periodos guardados</small><strong>${records.length}</strong></div>
        <div class="history-kpi"><small>Consumo acumulado</small><strong>${qty(totalKwh,0)} kWh</strong></div>
        <div class="history-kpi"><small>Gasto acumulado</small><strong>${money(totalEur)} €</strong></div>
        <div class="history-kpi"><small>Coste medio · consumo conocido</small><strong>${avg!==null?qty(avg,4):'—'} €/kWh</strong></div>
        ${showCompensation ? `<div class="history-kpi"><small>Excedentes compensados</small><strong>${compensationDetailComplete ? qty(totalExportedKwh,2)+' kWh' : 'Detalle parcial'}</strong></div><div class="history-kpi"><small>Compensación acumulada</small><strong>${money(Math.abs(totalCompensationEur))} €</strong></div>` : ''}
        <div class="history-kpi"><small>Tarifa(s) más reciente(s)</small><strong>${esc(latestTariff)}</strong></div>
      </section>
      ${(records||[]).some(missingDistributorReading) && expectedSupplies===1 ? '<div class="history-data-note history-data-note-neutral" role="status"><strong>Consumo pendiente de lectura.</strong>Los periodos «Sin Lectura» dejan un hueco en las gráficas de consumo y coste medio. Se conservan los importes facturados y no se distribuyen regularizaciones entre meses sin evidencia.</div>' : ''}
      <section class="history-grid">
        <div class="history-chart"><h3>Evolución del consumo</h3><p>${esc(scope)}</p>${svgChart(chartPoints,'kwh',v=>`${qty(v,0)} kWh`)}</div>
        <div class="history-chart"><h3>Evolución del gasto</h3><p>${esc(scope)}</p>${svgChart(chartPoints,'eur',v=>`${money(v)} €`)}</div>
        <div id="historyCostChart" class="history-chart"><h3>Evolución del coste medio</h3><p>${esc(scope)}</p>${svgCostChart(chartPoints)}</div>
        ${showCompensation ? `<div class="history-chart"><h3>Excedentes compensados</h3><p>${esc(scope)}</p>${svgChart(chartPoints,'exportedKwh',v=>`${qty(v,2)} kWh`)}</div><div class="history-chart"><h3>Compensación económica</h3><p>${esc(scope)}</p>${svgChart(chartPoints,'compensationEur',v=>`${money(v)} €`,{valueTransform:v=>Math.abs(v)})}</div>` : ''}
      </section>
      ${mixedCompensationScope ? `<div class="history-data-note history-data-note-neutral" role="status"><strong>Excedentes y compensación no se agregan entre titulares distintos.</strong> Selecciona un titular o un CUPS para ver estas gráficas sin mezclar suministros de titulares diferentes.</div>` : ''}
      ${series.mode==='period'?renderChartCadence(series):renderPortfolioCoverageEstimate(records,effective,series.points)+renderChartCoverage(series.points, expectedSupplies, coverageView)}
      <section class="card">
        <div class="history-section-head"><div><p class="eyebrow">Cronología</p><h2 style="margin:0">Periodos históricos</h2></div><span class="history-scope">${esc(scope)}</span></div>
        <div id="historyPeriodsTableWrap" class="history-table-wrap" role="region" tabindex="0" aria-label="Periodos históricos. Desplazamiento vertical y horizontal" style="height:clamp(320px,44vh,430px);max-height:430px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable both-edges;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;">
          <table class="history-table" style="width:max-content;min-width:100%;max-width:none;border-collapse:separate;border-spacing:0;"><thead style="position:sticky;top:0;z-index:20;background:#10233f;"><tr><th>Periodo</th><th>Titular</th><th>CUPS</th><th>Tarifa</th><th>kWh</th><th>Lectura</th><th>Energía €</th><th>Potencia €</th><th>Excesos €</th><th>Reactiva €</th><th>Excedentes kWh</th><th>Compensación €</th><th>Otros/recargos €</th><th>Impuestos €</th><th>Total €</th><th>€/kWh</th><th></th></tr></thead><tbody>
            ${records.length ? records.map(r=>{const s=supplyById(r.supply_id),h=holderForSupply(s);const exported=(r.invoice_compensation_periods||[]).reduce((sum,item)=>sum+n(item.exported_kwh),0);const compensation=n(r.compensation_eur);const other=n(r.social_bonus_eur)+n(r.meter_rental_eur)+n(r.distributor_charges_eur)+n(r.other_cost_eur);const taxes=n(r.electricity_tax_eur)+n(r.vat_eur)+n(r.igic_eur);return `<tr data-history-id="${esc(r.id)}"><td>${dateES(r.billing_start)} – ${dateES(r.billing_end)}</td><td>${esc(String(r.source_holder_name??'').trim()||h?.legal_name||'—')}</td><td>${esc(s?.cups||'—')}</td><td>${esc(r.tariff||'—')}</td><td>${qty(r.consumption_kwh)}</td><td>${esc(readingLabel(r))}</td><td>${money(r.energy_cost_eur)}</td><td>${money(r.power_cost_eur)}</td><td>${money(r.excess_cost_eur)}</td><td>${money(r.reactive_cost_eur)}</td><td>${exported?qty(exported,2):'—'}</td><td>${compensation?money(compensation):'—'}</td><td>${money(other)}</td><td>${money(taxes)}</td><td><strong>${money(r.total_eur)}</strong></td><td>${n(r.average_total_eur_kwh)?qty(r.average_total_eur_kwh,4):'—'}</td><td><button class="history-detail-btn" data-id="${esc(r.id)}">Detalle</button></td></tr>`}).join('') : '<tr><td colspan="17" class="history-empty">No hay periodos históricos para la selección actual.</td></tr>'}
          </tbody></table>
        </div>
        <div id="historyDetailHost"></div>
      </section>
      ${events.length || state.changeReviewsError ? `<section class="card history-change-section">
        <div class="history-section-head"><div><h2 style="margin:0">Cambios detectados</h2></div><span class="history-scope">Tarifa y potencia</span></div>
        ${state.changeReviewsError ? '<p class="history-review-error" role="alert">'+esc(state.changeReviewsError)+'</p>' : ''}
        <div class="history-review-toolbar"><span class="history-review-note">${events.length-archivedCount} sin archivar · ${archivedCount} archivado${archivedCount===1?'':'s'}</span>
        ${archivedCount ? '<button type="button" id="historyToggleArchived" class="secondary">'+(state.showArchivedChanges?'Ocultar archivados':'Ver archivados ('+archivedCount+')')+'</button>' : ''}</div>
        <div class="history-events">${visibleEvents.length ? visibleEvents.map(renderReviewedContractEvent).join('') : '<div class="history-review-empty">Todos los cambios detectados están archivados.</div>'}</div>
      </section>` : ''}
      ${renderRecommendations(records)}`;

    $('#historyToggleArchived',host)?.addEventListener('click',()=>{
      state.showArchivedChanges = !state.showArchivedChanges;
      render(state.records);
    });
    const byKey = new Map(events.map(e=>[historyChangeKey(e),e]));
    $$('.history-change-review',host).forEach(btn => btn.addEventListener('click',()=>{
      const event = byKey.get(btn.dataset.eventKey);
      if (!event) return;
      btn.disabled = true;
      void setHistoryChangeArchived(event,!state.archivedChanges.has(historyChangeKey(event)));
    }));
    $$('.history-detail-btn', host).forEach(btn => btn.addEventListener('click', () => {
      const r = records.find(x => x.id === btn.dataset.id);
      const detailHost = $('#historyDetailHost');
      if (!detailHost || !r) return;
      detailHost.innerHTML = rowDetail(r);
      const slot = detailHost.querySelector('[data-history-pdf-invoice]');
      const documents = window.IBTInvoiceDocuments;
      if (slot && documents?.showForPeriod) {
        if (window.ibtCurrentProfile?.role === 'admin' && window.ibtCurrentProfile?.active !== false) {
          void documents.showForPeriod(r.id, slot);
        } else if (documents.showCopiesForPeriod) {
          void documents.showCopiesForPeriod(r.id, slot);
        } else {
          slot.textContent = 'Copia informativa no disponible. Recarga la aplicación.';
        }
      } else if (slot) {
        slot.textContent = 'Archivo documental no disponible';
      }
      detailHost.scrollIntoView({behavior:'smooth',block:'nearest'});
    }));
  }

  async function refreshRecords() {
    if(isInternal(state.role)&&!state.currentClient){
      state.records=[];state.loadedScope=null;state.refreshPending=false;
      showClientPrompt();updateExportButton();return;
    }
    if (state.loading || state.scopeLoading) { state.refreshPending = true; state.loadedScope = null; updateExportButton(); return; }
    state.loading = true;
    state.refreshPending = false;
    state.loadedScope = null;
    updateExportButton();
    const requestScope = exportScopeKey();
    const host = $('#historyContent');
    if (host) host.innerHTML = '<div class="history-loading">Cargando histórico…</div>';
    try {
      const supplyIds = effectiveSupplies().map(s=>s.id);
      const records = await fetchRecords(supplyIds);
      if (requestScope !== exportScopeKey() || state.scopeLoading) { state.refreshPending = true; return; }
      const evidence=await maximeterEvidence(records,$('#historyFrom')?.value || '',()=>requestScope===exportScopeKey()&&!state.scopeLoading);
      if (requestScope !== exportScopeKey() || state.scopeLoading) { state.refreshPending = true; return; }
      await loadHistoryChangeReviews(supplyIds);
      if (requestScope !== exportScopeKey() || state.scopeLoading) { state.refreshPending = true; return; }
      state.maximeterEvidence=evidence;
      state.maximeterEstimates=window.IBTHistoryMaximeterEstimates?.estimate(records,evidence);
      state.records = records;
      render(state.records);
      state.loadedScope = requestScope;
    } catch (error) {
      console.error('Error cargando histórico', error);
      if (host) host.innerHTML = `<div class="history-error">No se ha podido cargar el histórico: ${esc(error?.message || error)}</div>`;
    } finally {
      state.loading = false;
      updateExportButton();
      if (state.refreshPending && !state.scopeLoading) { state.refreshPending = false; void refreshRecords(); }
    }
  }

  function bindFilters() {
    $('#historyExportClient')?.addEventListener('click', exportCurrentHistory);
    $('#historyExportPdf')?.addEventListener('click', exportPdfHistory);

    const holder = $('#historyHolderSearch');
    const holderMenu = $('#historyHolderMenu');
    const openHolderMenu = (showAll = false) => renderMultiSearchMenu(holder, holderMenu, state.holders, h => h.legal_name, state.selectedHolders, { allLabel:'Todos los titulares', showAll });
    holder?.addEventListener('focus', () => openHolderMenu(false));
    holder?.addEventListener('input', () => { markSearch(holder, true); openHolderMenu(false); });
    holder?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyHolderSearch(holder);
        openHolderMenu(true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        openHolderMenu(true);
      } else if (e.key === 'Escape') {
        closeSearchMenu(holder, holderMenu);
      }
    });
    $('#historyHolderToggle')?.addEventListener('click', e => {
      e.preventDefault();
      if (holderMenu && !holderMenu.hidden) {
        closeSearchMenu(holder, holderMenu);
        return;
      }
      holder?.focus();
      openHolderMenu(true);
    });
    holderMenu?.addEventListener('pointerdown', e => {
      const option = e.target.closest('.history-combo-option');
      if (!option) return;
      e.preventDefault();
      if (option.dataset.action === 'all') toggleHolderSelection('');
      else if (option.dataset.id) toggleHolderSelection(option.dataset.id);
      openHolderMenu(true);
    });

    const supply = $('#historySupplySearch');
    const supplyMenu = $('#historySupplyMenu');
    const openSupplyMenu = (showAll = false) => renderMultiSearchMenu(supply, supplyMenu, visibleSupplies(), supplySearchLabel, state.selectedSupplies, { allLabel:'Todos los CUPS', showAll });
    supply?.addEventListener('focus', () => openSupplyMenu(false));
    supply?.addEventListener('input', () => { markSearch(supply, true); openSupplyMenu(false); });
    supply?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applySupplySearch(supply);
        openSupplyMenu(true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        openSupplyMenu(true);
      } else if (e.key === 'Escape') {
        closeSearchMenu(supply, supplyMenu);
      }
    });
    $('#historySupplyToggle')?.addEventListener('click', e => {
      e.preventDefault();
      if (supplyMenu && !supplyMenu.hidden) {
        closeSearchMenu(supply, supplyMenu);
        return;
      }
      supply?.focus();
      openSupplyMenu(true);
    });
    supplyMenu?.addEventListener('pointerdown', e => {
      const option = e.target.closest('.history-combo-option');
      if (!option) return;
      e.preventDefault();
      if (option.dataset.action === 'all') toggleSupplySelection('');
      else if (option.dataset.id) toggleSupplySelection(option.dataset.id);
      openSupplyMenu(true);
    });

    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('#historicoView .history-combo')) closeAllSearchMenus();
    });
    $('#historyFrom')?.addEventListener('change', refreshRecords);
    $('#historyTo')?.addEventListener('change', refreshRecords);
  }

  async function focusSupply(clientId, supplyId) {
    const profile = window.ibtCurrentProfile;
    if (!profile || !window.ibtSupabase || !clientId || !supplyId) return { ok:false, reason:'invalid_target' };
    injectStyles();
    shell();
    state.role = profile.role;
    state.scopeLoading = true;
    state.loadedScope = null;
    updateExportButton();
    try {
      if (!state.clients.length || !state.clients.some(client => client.id === clientId)) {
        state.clients = await getClients();
      }
      if (!state.clients.some(client => client.id === clientId)) return { ok:false, reason:'client_not_accessible' };

      state.currentClient = clientId;
      state.selectedHolders = [];
      state.selectedSupplies = [];
      renderClientControl();
      await loadClientScope(clientId);

      const supply = state.supplies.find(item => item.id === supplyId);
      if (!supply) return { ok:false, reason:'supply_not_accessible' };

      state.selectedSupplies = [supplyId];
      renderHolderOptions();
      renderSupplyOptions();
      if (!state.initialized) { bindFilters(); state.initialized = true; }
      state.scopeLoading = false;
      await refreshRecords();

      $('#historicoView')?.scrollIntoView({ behavior:'smooth', block:'start' });
      return { ok:true, clientId, supplyId };
    } catch (error) {
      console.error('No se pudo abrir el histórico del suministro', error);
      const host = $('#historyContent');
      if (host) host.innerHTML = `<div class="history-error">No se pudo abrir el histórico del suministro: ${esc(error?.message || error)}</div>`;
      return { ok:false, reason:'history_focus_failed', error };
    } finally {
      state.scopeLoading = false;
      updateExportButton();
    }
  }

  async function init(profile) {
    if (!profile||profile.active===false||!window.ibtSupabase){
      initRequest++;lastSession=null;state.role=null;state.clients=[];clearClientScope();
      $('#historyClientControl')?.replaceChildren();
      $('#historyContent')?.replaceChildren();
      return;
    }
    injectStyles();
    shell();
    const session=sessionKey(),request=++initRequest;
    const current=()=>session===sessionKey()&&request===initRequest;
    state.role = profile.role;
    if(lastSession!==session){
      lastSession=session;clearClientScope();state.clients=[];
      $('#historyClientControl')?.replaceChildren();
      $('#historyContent')?.replaceChildren();
    }
    state.scopeLoading = true;
    state.loadedScope = null;
    updateExportButton();
    try {
      const clients=await getClients(profile.role);
      if(!current())return;
      state.clients=clients;
      if (!state.clients.length) {
        $('#historyContent').innerHTML = '<div class="history-empty">No hay ningún cliente accesible para esta cuenta.</div>';
        return;
      }
      if (!state.clients.some(c=>c.id===state.currentClient)){
        clearClientScope();
        if(!isInternal(profile.role))state.currentClient=state.clients[0].id;
      }
      renderClientControl();
      if (!state.initialized) { bindFilters(); state.initialized = true; }
      if(state.currentClient)await loadClientScope(state.currentClient);
      if(!current())return;
      state.scopeLoading = false;
      await refreshRecords();
    } catch (error) {
      if(!current())return;
      console.error('No se pudo iniciar el histórico', error);
      const host = $('#historyContent');
      if (host) host.innerHTML = `<div class="history-error">No se ha podido iniciar el histórico: ${esc(error?.message || error)}</div>`;
    } finally { if(current()){state.scopeLoading = false; updateExportButton();} }
  }

  window.addEventListener('ibt-role-changed', e => init(e.detail?.profile));
  window.addEventListener('xtra-history-saved', () => refreshRecords());
  window.addEventListener('ibt-history-focus', event => {
    const clientId = event.detail?.clientId || '';
    const supplyId = event.detail?.supplyId || '';
    void focusSupply(clientId, supplyId);
  });
  window.addEventListener('xtra-history-updated', () => {
    if (window.ibtCurrentProfile) void init(window.ibtCurrentProfile);
  });
  window.addEventListener('DOMContentLoaded', () => {
    if (window.ibtCurrentProfile) init(window.ibtCurrentProfile);
  });

  function getPurgeTarget() {
    if (state.role !== 'admin' || window.ibtCurrentProfile?.role !== 'admin' ||
      state.loading || state.scopeLoading || state.selectedSupplies.length !== 1) return null;
    const id=state.selectedSupplies[0];
    const supply=visibleSupplies().find(x=>x.id===id);
    return supply ? {id:supply.id,cups:supply.cups,holderId:supply.holder_id} : null;
  }
  window.IBTHistoryUI = { reload: refreshRecords, focusSupply };
  if (window.IBTHistoryUI) {
    window.IBTHistoryUI.getPurgeTarget = getPurgeTarget;
    window.IBTHistoryUI.refreshScope = ()=>init(window.ibtCurrentProfile);
  }
})();