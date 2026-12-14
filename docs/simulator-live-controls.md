# Controles reactivos del simulador

La vista previa anterior dependia de que ya se hubiera completado un calculo.
Ademas, ocultaba los errores y borraba todos los totales cuando faltaba un dato.
Esta correccion trata la entrada como un borrador interactivo, separado de su
validacion y de cualquier escritura.

## Comportamiento

- Las cantidades, precios y FEE actualizan la vista en cada edicion, sin un primer
  clic obligatorio en Calcular. Cambiar oferta usa inmediatamente su seleccion
  actual, sin conservar una referencia a la oferta anterior.
- Costes actuales y comisiones fijas se calculan independientemente de los precios
  de la propuesta. Cada resultado depende solo de sus entradas necesarias.
  Una cifra desconocida sigue siendo null; un total incompleto no suma un subconjunto
  como si fuera el total completo. Los valores cero explicitos se conservan.
- El precio de energia no necesita conocer los dias de facturacion. La potencia si.
  Cambiar cantidad o dias recalcula el importe de trabajo, conservando el precio
  efectivo no redondeado obtenido de la factura. Cambiar solo el FEE no reescribe
  sus importes actuales. Los datos originales del historico no cambian.
- Calcular muestra actividad y el motivo concreto de una comparacion pendiente.
  Los campos invalidos se identifican y los resultados independientes permanecen.
  Una consulta sin respuesta tiene un limite; se conserva el borrador.
- Guardar y Copiar requieren una validacion completa vigente. Editar o recibir un
  cambio del catalogo invalida esa validacion. Una respuesta tardia no habilita
  guardar/copia ni sustituye entradas nuevas. No se guarda al editar.
- El cambio mensual/anual es una proyeccion; nunca extrapola una factura mensual.
  La relacion interna mantiene su funcion informativa y no inventa reglas de FEE.
- Las formulas indexadas siguen sin estimarse cuando faltan componentes. La
  ausencia de precios base no se sustituye por precios de ejemplo.

## Implementacion y alcance

`EBTSimulatorCore.preview` y `calculate` usan la misma aritmetica por fila.
La proyeccion comun distingue resultados conocidos y pendientes. El DOM no lleva
un motor economico adicional. El resultado parcial reutiliza la misma estructura
visual, pero no se presenta como una simulacion validada.

No hay migraciones, cambios de permisos, nuevas tarifas ni activaciones. Las
pruebas usan exclusivamente datos sinteticos. Se conservan las pruebas anteriores;
las nuevas cubren edicion antes del primer calculo, cantidades/dias, ofertas,
resultados parciales, errores visibles, respuestas tardias y privacidad.
