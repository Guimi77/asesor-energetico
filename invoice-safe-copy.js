/* A fresh PDF built from allowed historical fields, never from original PDF bytes. */
(function(root){
  'use strict';
  const date=v=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : '—';
  const qty=(v,max=2)=>Number.isFinite(v)?v.toLocaleString('es-ES',{maximumFractionDigits:max}):'—';
  const money=v=>Number.isFinite(v)?v.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' EUR':'—';
  const invoiceNumber=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9./-]{0,17}$/.test(v)&&v.replace(/\D/g,'').length<=16?v:'—';
  const tariffs=new Set(['2.0TD','3.0TD','3.0TDVE','6.1TD','6.2TD','6.3TD','6.4TD']);
  const amounts=[
    ['Energía','energy'],['Potencia','power'],['Excesos','excess'],['Reactiva','reactive'],
    ['Compensación','compensation'],['Bono social','social'],['Alquiler de contador','rental'],
    ['Derechos de distribuidora','rights'],['Otros conceptos','other'],['Impuesto eléctrico','electricityTax'],
    ['IVA','vat'],['IGIC','igic']
  ];
  function build(record){
    if (!record||typeof record!=='object'||date(record.from)==='—'||date(record.until)==='—') throw Error('Periodo de factura no válido');
    const Pdf=root.jspdf?.jsPDF;
    if(typeof Pdf!=='function')throw Error('Generador PDF no disponible');
    const pdf=new Pdf({unit:'mm',format:'a4'});
    pdf.setProperties({title:'Copia informativa de factura',subject:'Histórico energético',creator:'Asesor Energético'});
    let y=18;
    const line=(t,options={})=>{
      if(y>274){pdf.addPage();y=18;}
      pdf.setFontSize(options.size||10);
      pdf.setFont('helvetica',options.bold?'bold':'normal');
      pdf.text(t,16,y);
      y+=options.size>=15?10:6;
    };
    line('Copia informativa de factura',{size:17,bold:true});
    line('Reconstruida desde el histórico. No sustituye a la factura original.');
    line('No incluye datos bancarios.');
    y+=2;
    line('Factura: '+invoiceNumber(record.number)+(record.rectified===true?'  (rectificada)':''));
    line('Periodo: '+date(record.from)+' - '+date(record.until));
    line('Emisión: '+date(record.issued)+'  |  Días: '+qty(record.days,0));
    line('Tarifa: '+(tariffs.has(record.tariff)?record.tariff:'—')+'  |  Consumo: '+qty(record.consumption,3)+' kWh');
    line('Total facturado: '+money(record.total),{bold:true,size:12});
    y+=2;
    for(const [label,key] of amounts)if(Number.isFinite(record[key]))line(label+': '+money(record[key]));
    for(const [rows,title,unit] of [[record.energyPeriods,'Energía por periodo','kWh'],[record.powerPeriods,'Potencia por periodo','kW']]){
      if(!Array.isArray(rows)||!rows.length)continue;
      y+=3;line(title,{bold:true});
      for(const row of rows.slice(0,6)){
        if(!Array.isArray(row)||!Number.isInteger(row[0])||row[0]<1||row[0]>6)continue;
        line('P'+row[0]+'   '+qty(row[1],3)+' '+unit+'   |   '+qty(row[2],6)+' EUR/'+(unit==='kW'?'kW/día':'kWh')+'   |   '+money(row[3]));
      }
    }
    return pdf.output('blob');
  }
  root.IBTInvoiceSafeCopy=Object.freeze({build});
})(globalThis);
