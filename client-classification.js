(()=>{
  'use strict';
  const VALUES = ['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO'];
  const INTERNAL = new Set(['admin','staff']);
  const classifications = new Map();
  const editors = new Map();
  const pending = new Set();
  const filterGroups = new Map();
  const selectedFilters = {classification: [], tariff: [], retailer: []};
  let retryTimer = null;
  let retryAttempt = 0;
  const retryDelays = [1000, 3000, 8000];
  const $ = (selector) => document.querySelector(selector);
  const supplies = () => window.EnergyMaster?.all?.() || [];
  const normalize = value => String(value ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const cupsKey = value => normalize(value).replace(/\s/g,'').slice(0,20);
  const unique = values => [...new Set(values.filter(Boolean))];
  let profile = window.ibtCurrentProfile || null;
  let generation = 0;
  let request = 0;
  let loaded = false;
  let loading = false;
  let refreshScheduled = false;
  const internal = () => !!profile?.id && profile.active !== false && INTERNAL.has(profile.role);

  function badge(value) {
    const node = document.createElement('span');
    node.className = 'private-client-classification private-client-classification-' + value.toLowerCase();
    node.textContent = value;
    node.title = 'Clasificaci\u00f3n comercial interna';
    return node;
  }
  function cardIds(card) {
    return unique([...card.querySelectorAll('[data-history-client-id]')].map(row => row.dataset.historyClientId));
  }
  function renderBadges() {
    const grid = $('#companyGrid');
    if(!grid) return;
    grid.querySelectorAll('.private-client-classification').forEach(node => node.remove());
    grid.querySelectorAll('.client-classification-name-cell').forEach(node => node.classList.remove('client-classification-name-cell'));
    grid.querySelectorAll('[data-private-classifications]').forEach(node => delete node.dataset.privateClassifications);
    if(internal() && loaded) {
      const byId = new Map(supplies().filter(s => s.clientId).map(s => [s.clientId,s]));
      grid.querySelectorAll('.company-card-tree').forEach(card => {
        const ids = cardIds(card);
        // The compact hierarchy hides the duplicate client heading. Render in
        // the actual first-column name cell, not that hidden heading or a link.
        const labelledIds = new Set();
        card.querySelectorAll('.holder-folder').forEach(folder => {
          const holderIds = cardIds(folder);
          const cell = folder.querySelector(':scope > summary .holder-title-wrap');
          if(!cell || holderIds.length !== 1) return;
          const value = classifications.get(holderIds[0]);
          if(!value) return;
          cell.classList.add('client-classification-name-cell');
          cell.appendChild(badge(value));
          labelledIds.add(holderIds[0]);
        });
        const members = [...card.querySelectorAll('.client-group-member')];
        if(members.length) {
          for(const member of members) {
            // Names only resolve a member within its own stable-ID card; ambiguity is rejected.
            const matches = ids.filter(id => normalize(byId.get(id)?.client) === normalize(member.dataset.clientName));
            const value = matches.length === 1 ? classifications.get(matches[0]) : '';
            if(value && !labelledIds.has(matches[0])) member.querySelector('strong')?.after(badge(value));
            member.dataset.privateClassifications = value || '';
          }
        } else if(ids.length === 1 && !labelledIds.has(ids[0])) {
          const value = classifications.get(ids[0]);
          if(value) card.querySelector('.client-group-heading')?.appendChild(badge(value));
        }
        card.dataset.privateClassifications = unique(ids.map(id => classifications.get(id))).join(',');
      });
    }
    applyFilter();
  }
  function applyFilter() {
    const enabled = internal();
    const active = enabled && Object.values(selectedFilters).some(values => values.length);
    const grid = $('#companyGrid');
    const searching = Boolean($('#clientSearch')?.value.trim());
    const all = supplies();
    const byId = new Map(all.filter(s => s.supplyId).map(s => [s.supplyId, s]));
    const byCups = new Map(all.filter(s => s.cups).map(s => [cupsKey(s.cups), s]));
    const searchVisible = row => !searching || (!row.hidden && !row.closest('.holder-folder')?.hidden);
    const visibleMatch = row => row.dataset.classificationFiltered !== 'true' && searchVisible(row);
    grid?.querySelectorAll('[data-classification-filtered]').forEach(node => delete node.dataset.classificationFiltered);
    if(active) grid?.querySelectorAll('.company-card-tree').forEach(card => {
      const rows = [...card.querySelectorAll('.holder-supply-row')];
      for(const row of rows) {
        const supply = byId.get(row.dataset.historySupplyId) || byCups.get(cupsKey(row.dataset.cups));
        const clientId = row.dataset.historyClientId || supply?.clientId;
        const match = window.IBTClientListFilters?.matches(supply, classifications.get(clientId), selectedFilters, loaded) === true;
        row.dataset.classificationFiltered = String(!match);
      }
      card.querySelectorAll('.holder-folder').forEach(folder => {
        folder.dataset.classificationFiltered = String(![...folder.querySelectorAll('.holder-supply-row')].some(visibleMatch));
      });
      // Member headings follow the matching supplies, not a match in a different member.
      card.querySelectorAll('.client-group-member').forEach(member => {
        member.dataset.classificationFiltered = String(!rows.some(row => {
          const supply = byId.get(row.dataset.historySupplyId) || byCups.get(cupsKey(row.dataset.cups)) ||
            all.find(s => s.clientId === row.dataset.historyClientId);
          return normalize(supply?.client) === normalize(member.dataset.clientName) && visibleMatch(row);
        }));
      });
      card.dataset.classificationFiltered = String(!rows.some(visibleMatch));
    });
    const empty = $('#clientSearchEmptyMessage');
    if(empty) {
      const unknown = enabled && selectedFilters.classification.length && !loaded;
      const message = unknown ? 'Clasificaciones no disponibles. No se pueden confirmar las coincidencias.' :
        'No hay clientes o suministros que coincidan con la b\u00fasqueda y los filtros.';
      if(empty.textContent !== message) empty.textContent = message;
      empty.hidden = !(active || searching) || [...grid?.querySelectorAll('.company-card-tree') || []]
        .some(card => !card.hidden && card.dataset.classificationFiltered !== 'true');
    }
    window.dispatchEvent(new Event('ibt-client-classification-filter-changed'));
  }
  function updateFilterLabels() {
    for(const [kind, group] of filterGroups) {
      const values = selectedFilters[kind];
      const text = !values.length ? 'Todas' : values.length === 1 ? group.labels.get(values[0]) : values.length + ' seleccionadas';
      if(group.caption.textContent !== text) group.caption.textContent = text;
      group.summary.title = group.title + ': ' + (values.length ? values.map(value => group.labels.get(value)).join(', ') : 'Todas');
      group.root.classList.toggle('has-selection', values.length > 0);
      for(const input of group.inputs) input.checked = values.includes(input.value);
    }
    const clear = $('#clientFiltersClear');
    if(clear) clear.hidden = !Object.values(selectedFilters).some(values => values.length);
  }
  function clearFilters() {
    for(const kind of Object.keys(selectedFilters)) selectedFilters[kind] = [];
    updateFilterLabels();applyFilter();
  }
  function cancelRetry() {
    if(retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }
  function scheduleRetry() {
    if(!internal() || retryTimer !== null || retryAttempt >= retryDelays.length) return;
    const epoch = generation;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if(epoch === generation && internal()) load();
    }, retryDelays[retryAttempt++]);
  }
  function recoverClassification() {
    if(!internal() || loaded || loading || pending.size) return;
    cancelRetry();retryAttempt = 0;load();
  }
  function scheduleRender() {
    if(refreshScheduled) return;
    refreshScheduled = true;
    queueMicrotask(() => {refreshScheduled = false;renderBadges();queueMicrotask(applyFilter);});
  }
  function syncControls() {
    const enabled = internal();
    const wrapper = $('#clientClassificationFilterWrap');
    if(wrapper) wrapper.hidden = !enabled;
    for(const [kind, group] of filterGroups) {
      group.fields.disabled = !enabled || (kind === 'classification' && !loaded);
      group.root.setAttribute('aria-busy', String(kind === 'classification' && loading));
      if(!enabled) group.root.open = false;
    }
    for(const editor of editors.values()) {
      editor.field.hidden = !enabled;
      editor.select.disabled = !enabled || !loaded || !editor.clientId || pending.has(editor.clientId);
      editor.button.disabled = editor.select.disabled;
    }
    if(!enabled) {
      clearFilters();
      for(const editor of editors.values()) {
        editor.clientId = '';
        editor.revision++;
        editor.select.value = '';
        editor.note.textContent = '';
      }
      if($('#clientClassificationLoadStatus')) $('#clientClassificationLoadStatus').textContent = '';
    }
  }
  function editorId(editor) {
    const all = supplies();
    if(editor.kind === 'holder') {
      const holderId = $('#holderProfileId')?.value;
      const ids = unique(all.filter(s => holderId && s.holderId === holderId).map(s => s.clientId));
      return ids.length === 1 ? ids[0] : '';
    }
    const cups = cupsKey($('#clientCups')?.value);
    const matches = all.filter(s => cups && cupsKey(s.cups) === cups);
    const name = normalize($('#clientName')?.value);
    const ids = unique((matches.length ? matches : all.filter(s => name && normalize(s.client) === name)).map(s => s.clientId));
    return ids.length === 1 ? ids[0] : '';
  }
  function fillEditor(editor) {
    editor.revision++;
    editor.clientId = internal() && !editor.root.classList.contains('hidden') ? editorId(editor) : '';
    editor.select.value = loaded && editor.clientId ? classifications.get(editor.clientId) || '' : '';
    editor.note.textContent = !internal() ? '' : !loaded ? 'Clasificaciones pendientes de cargar.' :
      editor.clientId ? '' : 'Cliente sin identificar: guarda o recarga su ficha antes de clasificarlo.';
    syncControls();
  }
  async function load() {
    if(!internal() || !window.ibtSupabase || pending.size || loading) return;
    cancelRetry();
    const epoch = generation, token = ++request;
    loading = true;
    loaded = false;
    classifications.clear();
    syncControls();renderBadges();
    const status = $('#clientClassificationLoadStatus');
    if(status) status.textContent = 'Cargando clasificaciones...';
    try {
      const next = new Map();
      // Explicit pagination avoids silently losing classifications above the API row limit.
      for(let offset = 0; ; offset += 200) {
        const {data,error} = await window.ibtSupabase.rpc('get_internal_client_classifications').range(offset,offset+199);
        if(epoch !== generation || token !== request || !internal()) return;
        if(error || !Array.isArray(data)) throw error || new Error('invalid_response');
        for(const row of data) {
          if(!row.client_id || !VALUES.includes(row.classification) || next.has(row.client_id)) throw new Error('invalid_classification_page');
          next.set(row.client_id,row.classification);
        }
        if(data.length < 200) break;
      }
      next.forEach((value,id) => classifications.set(id,value));
      loaded = true;retryAttempt = 0;
      if(status) status.textContent = '';
    } catch(error) {
      if(epoch !== generation || token !== request) return;
      classifications.clear();
      if(status) status.textContent = retryAttempt < retryDelays.length
        ? 'No se pudieron cargar las clasificaciones. Reintentando autom\u00e1ticamente...'
        : 'Clasificaciones no disponibles. Se reintentar\u00e1 al volver a la ventana o abrir un filtro.';
      scheduleRetry();
    } finally {
      if(epoch === generation && token === request) {
        loading = false;
        for(const editor of editors.values()) fillEditor(editor);
        syncControls();scheduleRender();
      }
    }
  }
  async function save(editor) {
    const selectionId = editor.clientId;
    if(!internal() || !loaded || !selectionId || !window.ibtSupabase || pending.has(selectionId)) return;
    const value = editor.select.value;
    if(value && !VALUES.includes(value)) return;
    const epoch = generation, revision = editor.revision;
    pending.add(selectionId);syncControls();
    editor.note.textContent = 'Guardando...';
    try {
      const {data,error} = await window.ibtSupabase.rpc('set_internal_client_classification',{
        p_client_id: selectionId,p_classification: value
      });
      if(epoch !== generation || !internal()) return;
      if(error || data?.ok !== true || (data.classification || '') !== value) throw error || new Error('save_unconfirmed');
      // Never use a mutable editor selection after awaiting the server.
      if(value) classifications.set(selectionId,value); else classifications.delete(selectionId);
      for(const other of editors.values()) {
        if(other.clientId === selectionId) other.select.value = value;
      }
      if(editor.clientId === selectionId && editor.revision === revision) editor.note.textContent = data.changed ? 'Clasificaci\u00f3n guardada.' : 'Sin cambios.';
      scheduleRender();
    } catch(error) {
      if(epoch !== generation || !internal()) return;
      loaded = false;
      classifications.clear();
      if(editor.revision === revision) editor.note.textContent = 'No se pudo confirmar el guardado. Comprobando el estado autom\u00e1ticamente...';
      if($('#clientClassificationLoadStatus')) $('#clientClassificationLoadStatus').textContent = 'Guardado sin confirmar. Comprobando el estado autom\u00e1ticamente...';
      retryAttempt = 0;scheduleRetry();
      scheduleRender();
    } finally {
      if(epoch === generation) {pending.delete(selectionId);syncControls();}
    }
  }
  function mountEditor(kind,rootSelector,formSelector,targetSelector,prefix) {
    const root = $(rootSelector), form = $(formSelector), target = $(targetSelector);
    if(!root || !form || !target || editors.has(kind)) return;
    const field = document.createElement('div');
    field.id = prefix + 'Field';
    field.className = 'client-classification-editor full';
    field.hidden = true;
    const label = document.createElement('label');
    label.textContent = 'Clasificaci\u00f3n interna del cliente';
    const select = document.createElement('select');
    select.id = kind === 'supply' ? 'clientClassificationSelect' : 'holderClassificationSelect';
    select.add(new Option('Sin clasificar',''));
    VALUES.forEach(value => select.add(new Option(value,value)));
    label.appendChild(select);
    const button = document.createElement('button');
    button.id = prefix + 'Save';button.type = 'button';button.className = 'secondary';
    button.textContent = 'Guardar clasificaci\u00f3n';
    const note = document.createElement('small');
    note.id = prefix + 'Status';note.setAttribute('role','status');note.setAttribute('aria-live','polite');
    field.append(label,button,note);
    target.insertBefore(field,kind === 'holder' ? target.querySelector('.holder-editor-actions') : null);
    const editor = {kind,root,field,select,button,note,clientId:'',revision:0};
    editors.set(kind,editor);
    button.addEventListener('click',() => save(editor));
    new MutationObserver(() => fillEditor(editor)).observe(root,{attributes:true,attributeFilter:['class']});
    form.addEventListener('reset',() => queueMicrotask(() => fillEditor(editor)));
    form.addEventListener('change',event => {
      if(['clientCups','clientName','holderProfileId'].includes(event.target.id)) fillEditor(editor);
    });
    fillEditor(editor);
  }
  function mountEditors() {
    mountEditor('supply','#clientEditor','#clientForm','#clientForm .client-form-section','clientClassification');
    mountEditor('holder','#holderProfileEditor','#holderProfileForm','#holderProfileForm','holderClassification');
  }
  function changeSession(next) {
    profile = next || null;
    generation++;request++;
    loaded = false;loading = false;
    cancelRetry();retryAttempt = 0;
    classifications.clear();pending.clear();
    clearFilters();
    for(const editor of editors.values()) {editor.clientId='';editor.revision++;editor.select.value='';editor.note.textContent='';}
    syncControls();renderBadges();
    if(internal()) load();
  }
  function mountFilters() {
    const input = $('#clientSearch'), toolbar = input?.parentElement;
    if(!toolbar || $('#clientClassificationFilterWrap')) return;
    toolbar.classList.add('client-multifilter-toolbar');
    const searchGroup = document.createElement('div');searchGroup.className = 'client-search-group';
    const heading = [...toolbar.children].find(node => node !== input);
    toolbar.insertBefore(searchGroup, toolbar.firstChild);
    if(heading) searchGroup.appendChild(heading);
    searchGroup.appendChild(input);
    const wrapper = document.createElement('div');
    wrapper.id = 'clientClassificationFilterWrap';wrapper.className='client-classification-filter';wrapper.hidden=true;
    const definitions = [
      ['classification','clientClassificationFilter','Clasificaci\u00f3n',VALUES.map(value => [value,value]).concat([['UNCLASSIFIED','Sin clasificar']])],
      ['tariff','clientTariffFilter','Tarifa',[['2.0','2.0'],['3.0','3.0'],['6.1','6.1']]],
      ['retailer','clientRetailerFilter','Comercializadora',[['FENIE','Fen\u00ede'],['BT','Energ\u00eda BT'],['OTHER','Otras comercializadoras']]],
    ];
    for(const [kind,id,title,options] of definitions) {
      const root = document.createElement('details');root.id=id;root.className='client-multifilter';
      const summary = document.createElement('summary');summary.setAttribute('aria-controls',id+'Options');
      const label = document.createElement('span');label.className='client-filter-title';label.textContent=title;
      const caption = document.createElement('span');caption.className='client-filter-value';caption.textContent='Todas';
      summary.append(label,caption);
      const fields = document.createElement('fieldset');fields.id=id+'Options';fields.className='client-filter-options';
      const legend=document.createElement('legend');legend.textContent=title+': selecci\u00f3n m\u00faltiple';fields.appendChild(legend);
      const inputs=[];
      for(const [value,text] of options) {
        const option=document.createElement('label'),box=document.createElement('input'),name=document.createElement('span');
        box.type='checkbox';box.value=value;box.dataset.clientFilter=kind;
        name.textContent=text;option.append(box,name);fields.appendChild(option);inputs.push(box);
        box.addEventListener('change',() => {
          selectedFilters[kind]=inputs.filter(item => item.checked).map(item => item.value);
          updateFilterLabels();applyFilter();recoverClassification();
        });
      }
      const clear=document.createElement('button');clear.type='button';clear.className='secondary';clear.textContent='Quitar selecci\u00f3n';
      clear.addEventListener('click',() => {selectedFilters[kind]=[];updateFilterLabels();applyFilter();});fields.appendChild(clear);
      root.append(summary,fields);wrapper.appendChild(root);
      filterGroups.set(kind,{root,summary,fields,caption,inputs,labels:new Map(options),title});
      root.addEventListener('toggle',() => {
        if(!root.open) return;
        for(const other of filterGroups.values()) if(other.root!==root) other.root.open=false;
        recoverClassification();
      });
    }
    const clear=document.createElement('button');clear.id='clientFiltersClear';clear.type='button';clear.className='secondary';
    clear.textContent='Limpiar filtros';clear.hidden=true;clear.addEventListener('click',clearFilters);
    const status=document.createElement('small');status.id='clientClassificationLoadStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    wrapper.append(clear,status);toolbar.appendChild(wrapper);
    document.addEventListener('click',event => {
      for(const group of filterGroups.values()) if(group.root.open && !group.root.contains(event.target)) group.root.open=false;
    });
    document.addEventListener('keydown',event => {
      if(event.key!=='Escape') return;
      for(const group of filterGroups.values()) if(group.root.open) {group.root.open=false;group.summary.focus();event.preventDefault();}
    });
    window.addEventListener('online',recoverClassification);
    window.addEventListener('focus',recoverClassification);
  }
  function init() {
    mountFilters();
    mountEditors();
    $('#clientSearch')?.addEventListener('input',applyFilter);
    // The holder editor is attached lazily. Observe direct additions only, not the whole UI subtree.
    new MutationObserver(mountEditors).observe(document.body,{childList:true});
    const grid=$('#companyGrid');
    if(grid) new MutationObserver(scheduleRender).observe(grid,{childList:true});
    window.addEventListener('energy-master-ready',scheduleRender);
    window.addEventListener('ibt-role-changed',event => changeSession(event.detail?.profile));
    window.addEventListener('ibt-central-master-loaded',() => {
      scheduleRender();for(const editor of editors.values()) fillEditor(editor);
      if(internal() && !loaded && !loading) load();
    });
    changeSession(profile);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
