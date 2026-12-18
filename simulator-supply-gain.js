/* Read-only commercial estimate from the latest saved simulation for this supply. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const i18n = window.IBTI18n;
  const copy = {
    'Ganancia anual simulada': {ca:'Guany anual simulat',en:'Simulated annual earnings'},
    'Cargando simulación…': {ca:'Carregant la simulació…',en:'Loading simulation…'},
    'Sin simulaciones guardadas para este suministro.': {ca:'No hi ha simulacions desades per a aquest subministrament.',en:'No saved simulations for this supply.'},
    'La última simulación no tiene una base anual.': {ca:'La darrera simulació no té una base anual.',en:'The latest simulation has no annual basis.'},
    'No se ha podido consultar la ganancia simulada.': {ca:'No s’ha pogut consultar el guany simulat.',en:'Could not retrieve simulated earnings.'},
    'Estimación bruta · Última simulación guardada': {ca:'Estimació bruta · Darrera simulació desada',en:'Gross estimate · Latest saved simulation'}
  };
  i18n?.register(copy);
  function session() {
    const p = window.ibtCurrentProfile;
    return p?.active !== false && ['admin','staff'].includes(p?.role)
      ? JSON.stringify([p.id,p.role]) : null;
  }
  let revision = 0, owner = null, state = null;
  function paint() {
    const label = el('simSupplyGainValue');
    if (!label || !state) return;
    if (typeof state === 'string') {
      label.textContent = i18n?.t(state) ?? state;
      return;
    }
    const locale = i18n?.locale || 'es-ES';
    const date = new Date(state.saved);
    const value = new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).format(state.amount);
    const prefix = 'Estimación bruta · Última simulación guardada';
    const dateText = Number.isFinite(date.getTime()) ? ' (' + date.toLocaleDateString(locale) + ')' : '';
    label.textContent = value + ' · ' + (i18n?.t(prefix) ?? prefix) + dateText;
  }
  function clear() {
    ++revision;
    owner = null;
    state = null;
    if (el('simSupplyGain')) el('simSupplyGain').hidden = true;
    if (el('simSupplyGainValue')) el('simSupplyGainValue').textContent = '';
  }
  async function load(id) {
    clear();
    const section = el('simSupplyGain'), key = session();
    if (!section || !key || !id) return;
    owner = key;
    const token = revision;
    const current = () => token === revision && key === session();
    section.hidden = false;
    state = 'Cargando simulación…';
    paint();
    try {
      const {data,error} = await window.ibtSupabase.rpc('get_ebt_simulations',{p_supply_id:id});
      if (!current()) return;
      if (error || !Array.isArray(data)) throw Error('simulation_read_failed');
      const latest = data[0]; // RPC sorts newest first.
      if (latest && latest.supply_id !== id) throw Error('simulation_supply_mismatch');
      if (!latest) state = 'Sin simulaciones guardadas para este suministro.';
      else {
        const view = window.EBTSimulatorCore.comparisonView(latest.input_snapshot,latest.tariff_snapshot,latest.result_snapshot);
        state = view.annualAvailable && Number.isFinite(view.commission.annual)
          ? {amount:view.commission.annual,saved:latest.created_at}
          : 'La última simulación no tiene una base anual.';
      }
    } catch {
      if (!current()) return;
      state = 'No se ha podido consultar la ganancia simulada.';
    }
    if (current()) paint();
  }
  window.IBTSimulatorSupplyGain = Object.freeze({load,clear});
  window.addEventListener('ibt-role-changed',() => { if (owner !== session()) clear(); });
  window.addEventListener('ibt:languagechange',paint);
})();
