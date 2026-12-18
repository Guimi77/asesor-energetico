/* Startup feedback only. Never reads session credentials or changes auth state. */
(() => {
  'use strict';
  const status=document.getElementById('authStartupStatus');
  const retry=document.getElementById('authStartupRetry');
  if(!status||!retry)return;
  const labels={
    es:['Cargando…','No se ha podido comprobar la sesión.','Reintentar'],
    ca:['Carregant…','No s’ha pogut comprovar la sessió.','Torna-ho a provar'],
    en:['Loading…','Could not check your session.','Retry']
  };
  let language='es',failed=false;
  try{language=localStorage.getItem('ibt.language')||'es';}catch{}
  function render(){
    const t=Object.hasOwn(labels,language)?labels[language]:labels.es;
    status.textContent=t[failed?1:0];
    status.hidden=false;
    retry.textContent=t[2];
    retry.classList.toggle('hidden',!failed);
  }
  function fail(){failed=true;render();}
  const timeout=setTimeout(fail,25000);
  retry.addEventListener('click',()=>location.reload());
  window.addEventListener('ibt:languagechange',e=>{language=e.detail?.language;render();});
  const onError=e=>{if(e.target instanceof HTMLScriptElement&&e.target.type==='module'&&e.target.src&&new URL(e.target.src).pathname.endsWith('/auth.js'))fail();};
  window.addEventListener('error',onError,true);
  window.IBTAuthStartup=Object.freeze({
    fail,
    finish(){clearTimeout(timeout);window.removeEventListener('error',onError,true);}
  });
  render();
})();
