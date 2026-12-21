(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IBTClientAccessApproval = Object.freeze(api);
})(typeof window === 'object' ? window : globalThis, function() {
  'use strict';
  // Ephemeral per-session commands. Never persist account identifiers in localStorage.
  function create({invoke, profile, uuid = () => crypto.randomUUID()}) {
    const requests = new Map(), busy = new Set();
    let generation = 0;
    function reset() { generation++; requests.clear(); busy.clear(); }
    async function approve(userId, clientId) {
      const actor = profile();
      if (!actor?.id || actor.role !== 'admin' || actor.active !== true) {
        return {ok:false, message:'Se requiere un administrador activo.'};
      }
      const key = actor.id + ':' + userId + ':' + clientId, revision = generation;
      if (busy.has(key)) return {ok:false, busy:true};
      let requestId;
      try { requestId = requests.get(key) || uuid(); }
      catch { return {ok:false, message:'No se pudo crear una solicitud segura. Recarga la aplicaci\u00f3n.'}; }
      requests.set(key, requestId); busy.add(key);
      let data = null;
      try {
        const response = await invoke({action:'approve_user', id:userId, client_id:clientId, request_id:requestId});
        data = response?.data;
        // FunctionsHttpError carries the structured failure in its Response body.
        if (!data && response?.error?.context?.clone) {
          try { data = await response.error.context.clone().json(); } catch { /* unknown */ }
        }
      } catch { /* Keep the same request ID for a safe retry. */ }
      finally { if (revision === generation) busy.delete(key); }
      const current = profile();
      if (revision !== generation || current?.id !== actor.id || current?.role !== 'admin' || current?.active !== true) {
        return {ok:false, stale:true};
      }
      if (data?.request_id === requestId && data?.ok === true && data?.approved === true && data?.state === 'approved') {
        requests.delete(key);
        return {ok:true, message:'Usuario aprobado y acceso asignado.'};
      }
      const state = data?.request_id === requestId ? data.state : 'outcome_unknown';
      const messages = {
        forbidden:'La sesi\u00f3n ya no tiene permiso de administrador. No se ha completado la aprobaci\u00f3n.',
        awaiting_email_confirmation:'No se ha completado la confirmaci\u00f3n del correo. La aprobaci\u00f3n sigue pendiente; reintenta la misma asignaci\u00f3n.',
        email_confirmed_access_pending:'Correo confirmado; vinculaci\u00f3n y activaci\u00f3n pendientes. Reintenta la misma asignaci\u00f3n para completarla.',
        access_changed:'Esta aprobaci\u00f3n ya se aplic\u00f3, pero el acceso ha cambiado despu\u00e9s. No se ha restaurado autom\u00e1ticamente. Revisa el estado actual antes de iniciar una nueva solicitud.',
        review_required:'Los datos de la cuenta o del cliente requieren revisi\u00f3n. No se ha completado la aprobaci\u00f3n.',
        expired:'La solicitud ha caducado. Recarga y revisa los datos antes de iniciar una nueva asignaci\u00f3n.',
        outcome_unknown:'No se ha podido confirmar el resultado. No supongas que se ha deshecho: reintenta la misma asignaci\u00f3n para consultar o completar la operaci\u00f3n.',
      };
      // Terminal commands stay terminal for this session; no replay re-grants access.
      return {ok:false, state, requestId, message:messages[state] || messages.outcome_unknown};
    }
    return {approve, reset};
  }
  return {create};
});
