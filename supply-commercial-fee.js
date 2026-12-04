/* FEE comercial: isolated from master snapshots, invoices and customer exports. */
(() => {
  'use strict';
  const roleAllowed = () => ['admin', 'staff'].includes(window.ibtCurrentProfile?.role);
  const el = (id) => document.getElementById(id);
  const fields = () => [...document.querySelectorAll('[data-fee-kind][data-fee-period]')];
  let requestToken = 0;
  let loaded = false;
  let supplyId = null;
  let snapshot = '';
  const status = (message) => { if (el('supplyFeeStatus')) el('supplyFeeStatus').textContent = message; };
  const setEnabled = (yes) => {
    if (el('supplyFeeFields')) el('supplyFeeFields').disabled = !yes;
  };
  const dateToday = () => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  };
  function collect() {
    const result = { energy: {}, power: {} };
    for (const input of fields()) {
      const raw = input.value.trim().replace(',', '.');
      if (!raw) continue;
      const number = Number(raw);
      if (!Number.isFinite(number) || number < 0 || number > 9999 || !/^\d+(?:\.\d{1,8})?$/.test(raw)) {
        throw Error('Revisa el FEE de ' + input.dataset.feeKind + ' ' + input.dataset.feePeriod + '. Usa un número positivo con hasta 8 decimales.');
      }
      result[input.dataset.feeKind][input.dataset.feePeriod] = number;
    }
    return result;
  }
  function signature() {
    const value = collect();
    return JSON.stringify({ date: el('supplyFeeDate')?.value || '', ...value });
  }
  function clear() {
    requestToken += 1;
    loaded = false;
    supplyId = null;
    snapshot = '';
    fields().forEach(input => { input.value = ''; });
    if (el('supplyFeeDate')) el('supplyFeeDate').value = dateToday();
    setEnabled(false);
    status('');
  }
  function tariffChange() {
    const tariff = el('supplyTariff')?.value || '';
    const is20TD = /^2\.0TD$/i.test(tariff.trim());
    for (const input of fields()) {
      const label = input.closest('[data-fee-label]');
      // 2.0TD: 3 energy periods and 2 power periods (CNMC).
      const count = is20TD ? (input.dataset.feeKind === 'energy' ? 3 : 2) : 6;
      if (label) label.hidden = Number(input.dataset.feePeriod.slice(1)) > count;
    }
  }
  async function load(id) {
    clear();
    const token = requestToken;
    const section = el('supplyFeeSection');
    if (section) section.hidden = !roleAllowed() || !id;
    if (!roleAllowed() || !id) return;
    supplyId = id;
    tariffChange();
    status('Cargando FEE privado…');
    try {
      const client = window.ibtSupabase;
      if (!client) throw Error('Sesión de base de datos no disponible');
      const { data, error } = await client.rpc('get_internal_supply_commercial_fee', { p_supply_id: id });
      if (token !== requestToken) return;
      if (error || data?.ok !== true) throw (error || Error(data?.reason || 'Fallo de lectura'));
      for (const input of fields()) {
        const value = data[input.dataset.feeKind]?.[input.dataset.feePeriod];
        input.value = typeof value === 'number' ? String(value) : '';
      }
      el('supplyFeeDate').value = dateToday();
      loaded = true;
      snapshot = signature();
      setEnabled(true);
      status(data.effective_from ? 'FEE vigente desde ' + data.effective_from + '. Los cambios se guardarán con la fecha indicada.' : 'Sin FEE registrado. Los campos vacíos no equivalen a cero.');
    } catch (error) {
      if (token !== requestToken) return;
      loaded = false;
      setEnabled(false);
      status('No se han podido leer los FEE. No se guardarán cambios comerciales. Revisa permisos y migración.');
      console.warn('FEE privado no disponible', error);
    }
  }
  async function saveIfChanged(id) {
    if (!roleAllowed()) return { ok:false, reason:'not_authorized' };
    if (!id || id !== supplyId || !loaded) return { ok:false, reason:'fee_not_loaded' };
    let values, current;
    try { values = collect(); current = signature(); }
    catch (error) { return { ok:false, reason:error.message }; }
    if (current === snapshot) return { ok:true, changed:false };
    if (!el('supplyFeeDate').value) return { ok:false, reason:'Indica la fecha de vigencia del FEE.' };
    if (!Object.keys(values.energy).length && !Object.keys(values.power).length && snapshot === JSON.stringify({date:dateToday(),energy:{},power:{}})) {
      return { ok:true, changed:false };
    }
    try {
      const {data,error} = await window.ibtSupabase.rpc('set_internal_supply_commercial_fee', {
        p_supply_id:id, p_effective_from:el('supplyFeeDate').value,
        p_energy:values.energy, p_power:values.power
      });
      if (error || data?.ok !== true) throw (error || Error(data?.reason || 'Fallo de escritura'));
      snapshot = current;
      return {ok:true,changed:Boolean(data.changed)};
    } catch(error) {
      console.warn('No se pudo guardar FEE privado', error);
      return {ok:false,reason:error.message || 'error_de_guardado'};
    }
  }
  window.IBTSupplyCommercialFee = {
    load, clear, tariffChange, saveIfChanged,
    ready: (id) => roleAllowed() && loaded && supplyId === id
  };
  window.addEventListener('ibt-role-changed', () => {
    if (!roleAllowed()) {
      clear();
      if (el('supplyFeeSection')) el('supplyFeeSection').hidden = true;
    }
  });
})();