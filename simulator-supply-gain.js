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
    'Estimación bruta · Última simulación guardada': {ca:'Estimació bruta · Darrera simulació desada',en:'Gross estimate · Latest saved simulation'},
    'Feníe · Sin comisión': {ca:'Feníe · Sense comissió',en:'Feníe · No commission'},
    'Feníe · Retribución prevista a 12 meses': {ca:'Feníe · Retribució prevista a 12 mesos',en:'Feníe · Projected 12-month remuneration'},
    'Feníe · Comisión introducida': {ca:'Feníe · Comissió introduïda',en:'Feníe · Entered commission'},
    'Feníe · Estimación según su tarifario de comisiones': {ca:'Feníe · Estimació segons el seu tarifari de comissions',en:'Feníe · Estimate based on its commission guide'},
    'Feníe: sin comisión ni referencia vigente para estimarla.': {ca:'Feníe: sense comissió ni referència vigent per estimar-la.',en:'Feníe: no commission or valid estimate available.'}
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
    const money = new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'});
    const value = money.format(state.amount) + (state.max > state.amount ? ' – ' + money.format(state.max) : '');
    const prefix = state.label || 'Estimación bruta · Última simulación guardada';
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
      else if (latest.provider === 'FENIE') {
        const gain = latest.result_snapshot?.annualGain;
        const annual = latest.input_snapshot?.annualKwh;
        state = annual === null ? 'La última simulación no tiene una base anual.'
          : 'Feníe: sin comisión ni referencia vigente para estimarla.';
        if (gain && Number.isFinite(annual) && Number.isFinite(gain.min) && Number.isFinite(gain.max)
            && gain.min >= 0 && gain.max >= gain.min && ['entered_rate','reference','fixed_remuneration'].includes(gain.kind)) {
          state = {amount:gain.min,max:gain.max,saved:latest.created_at,
            label:gain.kind === 'fixed_remuneration' ? 'Feníe · Retribución prevista a 12 meses' : gain.kind === 'reference' ? 'Feníe · Estimación según su tarifario de comisiones' :
              latest.input_snapshot?.commissionRate === 0 ? 'Feníe · Sin comisión' : 'Feníe · Comisión introducida'};
        }
      } else {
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
