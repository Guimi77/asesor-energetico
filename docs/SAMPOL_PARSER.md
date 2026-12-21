# Parser SAMPOL 2.0TD: núcleo previo a la activación

## Estado y alcance

Revisión `sampol-2026.12.10.1`. Este cambio añade un núcleo portable, un caso
sintético, 31 pruebas y un workflow de CI. **No activa SAMPOL en la aplicación**:
no modifica el cargador, `app.js`, el maestro ni el histórico. No escribe datos,
no cambia la base de datos y no introduce fallbacks.

La variante reconocida tiene las secciones `Datos de su factura`,
`Datos del punto de suministro`, `Desglose de su factura` y peaje `2.0TD`.
La identificación exige el emisor legal SAMPOL INGENIERIA Y OBRAS, S.A.;
que SAMPOL figure únicamente como distribuidora no basta.
No se declara soporte para 3.0TD, 6.xTD, rectificativas, autoconsumo,
regularizaciones, cambios de precio dentro del periodo u otros diseños.

## Contrato del módulo

En Node: `require('./sampol-parser.js')`. En navegador: `IBTSampolParser`.
Exporta `detect(input)`, `parse(input, file, options)` y `revision`.
Acepta el objeto de extracción normalizado común (`pages` y/o `text`).
La agrupación geométrica y la normalización general del PDF siguen fuera
del parser. No usa DOM, red, almacenamiento ni autenticación y no muta
la entrada. La salida utiliza los campos principales de los parsers existentes;
su integración con todos los consumidores todavía debe verificarse.

- Formato ajeno o no reconocido por el detector: devuelve `null`.
- Formato reconocido con errores: devuelve datos parciales y `readOk: false`,
  con incidencias estructuradas. No se debe persistir como factura validada.
- Lectura válida: `readOk: true`, sin ocultar avisos como la diferencia
  entre destinatario postal y titular contractual.

`issues` incluye código, gravedad, campo y fuente cuando procede.
`provenance` conserva página, línea y texto de los datos utilizados.
Son datos privados durante una lectura real: **no registrarlos ni publicarlos**.
La integración posterior deberá aplicar la política de auditoría privada existente.

## Reglas y verificaciones

Los periodos de energía P1-P3 y potencia P1-P2 se comprueban contra
cantidades, precios, fechas, días, resúmenes y totales impresos.
Se aceptan CUPS de 20 y 22 caracteres, sin añadir sufijos ni exigir que
una factura deba imprimir el sufijo opcional.

Los peajes y cargos de `De los cuales` se validan y conservan como desglose
**ya incluido**, nunca como cargos adicionales. `other` contiene únicamente
la suma conocida de bono social y alquiler; nunca un residuo para cuadrar.
Una línea desconocida del desglose o un concepto monetario nuevo del resumen
bloquea la validación aunque el total siga cuadrando.
Las tolerancias son 0,02 EUR en importes y 0,001 en cantidades.

El impuesto eléctrico y el IVA se verifican usando bases y tipos impresos;
no se introduce ninguna suposición sobre la normativa fiscal vigente.
Las lecturas activas se contrastan con sus diferencias y con P1-P3 facturados.
El cero explícito se conserva como cero; la ausencia no se convierte en cero.
Las lecturas estimadas no se etiquetan como reales.

Los maxímetros mensuales quedan en `maximeters.P1/P2` y los máximos del
último año en `maximeters._annualMax`. La reactiva medida se guarda en
`readings.reactive` (kVArh), no en `reactive` (EUR).
Conceptos monetarios no leídos como reactiva, excesos o compensación quedan
como `null`, no como un cero supuesto. La integración debe preservar esta
semántica en ficha, histórico y exportaciones.

## Pruebas y privacidad

Ejecutar:

```sh
node --check sampol-parser.js
node --test tests/sampol-parser.test.cjs
```

El caso `tests/fixtures/sampol-20td-synthetic.json` se construyó con identidad,
CUPS, NIF, dirección, cuenta, contratos, contador, factura, fechas y cifras
inventados. No es un PDF real tachado ni una extracción real parcialmente
anonimizada. Los resultados esperados se calcularon para ese caso sintético.
No se modifican baselines ni resultados esperados de parsers existentes.

Se realizaron comprobaciones privadas locales del documento de referencia mediante
extracción con Poppler y reconstrucción geométrica a partir de PyMuPDF,
sin OCR ni servicios externos. Esas comprobaciones **no sustituyen la prueba
con PDF.js en el navegador**. Ningún PDF, extracción, identificador o registro
de cliente real forma parte de este cambio. Las pruebas publicadas no dependen
de documentos privados. El ensayo UMD utiliza un contexto aislado de Node;
no es una prueba de navegador completa.

## Requisitos antes de activar

1. Conectar detección y lectura en el cargador y evitar el fallback FENIE para
   variantes SAMPOL reconocidas pero no soportadas.
2. Hacer que maestro e histórico consuman este mismo núcleo, sin reglas paralelas.
3. Verificar los estados visibles, las incidencias, los nulos y el bloqueo de
   persistencia cuando `readOk` es falso.
4. Probar privadamente la factura original con la extracción PDF.js real y
   ejecutar las regresiones de parsers, histórico, privacidad y exportaciones.
5. Revisar el diff, los checks y el versionado de recursos antes de la activación.

Una sola factura no demuestra cobertura de todas las variantes SAMPOL.
