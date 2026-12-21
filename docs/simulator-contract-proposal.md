# Preparar un contrato EBT

La accion **Preparar contrato sin factura** abre una propuesta con consumo anual
previsto y media mensual. No requiere factura, CUPS, precios anteriores ni un ano
completo de historico. No supone crear un suministro nuevo ni modificar un contrato.
`purpose=contract_proposal` identifica el objetivo; `newSupply=true` indica al motor
que no hay comparativa de costes anteriores. Las altas de maestro siguen separadas.

## Calculo comun

El motor portable existente calcula una sola vez el FEE. Precio de energia final:
precio base EUR/kWh + FEE EUR/MWh / 1000. Precio de potencia final:
precio base EUR/kW/dia + FEE EUR/kW/ano / 365. La referencia HTML mantiene los
precios originales de potencia en EUR/kW/ano sin sustituirlos por su redondeo diario.
El importe propuesto ya incluye el FEE; la comision no se vuelve a sumar al coste.

Los consumos son anuales declarados, no acreditados por haber escrito 365 dias.
La media mensual es anual / 12, no el importe garantizado de cada factura.
La pantalla destaca lo que pagaria el cliente (potencia + energia) y el ingreso
bruto EBT. No incluye impuestos, alquiler ni servicios, y no es beneficio neto.
Las columnas Precio fee 0 / Sin FEE y Precio EBT / Con FEE muestran ambos precios
por periodo; el promedio de energia se pondera por los consumos.

## Tres origenes de precios

1. Catalogo privado: conserva la seleccion por oferta, vigencia y version activada.
2. Precios base introducidos: una propuesta local etiquetada como declarada.
3. HTML local: extrae exclusivamente las siete ofertas fijas del formato conocido,
   sin ejecutar JavaScript ni insertar HTML. Conserva los valores y unidades.
   No accede a red, no sube el archivo, no presupone vigencia y registra su SHA-256
   cuando el navegador dispone de WebCrypto. Un formato desconocido se rechaza.

Los precios no vienen precargados en el repositorio publico. Los datos locales se
conservan solo en memoria de la sesion autorizada. Cambiar de cuenta los elimina;
una lectura tardia no cambia otra sesion ni la fuente elegida despues.
No se extienden las formulas fijas a indexadas ni se usan precios de ejemplo 6.1TD.
La clasificacion interna no aplica margenes automaticos.

## Interaccion y persistencia

Editar cantidades, precios o FEE actualiza ambos resultados y el precio final.
ABF 1P vincula el precio base y el FEE de energia P1-P3. Cada oferta conserva solo
sus precios declarados, sin reutilizar los de otro producto.
Una propuesta completa puede copiarse a WOLF desde la vista reactiva. Se vuelve
a comprobar con el motor comun; nunca se copia el FEE de una edicion anterior.
Calcular valida el calculo y habilita la descarga explicita de un borrador interno
JSON portable, con entrada, origen de precios, resultado y proyeccion mensual/anual.

Guardar en servidor sigue usando la RPC privada y una version activada del catalogo.
Una propuesta con precios locales **no** se guarda como si fuera una tarifa activada:
se puede copiar o descargar como `pending_review`. No se modifica la autorizacion,
la base de datos, el historico ni los parsers. No hay migraciones en esta correccion.
La pantalla privada completa permanece excluida de impresion; WOLF omite la relacion.

## Validacion

Pruebas sinteticas unitarias, de navegador y de integracion autenticada local.
Contraste privado separado contra las funciones del HTML exacto del usuario:
siete ofertas, tres escenarios, 672 comprobaciones numericas; los precios y el
original no se incorporan a fixtures publicos. Ningun snapshot previo se actualiza.
