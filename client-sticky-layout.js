/* Keep the search + column labels directly below the sticky application header,
 * independent of viewport width, browser zoom or logo/header size. */
(function(root){
  'use strict';
  function measure(){
    const topbar=document.querySelector('.app-shell > .topbar');
    const view=document.querySelector('#clientesView');
    if(!topbar||!view)return;
    const style=root.getComputedStyle(topbar);
    const fixedTop=parseFloat(style.top)||0;
    const height=topbar.getBoundingClientRect().height||0;
    view.style.setProperty('--ibt-client-controls-top',Math.ceil(fixedTop+height+2)+'px');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',measure,{once:true});
  else measure();
  root.addEventListener('resize',measure,{passive:true});
  if(typeof root.ResizeObserver==='function'){
    const topbar=document.querySelector('.app-shell > .topbar');
    if(topbar)new root.ResizeObserver(measure).observe(topbar);
  }
  root.IBTClientStickyLayout=Object.freeze({measure});
})(window);
