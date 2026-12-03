/* Seguimiento interno por suministro. Los datos se guardan exclusivamente en Supabase.
 * La interfaz sólo muestra una copia de lectura; autorización mediante RLS.
 */
(function(root){
  'use strict';
  const state={items:[],loaded:false,loading:false,error:null,selectedId:'',selectedTitle:'',editingId:'',busy:false};
  const internal=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role) && root.ibtCurrentProfile?.active!==false;
  const client=()=>root.ibtSupabase;
  const rowById=id=>state.items.find(item=>item.id===id);
  const notify=()=>root.dispatchEvent(new CustomEvent('ibt-work-items-loaded'));
  function activeCountsBySupplyId(){
    if(!internal()||!state.loaded||state.error)return null;
    const counts=new Map();
    for(const item of state.items){
      if(item.status==='active')counts.set(item.supply_id,(counts.get(item.supply_id)||0)+1);
    }
    return counts;
  }
  function activeDetailsBySupplyId(){
    if(!internal()||!state.loaded||state.error)return null;
    const result=new Map();
    for(const item of state.items){
      if(item.status!=='active')continue;
      if(!result.has(item.supply_id))result.set(item.supply_id,[]);
      result.get(item.supply_id).push({
        id:item.id,subject:item.subject,responsible:item.responsible_name
      });
    }
    return result;
  }
  async function reload(){
    if(!internal()||!client()){
      state.items=[];state.loaded=false;state.error=null;notify();return false;
    }
    if(state.loading)return false;
    state.loading=true;state.error=null;
    try{
      const data=[];
      // Explicit pagination; do not silently miss active work when the portfolio grows.
      for(let offset=0;offset<20000;offset+=500){
        const {data:chunk,error}=await client().from('supply_work_items')
          .select('id,supply_id,subject,responsible_name,details,status,opened_at,closed_at,created_at,updated_at')
          .order('created_at',{ascending:false}).order('id',{ascending:false})
          .range(offset,offset+499);
        if(error)throw error;
        data.push(...(chunk||[]));
        if((chunk||[]).length<500)break;
        if(offset===19500)throw Error('Demasiadas gestiones para cargar de forma segura.');
      }
      state.items=data;state.loaded=true;state.error=null;notify();
      if(state.selectedId)renderItems();
      return true;
    }catch(error){
      state.items=[];state.loaded=false;state.error=error.message||'No se han podido leer las gestiones.';
      notify();
      if(state.selectedId)message('No se han cargado las gestiones. '+state.error,true);
      return false;
    }finally{state.loading=false;}
  }
  let overlay=null;
  function element(tag,className,textContent){
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(textContent!=null)node.textContent=String(textContent);
    return node;
  }
  function ensureModal(){
    if(overlay)return;
    overlay=element('div','ibt-work-overlay');
    overlay.hidden=true;
    overlay.innerHTML=String.raw`<section class="ibt-work-dialog" role="dialog" aria-modal="true" aria-labelledby="ibtWorkTitle" tabindex="-1">
      <header class="ibt-work-head"><div><h2 id="ibtWorkTitle">Gestiones del suministro</h2><p id="ibtWorkSupply"></p></div><button id="ibtWorkClose" type="button" class="secondary">Cerrar</button></header>
      <p class="ibt-work-help">Registra qué estamos tramitando, quién se encarga y cuándo se termina. Las gestiones finalizadas desaparecen de esta lista, pero conservan su registro de auditoría.</p>
      <div id="ibtWorkMessage" role="status" aria-live="polite"></div>
      <div id="ibtWorkItems" class="ibt-work-items"></div>
      <form id="ibtWorkForm" class="ibt-work-form">
        <h3 id="ibtWorkFormTitle">Añadir gestión</h3>
        <label>¿Qué está en proceso?<input id="ibtWorkSubject" maxlength="160" minlength="3" placeholder="Ej. Cambio de potencia, reclamación de factura..." required></label>
        <label>Responsable<input id="ibtWorkResponsible" maxlength="120" minlength="2" placeholder="Persona de Energía BT encargada" required></label>
        <label>Notas de seguimiento (opcional)<textarea id="ibtWorkDetails" maxlength="3000" rows="3" placeholder="Situación actual, siguiente paso..."></textarea></label>
        <div class="ibt-work-actions"><button type="submit" id="ibtWorkSave">Guardar gestión</button><button type="button" id="ibtWorkCancelEdit" class="secondary" hidden>Cancelar edición</button></div>
      </form>
    </section>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#ibtWorkClose').onclick=close;
    overlay.querySelector('#ibtWorkCancelEdit').onclick=resetForm;
    overlay.querySelector('#ibtWorkForm').onsubmit=event=>{event.preventDefault();void save();};
    overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!overlay.hidden)close();});
  }
  const field=id=>overlay?.querySelector('#'+id);
  function message(text,error=false){
    if(!overlay)return;
    const node=field('ibtWorkMessage');node.textContent=text;node.classList.toggle('error',error);
  }
  function resetForm(){
    if(!overlay)return;
    state.editingId='';
    field('ibtWorkForm').reset();
    field('ibtWorkFormTitle').textContent='Añadir gestión';
    field('ibtWorkSave').textContent='Guardar gestión';
    field('ibtWorkCancelEdit').hidden=true;
    field('ibtWorkResponsible').value=root.ibtCurrentProfile?.display_name||'';
  }
  function close(){
    if(!overlay||state.busy)return;
    overlay.hidden=true;state.selectedId='';state.selectedTitle='';state.editingId='';
  }
  function statusLabel(status){return {active:'En proceso',completed:'Terminada',cancelled:'Cancelada'}[status]||status;}
  function prettyDate(value){if(!value)return '';const time=new Date(value);return Number.isNaN(time.getTime())?'':time.toLocaleDateString('es-ES');}
  function renderItems(){
    if(!overlay||!state.selectedId)return;
    const host=field('ibtWorkItems');
    host.replaceChildren();
    if(!state.loaded){
      host.appendChild(element('p','ibt-work-empty',state.error?'No hay datos confirmados. Vuelve a cargar las gestiones.':'Cargando gestiones...'));
      return;
    }
    const items=state.items.filter(item=>item.supply_id===state.selectedId && item.status==='active')
      .sort((a,b)=>(a.status==='active'?0:1)-(b.status==='active'?0:1)||b.created_at.localeCompare(a.created_at));
    if(!items.length){host.appendChild(element('p','ibt-work-empty','No hay gestiones en proceso para este suministro.'));return;}
    for(const item of items){
      const box=element('article','ibt-work-item'+(item.status==='active'?' is-active':''));
      const top=element('div','ibt-work-item-top');
      const badge=element('span','ibt-work-status '+item.status,statusLabel(item.status));
      top.append(badge,element('strong','',item.subject));
      box.appendChild(top);
      box.appendChild(element('p','ibt-work-owner','Responsable: '+item.responsible_name));
      if(item.details)box.appendChild(element('p','ibt-work-notes',item.details));
      box.appendChild(element('small','ibt-work-date','Iniciada: '+prettyDate(item.opened_at)+(item.closed_at?' · Cerrada: '+prettyDate(item.closed_at):'')));
      if(item.status==='active'){
        const actions=element('div','ibt-work-actions');
        const edit=element('button','secondary','Editar');
        edit.type='button';edit.onclick=()=>editItem(item.id);
        const finish=element('button','secondary','Finalizar');
        finish.type='button';finish.onclick=()=>void changeStatus(item.id,'completed');
        const cancel=element('button','secondary','Cancelar gestión');
        cancel.type='button';cancel.onclick=()=>void changeStatus(item.id,'cancelled');
        actions.append(edit,finish,cancel);box.appendChild(actions);
      }
      host.appendChild(box);
    }
  }
  function editItem(id){
    if(state.busy)return;
    const item=rowById(id);
    if(!item||item.status!=='active'||item.supply_id!==state.selectedId)return;
    state.editingId=id;
    field('ibtWorkSubject').value=item.subject;
    field('ibtWorkResponsible').value=item.responsible_name;
    field('ibtWorkDetails').value=item.details||'';
    field('ibtWorkFormTitle').textContent='Editar gestión en proceso';
    field('ibtWorkSave').textContent='Guardar cambios';
    field('ibtWorkCancelEdit').hidden=false;
    field('ibtWorkSubject').focus();
    message('');
  }
  async function userId(){
    const {data,error}=await client().auth.getUser();
    if(error||!data?.user?.id)throw Error('Inicia sesión antes de guardar una gestión.');
    return data.user.id;
  }
  async function persist(operation){
    if(!internal()||!client()||!state.loaded)throw Error('No hay permisos o gestiones cargadas.');
    const user=await userId();
    return operation(user);
  }
  async function save(){
    if(state.busy)return;
    const subject=field('ibtWorkSubject').value.trim(),responsible=field('ibtWorkResponsible').value.trim(),details=field('ibtWorkDetails').value.trim();
    if(subject.length<3||responsible.length<2){message('Indica una gestión y una persona responsable.',true);return;}
    state.busy=true;field('ibtWorkSave').disabled=true;message('Guardando en la base central...');
    try{
      const item=state.editingId?rowById(state.editingId):null;
      if(state.editingId&&(!item||item.status!=='active'||item.supply_id!==state.selectedId))throw Error('Esta gestión ya no se puede editar.');
      await persist(async user=>{
        const values={subject,responsible_name:responsible,details,updated_at:new Date().toISOString(),updated_by:user};
        const query=item
          ?client().from('supply_work_items').update(values).eq('id',item.id).eq('supply_id',state.selectedId).eq('status','active')
          :client().from('supply_work_items').insert({...values,supply_id:state.selectedId,created_by:user,status:'active'});
        const {data,error}=await query.select('id').single();
        if(error||!data?.id)throw error||Error('La base no confirmó el guardado.');
      });
      if(!(await reload()))throw Error('Guardado, pero no se pudo comprobar el estado actualizado. Recarga antes de continuar.');
      resetForm();renderItems();message('Gestión guardada y comprobada en la base central.');
    }catch(error){message(error.message||'No se pudo guardar la gestión.',true);}
    finally{state.busy=false;field('ibtWorkSave').disabled=false;}
  }
  async function changeStatus(id,status){
    if(state.busy||!['completed','cancelled'].includes(status))return;
    const item=rowById(id);
    if(!item||item.supply_id!==state.selectedId||item.status!=='active')return;
    if(!root.confirm('¿Marcar "'+item.subject+'" como '+(status==='completed'?'terminada':'cancelada')+'? Se conservará en el seguimiento.'))return;
    state.busy=true;message('Actualizando estado en la base central...');
    try{
      await persist(async user=>{
        const {data,error}=await client().from('supply_work_items')
          .update({status,closed_at:new Date().toISOString(),updated_at:new Date().toISOString(),updated_by:user})
          .eq('id',item.id).eq('supply_id',state.selectedId).eq('status','active').select('id').single();
        if(error||!data?.id)throw error||Error('La base no confirmó el cambio.');
      });
      if(!(await reload()))throw Error('Actualizado, pero no se pudo comprobar el estado. Recarga antes de continuar.');
      if(state.editingId===id)resetForm();
      renderItems();message('Estado actualizado y comprobado.');
    }catch(error){message(error.message||'No se pudo cambiar el estado.',true);}
    finally{state.busy=false;}
  }
  function open(supplyId,title,workId){
    if(!internal()||!client()||!supplyId)return;
    ensureModal();
    state.selectedId=String(supplyId);
    state.selectedTitle=String(title||'Suministro');
    overlay.hidden=false;
    field('ibtWorkSupply').textContent=state.selectedTitle;
    resetForm();message('');renderItems();overlay.querySelector('.ibt-work-dialog').focus();
    if(workId && state.loaded && rowById(workId)?.supply_id===state.selectedId)editItem(workId);
    if(!state.loaded&&!state.loading){
      const requestedSupply=state.selectedId;
      void reload().then(ok=>{
        if(ok && workId && state.selectedId===requestedSupply && rowById(workId)?.supply_id===requestedSupply) editItem(workId);
      });
    }
  }
  root.IBTSupplyWork=Object.freeze({open,reload,activeCountsBySupplyId,activeDetailsBySupplyId});
  root.addEventListener('ibt-role-changed',()=>{void reload();});
  if(internal())void reload();
})(window);
