(()=>{
  'use strict';
  const VALUES = ['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO'];
  const INTERNAL = new Set(['admin','staff']);
  const classifications = new Map();
  let loading = false;
  let loaded = false;
  let selectionId = '';
  let refreshScheduled = false;
  const $ = (selector) => document.querySelector(selector);
  const internal = () => INTERNAL.has(window.ibtCurrentProfile?.role);
  const supplies = () => window.EnergyMaster?.all?.() || [];
  const normalize = value => String(value ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const same = (left,right) => normalize(left) === normalize(right);
  function clientForName(name) {
    const matches = new Map();
    for(const supply of supplies()) {
      if(supply.clientId && same(supply.client,name)) matches.set(supply.clientId,supply);
    }
    return matches.size === 1 ? [...matches.values()][0] : null;
  }
  function classificationFor(name) {
    const client = clientForName(name);
    return client ? classifications.get(client.clientId) || '' : '';
  }
  function badge(value) {
    const node = document.createElement('span');
    node.className = 'private-client-classification private-client-classification-' + value.toLowerCase();
    node.textContent = value;
    node.title = 'Clasificación comercial interna';
    return node;
  }
  function renderBadges() {
    const grid = $('#companyGrid');
    if(!grid) return;
    grid.querySelectorAll('.private-client-classification').forEach(node => node.remove());
    grid.querySelectorAll('[data-private-classifications]').forEach(node => delete node.dataset.privateClassifications);
    if(!internal() || !loaded) return;
    grid.querySelectorAll('.company-card-tree').forEach(card => {
      const members = [...card.querySelectorAll('.client-group-member')];
      const names = members.length ? members.map(node => node.dataset.clientName) : [card.dataset.clientPrimary];
      const values = [...new Set(names.map(classificationFor).filter(Boolean))];
      card.dataset.privateClassifications = values.join(',');
      if(members.length) {
        for(const member of members) {
          const value = classificationFor(member.dataset.clientName);
          if(value) member.querySelector('strong')?.after(badge(value));
        }
      } else {
        const heading = card.querySelector('.client-group-heading');
        if(heading && values.length) heading.append(...values.map(badge));
      }
    });
    applyFilter();
  }
  function applyFilter() {
    const select = $('#clientClassificationFilter');
    const value = internal() ? select?.value || '' : '';
    $('#companyGrid')?.querySelectorAll('.company-card-tree').forEach(card => {
      card.dataset.classificationFiltered = value && !(card.dataset.privateClassifications || '').split(',').includes(value) ? 'true' : 'false';
    });
    window.dispatchEvent(new Event('ibt-client-classification-filter-changed'));
  }
  function scheduleRender() {
    if(refreshScheduled) return;
    refreshScheduled = true;
    queueMicrotask(() => {refreshScheduled = false;renderBadges();});
  }
  function controlState() {
    const section = $('#clientClassificationField');
    const filter = $('#clientClassificationFilterWrap');
    const enabled = internal();
    if(section) section.hidden = !enabled;
    if(filter) filter.hidden = !enabled;
    if(!enabled) {
      classifications.clear();
      loaded = false;
      selectionId = '';
      if($('#clientClassificationFilter')) $('#clientClassificationFilter').value = '';
    }
    scheduleRender();
  }
  async function load() {
    if(!internal() || !window.ibtSupabase || loading) return;
    loading = true;
    loaded = false;
    try {
      const {data,error} = await window.ibtSupabase.rpc('get_internal_client_classifications');
      if(error) throw error;
      if(!internal()) return;
      classifications.clear();
      for(const row of data || []) if(row.client_id && VALUES.includes(row.classification)) classifications.set(row.client_id,row.classification);
      loaded = true;
      scheduleRender();
      fillEditor();
    } catch(err) {
      console.warn('Clasificación privada no disponible',err);
      const note = $('#clientClassificationStatus');
      if(note) note.textContent = 'No se pudieron cargar las clasificaciones internas.';
    } finally {loading = false;}
  }
  function fillEditor() {
    const field = $('#clientClassificationField');
    const select = $('#clientClassificationSelect');
    if(!field || !select || field.hidden || !internal()) return;
    const cups = $('#clientCups')?.value || '';
    const candidate = supplies().find(s => s.clientId && same(s.cups,cups)) || clientForName($('#clientName')?.value || '');
    selectionId = candidate?.clientId || '';
    select.value = selectionId ? classifications.get(selectionId) || '' : '';
    const button = $('#clientClassificationSave');
    if(button) button.disabled = !selectionId || !loaded;
    const note = $('#clientClassificationStatus');
    if(note) note.textContent = selectionId ? '' : 'Guarda primero el cliente para asignarle una clasificación.';
  }
  async function save() {
    if(!internal() || !loaded || !selectionId || !window.ibtSupabase) return;
    const select = $('#clientClassificationSelect');
    const button = $('#clientClassificationSave');
    const note = $('#clientClassificationStatus');
    const value = select?.value || '';
    if(value && !VALUES.includes(value)) return;
    button.disabled = true;
    note.textContent = 'Guardando…';
    try {
      const {data,error} = await window.ibtSupabase.rpc('set_internal_client_classification',{
        p_client_id: selectionId,p_classification: value
      });
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.reason || 'No autorizado');
      if(value) classifications.set(selectionId,value); else classifications.delete(selectionId);
      note.textContent = data.changed ? 'Clasificación guardada.' : 'Sin cambios.';
      scheduleRender();
    } catch(err) {
      console.warn('No se pudo guardar la clasificación privada',err);
      note.textContent = 'No se pudo guardar. No se han aplicado cambios.';
    } finally {button.disabled = !internal();}
  }
  function init() {
    const filters = $('#clientSearch')?.parentElement;
    if(filters && !$('#clientClassificationFilterWrap')) {
      const wrapper = document.createElement('label');
      wrapper.id = 'clientClassificationFilterWrap';
      wrapper.className = 'client-classification-filter';
      wrapper.hidden = true;
      wrapper.textContent = 'Clasificación interna ';
      const select = document.createElement('select');
      select.id = 'clientClassificationFilter';
      select.setAttribute('aria-label','Filtrar por clasificación interna');
      select.add(new Option('Todas las clasificaciones',''));
      for(const value of VALUES) select.add(new Option(value,value));
      select.addEventListener('change',applyFilter);
      wrapper.appendChild(select);
      filters.appendChild(wrapper);
    }
    const formSection = $('#clientForm .client-form-section');
    if(formSection && !$('#clientClassificationField')) {
      const section = document.createElement('div');
      section.id = 'clientClassificationField';
      section.className = 'client-classification-editor';
      section.hidden = true;
      const label = document.createElement('label');
      label.textContent = 'Clasificación interna del cliente';
      const select = document.createElement('select');
      select.id = 'clientClassificationSelect';
      select.add(new Option('Sin clasificar',''));
      for(const value of VALUES) select.add(new Option(value,value));
      label.appendChild(select);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.id = 'clientClassificationSave';
      button.textContent = 'Guardar clasificación';
      button.addEventListener('click',save);
      const note = document.createElement('small');
      note.id = 'clientClassificationStatus';
      note.setAttribute('role','status');
      section.append(label,button,note);
      formSection.appendChild(section);
    }
    const grid = $('#companyGrid');
    if(grid) new MutationObserver(scheduleRender).observe(grid,{childList:true});
    const editor = $('#clientEditor');
    if(editor) new MutationObserver(() => {
      if(!editor.classList.contains('hidden')) {
        controlState();
        queueMicrotask(fillEditor);
      }
    }).observe(editor,{attributes:true,attributeFilter:['class']});
    $('#clientCups')?.addEventListener('change',fillEditor);
    $('#clientName')?.addEventListener('change',fillEditor);
    window.addEventListener('energy-master-ready',scheduleRender);
    window.addEventListener('ibt-role-changed',()=>{controlState();load();});
    window.addEventListener('ibt-central-master-loaded',()=>{scheduleRender();fillEditor();});
    controlState();
    load();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();