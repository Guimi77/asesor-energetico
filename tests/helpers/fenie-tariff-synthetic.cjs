'use strict';
const catalog=require('../../simulator-fenie-catalog.js');
const titles={
 'Energético Comercial':'Megavatio 3.0TD energético comercial',
 'Energético Estable':'Megavatio 3.0TD energético',
 'Energético Descanso':'Megavatio 3.0TD energético descanso',
 '3.0TD:Megavatio':'Megavatio 3.0TD',
 '3.0TD:Plus':'3.0TD Plus','3.0TD:Premium':'3.0TD Premium',
 '3.0TDVE:Premium':'Megavatio 3.0TDVE Premium'
};
const item=(str,x,y)=>({str,transform:[10,0,0,10,x,y]});
const fixture=({product=catalog.products[0],date='29/02/2028',duplicate=false,missing=false,title,plan}={})=>{
 const commercial=['Energético Comercial','Energético Estable','Energético Descanso'].includes(product.name);
 const items=[
 item('Feníe Energía',30,95),item('Suministro Electricidad '+product.access+(commercial?' para PYMES':''),300,810),
 item(title??titles[product.id]??titles[product.name]??product.name,40,740),
 item('Oferta válida hasta (condiciones económicas revisables anualmente):',40,200),
 item(date,350,198),item('P1: 9,999988 €/kWh',51,160),item('P1: 8,999988 €/kW día',52,160)
 ];
 if(commercial&&plan!==false)items.push(item(plan??('Plan '+product.name.split(' ').at(-1)+': texto sintético'),310,750));
 const np=product.access==='2.0TD'?2:6,ne=product.mode==='single'?1:product.mode==='commercial'?2:product.access==='2.0TD'?3:6;
 for(const [kind,count,unit] of [['energy',ne,'€/kWh'],['power',np,'€/kW día']]){
   for(let i=0;i<count;i++){
    const isPower=kind==='power',x=isPower?405:265,y=630-i*18;
    if(missing&&kind==='energy'&&i===0)continue;
    if(count!==1)items.push(item('P'+(duplicate&&i===1?1:i+1),x,y+2));
    items.push(item((isPower?'0,0':'0,7')+(i+1),x+27,y),item(unit,x+65,y-1));
   }
 }
 // Reversed content order deliberately differs from visual reading order.
 return items.reverse();
};
module.exports=fixture;
