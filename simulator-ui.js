/* Internal simulator panel; no writes or invoice mutations. */
(() => {
'use strict';
const allowed=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role);
const el=id=>document.getElementById(id);
let dialog;
function open(){
 if(!allowed())return;
 if(!dialog){
 dialog=document.createElement('dialog');
 dialog.style.cssText='width:min(1000px,95vw);max-height:90vh;border:1px solid #dbe7e6;border-radius:12px;padding:20px';
 dialog.innerHTML='<header style="background:#07565b;color:white;padding:20px;border-radius:12px"><strong>ENERGÍA BT</strong><h2>SIMULADOR COMPARATIVA</h2></header><p><label>Tarifa de acceso <select id="simAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label> <label>Consumo anual conocido (kWh) <input id="simAnnual" type="number" min="0"></label></p><div id="simRows"></div><p role="status">Pendiente de tarifario. Cálculo bloqueado hasta conectar y verificar Tarifario SEA.</p><button disabled>Calcular</button> <button disabled>Copiar para WOLF</button><p id="simWarning" hidden style="color:#a23921">Más de 30.000 kWh/año. Solicitar autorización a SEA.</p><button id="simClose" type="button">Cerrar</button>';
 document.body.append(dialog);
 const warning=()=>{el('simWarning').hidden=!(el('simAccess').value!=='6.1TD'&&el('simAnnual').valueAsNumber>30000);};
 const render=()=>{
 const shape=window.EBTSimulatorCore.periods[el('simAccess').value];
 el('simRows').replaceChildren();
 ['Potencia','Energía'].forEach((kind,k)=>{
 const section=document.createElement('section');
 section.innerHTML='<h3 style="background:#07565b;color:white;padding:8px">'+kind+'</h3><table><thead><tr><th>Periodo</th><th>'+ (k?'kWh':'kW')+'</th><th>Precio actual</th><th>Fee '+(k?'€/MWh':'€/kW/año')+'</th></tr></thead><tbody>'+Array.from({length:shape[k]},(_,i)=>'<tr><th>P'+(i+1)+'</th>'+['Cantidad','Precio actual','Fee'].map(label=>'<td><input aria-label="'+kind+' '+label+' P'+(i+1)+'" type="number" min="0" step="any"></td>').join('')+'</tr>').join('')+'</tbody></table>';
 el('simRows').append(section);
 });warning();
 };
 el('simAccess').addEventListener('change',render);
 el('simAnnual').addEventListener('input',warning);
 el('simClose').addEventListener('click',()=>dialog.close());
 render();
 }
 if(!dialog.open)dialog.showModal();
}
const nav=document.createElement('a');
nav.textContent='▧ Simulador';nav.hidden=true;nav.href='#simulador';
nav.addEventListener('click',event=>{event.preventDefault();open();});
document.querySelector('[data-view="analisis"]')?.after(nav);
function sync(){nav.hidden=!allowed();if(!allowed()&&dialog){dialog.close();dialog.remove();dialog=null;}}
window.addEventListener('ibt-role-changed',sync);sync();
})();
