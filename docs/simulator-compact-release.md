# Simulador compacto: alcance solicitado

La pantalla de produccion conserva la cabecera, los cinco selectores del HTML de referencia,
las tablas de potencia y energia, el resultado economico y las comisiones. Hay una sola
zona para facturas PDF y capturas SIPS. Al final quedan Copiar para WOLF, Comparativa PDF
y Oferta PDF. No se ofrece Calcular, importacion HTML, selector de precios/base de consumo,
formulario permanente SIPS, formulario permanente de documentos ni casillas de confirmacion.

## Arquitectura y estados

`simulator-compact-ui.js` es un adaptador de presentacion: reutiliza los nodos y controladores
existentes y no duplica formulas, parsers, permisos o persistencia. Los controles tecnicos
que todavia utilizan los controladores quedan en un contenedor hidden/inert, fuera de la
navegacion y del acceso por teclado. El boton Calcular se retira de la pantalla. Las APIs y
ensayos anteriores siguen probando esos controladores; los nuevos ensayos cargan tambien
el adaptador compacto y el HTML/CSS nativo de produccion.

Los cambios de cantidad, precio y FEE generan la vista validada en memoria. Copiar vuelve
a comprobar el estado actual. No se guarda ni contrata nada al editar. Se conserva el
catalogo privado; si falta una oferta, su precio sin FEE se introduce en la misma tabla,
sin otro selector o catalogo inventado.

Una factura completa validada por el lector comun se aplica a la simulacion, nunca al
historico. Una lectura parcial/rechazada abre una revision puntual; cerrarla retira los
PDF pendientes sin aplicar sus valores. Una seleccion nueva invalida una lectura antigua.

Las capturas se admiten por el mismo arrastre y por pegado. **No se incorpora OCR**: la
lectura automatica fiable sigue pendiente en #230. Al cargar una imagen se abre solamente
una revision puntual con la imagen, CUPS, tarifa, periodos aplicables y total. El boton
Usar consumo anual expresa la accion del asesor; no hay una casilla adicional. Se conserva
la validacion de CUPS, tarifa, suma y ausencia distinta de cero. No se inventan fechas.
SIPS puede actualizar la base anual conservando la factura individual para su comparativa.

## Cambio de contrato de pruebas expresamente solicitado

El usuario ha pedido que una comparativa no exija consumo anual. El modelo publico ahora
permite `annual = null` si hay una factura individual completa. Se exportan solo sus dias,
consumos, costes y ahorro reales. Una evidencia anual proporcionada pero incoherente sigue
siendo rechazada; ausencia no se convierte en cero ni en anualizacion de una mensualidad.

Se adapta exclusivamente la comprobacion antigua que esperaba un rechazo por falta de
consumo anual, tanto en dominio como navegador, y se comprueba su nuevo resultado exacto.
No se modifican importes esperados, snapshots de facturas ni baselines. La oferta de precios
sigue sin necesitar factura o consumo. Los documentos no contienen FEE, base, comisiones
ni clasificacion interna. Se mantienen los descartes por ediciones y cambios de sesion.

## Verificacion

La bateria portable se ejecuta sin exclusiones. Se conservan las siete suites anteriores.
La suite compacta prueba el HTML/CSS nativo, acciones sin casillas/Calcular, un solo arrastre,
precios sin factura, comparativa sin anual, SIPS bajo demanda, identidad incorrecta, lectura
parcial, cancelacion, seleccion concurrente, PDF tardio, roles, siete anchos e impresion.
El generador real descarga tres PDF: precios, solo factura y factura mas anual. Datos de
prueba sinteticos. Sin consultas/escrituras ni migraciones en produccion.
