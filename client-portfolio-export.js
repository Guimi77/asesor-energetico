/* Exportación manual de cartera. Lectura desde Supabase, sin almacenar datos sensibles en el servidor público. */
(() => {
  'use strict';
  const SELECTS = Object.freeze({
    clients: 'id,name,reference,tax_id,status,notes,client_type,created_at,updated_at',
    holders: 'id,client_id,legal_name,tax_id,status,notes,created_at,updated_at',
    supplies: 'id,holder_id,cups,supply_name,address,city,province,postal_code,current_tariff,current_contract_number,current_retailer,current_distributor,manual_retailer,status,notes,contracted_power_kw,max_contractable_power_kw,power_profile_source,created_at,updated_at'
  });
  const str = (v) => v == null ? '' : String(v);
  // Excel fórmula inyectada desde datos de texto: nunca ejecutar contenido de un campo.
  const safe = (v) => {
    if (v == null) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    const value = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /^[\s]*[=+@\-\t\r]/.test(value) ? "'" + value : value;
  };
  async function readAll(db, table, columns) {
    const pageSize = 500;
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from(table).select(columns).order('id').range(offset, offset + pageSize - 1);
      if (error) throw new Error(table + ': ' + error.message);
      if (!Array.isArray(data)) throw new Error(table + ': respuesta inválida');
      rows.push(...data);
      if (data.length < pageSize) break;
      if (offset > 100000) throw new Error('Límite de seguridad alcanzado en ' + table);
    }
    const ids = new Set(rows.map(r => r.id));
    if (ids.size !== rows.length) throw new Error('IDs duplicados en ' + table);
    return rows;
  }
  async function assertCounts(db, tables) {
    for (const [table, records] of Object.entries(tables)) {
      const { count, error } = await db.from(table).select('id', { count: 'exact', head: true });
      if (error || count == null) throw new Error('No se pudo verificar el total de ' + table);
      if (count !== records.length) throw new Error('La lectura de ' + table + ' no coincide con la base (' + records.length + '/' + count + '). Reintenta.');
    }
  }
  const headers = [
    'ID cliente','Cliente / grupo','Tipo cliente','NIF cliente','Referencia cliente','Estado cliente',
    'ID titular','Titular','NIF titular','Estado titular',
    'ID suministro','Nombre suministro','CUPS','Dirección','Localidad','Provincia','Código postal',
    'Comercializadora actual','Comercializadora manual','Distribuidora','Tarifa','Nº contrato','Estado suministro',
    'Potencia P1 (kW)','Potencia P2 (kW)','Potencia P3 (kW)','Potencia P4 (kW)','Potencia P5 (kW)','Potencia P6 (kW)',
    'Máxima potencia contratable (kW)','Origen potencias',
    'Notas cliente','Notas titular','Notas suministro',
    'Alta cliente','Actualización cliente','Alta titular','Actualización titular','Alta suministro','Actualización suministro'
  ];
  function power(supply, index) {
    const p = supply?.contracted_power_kw || {};
    const val = p['P' + index] ?? p['p' + index] ?? null;
    return val == null || val === '' ? '' : Number.isFinite(Number(val)) ? Number(val) : safe(val);
  }
  function record(client, holder, supply) {
    return [
      client?.id,client?.name,client?.client_type,client?.tax_id,client?.reference,client?.status,
      holder?.id,holder?.legal_name,holder?.tax_id,holder?.status,
      supply?.id,supply?.supply_name,supply?.cups,supply?.address,supply?.city,supply?.province,supply?.postal_code,
      supply?.current_retailer,supply?.manual_retailer,supply?.current_distributor,supply?.current_tariff,supply?.current_contract_number,supply?.status,
      ...[1,2,3,4,5,6].map(i => power(supply,i)),supply?.max_contractable_power_kw,supply?.power_profile_source,
      client?.notes,holder?.notes,supply?.notes,
      client?.created_at,client?.updated_at,holder?.created_at,holder?.updated_at,supply?.created_at,supply?.updated_at
    ].map(safe);
  }
  function flatten(tables) {
    const holdersByClient = new Map(), suppliesByHolder = new Map();
    for (const holder of tables.holders) {
      if (!holdersByClient.has(holder.client_id)) holdersByClient.set(holder.client_id, []);
      holdersByClient.get(holder.client_id).push(holder);
    }
    for (const supply of tables.supplies) {
      if (!suppliesByHolder.has(supply.holder_id)) suppliesByHolder.set(supply.holder_id, []);
      suppliesByHolder.get(supply.holder_id).push(supply);
    }
    const rows = [], seenClients = new Set(), seenHolders = new Set(), seenSupplies = new Set();
    for (const client of tables.clients) {
      seenClients.add(client.id);
      const holders = holdersByClient.get(client.id) || [];
      if (!holders.length) rows.push(record(client,null,null));
      for (const holder of holders) {
        seenHolders.add(holder.id);
        const supplies = suppliesByHolder.get(holder.id) || [];
        if (!supplies.length) rows.push(record(client,holder,null));
        for (const supply of supplies) {
          seenSupplies.add(supply.id);
          rows.push(record(client,holder,supply));
        }
      }
    }
    if (seenClients.size !== tables.clients.length || seenHolders.size !== tables.holders.length || seenSupplies.size !== tables.supplies.length) {
      throw new Error('Relaciones incompletas: existen titulares o suministros sin vínculo válido. No se exporta un fichero parcial.');
    }
    return rows.sort((a,b) => [a[1],a[7],a[12]].join('|').localeCompare([b[1],b[7],b[12]].join('|'),'es'));
  }
  async function run(button) {
    if (window.ibtCurrentProfile?.role !== 'admin') {
      window.alert('Solo un administrador puede exportar la cartera completa.');
      return;
    }
    const db = window.ibtSupabase;
    if (!db || typeof window.XLSX?.writeFile !== 'function') {
      window.alert('La sesión o el generador Excel todavía no están disponibles.');
      return;
    }
    button.disabled = true;
    const old = button.textContent;
    button.textContent = 'Preparando Excel…';
    try {
      const clients = await readAll(db,'clients',SELECTS.clients);
      const holders = await readAll(db,'holders',SELECTS.holders);
      const supplies = await readAll(db,'supplies',SELECTS.supplies);
      const tables = {clients,holders,supplies};
      await assertCounts(db,tables);
      const rows = flatten(tables);
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([headers,...rows]);
      ws['!cols'] = headers.map((h) => ({ wch: /ID |Notas|Dirección/.test(h) ? 31 : /Cliente|Titular|Comercializadora/.test(h) ? 26 : 20 }));
      ws['!autofilter'] = { ref: ws['!ref'] };
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      headers.forEach((_,i) => {
        const cell = ws[XLSX.utils.encode_cell({r:0,c:i})];
        if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: {rgb:'17365D'} }, alignment: {wrapText:true} };
      });
      XLSX.utils.book_append_sheet(wb,ws,'Cartera completa');
      const date = new Date().toISOString().slice(0,10);
      XLSX.writeFile(wb,'ELECTRICA_BT_Cartera_' + date + '.xlsx');
    } catch (error) {
      console.error('Error al exportar cartera',error);
      window.alert('No se ha descargado ningún Excel: ' + (error?.message || 'error desconocido'));
    } finally {
      button.disabled = false;
      button.textContent = old;
    }
  }
  function init() {
    const container = document.querySelector('#clientesView .master-buttons');
    if (!container || document.getElementById('exportClientPortfolio')) return;
    const button = document.createElement('button');
    button.id = 'exportClientPortfolio';
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = 'Exportar cartera a Excel';
    button.hidden = window.ibtCurrentProfile?.role !== 'admin';
    button.addEventListener('click', () => run(button));
    container.appendChild(button);
    window.addEventListener('ibt-role-changed', () => { button.hidden = window.ibtCurrentProfile?.role !== 'admin'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
