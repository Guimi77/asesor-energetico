/* Read-only commercial estimate from the accepted offer for this supply. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const i18n = window.IBTI18n;
  const copy = {
    'Ganancia anual prevista de la oferta aceptada': {ca:'Guany anual previst de l’oferta acceptada',en:'Expected annual earnings from the accepted offer'},
    'Consultando oferta aceptada…': {ca:'S’està consultant l’oferta acceptada…',en:'Loading accepted offer…'},
    'Sin oferta aceptada. No se imputa ganancia.': {ca:'Sense oferta acceptada. No s’imputa cap guany.',en:'No accepted offer. No earnings are recorded.'},
    'La oferta aceptada no tiene una base anual.': {ca:'L’oferta acceptada no té una base anual.',en:'The accepted offer has no annual basis.'},
    'No se ha podido consultar la oferta aceptada.': {ca:'No s’ha pogut consultar l’oferta acceptada.',en:'Could not retrieve the accepted offer.'},
    'Estimación bruta · Oferta aceptada': {ca:'Estimació bruta · Oferta acceptada',en:'Gross estimate · Accepted offer'},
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
  let revision = 0, owner = null, state = null, activeSupply = null;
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
    const prefix = state.label || 'Estimación bruta · Oferta aceptada';
    const dateText = Number.isFinite(date.getTime()) ? ' (' + date.toLocaleDateString(locale) + ')' : '';
    label.textContent = value + ' · ' + (i18n?.t(prefix) ?? prefix) + dateText;
  }
  function clear() {
    ++revision;
    owner = null;
    activeSupply = null;
    state = null;
    if (el('simSupplyGain')) el('simSupplyGain').hidden = true;
    if (el('simSupplyGainValue')) el('simSupplyGainValue').textContent = '';
  }
  async function load(id) {
    clear();
    const section = el('simSupplyGain'), key = session();
    if (!section || !key || !id) return;
    owner = key;
    activeSupply = id;
    const token = revision;
    const current = () => token === revision && key === session();
    section.hidden = false;
    state = 'Consultando oferta aceptada…';
    paint();
    try {
      const {data,error} = await window.ibtSupabase.rpc('get_ebt_accepted_simulation',{p_supply_id:id});
      if (!current()) return;
      if (error || (data !== null && (!data || Array.isArray(data) || typeof data !== 'object'))) throw Error('simulation_read_failed');
      const latest = data;
      if (latest && (latest.supply_id !== id || !latest.accepted_at)) throw Error('simulation_supply_mismatch');
      if (!latest) state = 'Sin oferta aceptada. No se imputa ganancia.';
      else if (latest.provider === 'FENIE') {
        const gain = latest.result_snapshot?.annualGain;
        const annual = latest.input_snapshot?.annualKwh;
        state = annual === null ? 'La oferta aceptada no tiene una base anual.'
          : 'Feníe: sin comisión ni referencia vigente para estimarla.';
        if (gain && Number.isFinite(annual) && Number.isFinite(gain.min) && Number.isFinite(gain.max)
            && gain.min >= 0 && gain.max >= gain.min && ['entered_rate','reference','fixed_remuneration'].includes(gain.kind)) {
          state = {amount:gain.min,max:gain.max,saved:latest.accepted_at,
            label:gain.kind === 'fixed_remuneration' ? 'Feníe · Retribución prevista a 12 meses' : gain.kind === 'reference' ? 'Feníe · Estimación según su tarifario de comisiones' :
              latest.input_snapshot?.commissionRate === 0 ? 'Feníe · Sin comisión' : 'Feníe · Comisión introducida'};
        }
      } else {
        const view = window.EBTSimulatorCore.comparisonView(latest.input_snapshot,latest.tariff_snapshot,latest.result_snapshot);
        state = view.annualAvailable && Number.isFinite(view.commission.annual)
          ? {amount:view.commission.annual,saved:latest.accepted_at}
          : 'La oferta aceptada no tiene una base anual.';
      }
    } catch {
      if (!current()) return;
      state = 'No se ha podido consultar la oferta aceptada.';
    }
    if (current()) paint();
  }
  window.IBTSimulatorSupplyGain = Object.freeze({load,clear});
  window.addEventListener('ibt-role-changed',() => { if (owner !== session()) clear(); });
  window.addEventListener('ibt:languagechange',paint);
  window.addEventListener('ibt-simulation-acceptance-changed',event=>{
    if(owner===session()&&activeSupply&&event.detail?.supplyId===activeSupply)void load(activeSupply);
  });
})();
