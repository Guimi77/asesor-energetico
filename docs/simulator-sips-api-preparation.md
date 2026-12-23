# Preparación de consulta SIPS desde el simulador (no activada)

## Estado

Prototipo aislado sobre Asesor v312. No se conoce aún la API de SEA ni sus condiciones; el contrato interno de `simulator-sips-api-contract.js` **no describe sus endpoints ni sus respuestas reales**. No existe transporte ni función desplegada, ni botón que realice consultas. No se han utilizado clientes ni credenciales reales. Las pruebas utilizan exclusivamente datos inventados. No se necesita un modelo de IA.

Referencias: [CNMC: consulta individualizada](https://sede.cnmc.gob.es/documentacion/sistemas-verticales/sips-sistema-de-informacion-de-puntos-de-suministro-de-gas-y-electricidad/api-de-consulta-individualizada), [RD 88/2026, art. 8 y anexo I](https://www.boe.es/buscar/doc.php?id=BOE-A-2026-3212), [autorización SIPS CNMC](https://sede.cnmc.gob.es/tramites/energia-electricidad-energia-gas/bases-de-datos-de-consumidores-y-puntos-de-suministro).

## Qué pedir al proveedor

- Confirmar autorización de agentes y uso desde una aplicación interna para comparar ofertas, incluso si se consultan ofertas de otra comercializadora. Alcance, condiciones de tratamiento, conservación y revocación.
- Endpoint documentado y autenticación específica de solo lectura (no compartir la cuenta WOLF/Ágora); límites de consultas, costes, caducidad de credenciales, posible IP fija/certificado, sandbox y ejemplos anonimizados.
- CUPS exacto y tarifa, fecha efectiva del último dato/cobertura, potencias contratadas por periodo, potencia máxima demandada si está disponible y significado de esa medida, consumo por periodo, unidades, total y reglas de los periodos sin lectura. Aclarar cómo obtener los últimos doce meses completos y cómo distingue estimado/incompleto de cero real.
- Respuestas de CUPS desconocido, acceso restringido, sin datos, límite excedido y errores temporales. No depender de una consulta masiva.

## Integración propuesta cuando exista autorización y documentación

`Simulador (CUPS) → función privada autenticada → adaptador SEA → contrato técnico interno → revisión → aplicar al borrador`.

- Empezar con acceso de administración, ampliable a personal autorizado solo tras confirmar condiciones. Verificar sesión vigente y rol activo en servidor, finalidad y permiso de consulta; nunca confiar en el rol del navegador. La autorización del cliente cuando proceda y el derecho de acceso del proveedor deben verificarse aparte. Al usuario cliente no se ofrece esta búsqueda. No aceptar una URL/remoto arbitrario. Secreto únicamente en servidor, origen HTTPS autorizado, timeouts, límites por usuario, sin llamadas si falta configuración. No reintentar denegaciones. No incluir CUPS, tokens o respuesta completa en logs; conservar auditoría mínima protegida según las condiciones del proveedor.
- Adaptar la respuesta real al esquema interno `ebt-sips-api-snapshot-v1` (unidades explícitas kWh/kW, proveedor, CUPS, tarifa, cobertura anual completa, fecha de datos, vector/total de energía, potencias contratadas y máximas separadas). Si hay registros mensuales, primero verificar cobertura sin huecos ni duplicados, tarifa/periodos y completitud. No sumar solapamientos ni convertir campos ausentes en cero.
- `inspect` produce una previsualización pendiente; `confirm` revalida CUPS, proveedor y tarifa en el contexto actual y devuelve datos permitidos. El CUPS se coteja por base de 20 caracteres, rechazando sufijos contradictorios si ambos existen. Se necesita el año completo (365/366 días) con fechas acreditadas. Mostrar antigüedad y fuente; limitar umbral de vigencia según documentación y decisión de producto, sin inventar actualidad.
- El simulador actual usa `context()`, `roleOK()`, `applyAnnualEvidence` y `setManualAnnual` en `simulator-ui.js`. **No llamar directamente a applyAnnualEvidence para datos API**: actualmente valida mediante EBTSipsParser y atribuye origen WOLF. Refactor futuro mínimo para compartir la aplicación de evidencia revisada preservando `sips_api` como fuente diferenciada, conservando el lector de imagen tal como funciona. No disfrazar consulta como OCR/manual ni fabricar una factura. El motor `annualSupplementEvidence` de `simulator-core.js` ya admite un suplemento revisado de consumo anual, demostrado por la prueba nueva. Extender PDF/guardado solo si requieren soporte de procedencia, sin tocar cálculo económico.
- No sustituir automáticamente potencias del contrato ni importes/precios actuales: mostrar las potencias de SIPS para revisión y confirmar antes de utilizar sus valores. Consumo anual no equivale a consumo de factura. Sin precios de referencia no se promete ahorro. Ninguna consulta escribe en Histórico, Clientes, contratos, tarifas o comisiones. No persistir los datos automáticamente.
- Durante la consulta: cancelar una respuesta si cambia CUPS, tarifa, sesión, rol, borrador, se reinicia carga o factura. No sobreescribir valores introducidos mientras se esperaba; solo importar tras aceptación explícita. Si no está disponible, utilizar exactamente el lector de capturas actual o entrada manual. Botón oculto hasta validación, autorización, activación expresa y despliegue.

## Puertas de aceptación

1. Confirmar documentación, permisos y sandbox de proveedor. Implementar transporte y pruebas de mapeo con respuestas representativas sin datos reales.
2. Probar servidor y navegador: ausencia de sesión, cliente, usuario desactivado, CUPS no autorizado, error y límite, respuesta tardía después de cambio de CUPS/rol, cambio de tarifa, falta un periodo, cero real, total incoherente y cobertura incompleta, ambas fuentes en paralelo, prueba que no escribe datos ni expone secretos. Verificar cada campo con una consulta controlada autorizada.
3. Probar preservación del OCR, precios, FEE, búsqueda de mejores ofertas, guardado y PDFs. Ejecutar todos los checks pertinentes y replay privado de 341 facturas según REGRESSION_POLICY.md antes de publicación. La preparación aislada no es una certificación de la API de SEA.
4. Solicitar aprobación de publicación solo después de comprobar el flujo; nunca activar por recibir un correo de documentación.

Prueba local: `node --test tests/simulator-sips-api-contract.test.cjs`. Esta prueba solo valida el contrato interno y el consumo suplementario, no los servicios de SEA.
