/* Commercial brand recognition. Legal invoice issuer is preserved in invoice records.
 * Only an explicit, tightly-scoped equivalence is normalized. */
(function(root){
  'use strict';
  function key(value){
    return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
  }
  function isEnergiaBtWhiteLabel(value){
    return /^SERVICIOS ENERGETICOS AVANZADOS(?:(?: S L| SL)(?: U)?)?$/.test(key(value));
  }
  function commercialName(value){
    const original=String(value??'').trim();
    return isEnergiaBtWhiteLabel(original)?'ENERGIA BT':original;
  }
  const api=Object.freeze({commercialName,isEnergiaBtWhiteLabel});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.IBTRetailerBrand=api;
})(typeof globalThis!=='undefined'?globalThis:this);
