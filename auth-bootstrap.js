'use strict';

window.addEventListener('DOMContentLoaded',()=>{
  if(!document.querySelector('script[data-ui-info-tidy]')){
    const script=document.createElement('script');
    script.src='ui-info-tidy.js?v=20260917-1';
    script.dataset.uiInfoTidy='1';
    document.body.appendChild(script);
  }

  const signupCopy=document.querySelector('#signupPanel .auth-copy');
  if(signupCopy)signupCopy.textContent='Crea tu cuenta. El rol se asigna de forma segura desde Supabase según las reglas de acceso internas.';

  const uploadCopy=document.querySelector('#dropZone p');
  if(uploadCopy)uploadCopy.textContent='Puedes cargar PDF sueltos, seleccionar una carpeta completa o arrastrar directamente la carpeta al recuadro. Se leerán todos los PDF que contenga, también los de sus subcarpetas. Los documentos se procesan en el navegador; los PDF originales de facturas identificadas y validadas se archivan de forma privada en Supabase.';

  const privacy=document.querySelector('.privacy');
  if(privacy)privacy.textContent='● Lectura local · archivo privado de PDF originales validados en Supabase';

  const historic=document.querySelector('#historicoView .placeholder-view');
  if(historic){
    const p=historic.querySelector('p');
    const status=historic.querySelector('.status');
    if(p)p.textContent='Aquí se conservan únicamente datos estructurados por CUPS y periodo: consumos, precios, potencias, tarifas, maxímetros, excesos, reactiva, recargos, impuestos, cambios y actuaciones. Los PDF originales de facturas validadas pueden archivarse de forma privada.';
    if(status)status.textContent='Piloto GRUPO XTRA · histórico estructurado';
  }

  if(!document.querySelector('#historyUiTidy')){
    const style=document.createElement('style');
    style.id='historyUiTidy';
    style.textContent=`
      .history-badge{display:none!important}
      #historicoView,#historyApp,#historyContent{min-width:0;max-width:100%}
      #historicoView{overflow-x:hidden}
      #historyPeriodsTableWrap{
        height:clamp(300px,48vh,480px);
        max-height:480px;
        overflow-x:scroll;
        overflow-y:scroll;
        overscroll-behavior:contain;
        scrollbar-gutter:stable;
        -webkit-overflow-scrolling:touch;
        touch-action:pan-x pan-y;
      }
      #historyPeriodsTableWrap .history-table thead th{
        position:sticky!important;
        top:0!important;
        z-index:12;
        background:#10233f;
        box-shadow:0 1px 0 rgba(255,255,255,.18),0 2px 5px rgba(6,27,56,.16);
      }
      @media(min-width:1101px){
        #historicoView .history-rec>summary{
          grid-template-columns:minmax(0,980px) minmax(124px,170px) minmax(0,1fr);
          justify-content:start;
        }
        #historicoView .history-rec-status{
          justify-self:start;
          width:100%;
          max-width:170px;
        }
      }
      @media(max-width:1100px){
        #historyPeriodsTableWrap{
          height:clamp(300px,55vh,460px);
          max-height:460px;
          overflow-x:scroll;
          overflow-y:scroll;
          overscroll-behavior:contain;
          scrollbar-gutter:stable;
          -webkit-overflow-scrolling:touch;
          touch-action:pan-x pan-y;
        }
        #historyPeriodsTableWrap .history-table thead th{
          position:sticky!important;
          top:0!important;
          z-index:12!important;
          box-shadow:0 1px 0 rgba(255,255,255,.18),0 2px 5px rgba(6,27,56,.16)!important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  if(!document.querySelector('script[data-bulk-performance]')){
    const script=document.createElement('script');
    script.src='bulk-performance.js?v=72fce35ff71b';
    script.dataset.bulkPerformance='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-folder-upload]')){
    const script=document.createElement('script');
    script.src='folder-upload.js?v=9070f8e35035';
    script.dataset.folderUpload='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-xtra-pilot]')){
    const script=document.createElement('script');
    script.src='supabase-xtra-pilot.js?v=2318d89304b5';
    script.dataset.xtraPilot='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-supply-lifecycle]')){
    const script=document.createElement('script');
    script.src='supply-lifecycle.js?v=20260909-2';
    script.dataset.supplyLifecycle='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-lifecycle-analysis-guard]')){
    const script=document.createElement('script');
    script.src='lifecycle-analysis-guard.js?v=20260909-1';
    script.dataset.lifecycleAnalysisGuard='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-consumption-anomalies],script[src*="consumption-anomalies.js"]')){
    const script=document.createElement('script');
    script.src='consumption-anomalies.js?v=20260915-trace1';
    script.dataset.consumptionAnomalies='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-historical-export-enrichment]')){
    const script=document.createElement('script');
    script.src='historical-export-enrichment.js?v=903dbe24fe8d';
    script.dataset.historicalExportEnrichment='1';
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-history-row-compat]')){
    const script=document.createElement('script');
    script.src='history-row-compat.js?v=20260915-1';
    script.dataset.historyRowCompat='1';
    document.body.appendChild(script);
  }

  // No activar el guardado del histórico antes de disponer del archivo PDF.
  // Si el archivo falla, el histórico sigue funcionando y mostrará el fallo documental.
  const loadXtraHistory=()=>{
    if(document.querySelector('script[data-xtra-history]'))return;
    const script=document.createElement('script');
    script.type='module';
    script.src='xtra-history.js?v=cb728004604c';
    script.dataset.xtraHistory='1';
    document.body.appendChild(script);
  };
  const existingArchive=document.querySelector('script[data-invoice-documents]');
  if(existingArchive){
    if(window.IBTInvoiceDocuments)loadXtraHistory();
    else {
      existingArchive.addEventListener('load',loadXtraHistory,{once:true});
      existingArchive.addEventListener('error',loadXtraHistory,{once:true});
    }
  }else{
    const script=document.createElement('script');
    script.src='invoice-documents.js?v=eed19ffc914f';
    script.dataset.invoiceDocuments='1';
    script.addEventListener('load',loadXtraHistory,{once:true});
    script.addEventListener('error',loadXtraHistory,{once:true});
    document.body.appendChild(script);
  }

  if(!document.querySelector('script[data-client-upload-access]')){
    const script=document.createElement('script');
    script.src='client-upload-access.js?v=20260915-loopfix1';
    script.dataset.clientUploadAccess='1';
    document.body.appendChild(script);
  }

  const loadAlertsUi=()=>{
    if(document.querySelector('script[data-alerts-ui]'))return;
    const script=document.createElement('script');
    script.src='alerts-ui.js?v=3a855811bcbf';
    script.dataset.alertsUi='1';
    script.onload=()=>{
      if(window.ibtCurrentProfile){
        window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
      }
    };
    document.body.appendChild(script);
  };

  const loadAnalysisUi=()=>{
    if(document.querySelector('script[data-analysis-ui]')){loadAlertsUi();return;}
    const script=document.createElement('script');
    script.src='analysis-ui.js?v=7841cbcf4865';
    script.dataset.analysisUi='1';
    script.onload=()=>{
      loadAlertsUi();
      if(window.ibtCurrentProfile){
        window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
      }
    };
    script.onerror=loadAlertsUi;
    document.body.appendChild(script);
  };

  const loadHistoryUi=()=>{
    window.IBTRecommendationResolution?.installPresentation?.();
    if(document.querySelector('script[data-history-ui]')){loadAnalysisUi();return;}
    const script=document.createElement('script');
    script.src='history-ui.js?v=ef872593478c';
    script.dataset.historyUi='1';
    script.onload=()=>{
      loadAnalysisUi();
      if(window.ibtCurrentProfile){
        window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
      }
    };
    script.onerror=loadAnalysisUi;
    document.body.appendChild(script);
  };

  if(window.IBTHistoryRecommendations?.__humanLanguage){
    loadHistoryUi();
  }else{
    const existing=document.querySelector('script[data-human-language]');
    if(existing){
      existing.addEventListener('load',loadHistoryUi,{once:true});
      existing.addEventListener('error',loadHistoryUi,{once:true});
    }else{
      const script=document.createElement('script');
      script.src='human-language.js?v=20260918-clean1';
      script.dataset.humanLanguage='1';
      script.onload=loadHistoryUi;
      script.onerror=()=>{console.warn('No se pudo cargar la capa de lenguaje sencillo');loadHistoryUi();};
      document.body.appendChild(script);
    }
  }

  window.addEventListener('xtra-history-updated',()=>{
    if(window.ibtCurrentProfile){
      window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
    }
  });
});