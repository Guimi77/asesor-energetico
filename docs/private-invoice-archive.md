# Archivo privado de facturas PDF (PR #179)

## Alcance e invariantes

- El **histórico estructurado** es el dato energético canónico. El PDF original es evidencia documental que se vincula después de un guardado validado.
- El archivo se asocia mediante el **`invoice_id` devuelto por el backend**, nunca por longitud del CUPS, por un sufijo territorial o mediante un filtro visual. Una factura puede mostrar el CUPS con sufijo opcional (por ejemplo `0F`) o sin él.
- El contenido del PDF no se cambia al archivar. SHA-256 evita duplicar una misma factura binaria; la ruta es `<invoice_uuid>/<sha256>.pdf`.
- El CUPS es dato de origen y búsqueda, no una prueba independiente de autorización ni una causa de rechazo del PDF por el sufijo. Una identidad ambigua o un ID de factura no confirmado impide **vincular** automáticamente el archivo y genera aviso; no convierte una factura válida en inválida.
- `invoice_documents.client_id` conserva el cliente autorizado **en el momento del archivo**. Un cambio posterior de titular, contrato o suministro no traspasa los PDF originales al nuevo cliente.
- Si la identificación fiscal histórica contradice a la del titular actual, se detiene la vinculación documental para revisión, sin invalidar la factura energética. Se normaliza el prefijo opcional `ES` del NIF/CIF.
- El bucket `invoice-originals` **nunca es público**. Los PDF y metadatos solo son accesibles con sesión válida y RLS de cliente/suministro. No crear URLs públicas, no copiar originales reales a GitHub.
- Las pruebas permanentes usan solamente facturas sintéticas. No enviar PDF privados a servicios de OCR, scripts externos o conectores sin revisar previamente el destino y autorización.

## Ingesta

1. Extracción en navegador -> parser específico -> modelo común -> validación.
2. RPC existente de histórico, que devuelve `invoice_id` confirmado.
3. Verificación de identidad/periodo contra factura accesible, cálculo SHA-256 del archivo local.
4. Subida inmutable (sin upsert) a Storage privado y registro de metadatos con trigger de verificación del propietario real del objeto.
5. Mostrar explícitamente «histórico guardado» y «PDF archivado / ya existía / pendiente». Un error documental nunca borra el histórico.

No se admiten valores inventados, ausencia convertida en cero ni vínculos basados en primeros 20 caracteres dentro del módulo documental.

## Consulta de originales desde el Histórico

La pantalla **Facturas** se utiliza exclusivamente para la carga y validación. No incluye un listado global de originales.

Al abrir **Histórico → Periodos históricos → Detalle**, la aplicación llama a la función `list_invoice_period_documents(p_invoice_id)`. Esta función verifica la autorización y encuentra **todos los PDF archivados del mismo suministro y periodo exacto**, incluidas facturas rectificadas que la lectura normal del histórico oculta, siempre que el cliente tenga derecho documental.

- **Un único PDF:** descarga directa del original sin transformarlo.
- **Dos o más PDF:** una única descarga ZIP generada **en el navegador**, sin transferir contenido a servicios de compresión externos. El ZIP incluye documentos asociados a distintas facturas del periodo y varios documentos de una misma factura.
- **Sin PDF:** solo se muestra un aviso discreto `PDF no archivado`. No se ofrecen botones inactivos.
- **Error de autorización, conexión o descarga parcial:** no se entrega ZIP incompleto ni se muestran documentos de otros clientes.

La identificación del periodo se basa en `invoice_id`, `supply_id`, `billing_start` y `billing_end` de la base de datos. El sufijo opcional del CUPS (por ejemplo `0F`) no participa en la decisión. Las contraseñas y documentos no se incluyen en el repositorio.

La gestión excepcional de **borrados pendientes** está en `Configuración → Archivo documental`, solo para administradores, con registro auditable y reintentos controlados.

## Borrados independientes: PDF original frente a histórico

Desde **Histórico → Detalle**, solo un administrador activo dispone del desplegable
**«Administrar PDF y datos históricos»**, con **dos operaciones distintas**:

1. **Eliminar este PDF:** exige una copia cifrada externa **verificada en los últimos 30 días** para esa ruta, tamaño y SHA-256 concretos. La copia debe estar en un destino controlado por ELECTRICA BT, separado de Supabase. Si no consta prueba verificada, el servidor devuelve `verified_external_backup_required`, sin desvincular ni borrar nada. Se selecciona *un documento concreto* (no necesariamente
   el único de la factura o del periodo), se confirma su nombre literal y un motivo.
   La RPC `admin_remove_invoice_pdf_only_v1` elimina solo el registro documental,
   deja intactos factura, importes, consumos, periodos, gráficas y análisis, y genera
   una auditoría privada. El objeto físico se elimina exclusivamente por Storage
   API mediante la cola de borrados verificable y reintentable. Si hay fallo en
   Storage, el PDF deja de estar disponible para clientes, pero el borrado físico
   queda **pendiente**. No mostrar éxito definitivo hasta que se confirme.
2. **Eliminar datos de esta factura del histórico:** requiere vista previa, número de
   factura exacto, motivo y doble confirmación. La RPC
   `admin_remove_invoice_history_only_v1` **no borra documentos**:
   falla de forma controlada mientras haya PDF, objetos físicos huérfanos o trabajos
   de limpieza pendientes. También bloquea rectificaciones, cambios históricos,
   incidencias y recomendaciones vinculadas. Si está aislada, guarda en
   `private.invoice_removal_audit` una instantánea completa de la factura y detalle
   energético antes de eliminar solo esa factura; las gráficas y resultados se
   recalculan a partir del histórico restante.

**Nunca usar la acción de borrado de histórico para retirar un PDF.** Si se necesitan
ambas, deben ser dos decisiones y autorizaciones explícitas. Retirar el PDF primero
es requisito para una eliminación histórica definitiva porque la estructura actual
vincula los originales a `invoices` mediante clave foránea. No cambiar esta relación
a `CASCADE` sin estas comprobaciones.

La migración cierra también la antigua política `invoices_internal_delete` y
revoca `DELETE` directo sobre `public.invoices` a `anon` y `authenticated`.
Así el personal interno no puede saltarse las comprobaciones mediante
`supabase.from('invoices').delete()`. Las purgas de suministro/cliente
siguen disponibles a través de sus RPC `SECURITY DEFINER` ya existentes,
sujetas a sus confirmaciones específicas.

Solo los administradores pueden invocar estas operaciones, independientemente de la
interfaz; ni personal `staff` ni clientes tienen permisos SQL de borrado. La auditoría
está en esquema `private` sin permisos de consulta directa para usuarios de la web.
La capacidad de verificación y recuperación del backup externo sigue siendo crítica
antes de ejecutar borrados definitivos sobre documentación real. Confirmar las
obligaciones de conservación documental antes de aprobar cada operación.

## Conservación, borrado y recuperación

La tabla `invoice_documents` usa `ON DELETE CASCADE` exclusivamente para sus **metadatos** cuando la factura se purga. Dos triggers registran, en la misma transacción, el trabajo pendiente en `private.invoice_document_gc_jobs`: rutas vinculadas y posibles archivos que se subieron pero no lograron registrar metadatos. 

Los archivos físicos solo se borran con `supabase.storage.from('invoice-originals').remove()`, **nunca con SQL sobre `storage.objects`**. La política Storage DELETE solo permite a administradores activos actuar sobre rutas pendientes en la cola privada. Una confirmación RPC verifica que no queda el objeto en Storage antes de cerrar el trabajo. Si falla la red o la autorización, el trabajo permanece pendiente, con recuento de reintentos y error acotado, y puede repetirse desde el botón administrativo.

**Punto operativo:** si se purga un cliente y la descarga de la cola falla, la purga estructurada ya está confirmada; los PDF físicos quedan sin acceso ordinario, pero conservados en la cola hasta una limpieza posterior. No declarar «PDF eliminado» si la eliminación física no está confirmada.

## Restauración y respaldo

El backup normal de PostgreSQL **no contiene los binarios** de Supabase Storage. Antes de activar el archivo con datos reales:

1. Definir destino autorizado y **cifrado** para una copia separada de los PDF, política de acceso, retención y periodicidad. No enviar a servicios ajenos sin verificar recorrido y base legal.
2. Exportar de forma controlada los archivos por la Storage API o cliente S3 autorizado, y conservar metadatos `invoice_id`, `sha256`, `object_path`, fecha, propietario y relaciones.
3. Verificar una restauración de muestra en entorno aislado, comparando SHA-256 y comprobando aislamiento RLS. El manifiesto de copia y los PDF no van a GitHub.
4. Registrar revisiones, incidencias y operaciones destructivas. Un documento rectificado debe seguir asociado a su factura original para auditoría; el historial no debe contabilizarla dos veces.


### Activación segura del borrado con respaldo por documento

Las opciones de eliminación están **protegidas por defecto**. No basta con
aceptar diálogos ni con disponer del rol \`admin\`: el servidor exige una
prueba registrada de que **ese PDF original exacto** (ruta, tamaño y SHA-256)
está en una copia externa cifrada, cuya integridad se verificó hace menos de
30 días. El mismo control se aplica al borrado en cascada de documentos
vinculados durante una purga de suministros o clientes.

En un ordenador **autorizado y con almacenamiento cifrado**:

1. Elegir un destino de copia fuera de Supabase, privado y con retención aprobada.
2. Cargar \`SUPABASE_URL\`, \`SUPABASE_SERVICE_ROLE_KEY\` y
   \`BT_INVOICE_BACKUP_PASSPHRASE\` desde un gestor seguro de secretos.
3. Ejecutar \`node scripts/private-invoice-backup.mjs backup /ruta/privada/copia-nueva\`.
4. Comprobar \`node scripts/private-invoice-backup.mjs verify /ruta/privada/copia-nueva\`.
5. Solo después, registrar la prueba con
   \`node scripts/private-invoice-backup.mjs register /ruta/privada/copia-nueva\`.

El comando \`register\` vuelve a descifrar y revalidar **todos** los originales
en memoria, comprueba que la copia pertenece al **mismo proyecto** y envía a la
RPC administrativa solo el hash del manifiesto cifrado y las rutas/hashes/tamaños
ya existentes en Supabase. No publica archivos, nombres, NIF ni PDF en GitHub,
y jamás debe ejecutarse con secretos desde una página pública o CI con datos
reales. La RPC de registro solo admite \`service_role\`; una sesión \`admin\`
del navegador no puede fingir un respaldo.

Este control acredita la **integridad de una copia local verificada**. No
demuestra por sí solo la existencia de una segunda copia física, su política
de retención ni una restauración íntegra en un equipo de ELECTRICA BT.
Queda pendiente configurar y probar esas operaciones antes de empezar a
eliminar documentos reales. El acceso a las pruebas registradas debe seguir
sin exponerse a clientes ni al frontend.

### Respaldo cifrado y restaurabilidad

Existe una utilidad local de exportación cifrada con AES-256-GCM y scrypt. Requiere un equipo autorizado, un directorio nuevo en un volumen protegido y las variables de entorno `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `BT_INVOICE_BACKUP_PASSPHRASE`. No introducir secretos en GitHub ni en el navegador.

```bash
node scripts/private-invoice-backup.mjs backup /ruta/privada/copia-nueva
node scripts/private-invoice-backup.mjs verify /ruta/privada/copia-nueva
```

La copia guarda los PDF **cifrados** y un manifiesto también cifrado con `invoice_id`, `client_id`, hash, ruta y metadatos. `verify` descifra exclusivamente en memoria, comprueba los hashes originales y no crea archivos PDF en claro. No debe interpretarse una prueba sintética como una copia real verificada. Antes de activar la retención de originales reales hay que validar el destino externo, cifrado, política de conservación y restauración en entorno aislado.

Por diseño, el script no restaura automáticamente ni sobreescribe objetos de producción. Para recuperar un proyecto, restaurar primero datos y relaciones y luego los binarios por Storage API en un destino controlado, verificando SHA-256 y aislamiento RLS. El manifiesto de copia y los PDF no van a GitHub.

Revocar permisos RLS puede no invalidar inmediatamente una respuesta previamente cacheada con JWT todavía vigente. Mantener `cacheControl` bajo, sesiones cortas y considerar la purga CDN cuando proceda; no prometer revocación retroactiva de un archivo ya descargado.
## Despliegue seguro

1. Verificar regresiones existentes, tests Node y suite PostgreSQL 17 de aislamiento RLS, purgas y reintentos. **No actualizar baselines para ocultar fallos.**
2. Verificar en entorno aislado una subida/descarga mediante **Storage API** con sesiones reales de admin, cliente A, cliente B y sin sesión. La prueba SQL emulada no demuestra por sí sola el comportamiento HTTP de Storage.
3. Comprobar copia y restauración independiente de Storage.
4. Aplicar primero la migración compatible y validar advisors, grants, políticas, procedimientos de purga y bucket privado. Confirmar que no altera facturas históricas existentes.
5. Solo después fusionar/desplegar el frontend, comprobar el flujo con PDF sintético, y monitorizar errores y trabajos de limpieza pendientes. Si falla, revertir frontend primero sin borrar el almacenamiento/histórico nuevo.

## Portabilidad

`invoice_id`, `object_path`, `sha256` y la relación CUPS/suministro viven en el modelo persistente y pueden exportarse. La dependencia con Supabase se limita al adaptador documental (Storage API, políticas y metadatos), no a los parsers ni al núcleo energético.
