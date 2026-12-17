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
  function compare(local, central, holders) {
    const holderById = new Map(holders.map(row=>[row.id,row]));
    const supplies = new Map();
    for (const row of central) {
      const match = cups(row.cups);
      if (match) supplies.set(match, supplies.has(match) ? null : row);
    }
    const result = {match:0, review:0, absent:0};
    for (const row of local) {
      const id = cups(row?.cups);
      if (!id) { result.review++; continue; }
      if (!supplies.has(id)) { result.absent++; continue; }
      const supply = supplies.get(id), holder = holderById.get(supply?.holder_id);
      const localHolder = clean(row.holder || row.company);
      if (!supply || !holder || !localHolder || localHolder !== clean(holder.legal_name) ||
          (row.holderId && row.holderId !== holder.id) || (row.supplyId && row.supplyId !== supply.id) ||
          localStatus[clean(row.status).toUpperCase()] !== supply.status ||
          fields.some(([a,b]) => clean(row[a]) !== clean(supply[b])) ||
          ['P1','P2','P3','P4','P5','P6'].some(p => number(row[p.toLowerCase()] ?? row.contractedPower?.[p]) !== number(supply.contracted_power_kw?.[p]))) {
        result.review++;
      } else result.match++;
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
    return local.map(rows=>compare(rows,central,holders));
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports={compare,read}; return; }
  const doc = root.document;
  const el = id=>doc.getElementById(id);
  const show = counts => counts.match+' coinciden en los campos comprobados · '+counts.review+
    ' con diferencias o sin identificar · '+counts.absent+' no visibles en Supabase';
  el('compare').addEventListener('click',async ()=>{
    el('compare').disabled=true;
    el('comparison').hidden=true;
    el('compare-status').textContent='Consultando el maestro en modo de solo lectura…';
    try {
      const [master,archive]=await read(root.localStorage, root.fetch.bind(root));
      el('comp-master').textContent=show(master);
      el('comp-archive').textContent=show(archive);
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
