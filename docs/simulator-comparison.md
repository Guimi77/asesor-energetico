# Simulador comparativa: interfaz y origen de datos

## Alcance

Rediseño nativo basado en la referencia HTML aportada: cabecera petrol, tablas de potencia y energía, precio actual, precio base sin FEE, precio EBT, FEE por periodo, costes y precios medios ponderados, resultado económico y comisiones brutas. Se conservan CUPS, última factura, arrastre y revisión PDF local, capturas, guardado privado y transcripción WOLF.

La interfaz no contiene precios de documentos comerciales ni ejemplos de clientes. El catálogo privado activado sigue siendo la única fuente de precios. El tarifario aportado se contrastó privadamente, sin publicarlo en GitHub. No se activa ni sustituye una versión por esta PR.

## Base del cálculo

- Periodo facturado: conserva los días, cantidades e importes reales. Los precios actuales se pueden introducir o derivar de los importes, sin reemplazar los importes originales por un redondeo de pantalla.
- Anual declarado: selección expresa que vacía consumos/importes del periodo previo, para no reinterpretarlos como anuales. Las cantidades anuales se introducen por periodo; se usa un año de 365 días. Una base histórica completa de 365/366 días puede acreditar el año si coinciden detalle, total y procedencia.
- Media mensual: anual dividido entre 12, solo si hay base anual declarada o acreditada. No se extrapolan facturas mensuales. El selector de presentación nunca modifica las cantidades ni los importes guardados.
- Cero explícito y dato ausente se distinguen. Dividir por consumo o potencia cero no produce un precio inventado.
- El motor existente calcula los resultados. Las nuevas funciones portables solo convierten precio/importe y proyectan el mismo resultado. Sin un segundo motor en la vista o en WOLF.

## Controles internos

La relación laboral usa la clasificación privada ya cargada para el cliente, cuando se conoce. Elegir otra opción cambia exclusivamente la simulación: no guarda la ficha ni altera FEE automáticamente. No existe una regla autorizada que asigne comisiones a cada clasificación.

ABF 1P mantiene un FEE de energía común P1-P3. Al pasar desde FEE diferentes no se elige uno silenciosamente. Las propuestas recalculadas al editar son vistas previas; se requiere Calcular para validar y habilitar Guardar/Copiar. El guardado es siempre explícito y conserva importes del periodo/año, no de la vista mensual.

WOLF distingue consumos anuales declarados de acreditados. No recibe la clasificación interna. Toda la pantalla comercial queda excluida de impresión. El acceso sigue limitado a admin/staff activos.

## Tarifario y límites

El documento aportado contiene siete ofertas fijas: seis 2.0TD y una 3.0TD. La limitación de 30 MWh/año se enuncia en la sección 3.0TD y abarca agrupaciones; el aviso conservador que ya existía para 2.0TD se identifica como cautela interna, no como una condición atribuida al documento.

Los precios de potencia del catálogo se mantienen en su unidad declarada. La representación usa €/kW/día y FEE €/kW/año; energía usa €/kWh y FEE €/MWh. Las ofertas ABI/indexadas y 6.1TD continúan bloqueadas sin todos los componentes reales. No se reutilizan sus precios ilustrativos del HTML de referencia.

## Regresión

Pruebas nuevas con datos sintéticos: proyecciones y conversiones de dominio, interfaz nativa con hojas de estilo reales, siete anchuras entre 320 y 1920 px, precarga privada de clasificación y prueba de guardado anual con Supabase local autenticado.

No se sustituyen snapshots, fixtures esperadas ni baselines. La deuda de once pruebas preexistentes permanece separada. No hay migraciones ni escrituras en producción.
