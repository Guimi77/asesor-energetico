# Lectura local del tarifario SEA

El cargador anterior solo mostraba texto plano. No era una importacion de ofertas.
Ahora `simulator-sea-pdf-parser.js` reconoce exclusivamente las tablas completas del
formato TARIFAS BASE AGENTES, Peninsula/Baleares. Reutiliza `previewText` del lector
PDF comun y no modifica la extraccion de facturas ni sus parsers.

## Revision y aplicacion

Configuracion > Tarifario SEA > Leer tarifario PDF muestra diez ofertas: siete fijas
y tres indexadas. La tabla de revision separa potencia anual, potencia diaria y
energia por periodo. El texto original permanece plegado para auditoria local.
`Pasar oferta al formulario` rellena una oferta fija, la version mensual y el nombre
del archivo. Si hay ediciones manuales pide confirmacion antes de sustituirlas.
El guardado y la activacion siguen siendo acciones separadas y administrativas.

Las fechas exactas de documento y vigencia NO se deducen del mes ni del nombre del
archivo. Al aplicar se vacian las fechas anteriores para no heredar una vigencia
que corresponda a otro documento. Se requiere completar la fecha de vigencia
comprobada antes de guardar el borrador.

## Unidades y limites

Se conservan los numeros anuales y diarios impresos, con su precision original.
El formulario y la RPC actual trabajan en EUR/kW/dia: se pasa la fila diaria exacta,
no la anual y no una conversion que sustituya la cifra publicada. La fila anual
permanece en el resultado del parser y en la tabla de revision local. No hay cambio
de esquema ni de unidad en los catalogos existentes.

Las ABI se reconocen y muestran como formulas, nunca como energia a cero o como
ofertas fijas. El anexo no es una lista de precios. El limite de 30 MWh/ano y sus
agrupaciones corresponde a 3.0TD y se conserva como condicion estructurada.

## Validacion y privacidad

Rechazo de ofertas ausentes, duplicadas o desconocidas; columnas sobrantes o
incompletas; unidades alteradas; potencia anual/diaria incoherente; precio 1P no
uniforme; o potencias distintas en 1P/3P de una misma variante. Un documento rechazado
no cambia el formulario ni produce un guardado. Un nuevo archivo limpia la revision
anterior. Cambiar de cuenta o rol limpia documento, campos y resultados; una lectura
tardia no se aplica a otra sesion.

No se suben originales ni se ejecuta OCR. No se incluyen valores comerciales reales
ni identificadores del documento del usuario en el codigo o las pruebas publicas.
Las pruebas del navegador usan extraccion simulada y datos sinteticos. El contraste
privado contra el PDF real se realiza localmente. La pantalla privada se excluye de
impresion. No hay escritura en produccion ni activacion automatica.


## Formato P0 de enero de 2027

El formato nuevo añade los fijos ABF 1P P0 y ABF 6P P0 de 3.0TD y el fijo
ABF 6P P0 de 6.1TD. Los nueve fijos conservan la potencia diaria tal como
está impresa y el precio de energía de cada periodo (los seis precios
del 1P deben coincidir). Las tres ABI solo se conservan como borradores:
no representan precios fijos ni se recomiendan. Los límites de consumo o
agrupación se guardan por versión, sin cambiar ni reactivar tarifas antiguas.

La fecha efectiva y su fin los confirma administración: un mes en el
encabezado no acredita las condiciones comerciales. La importación de
mantenimiento requiere acceso directo privilegiado a la base, guarda un
registro de auditoría con el principal real y nunca reescribe las tarifas
existentes. No sube el PDF original ni introduce precios comerciales en Git.
