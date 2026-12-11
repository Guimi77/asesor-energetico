/* Portable, read-only client-list predicates. No DOM, persistence or calculations. */
(function(root) {
  'use strict';
  const brand = typeof module !== 'undefined' && module.exports
    ? require('./retailer-brand.js') : root.IBTRetailerBrand;
  const normalize = value => String(value ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  function tariffGroup(value) {
    const text = normalize(value).replace(/\s/g, '').replace(',', '.');
    return /^(2\.0|3\.0|6\.1)(?:TD)?$/.exec(text)?.[1] || '';
  }
  function retailerGroup(value) {
    const text = normalize(brand?.commercialName(value) ?? value)
      .replace(/[^A-Z0-9]+/g, ' ').trim();
    if (!text || /^(COMERCIALIZADORA PENDIENTE|PENDIENTE|POR IDENTIFICAR|SIN DATO|DESCONOCIDA)$/.test(text)) return '';
    if (/\b(ENERGIA BT|BT ENERGIA|ELECTRICA BT)\b/.test(text) || text === 'EBT') return 'BT';
    if (/\bFENIE\b/.test(text)) return 'FENIE';
    return 'OTHER';
  }
  function matches(supply, classification, filters, classificationsReady = true) {
    const selected = (category, value) => !filters[category]?.length || filters[category].includes(value);
    // Missing classifications are not NEUTRAL. A failed read is not an empty success.
    if (filters.classification?.length && !classificationsReady) return false;
    return selected('classification', classification || 'UNCLASSIFIED') &&
      selected('tariff', tariffGroup(supply?.tariff)) && selected('retailer', retailerGroup(supply?.retailer));
  }
  const api = Object.freeze({ tariffGroup, retailerGroup, matches });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IBTClientListFilters = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
