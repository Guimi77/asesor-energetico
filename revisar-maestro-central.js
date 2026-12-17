/* A separate, read-only view. No startup code from the main app is loaded. */
((root) => {
  'use strict';
  const base = 'https://rxvowuswudutuaajkcky.supabase.co';
  // Same publishable key as the app; permissions still come from the user's session and RLS.
  const key = 'sb_publishable_hn8DvxyLNaYxIm-4xmtuOw_9Bn0BEjl';
  const sessionKey = 'sb-rxvowuswudutuaajkcky-auth-token';
  const localKeys = ['ibt-energy-master-v1','ibt-energy-master-legacy-archive-v1'];
  const paths = { user:'/auth/v1/user', profiles:'/rest/v1/profiles', supplies:'/rest/v1/supplies', holders:'/rest/v1/holders' };
  const clean = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/g,' ');
  const cups = value => {
    const id = clean(value).replace(/ /g,'').toUpperCase();
    return /^ES[A-Z0-9]{18}(?:[A-Z0-9]{2})?$/.test(id) ? id : '';
  };
  const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  const number = value => clean(value) === '' ? '' : clean(value).replace(',','.');
  const fields = [['address','address'],['city','city'],['province','province'],['postalCode','postal_code'],['tariff','current_tariff']];
  const localStatus = {ACTIVO:'active',INACTIVO:'inactive',ARCHIVADO:'archived'};
  const captions = Object.freeze({
    invalid:'CUPS no identificable', suffix:'Misma base de CUPS, sufijo distinto o ausente (sin confirmar)',
    ambiguous:'Más de una ficha central candidata', missing:'Sin candidato visible en la base central',
    ownerMissing:'Titular no comprobable', owner:'Titular o identificador de titular',
    supply:'Identificador interno del suministro', status:'Estado', archiveStatus:'Solo estado de la copia archivada',
    address:'Dirección', city:'Localidad', province:'Provincia', postalCode:'Código postal',
    tariff:'Tarifa', P1:'Potencia P1', P2:'Potencia P2', P3:'Potencia P3',
    P4:'Potencia P4', P5:'Potencia P5', P6:'Potencia P6',
  });
  function compare(local, central, holders, { archive = false } = {}) {
    const holderById = new Map(holders.map(row=>[row.id,row]));
    const supplies = new Map(), stems = new Map();
    for (const row of central) {
      const match = cups(row.cups);
      if (!match) continue;
      supplies.set(match, supplies.has(match) ? null : row);
      const stem = match.slice(0,20);
      stems.set(stem,(stems.get(stem)||0)+1);
    }
    const result = {match:0, review:0, absent:0, reasons:{}};
    const count = (category, reasons) => {
      result[category]++;
      for (const reason of reasons) result.reasons[reason]=(result.reasons[reason]||0)+1;
    };
    for (const row of local) {
      const id = cups(row?.cups);
      if (!id) { count('review',['invalid']); continue; }
      if (!supplies.has(id)) {
        const candidates=stems.get(id.slice(0,20))||0;
        if (candidates===1) count('review',['suffix']);
        else if (candidates>1) count('review',['ambiguous']);
        else count('absent',['missing']);
        continue;
      }
      const supply = supplies.get(id);
      if (!supply) { count('review',['ambiguous']); continue; }
      const holder = holderById.get(supply.holder_id);
      const localHolder = clean(row.holder || row.company);
      const reasons = [];
      if (!holder || !localHolder || !clean(holder.legal_name)) reasons.push('ownerMissing');
      else if (localHolder !== clean(holder.legal_name) || (row.holderId && row.holderId !== holder.id)) reasons.push('owner');
      if (row.supplyId && row.supplyId !== supply.id) reasons.push('supply');
      for (const [a,b] of fields) if (clean(row[a]) !== clean(supply[b])) reasons.push(a);
      for (const p of ['P1','P2','P3','P4','P5','P6']) {
        if (number(row[p.toLowerCase()] ?? row.contractedPower?.[p]) !== number(supply.contracted_power_kw?.[p])) reasons.push(p);
      }
      const status = localStatus[clean(row.status).toUpperCase()];
      if (status !== supply.status) reasons.push(archive && status === 'archived' && !reasons.length ? 'archiveStatus' : 'status');
      count(reasons.length?'review':'match',reasons);
    }
    return result;
  }
  async function read(storage, request) {
    // Use the site's existing access token only as an Authorization header at its issuer.
    // No refresh, writes, credentials forwarding or exported session material.
    const sessionRaw = storage.getItem(sessionKey);
    let access;
    try { access = JSON.parse(sessionRaw)?.access_token; } catch { /* malformed or unavailable */ }
    if (typeof access !== 'string' || !access) throw new Error('session');
    const localRaw = localKeys.map(k=>storage.getItem(k));
    const local = localRaw.map(raw=>{
      let value;
      try { value = raw === null ? [] : JSON.parse(raw); } catch { throw new Error('local'); }
      if (!Array.isArray(value)) throw new Error('local');
      return value;
    });
    async function get(name, params = {}) {
      const url = new URL(paths[name],base);
      url.search = new URLSearchParams(params);
      const res = await request(url, {
        method:'GET', redirect:'error', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
        headers:{apikey:key,Authorization:'Bearer '+access}, signal:AbortSignal.timeout(12000),
      });
      if ([401,403].includes(res.status)) throw new Error('session');
      if (!res.ok) throw new Error('central');
      return res.json();
    }
    const user = await get('user');
    if (!uuid(user?.id)) throw new Error('session');
    const profiles = await get('profiles',{select:'id,role,active',id:'eq.'+user.id});
    if (profiles?.length !== 1 || profiles[0]?.id !== user.id || profiles[0]?.active !== true ||
        !['admin','staff'].includes(profiles[0]?.role)) throw new Error('role');
    async function all(name, select) {
      const rows = [];
      let cursor;
      for (let attempt=0;attempt<100;attempt++) {
        const page = await get(name,{select,order:'id.asc',limit:'250',...(cursor?{id:'gt.'+cursor}:{})});
        if (!Array.isArray(page)) throw new Error('central');
        if (page.length===0) return rows;
        for (const row of page) {
          if (!uuid(row?.id) || (cursor && row.id<=cursor)) throw new Error('central');
          cursor=row.id;
          rows.push(row);
        }
      }
      throw new Error('central');
    }
    const [central, holders] = await Promise.all([
      all('supplies','id,cups,holder_id,address,city,province,postal_code,current_tariff,status,contracted_power_kw'),
      all('holders','id,legal_name'),
    ]);
    if (storage.getItem(sessionKey) !== sessionRaw || localKeys.some((k,i)=>storage.getItem(k)!==localRaw[i])) throw new Error('changed');
    return local.map((rows,index)=>compare(rows,central,holders,{archive:index===1}));
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports={compare,read}; return; }
  const doc = root.document;
  const el = id=>doc.getElementById(id);
  const show = counts => counts.match+' coinciden en los campos comprobados · '+counts.review+
    ' con diferencias o sin identificar · '+counts.absent+' no visibles en Supabase';
  function showReasons(target, reasons) {
    const items = Object.entries(captions).filter(([id])=>reasons[id]).map(([id,label])=>{
      const li=doc.createElement('li');
      li.textContent=label+': '+reasons[id];
      return li;
    });
    if (!items.length) {
      const li=doc.createElement('li');
      li.textContent='Sin motivos pendientes en los campos comprobados.';
      items.push(li);
    }
    el(target).replaceChildren(...items);
  }
  el('compare').addEventListener('click',async ()=>{
    el('compare').disabled=true;
    el('comparison').hidden=true;
    el('compare-status').textContent='Consultando el maestro en modo de solo lectura…';
    try {
      const [master,archive]=await read(root.localStorage, root.fetch.bind(root));
      el('comp-master').textContent=show(master);
      el('comp-archive').textContent=show(archive);
      showReasons('details-master',master.reasons);
      showReasons('details-archive',archive.reasons);
      el('compare-status').textContent='Cotejo terminado. No se ha modificado nada.';
      el('comparison').hidden=false;
    } catch (error) {
      const safe = {
        session:'No hay una sesión válida. Entra al Asesor con tu cuenta interna en este navegador y vuelve aquí.',
        role:'Hace falta una cuenta interna activa.',
        local:'Formato de copia no reconocido. No borres los datos locales.',
        changed:'La sesión o las copias cambiaron durante la lectura. Vuelve a pulsar para obtener un resultado actual.',
      };
      el('compare-status').textContent=safe[error?.message] || 'No se pudo completar la lectura. No se han mostrado resultados parciales.';
    } finally { el('compare').disabled=false; }
  });
})(globalThis);
