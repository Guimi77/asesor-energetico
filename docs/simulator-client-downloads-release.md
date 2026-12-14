# Descargas PDF independientes de OCR

Se publica el subconjunto de documentos y fuentes revisadas de #230 sobre el main actual, conservando el trabajo de otros cambios. La lectura automatica de capturas queda fuera de esta entrega: no se incluye ni carga el modulo OCR ni sus recursos. Una imagen adjunta es solo referencia visual. El texto SIPS y los campos revisados siguen disponibles.

## Recorrido

Simulador -> Documentos para el cliente -> confirmar revision -> Descargar comparativa PDF o Descargar oferta de precios PDF.

La comparativa necesita consumo anual por periodos revisado y una factura individual revisada del mismo CUPS/tarifa. El anual es una proyeccion con precios efectivos de la factura; el resultado del periodo usa los kWh y dias originales de la ultima factura, no anual / 12. Se conservan por separado y no se suman. Sin esos datos se indica que falta, sin inventar ahorro. El documento de precios requiere solamente precios finales completos, no factura ni consumo anual.

Ambos PDF reciben exclusivamente el modelo publico: precios finales con margen incorporado, identidad necesaria, evidencia y resultados. Sin FEE, precios base, comisiones ni clasificacion interna. El alcance se limita a potencia y energia antes de impuestos, alquiler, servicios, excesos y reactiva. No es un ahorro garantizado.

La generacion es local y usa el cargador jsPDF ya existente. Los cambios de datos, oferta, suministro o sesion invalidan la revision y una descarga pendiente. No se guarda ni modifica el historico. Sin migraciones ni cambios en permisos.

## Comprobaciones

Pruebas del modelo publico y aritmetica; 12 escenarios de navegador; prueba real del clic de ambos botones, generador y descarga de bytes PDF con recursos servidos localmente. El ensayo no usa OCR ni un mock del generador. Se conservan las regresiones existentes e integracion autenticada de ensayo con suplemento anual separado de la factura.

Todos los datos de pruebas son ficticios. La captura privada y los precios reales no forman parte del repositorio. La limitacion OCR de #230 no se considera resuelta ni condiciona estos PDF.
