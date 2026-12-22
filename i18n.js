(function(root){
  'use strict';

  const STORAGE_KEY='ibt.language';
  const SUPPORTED=Object.freeze(['es','ca','en']);
  const LOCALES=Object.freeze({es:'es-ES',ca:'ca-ES',en:'en-GB'});

  // UI-only catalogue. Energy data, parser output and stored business data are never translated or mutated here.
  const CATALOG={
    'Guardada en Histórico':{ca:'Desada a Històric',en:'Saved to History'},
    'Actualizada en Histórico':{ca:'Actualitzada a Històric',en:'Updated in History'},
    'Ya estaba en Histórico':{ca:'Ja era a Històric',en:'Already in History'},
    'Sustituida: no guardada':{ca:'Substituïda: no desada',en:'Superseded: not saved'},
    'Guardado no confirmado':{ca:'Desament no confirmat',en:'Save not confirmed'},
    'No guardada en Histórico':{ca:'No desada a Històric',en:'Not saved to History'},
    'No guardada: comprueba que el CUPS esté en Clientes':{ca:'No desada: comprova que el CUPS sigui a Clients',en:'Not saved: check the supply is in Customers'},
    'Comprobando guardado en Histórico…':{ca:'Comprovant el desament a Històric…',en:'Checking the save to History…'},
    'PDF original no archivado':{ca:'PDF original no arxivat',en:'Original PDF not archived'},
    'PDF original archivado':{ca:'PDF original arxivat',en:'Original PDF archived'},
    'PDF original ya archivado':{ca:'PDF original ja arxivat',en:'Original PDF already archived'},
    'Archivo del PDF original pendiente de confirmar':{ca:'Arxivament del PDF original pendent de confirmar',en:'Original PDF archive not yet confirmed'},
    'o pulsa para elegir · validación antes de guardar':{ca:'o prem per triar · validació abans de desar',en:'or click to choose · checked before saving'},
    'Guardando…':{ca:'Desant…',en:'Saving…'},
    'Ver detalle del guardado':{ca:'Veure detall del desament',en:'View save details'},
    'Idioma':{ca:'Idioma',en:'Language'},
    'Mantenimiento':{ca:'Manteniment',en:'Maintenance'},
    'Asesor Energético':{ca:'Assessor Energètic',en:'Energy Advisor'},
    'Estamos realizando tareas de mantenimiento y mejoras. El servicio volverá a estar disponible lo antes posible.':{ca:'Estem fent tasques de manteniment i millores. El servei tornarà a estar disponible tan aviat com sigui possible.',en:'We are carrying out maintenance and improvements. The service will be available again as soon as possible.'},
    'Acceso administrador':{ca:"Accés d'administrador",en:'Administrator access'},
    'Acceso privado':{ca:'Accés privat',en:'Private access'},
    'Inicia sesión para acceder a clientes, suministros e histórico energético.':{ca:"Inicia sessió per accedir a clients, subministraments i històric energètic.",en:'Sign in to access clients, supply points and energy history.'},
    'Correo electrónico':{ca:'Correu electrònic',en:'Email'},
    'Contraseña':{ca:'Contrasenya',en:'Password'},
    'Entrar':{ca:'Entrar',en:'Sign in'},
    'He olvidado mi contraseña':{ca:'He oblidat la contrasenya',en:'I forgot my password'},
    '¿Es tu primera vez?':{ca:'És la primera vegada?',en:'First time here?'},
    'Crear cuenta / Solicitar acceso':{ca:'Crear compte / Sol·licitar accés',en:'Create account / Request access'},
    'Solicitud de acceso':{ca:"Sol·licitud d'accés",en:'Access request'},
    'Crear cuenta':{ca:'Crear compte',en:'Create account'},
    'Introduce tus datos. BT Energía revisará la solicitud y te avisará cuando tu cuenta esté vinculada con tu cliente.':{ca:"Introdueix les teves dades. BT Energía revisarà la sol·licitud i t'avisarà quan el teu compte estigui vinculat amb el teu client.",en:'Enter your details. BT Energía will review the request and notify you when your account is linked to your client.'},
    'Nombre':{ca:'Nom',en:'Name'},
    'Enviar solicitud':{ca:'Enviar sol·licitud',en:'Submit request'},
    'Volver al inicio de sesión':{ca:"Tornar a l'inici de sessió",en:'Back to sign in'},
    'Solicitud enviada':{ca:'Sol·licitud enviada',en:'Request sent'},
    'Petición recibida':{ca:'Sol·licitud rebuda',en:'Request received'},
    'Hemos recibido tu solicitud de acceso. BT Energía revisará tus datos, vinculará tu cuenta con el cliente correspondiente y te avisará cuando puedas entrar.':{ca:"Hem rebut la teva sol·licitud d'accés. BT Energía revisarà les teves dades, vincularà el teu compte amb el client corresponent i t'avisarà quan hi puguis entrar.",en:'We have received your access request. BT Energía will review your details, link your account to the relevant client and notify you when you can sign in.'},
    'Volver al inicio':{ca:"Tornar a l'inici",en:'Back to start'},
    'Recuperar acceso':{ca:"Recuperar l'accés",en:'Recover access'},
    'Nueva contraseña':{ca:'Contrasenya nova',en:'New password'},
    'Introduce una nueva contraseña para tu cuenta.':{ca:'Introdueix una contrasenya nova per al teu compte.',en:'Enter a new password for your account.'},
    'Repetir contraseña':{ca:'Repeteix la contrasenya',en:'Repeat password'},
    'Guardar nueva contraseña':{ca:'Desa la contrasenya nova',en:'Save new password'},

    'Facturas':{ca:'Factures',en:'Invoices'},
    '▣ Facturas':{ca:'▣ Factures',en:'▣ Invoices'},
    'Clientes':{ca:'Clients',en:'Clients'},
    '▦ Clientes':{ca:'▦ Clients',en:'▦ Clients'},
    'Histórico':{ca:'Històric',en:'History'},
    '◷ Histórico':{ca:'◷ Històric',en:'◷ History'},
    'Análisis':{ca:'Anàlisi',en:'Analysis'},
    '⌁ Análisis':{ca:'⌁ Anàlisi',en:'⌁ Analysis'},
    'Alertas':{ca:'Alertes',en:'Alerts'},
    '◇ Alertas':{ca:'◇ Alertes',en:'◇ Alerts'},
    'Usuarios':{ca:'Usuaris',en:'Users'},
    '♙ Usuarios':{ca:'♙ Usuaris',en:'♙ Users'},
    'Configuración':{ca:'Configuració',en:'Settings'},
    '⚙ Configuración':{ca:'⚙ Configuració',en:'⚙ Settings'},
    'Panel de análisis energético':{ca:"Panell d'anàlisi energètica",en:'Energy analysis dashboard'},
    'Facturas procesadas':{ca:'Factures processades',en:'Processed invoices'},
    'Carga, valida y analiza las facturas eléctricas de tus clientes.':{ca:'Carrega, valida i analitza les factures elèctriques dels teus clients.',en:"Upload, validate and analyse your clients' electricity invoices."},
    'Sin sesión':{ca:'Sense sessió',en:'Signed out'},
    'Salir':{ca:'Sortir',en:'Sign out'},
    'Este análisis':{ca:'Aquesta anàlisi',en:'This analysis'},
    'Lecturas correctas':{ca:'Lectures correctes',en:'Correct readings'},
    'Facturas validadas':{ca:'Factures validades',en:'Validated invoices'},
    'Con incidencias':{ca:'Amb incidències',en:'With issues'},
    'Requieren revisión':{ca:'Requereixen revisió',en:'Review required'},
    'Consumo total':{ca:'Consum total',en:'Total consumption'},
    'Energía facturada':{ca:'Energia facturada',en:'Billed energy'},
    'Importe total':{ca:'Import total',en:'Total amount'},
    'Facturación analizada':{ca:'Facturació analitzada',en:'Analysed billing'},
    'Cargar facturas':{ca:'Carregar factures',en:'Upload invoices'},
    "Arrastra aquí los PDF o selecciónalos. La lectura se hace en tu navegador. Si se guarda una factura validada en el histórico, su PDF original puede archivarse de forma privada en Supabase.":{ca:"Arrossega aquí els PDF o selecciona’ls. La lectura es fa al navegador. Si es desa una factura validada a l’històric, el PDF original es pot arxivar de manera privada a Supabase.",en:"Drop or select the PDFs. Reading happens in your browser. If a validated invoice is saved to history, its original PDF can be archived privately in Supabase."},
    'Cargar facturas PDF':{ca:'Carregar factures PDF',en:'Upload PDF invoices'},
    'Exportar informe Excel':{ca:'Exportar informe Excel',en:'Export Excel report'},
    '▤ Exportar informe Excel':{ca:'▤ Exportar informe Excel',en:'▤ Export Excel report'},
    'Limpiar análisis':{ca:"Netejar l'anàlisi",en:'Clear analysis'},
    "● Lectura local · archivo privado de PDF originales validados en Supabase":{ca:"● Lectura local · arxiu privat dels PDF originals validats a Supabase",en:"● Local reading · private storage of validated original PDFs in Supabase"},
    'Detalle':{ca:'Detall',en:'Detail'},
    'Facturas analizadas':{ca:'Factures analitzades',en:'Analysed invoices'},
    'Lectura y avisos se muestran por separado':{ca:'La lectura i els avisos es mostren per separat',en:'Reading status and alerts are shown separately'},
    'Lectura':{ca:'Lectura',en:'Reading'},
    'Empresa / titular':{ca:'Empresa / titular',en:'Company / account holder'},
    'Periodo':{ca:'Període',en:'Period'},
    'Tarifa':{ca:'Tarifa',en:'Tariff'},
    'Energía €':{ca:'Energia €',en:'Energy €'},
    'Potencia €':{ca:'Potència €',en:'Power €'},
    'Excesos €':{ca:'Excessos €',en:'Excess power €'},
    'Reactiva €':{ca:'Reactiva €',en:'Reactive energy €'},
    'Otros / descuentos €':{ca:'Altres / descomptes €',en:'Other / discounts €'},
    'Impuestos €':{ca:'Impostos €',en:'Taxes €'},
    'Total €':{ca:'Total €',en:'Total €'},
    'Cuadre':{ca:'Quadratura',en:'Reconciliation'},
    'Qué revisar':{ca:'Què revisar',en:'What to review'},
    'Carga las primeras facturas para comenzar el análisis.':{ca:"Carrega les primeres factures per començar l'anàlisi.",en:'Upload the first invoices to start the analysis.'},
    'Aún no hay facturas procesadas.':{ca:'Encara no hi ha factures processades.',en:'No invoices have been processed yet.'},
    'No compatible':{ca:'No compatible',en:'Unsupported'},
    'Sustituida':{ca:'Substituïda',en:'Replaced'},
    'Correcta':{ca:'Correcta',en:'Correct'},
    'Error':{ca:'Error',en:'Error'},
    'Sin alertas':{ca:'Sense alertes',en:'No alerts'},
    'Real confirmada':{ca:'Real confirmada',en:'Confirmed actual'},
    'Estimada':{ca:'Estimada',en:'Estimated'},
    'Sin lectura distribuidora':{ca:'Sense lectura de distribuïdora',en:'No distributor reading'},
    'No determinada':{ca:'No determinada',en:'Undetermined'},

    'Cartera de clientes':{ca:'Cartera de clients',en:'Client portfolio'},
    'Clientes y suministros':{ca:'Clients i subministraments',en:'Clients and supply points'},
    'Cada cliente tiene su ficha lógica con sus titulares y CUPS. Las facturas nuevas verifican los datos existentes, actualizan condiciones vigentes y señalan discrepancias.':{ca:'Cada client té la seva fitxa lògica amb els titulars i CUPS. Les factures noves verifiquen les dades existents, actualitzen les condicions vigents i assenyalen discrepàncies.',en:'Each client has a logical record with its account holders and CUPS. New invoices verify existing data, update current conditions and flag discrepancies.'},
    '+ Nuevo cliente':{ca:'+ Nou client',en:'+ New client'},
    'Importar / actualizar maestro':{ca:'Importar / actualitzar mestre',en:'Import / update master data'},
    'Buscar':{ca:'Cercar',en:'Search'},
    'Filtrar clientes y suministros':{ca:'Filtrar clients i subministraments',en:'Filter clients and supply points'},
    'Ficha editable':{ca:'Fitxa editable',en:'Editable record'},
    'Cliente y punto de suministro':{ca:'Client i punt de subministrament',en:'Client and supply point'},
    'Cerrar':{ca:'Tancar',en:'Close'},
    'Tipo de cliente':{ca:'Tipus de client',en:'Client type'},
    'Particular':{ca:'Particular',en:'Individual'},
    'Empresa':{ca:'Empresa',en:'Company'},
    'Grupo empresarial':{ca:'Grup empresarial',en:'Business group'},
    'Pendiente de clasificar':{ca:'Pendent de classificar',en:'Pending classification'},
    'Cliente':{ca:'Client',en:'Client'},
    'Alias cliente':{ca:'Àlies del client',en:'Client alias'},
    'NIF / CIF cliente':{ca:'NIF / CIF del client',en:'Client tax ID'},
    'Alias suministro':{ca:'Àlies del subministrament',en:'Supply alias'},
    'Nombre suministro':{ca:'Nom del subministrament',en:'Supply name'},
    'Dirección suministro':{ca:'Adreça del subministrament',en:'Supply address'},
    'Localidad':{ca:'Localitat',en:'Town / city'},
    'Provincia':{ca:'Província',en:'Province'},
    'Nº contrato':{ca:'Núm. contracte',en:'Contract no.'},
    'Guardar sin duplicar':{ca:'Desar sense duplicar',en:'Save without duplicates'},
    'Cargando maestro central…':{ca:'Carregant el mestre central…',en:'Loading central master data…'},
    'Maestro':{ca:'Mestre',en:'Master data'},
    'Suministros / CUPS':{ca:'Subministraments / CUPS',en:'Supply points / CUPS'},
    'Estado':{ca:'Estat',en:'Status'},
    'Dirección suministro':{ca:'Adreça del subministrament',en:'Supply address'},
    'Acción':{ca:'Acció',en:'Action'},
    'Añade un cliente o importa el maestro.':{ca:'Afegeix un client o importa el mestre.',en:'Add a client or import the master data.'},

    'Histórico energético':{ca:'Històric energètic',en:'Energy history'},
    "El histórico conserva datos estructurados por CUPS y periodo. Los PDF originales vinculados a facturas validadas pueden archivarse de forma privada en Supabase.":{ca:"L’històric conserva dades estructurades per CUPS i període. Els PDF originals vinculats a factures validades es poden arxivar de manera privada a Supabase.",en:"History keeps structured data by CUPS and period. Original PDFs linked to validated invoices can be archived privately in Supabase."},
    'Cargando histórico estructurado…':{ca:"Carregant l'històric estructurat…",en:'Loading structured history…'},

    'Administración':{ca:'Administració',en:'Administration'},
    'Modo mantenimiento':{ca:'Mode de manteniment',en:'Maintenance mode'},
    'Bloquea temporalmente el acceso de clientes y personal. Los administradores pueden seguir entrando.':{ca:"Bloqueja temporalment l'accés de clients i personal. Els administradors poden continuar entrant.",en:'Temporarily blocks access for clients and staff. Administrators can still sign in.'},
    'DESACTIVADO':{ca:'DESACTIVAT',en:'OFF'},
    'ACTIVADO':{ca:'ACTIVAT',en:'ON'},
    'Mostrar pantalla de mantenimiento':{ca:'Mostra la pantalla de manteniment',en:'Show maintenance screen'},
    'El cambio se aplica sin desplegar una nueva versión.':{ca:"El canvi s'aplica sense desplegar una versió nova.",en:'The change applies without deploying a new version.'},
    'Mensaje para los clientes':{ca:'Missatge per als clients',en:'Message for clients'},
    'Guardar configuración':{ca:'Desar la configuració',en:'Save settings'},
    'Usuarios y permisos':{ca:'Usuaris i permisos',en:'Users and permissions'},
    'Solo visible para administradores. Aquí puedes definir Administrador, Personal interno o Cliente.':{ca:"Només visible per a administradors. Aquí pots definir Administrador, Personal intern o Client.",en:'Visible to administrators only. Here you can set Administrator, Internal staff or Client.'},
    'Usuario':{ca:'Usuari',en:'User'},
    'Tipo de cuenta':{ca:'Tipus de compte',en:'Account type'},
    'Clientes asignados':{ca:'Clients assignats',en:'Assigned clients'},
    'Todavía no hay usuarios.':{ca:'Encara no hi ha usuaris.',en:'There are no users yet.'},
    'Cargando usuarios…':{ca:'Carregant usuaris…',en:'Loading users…'},
    'No se pudieron cargar usuarios y permisos.':{ca:'No s’han pogut carregar els usuaris i permisos.',en:'Users and permissions could not be loaded.'},
    'Administrador':{ca:'Administrador',en:'Administrator'},
    'Personal interno':{ca:'Personal intern',en:'Internal staff'},
    'Tú':{ca:'Tu',en:'You'},
    'Sin correo':{ca:'Sense correu',en:'No email'},
    'Acceso interno · todos':{ca:'Accés intern · tots',en:'Internal access · all'},
    'Sin cliente asignado':{ca:'Sense client assignat',en:'No client assigned'},
    'Quitar acceso':{ca:"Treure l'accés",en:'Remove access'},
    '+ Asignar cliente…':{ca:'+ Assignar client…',en:'+ Assign client…'},
    'Pendiente':{ca:'Pendent',en:'Pending'},
    'Activo':{ca:'Actiu',en:'Active'},
    'Desactivado':{ca:'Desactivat',en:'Disabled'},
    'Asignar cliente para aprobar':{ca:'Assigna un client per aprovar',en:'Assign a client to approve'},
    'Restablecer acceso':{ca:"Restablir l'accés",en:'Reset access'},

    'Por qué importa':{ca:'Per què importa',en:'Why it matters'},
    'Qué conviene revisar':{ca:'Què convé revisar',en:'What should be reviewed'},
    'Ver datos y cálculo':{ca:'Veure dades i càlcul',en:'View data and calculation'},
    'Qué cambio se ha detectado:':{ca:"Quin canvi s'ha detectat:",en:'Detected change:'},
    'Criterio de revisión:':{ca:'Criteri de revisió:',en:'Review criterion:'},
    'Trazabilidad:':{ca:'Traçabilitat:',en:'Traceability:'},
    'Resumen':{ca:'Resum',en:'Summary'},
    'Costes detectados':{ca:'Costos detectats',en:'Detected costs'},
    'Excesos y reactiva registrados':{ca:'Excessos i reactiva registrats',en:'Recorded excess power and reactive energy'},
    'Potencia a revisar':{ca:'Potència a revisar',en:'Power to review'},
    'Consumo diario':{ca:'Consum diari',en:'Daily consumption'},
    'Lecturas a comprobar':{ca:'Lectures per comprovar',en:'Readings to check'},
    'Avisos':{ca:'Avisos',en:'Notices'},
    'Cambios de consumo':{ca:'Canvis de consum',en:'Consumption changes'},
    'Factura':{ca:'Factura',en:'Invoice'},
    'Periodo facturado':{ca:'Període facturat',en:'Billed period'},
    'Importe del concepto':{ca:'Import del concepte',en:'Item amount'},
    'Facturas con exceso':{ca:'Factures amb excés',en:'Invoices with excess'},
    'Máximo exceso':{ca:'Excés màxim',en:'Maximum excess'},
    'Coste registrado':{ca:'Cost registrat',en:'Recorded cost'},
    'Facturas con cargo':{ca:'Factures amb càrrec',en:'Invoices with charge'},
    'Reactiva registrada':{ca:'Reactiva registrada',en:'Recorded reactive energy'},
    'Máximo por factura':{ca:'Màxim per factura',en:'Maximum per invoice'},
    'Contratada':{ca:'Contractada',en:'Contracted'},
    'Máximo observado':{ca:'Màxim observat',en:'Observed maximum'},
    'Utilización máxima':{ca:'Utilització màxima',en:'Maximum utilisation'},
    'Facturas comparadas':{ca:'Factures comparades',en:'Invoices compared'},
    'Grupo':{ca:'Grup',en:'Group'},
    'Días':{ca:'Dies',en:'Days'},
    'Consumo':{ca:'Consum',en:'Consumption'},
    'Referencia':{ca:'Referència',en:'Reference'},
    'Reciente':{ca:'Recent',en:'Recent'},
    'Ver detalle técnico':{ca:'Veure detall tècnic',en:'View technical detail'},

    'Alpha de análisis energético de suministros eléctricos':{ca:"Alpha d'anàlisi energètica de subministraments elèctrics",en:'Alpha energy analysis for electricity supply points'}
  };


  Object.assign(CATALOG,{
    'BT Energía · Asesor Energético Alpha':{ca:'BT Energía · Assessor Energètic Alpha',en:'BT Energía · Energy Advisor Alpha'},

    'Facturas únicas procesadas':{ca:'Factures úniques processades',en:'Unique invoices processed'},
    'Los PDF duplicados no cuentan':{ca:'Els PDF duplicats no compten',en:'Duplicate PDFs are not counted'},
    'Cargar carpeta completa':{ca:'Carregar carpeta completa',en:'Upload full folder'},
    'Exportar informe interno':{ca:'Exportar informe intern',en:'Export internal report'},
    '▤ Exportar informe interno':{ca:'▤ Exportar informe intern',en:'▤ Export internal report'},
    'Exportar Excel cliente':{ca:'Exportar Excel client',en:'Export client Excel'},
    '▤ Exportar Excel cliente':{ca:'▤ Exportar Excel client',en:'▤ Export client Excel'},
    'Auditar parser':{ca:'Auditar parser',en:'Audit parser'},
    '✓ Auditar parser':{ca:'✓ Auditar parser',en:'✓ Audit parser'},
    'Información':{ca:'Informació',en:'Information'},
    'Más información':{ca:'Més informació',en:'More information'},
    'Análisis terminado':{ca:'Anàlisi acabada',en:'Analysis complete'},
    'Acciones del análisis':{ca:"Accions de l'anàlisi",en:'Analysis actions'},
    'Carpeta leída':{ca:'Carpeta llegida',en:'Folder read'},
    'Carpeta seleccionada':{ca:'Carpeta seleccionada',en:'Folder selected'},
    'Leyendo la carpeta y buscando facturas PDF…':{ca:'Llegint la carpeta i cercant factures PDF…',en:'Reading the folder and looking for PDF invoices…'},
    'La carpeta no contiene facturas PDF.':{ca:'La carpeta no conté factures PDF.',en:'The folder contains no PDF invoices.'},
    'No se ha podido leer la carpeta arrastrada. Prueba con el botón “Cargar carpeta completa”.':{ca:"No s'ha pogut llegir la carpeta arrossegada. Prova amb el botó «Carregar carpeta completa».",en:'The dropped folder could not be read. Try the “Upload full folder” button.'},
    'Este navegador no permite seleccionar una carpeta completa. Usa Chrome o Edge.':{ca:'Aquest navegador no permet seleccionar una carpeta completa. Utilitza Chrome o Edge.',en:'This browser does not allow selecting a full folder. Use Chrome or Edge.'},
    'Selecciona una carpeta y se leerán todos los PDF que contenga, también dentro de subcarpetas.':{ca:"Selecciona una carpeta i es llegiran tots els PDF que contingui, també dins de subcarpetes.",en:'Select a folder and all PDFs inside it, including subfolders, will be read.'},
    'Histórico: iniciando validación y guardado…':{ca:"Històric: iniciant validació i desament…",en:'History: starting validation and save…'},
    'Histórico: no se pudo iniciar el guardado.':{ca:"Històric: no s'ha pogut iniciar el desament.",en:'History: save could not be started.'},
    'Histórico: esperando a que termine la lectura principal…':{ca:"Històric: esperant que acabi la lectura principal…",en:'History: waiting for the main reading process to finish…'},
    'Lectura detenida o incompleta':{ca:'Lectura aturada o incompleta',en:'Reading stopped or incomplete'},
    'Procesando':{ca:'Processant',en:'Processing'},
    'Lote recibido':{ca:'Lot rebut',en:'Batch received'},
    'Factura sin número':{ca:'Factura sense número',en:'Invoice without number'},
    'Revisar diferencias con el histórico':{ca:"Revisar diferències amb l'històric",en:'Review differences against history'},
    'Errores de lectura':{ca:'Errors de lectura',en:'Reading errors'},

    'No hay datos de maestro disponibles en la caché de este navegador.':{ca:"No hi ha dades mestres disponibles a la memòria cau d'aquest navegador.",en:'No master data is available in this browser cache.'},
    'disponibles en la caché local. Fuente principal: Supabase.':{ca:'disponibles a la memòria cau local. Font principal: Supabase.',en:'available in the local cache. Main source: Supabase.'},
    'Sin titular':{ca:'Sense titular',en:'No account holder'},
    'Suministro':{ca:'Subministrament',en:'Supply point'},
    'Localidad pendiente':{ca:'Localitat pendent',en:'Town / city pending'},
    'Tarifa pendiente':{ca:'Tarifa pendent',en:'Tariff pending'},
    'Contrato pendiente':{ca:'Contracte pendent',en:'Contract pending'},
    'Sin NIF/CIF':{ca:'Sense NIF/CIF',en:'No tax ID'},
    'Editar':{ca:'Editar',en:'Edit'},
    '+ Nuevo titular / suministro':{ca:'+ Nou titular / subministrament',en:'+ New account holder / supply point'},
    '+ Nuevo suministro':{ca:'+ Nou subministrament',en:'+ New supply point'},
    'Nuevo titular / suministro':{ca:'Nou titular / subministrament',en:'New account holder / supply point'},
    'Actualización automática desde factura':{ca:'Actualització automàtica des de factura',en:'Automatic update from invoice'},
    'Guardando en la base central…':{ca:'Desant a la base central…',en:'Saving to the central database…'},
    'Suministro actualizado':{ca:'Subministrament actualitzat',en:'Supply point updated'},
    'Cliente/suministro añadido':{ca:'Client/subministrament afegit',en:'Client/supply point added'},
    'Los datos principales están guardados; los alias internos quedan pendientes.':{ca:'Les dades principals estan desades; els àlies interns queden pendents.',en:'The main data is saved; internal aliases remain pending.'},
    'El suministro se guardó en Supabase, pero la caché local estaba desactualizada. Recargando…':{ca:"El subministrament s'ha desat a Supabase, però la memòria cau local estava desactualitzada. Recarregant…",en:'The supply point was saved to Supabase, but the local cache was out of date. Reloading…'},
    'El cambio está guardado en Supabase. Se ha recargado la caché local para evitar inconsistencias.':{ca:"El canvi està desat a Supabase. S'ha recarregat la memòria cau local per evitar inconsistències.",en:'The change is saved in Supabase. The local cache has been reloaded to avoid inconsistencies.'},
    'Maestro enriquecido:':{ca:'Mestre enriquit:',en:'Master data enriched:'},
    'Maestro importado en Supabase:':{ca:'Mestre importat a Supabase:',en:'Master data imported into Supabase:'},
    'ACTIVO':{ca:'ACTIU',en:'ACTIVE'},
    'PENDIENTE':{ca:'PENDENT',en:'PENDING'},
    'GRUPO':{ca:'GRUP',en:'GROUP'},
    'GRUPO CLIENTE':{ca:'GRUP CLIENT',en:'CLIENT GROUP'},

    'Titular':{ca:'Titular',en:'Account holder'},
    'Todos los titulares':{ca:'Tots els titulars',en:'All account holders'},
    'Todos los CUPS':{ca:'Tots els CUPS',en:'All CUPS'},
    'Desde':{ca:'Des de',en:'From'},
    'Hasta':{ca:'Fins a',en:'To'},
    'Excel cliente':{ca:'Excel client',en:'Client Excel'},
    '▤ Excel cliente':{ca:'▤ Excel client',en:'▤ Client Excel'},
    'Cargando histórico…':{ca:"Carregant l'històric…",en:'Loading history…'},
    'Generando Excel de la selección...':{ca:"Generant l'Excel de la selecció...",en:'Generating Excel for the selection...'},
    'No se ha cargado el exportador. Recarga la página.':{ca:"No s'ha carregat l'exportador. Recarrega la pàgina.",en:'The exporter has not loaded. Reload the page.'},
    'No se pudo generar el Excel.':{ca:"No s'ha pogut generar l'Excel.",en:'The Excel file could not be generated.'},
    'Escribe un nombre de cliente y selecciona una coincidencia.':{ca:'Escriu un nom de client i selecciona una coincidència.',en:'Type a client name and select a match.'},
    'Escribe para buscar cliente':{ca:'Escriu per cercar un client',en:'Type to search for a client'},
    'Abrir lista de clientes':{ca:'Obrir la llista de clients',en:'Open client list'},
    'Abrir lista de titulares':{ca:'Obrir la llista de titulars',en:'Open account holder list'},
    'Abrir lista de CUPS':{ca:'Obrir la llista de CUPS',en:'Open CUPS list'},
    'Abrir lista':{ca:'Obrir la llista',en:'Open list'},
    'Todos los titulares · escribe para buscar':{ca:'Tots els titulars · escriu per cercar',en:'All account holders · type to search'},
    'Todos los CUPS · escribe para buscar':{ca:'Tots els CUPS · escriu per cercar',en:'All CUPS · type to search'},
    'No hay una coincidencia única. Sigue escribiendo o selecciona un titular de la lista.':{ca:'No hi ha una coincidència única. Continua escrivint o selecciona un titular de la llista.',en:'There is no unique match. Keep typing or select an account holder from the list.'},
    'No hay una coincidencia única. Busca por CUPS, nombre, dirección o localidad.':{ca:'No hi ha una coincidència única. Cerca per CUPS, nom, adreça o localitat.',en:'There is no unique match. Search by CUPS, name, address or town/city.'},
    'Facturación bimestral.':{ca:'Facturació bimestral.',en:'Bimonthly billing.'},
    'Facturación con cadencia irregular.':{ca:'Facturació amb cadència irregular.',en:'Irregular billing cadence.'},
    'Cada punto representa el periodo real de la factura. No se reparten ni se inventan consumos o importes mensuales. El detalle de cada punto incluye el equivalente diario para comparar periodos de distinta duración.':{ca:"Cada punt representa el període real de la factura. No es reparteixen ni s'inventen consums o imports mensuals. El detall de cada punt inclou l'equivalent diari per comparar períodes de durada diferent.",en:'Each point represents the actual invoice period. Consumption and amounts are neither spread nor invented monthly. Each point includes the daily equivalent to compare periods of different lengths.'},
    'El intervalo supera 100 años. Revisa las fechas.':{ca:"L'interval supera els 100 anys. Revisa les dates.",en:'The range exceeds 100 years. Check the dates.'},
    'Hay un mes con datos incompletos.':{ca:'Hi ha un mes amb dades incompletes.',en:'One month has incomplete data.'},
    'La gráfica deja un hueco para no mostrar una subida o bajada falsa.':{ca:'La gràfica deixa un buit per no mostrar una pujada o baixada falsa.',en:'The chart leaves a gap to avoid showing a false increase or decrease.'},
    'Falta información en algún mes.':{ca:'Falta informació en algun mes.',en:'Information is missing for at least one month.'},
    'Ese periodo no se usa para comparar la evolución.':{ca:"Aquest període no s'utilitza per comparar l'evolució.",en:'That period is not used to compare the trend.'},
    'No hay meses con cobertura suficiente para comparar.':{ca:'No hi ha mesos amb prou cobertura per comparar.',en:'There are no months with enough coverage for comparison.'},
    'Consumo registrado por mes':{ca:'Consum registrat per mes',en:'Consumption recorded by month'},
    'Gasto registrado por mes':{ca:'Despesa registrada per mes',en:'Spend recorded by month'},
    'Excedentes compensados por mes':{ca:'Excedents compensats per mes',en:'Compensated surplus by month'},
    'Compensación económica por mes':{ca:'Compensació econòmica per mes',en:'Financial compensation by month'},
    'Evolución mensual':{ca:'Evolució mensual',en:'Monthly trend'},
    'Evolución del coste medio en euros por kilovatio hora':{ca:'Evolució del cost mitjà en euros per quilowatt hora',en:'Average cost trend in euros per kilowatt-hour'},
    'Sin potencia registrada':{ca:'Sense potència registrada',en:'No recorded power'},
    'Cambio de tarifa observado':{ca:'Canvi de tarifa observat',en:'Observed tariff change'},
    'Cambio de potencia observado':{ca:'Canvi de potència observat',en:'Observed power change'},
    'Cambio de tarifa':{ca:'Canvi de tarifa',en:'Tariff change'},
    'Inicio del periodo posterior':{ca:'Inici del període posterior',en:'Start of the following period'},
    'Concepto':{ca:'Concepte',en:'Item'},
    'Antes':{ca:'Abans',en:'Before'},
    'Después':{ca:'Després',en:'After'},
    'Diferencia':{ca:'Diferència',en:'Difference'},
    'Sin detalle P1-P6 de energía.':{ca:'Sense detall P1-P6 d’energia.',en:'No P1-P6 energy detail.'},
    'Sin detalle de potencia.':{ca:'Sense detall de potència.',en:'No power detail.'},
    'Sin detalle de compensación por excedentes.':{ca:"Sense detall de compensació d'excedents.",en:'No surplus compensation detail.'},
    'Sin conceptos adicionales.':{ca:'Sense conceptes addicionals.',en:'No additional items.'},
    'Excesos':{ca:'Excessos',en:'Excess power'},
    'Compensación':{ca:'Compensació',en:'Compensation'},
    'Bono social':{ca:'Bo social',en:'Social tariff charge'},
    'Alquiler contador':{ca:'Lloguer de comptador',en:'Meter rental'},
    'Derechos distribuidora':{ca:'Drets de distribuïdora',en:'Distributor charges'},
    'Impuesto electricidad':{ca:"Impost d'electricitat",en:'Electricity tax'},
    'Otros':{ca:'Altres',en:'Other'},
    'Lectura:':{ca:'Lectura:',en:'Reading:'},
    'Energía por periodos':{ca:'Energia per períodes',en:'Energy by period'},
    'Potencia y maxímetros':{ca:'Potència i maxímetres',en:'Power and maximum demand'},
    'Compensación de excedentes':{ca:"Compensació d'excedents",en:'Surplus compensation'},
    'Otros conceptos':{ca:'Altres conceptes',en:'Other items'},
    'Recomendaciones':{ca:'Recomanacions',en:'Recommendations'},
    'No se pudieron calcular las propuestas. El histórico sigue disponible.':{ca:"No s'han pogut calcular les propostes. L'històric continua disponible.",en:'The recommendations could not be calculated. History remains available.'},
    'Varias':{ca:'Diverses',en:'Several'},
    'Periodos guardados':{ca:'Períodes desats',en:'Saved periods'},
    'Consumo acumulado':{ca:'Consum acumulat',en:'Cumulative consumption'},
    'Gasto acumulado':{ca:'Despesa acumulada',en:'Cumulative spend'},
    'Coste total medio':{ca:'Cost total mitjà',en:'Average total cost'},
    'Excedentes compensados':{ca:'Excedents compensats',en:'Compensated surplus'},
    'Detalle parcial':{ca:'Detall parcial',en:'Partial detail'},
    'Compensación acumulada':{ca:'Compensació acumulada',en:'Cumulative compensation'},
    'Excedentes y compensación no se agregan entre titulares distintos.':{ca:"Els excedents i la compensació no s'agreguen entre titulars diferents.",en:'Surplus and compensation are not aggregated across different account holders.'},
    'Selecciona un titular o un CUPS para ver estas gráficas sin mezclar suministros de titulares diferentes.':{ca:'Selecciona un titular o un CUPS per veure aquestes gràfiques sense barrejar subministraments de titulars diferents.',en:'Select an account holder or a CUPS to view these charts without mixing supply points from different account holders.'},
    'Tarifa(s) más reciente(s)':{ca:'Tarifa(es) més recent(s)',en:'Most recent tariff(s)'},
    'Evolución del consumo':{ca:'Evolució del consum',en:'Consumption trend'},
    'Evolución del gasto':{ca:'Evolució de la despesa',en:'Spend trend'},
    'Evolución del coste medio':{ca:'Evolució del cost mitjà',en:'Average cost trend'},
    'Cronología':{ca:'Cronologia',en:'Timeline'},
    'Periodos históricos':{ca:'Períodes històrics',en:'Historical periods'},
    'Periodos históricos. Desplazamiento vertical y horizontal':{ca:'Períodes històrics. Desplaçament vertical i horitzontal',en:'Historical periods. Vertical and horizontal scrolling'},
    'Otros/recargos €':{ca:'Altres/recàrrecs €',en:'Other/surcharges €'},
    'No hay periodos históricos para la selección actual.':{ca:'No hi ha períodes històrics per a la selecció actual.',en:'There are no historical periods for the current selection.'},
    'Cambios detectados':{ca:'Canvis detectats',en:'Detected changes'},
    'Tarifa y potencia':{ca:'Tarifa i potència',en:'Tariff and power'},
    'No hay ningún cliente accesible para esta cuenta.':{ca:'No hi ha cap client accessible per a aquest compte.',en:'There are no clients accessible to this account.'},

    'Diagnóstico energético':{ca:'Diagnòstic energètic',en:'Energy diagnosis'},
    'Qué merece atención':{ca:'Què mereix atenció',en:'What needs attention'},
    'Te mostramos solo los puntos que conviene revisar. No hacemos una propuesta económica ni calculamos ahorros automáticamente.':{ca:"Mostram només els punts que convé revisar. No feim una proposta econòmica ni calculam estalvis automàticament.",en:'We only show the points worth reviewing. We do not make an economic proposal or calculate savings automatically.'},
    'La consulta de Análisis ha tardado demasiado. Puedes reintentar o seleccionar un cliente.':{ca:'La consulta d’Anàlisi ha trigat massa. Pots tornar-ho a provar o seleccionar un client.',en:'The Analysis query took too long. Retry or select a customer.'},
    'No se ha podido cargar el análisis completo. Puedes reintentar.':{ca:'No s’ha pogut carregar l’anàlisi completa. Pots tornar-ho a provar.',en:'The full analysis could not be loaded. You can retry.'},
    'Reintentar':{ca:'Torna-ho a provar',en:'Retry'},
    'Cargando análisis…':{ca:"Carregant l'anàlisi…",en:'Loading analysis…'},
    'Qué merece atención y por qué conviene revisarlo.':{ca:'Què mereix atenció i per què convé revisar-ho.',en:'What needs attention and why it is worth reviewing.'},
    'Estás pagando penalizaciones por superar la potencia contratada':{ca:'Estàs pagant penalitzacions per superar la potència contractada',en:'You are paying charges for exceeding contracted power'},
    'Hemos detectado cargos por exceso de potencia.':{ca:"Hem detectat càrrecs per excés de potència.",en:'We detected excess-power charges.'},
    'Conviene revisar cuándo se producen los picos.':{ca:'Convé revisar quan es produeixen els pics.',en:'It is worth reviewing when the peaks occur.'},
    'Estás pagando un coste adicional por energía reactiva':{ca:'Estàs pagant un cost addicional per energia reactiva',en:'You are paying an additional reactive-energy cost'},
    'Hemos detectado cargos por energía reactiva.':{ca:'Hem detectat càrrecs per energia reactiva.',en:'We detected reactive-energy charges.'},
    'Conviene revisar su origen y la compensación existente.':{ca:"Convé revisar-ne l'origen i la compensació existent.",en:'It is worth reviewing its cause and the existing compensation.'},
    'La potencia contratada podría estar por encima del uso observado':{ca:'La potència contractada podria estar per sobre de l’ús observat',en:'Contracted power may be above observed use'},
    'La demanda registrada se ha mantenido baja respecto a la potencia contratada.':{ca:'La demanda registrada s’ha mantingut baixa respecte de la potència contractada.',en:'Recorded demand has remained low compared with contracted power.'},
    'Conviene revisar el histórico completo antes de plantear cambios.':{ca:"Convé revisar l'històric complet abans de plantejar canvis.",en:'It is worth reviewing the full history before considering changes.'},
    'Faltan datos fiables de consumo en algunas facturas':{ca:'Falten dades fiables de consum en algunes factures',en:'Reliable consumption data is missing from some invoices'},
    'Hay periodos cuyo consumo no debe interpretarse todavía como real.':{ca:'Hi ha períodes el consum dels quals encara no s’ha d’interpretar com a real.',en:'Some periods should not yet be interpreted as actual consumption.'},
    'Conviene revisar las lecturas antes de sacar conclusiones.':{ca:'Convé revisar les lectures abans de treure conclusions.',en:'It is worth reviewing the readings before drawing conclusions.'},
    'El consumo ha cambiado de forma importante':{ca:'El consum ha canviat de manera important',en:'Consumption has changed significantly'},
    'Los últimos periodos se alejan claramente del comportamiento anterior.':{ca:'Els darrers períodes s’allunyen clarament del comportament anterior.',en:'The latest periods differ clearly from previous behaviour.'},
    'Conviene confirmar qué ha cambiado en el uso del suministro.':{ca:"Convé confirmar què ha canviat en l'ús del subministrament.",en:'It is worth confirming what changed in the use of the supply point.'},
    'Hemos detectado un comportamiento que conviene revisar.':{ca:'Hem detectat un comportament que convé revisar.',en:'We detected behaviour worth reviewing.'},
    'Conviene revisar el suministro con más detalle.':{ca:'Convé revisar el subministrament amb més detall.',en:'It is worth reviewing the supply point in more detail.'},
    'Estudiar':{ca:'Estudiar',en:'Study'},
    'Revisar datos':{ca:'Revisar dades',en:'Review data'},
    'Qué conviene revisar:':{ca:'Què convé revisar:',en:'What should be reviewed:'},
    'Suministros activos':{ca:'Subministraments actius',en:'Active supply points'},
    'puntos incluidos en el diagnóstico actual':{ca:'punts inclosos en el diagnòstic actual',en:'points included in the current diagnosis'},
    'Facturas revisadas':{ca:'Factures revisades',en:'Reviewed invoices'},
    'registros históricos validados':{ca:'registres històrics validats',en:'validated historical records'},
    'Revisar primero':{ca:'Revisar primer',en:'Review first'},
    'Son cargos que ya aparecen en las facturas. Aquí solo señalamos dónde merece la pena mirar.':{ca:'Són càrrecs que ja apareixen a les factures. Aquí només assenyalam on convé mirar.',en:'These are charges already appearing on invoices. We only point out where it is worth looking.'},
    'También conviene revisar':{ca:'També convé revisar',en:'Also worth reviewing'},
    'Cambios, lecturas o patrones que merecen comprobación antes de sacar conclusiones.':{ca:'Canvis, lectures o patrons que convé comprovar abans de treure conclusions.',en:'Changes, readings or patterns worth checking before drawing conclusions.'},
    '¿Quieres que revisemos alguno de estos puntos?':{ca:'Vols que revisem algun d’aquests punts?',en:'Would you like us to review any of these points?'},
    'Llámanos y estudiaremos el caso contigo antes de plantear cualquier cambio.':{ca:'Crida’ns i estudiarem el cas amb tu abans de plantejar cap canvi.',en:'Call us and we will review the case with you before considering any change.'},
    'Escríbenos o llámanos y revisaremos tu caso contigo.':{ca:'Escriu-nos o crida’ns i revisarem el teu cas amb tu.',en:'Message or call us and we’ll review your case with you.'},
    'Llamar':{ca:'Cridar',en:'Call'},
    'Preparando análisis…':{ca:"Preparant l'anàlisi…",en:'Preparing analysis…'},
    'No se ha podido preparar el análisis. El histórico sigue disponible.':{ca:"No s'ha pogut preparar l'anàlisi. L'històric continua disponible.",en:'The analysis could not be prepared. History remains available.'},
    'No hay ningún cliente asignado a esta cuenta.':{ca:'No hi ha cap client assignat a aquest compte.',en:'There is no client assigned to this account.'},

    'Seguimiento interno':{ca:'Seguiment intern',en:'Internal follow-up'},
    'Alertas en seguimiento':{ca:'Alertes en seguiment',en:'Tracked alerts'},
    'Aquí guardamos solo los puntos que ELECTRICA BT ha decidido revisar. El análisis detecta; esta pantalla sirve para no perder el seguimiento.':{ca:"Aquí guardam només els punts que ELECTRICA BT ha decidit revisar. L'anàlisi detecta; aquesta pantalla serveix per no perdre'n el seguiment.",en:'Here we keep only the points ELECTRICA BT has decided to review. Analysis detects them; this screen is for tracking them.'},
    'Pendientes y en revisión':{ca:'Pendents i en revisió',en:'Pending and under review'},
    'Pendientes':{ca:'Pendents',en:'Pending'},
    'En revisión':{ca:'En revisió',en:'Under review'},
    'Resueltas':{ca:'Resoltes',en:'Resolved'},
    'Descartadas':{ca:'Descartades',en:'Dismissed'},
    'Todas':{ca:'Totes',en:'All'},
    'Cargando alertas…':{ca:'Carregant alertes…',en:'Loading alerts…'},
    'Seguimiento interno de los puntos que hemos decidido revisar.':{ca:'Seguiment intern dels punts que hem decidit revisar.',en:'Internal follow-up of the points we have decided to review.'},
    'Trabajo pendiente':{ca:'Feina pendent',en:'Pending work'},
    'Prioridad alta':{ca:'Prioritat alta',en:'High priority'},
    'Prioridad media':{ca:'Prioritat mitjana',en:'Medium priority'},
    'Prioridad normal':{ca:'Prioritat normal',en:'Normal priority'},
    'Resuelta':{ca:'Resolta',en:'Resolved'},
    'Descartada':{ca:'Descartada',en:'Dismissed'},
    'Pendiente de revisar.':{ca:'Pendent de revisar.',en:'Pending review.'},
    'Seguimiento':{ca:'Seguiment',en:'Follow-up'},
    'Cerradas':{ca:'Tancades',en:'Closed'},
    'todavía sin revisar':{ca:'encara sense revisar',en:'not yet reviewed'},
    'casos que ya estamos estudiando':{ca:'casos que ja estam estudiant',en:'cases already being reviewed'},
    'resueltas o descartadas':{ca:'resoltes o descartades',en:'resolved or dismissed'},
    'alertas guardadas para este cliente':{ca:'alertes desades per a aquest client',en:'alerts saved for this client'},
    'Bandeja interna':{ca:'Safata interna',en:'Internal queue'},
    'Qué tenemos pendiente':{ca:'Què tenim pendent',en:'What is pending'},
    'Las alertas aparecen aquí solo cuando alguien de ELECTRICA BT decide seguirlas desde la pantalla de Análisis. No se crean presupuestos ni cifras de ahorro automáticamente.':{ca:"Les alertes apareixen aquí només quan algú d'ELECTRICA BT decideix seguir-les des de la pantalla d'Anàlisi. No es creen pressupostos ni xifres d'estalvi automàticament.",en:'Alerts appear here only when someone at ELECTRICA BT decides to track them from the Analysis screen. No quotes or savings figures are created automatically.'},
    'No se pudo identificar':{ca:"No s'ha pogut identificar",en:'Could not identify'},
    'En Alertas ✓':{ca:'A Alertes ✓',en:'In Alerts ✓'},
    'Añadiendo…':{ca:'Afegint…',en:'Adding…'},
    'Añadir a Alertas':{ca:'Afegir a Alertes',en:'Add to Alerts'},

    'Portal de cliente':{ca:'Portal de client',en:'Client portal'},
    'Consulta únicamente la información energética asignada a tu cuenta.':{ca:'Consulta únicament la informació energètica assignada al teu compte.',en:'View only the energy information assigned to your account.'},
    'Acceso cliente':{ca:'Accés client',en:'Client access'},
    'Tu solicitud está pendiente de activación. BT Energía te avisará cuando puedas entrar.':{ca:"La teva sol·licitud està pendent d'activació. BT Energía t'avisarà quan puguis entrar.",en:'Your request is pending activation. BT Energía will notify you when you can sign in.'},
    'Tu cuenta está desactivada. Contacta con el administrador.':{ca:'El teu compte està desactivat. Contacta amb l’administrador.',en:'Your account is disabled. Contact the administrator.'},
    'Acceso interno · todos':{ca:'Accés intern · tots',en:'Internal access · all'},
    'Sin cliente asignado':{ca:'Sense client assignat',en:'No client assigned'},
    '+ Asignar cliente…':{ca:'+ Assignar client…',en:'+ Assign client…'},
    'Asignar cliente para aprobar':{ca:'Assigna un client per aprovar',en:'Assign a client to approve'},
    'Restablecer acceso':{ca:"Restablir l'accés",en:'Reset access'},
    'Te hemos enviado un enlace para crear una nueva contraseña. Revisa también la carpeta de spam.':{ca:"T'hem enviat un enllaç per crear una contrasenya nova. Revisa també la carpeta de correu brossa.",en:'We sent you a link to create a new password. Please also check your spam folder.'},
    'Guardando nueva contraseña…':{ca:'Desant la contrasenya nova…',en:'Saving new password…'},
    'Contraseña actualizada. Ya puedes iniciar sesión.':{ca:'Contrasenya actualitzada. Ja pots iniciar sessió.',en:'Password updated. You can now sign in.'},
    'Aprueba solicitudes vinculando cada cuenta con su cliente y gestiona los accesos.':{ca:'Aprova sol·licituds vinculant cada compte amb el seu client i gestiona els accessos.',en:'Approve requests by linking each account to its client and manage access.'},

    'Gestión central':{ca:'Gestió central',en:'Central management'},
    'Buscar cliente…':{ca:'Cercar client…',en:'Search client…'},
    'Buscar titular, NIF/CIF o cliente…':{ca:'Cercar titular, NIF/CIF o client…',en:'Search account holder, tax ID or client…'},
    'Buscar CUPS, cliente o dirección…':{ca:'Cercar CUPS, client o adreça…',en:'Search CUPS, client or address…'},
    'Cliente sin identificar':{ca:'Client sense identificar',en:'Unidentified client'},
    'Titular sin identificar':{ca:'Titular sense identificar',en:'Unidentified account holder'},
    'Eliminar definitivamente':{ca:'Eliminar definitivament',en:'Delete permanently'},
    'Con datos: no se puede borrar':{ca:'Amb dades: no es pot eliminar',en:'Has data: cannot be deleted'},
    'Con histórico: no se puede borrar':{ca:"Amb històric: no es pot eliminar",en:'Has history: cannot be deleted'},
    'Aplicar titular de última factura':{ca:'Aplicar titular de la darrera factura',en:'Apply account holder from latest invoice'},
    'Titular coherente con la última factura válida':{ca:'Titular coherent amb la darrera factura vàlida',en:'Account holder matches the latest valid invoice'},
    'Titular pendiente de revisión: falta identificación fiscal en el maestro o en la última factura.':{ca:'Titular pendent de revisió: falta identificació fiscal al mestre o a la darrera factura.',en:'Account holder pending review: tax identification is missing from the master data or latest invoice.'},
    'Supabase no está disponible.':{ca:'Supabase no està disponible.',en:'Supabase is not available.'},
    'Operación rechazada.':{ca:'Operació rebutjada.',en:'Operation rejected.'},
    'Actualizando titular…':{ca:'Actualitzant titular…',en:'Updating account holder…'},
    'Titular actualizado. El histórico anterior permanece intacto.':{ca:"Titular actualitzat. L'històric anterior es manté intacte.",en:'Account holder updated. Previous history remains unchanged.'},
    'Cambio de titular aplicado. El titular anterior ya no tiene CUPS activos; puede archivarse cuando corresponda.':{ca:"Canvi de titular aplicat. El titular anterior ja no té CUPS actius; es pot arxivar quan correspongui.",en:'Account holder change applied. The previous account holder no longer has active CUPS and can be archived when appropriate.'},
    'Cambio de titular aplicado y trazado en el histórico.':{ca:"Canvi de titular aplicat i traçat a l'històric.",en:'Account holder change applied and traced in history.'},
    'Solo un administrador puede archivar suministros.':{ca:'Només un administrador pot arxivar subministraments.',en:'Only an administrator can archive supply points.'},
    'Archivar este suministro conservando todo su histórico':{ca:"Arxivar aquest subministrament conservant tot l'històric",en:'Archive this supply point while keeping all its history'},
    'Suministro (opcional)':{ca:'Subministrament (opcional)',en:'Supply (optional)'},
    'Nombre, alias de cliente, CUPS o alias de suministro':{ca:'Nom, àlies de client, CUPS o àlies de subministrament',en:'Name, customer alias, CUPS or supply alias'},
    'Busca por nombre, alias de cliente, CUPS o alias de suministro.':{ca:'Cerca per nom, àlies de client, CUPS o àlies de subministrament.',en:'Search by name, customer alias, CUPS or supply alias.'},
    'Suministros encontrados':{ca:'Subministraments trobats',en:'Matching supplies'},
    'Elige un suministro para cargar su última factura válida.':{ca:'Tria un subministrament per carregar-ne la darrera factura vàlida.',en:'Choose a supply to load its latest valid bill.'},
    'Elige un suministro o escribe más para acotar.':{ca:'Tria un subministrament o escriu més per acotar la cerca.',en:'Choose a supply or type more to narrow the results.'},
    'Sin coincidencias en el maestro cargado. También puedes escribir un CUPS completo.':{ca:'Cap coincidència al registre carregat. També pots escriure un CUPS complet.',en:'No matches in the loaded directory. You can also enter a full CUPS.'},
    'La gestión central todavía se está cargando. Inténtalo de nuevo en un instante.':{ca:"La gestió central encara s'està carregant. Torna-ho a provar d'aquí un moment.",en:'Central management is still loading. Try again in a moment.'},
    'Eliminar':{ca:'Eliminar',en:'Delete'},
    'Nombre legal del titular:':{ca:'Nom legal del titular:',en:'Legal account-holder name:'},
    'NIF/CIF del titular:':{ca:'NIF/CIF del titular:',en:'Account-holder tax ID:'},
    'ELIMINAR':{ca:'ELIMINAR',en:'DELETE'},

    'Uso de base de datos respecto a la referencia de 500 MB':{ca:'Ús de la base de dades respecte de la referència de 500 MB',en:'Database usage against the 500 MB reference'},
    'Conexión con la base de datos no disponible.':{ca:'Connexió amb la base de dades no disponible.',en:'Database connection unavailable.'},
    'No se pudo consultar el uso de base de datos':{ca:"No s'ha pogut consultar l'ús de la base de dades",en:'Database usage could not be queried'},

    'Seguimiento de alertas':{ca:"Seguiment d'alertes",en:'Alert tracking'}
  });


  Object.assign(CATALOG,{
    'Factura no compatible todavía':{ca:'Factura encara no compatible',en:'Invoice not yet supported'},
    'No se pudo leer la primera página escaneada de esta posible factura FENIE':{ca:"No s'ha pogut llegir la primera pàgina escanejada d'aquesta possible factura FENIE",en:'The scanned first page of this possible FENIE invoice could not be read'},
    'La primera página se ha leído por OCR, pero el formato FENIE no se ha podido validar':{ca:"La primera pàgina s'ha llegit per OCR, però el format FENIE no s'ha pogut validar",en:'The first page was read by OCR, but the FENIE format could not be validated'},
    'Posible refacturación: mismo CUPS, periodo y consumo, pero no se puede determinar con seguridad cuál es posterior. Revisar antes de consolidar.':{ca:'Possible refacturació: mateix CUPS, període i consum, però no es pot determinar amb seguretat quina és posterior. Revisar abans de consolidar.',en:'Possible rebilling: same CUPS, period and consumption, but it is not possible to determine safely which invoice is later. Review before consolidating.'},
    'Posible refacturación: revisar antes de consolidar.':{ca:'Possible refacturació: revisar abans de consolidar.',en:'Possible rebilling: review before consolidating.'},
    'Motivo del error:':{ca:"Motiu de l'error:",en:'Error reason:'},
    'Por identificar':{ca:'Per identificar',en:'To be identified'},

    'Has pagado una penalización por superar la potencia contratada':{ca:'Has pagat una penalització per superar la potència contractada',en:'You paid a charge for exceeding contracted power'},
    'Es un coste adicional. Antes de cambiar la potencia conviene saber si los picos son puntuales o se repiten por el funcionamiento habitual del suministro.':{ca:'És un cost addicional. Abans de canviar la potència convé saber si els pics són puntuals o es repeteixen pel funcionament habitual del subministrament.',en:'This is an additional cost. Before changing contracted power, it is worth checking whether the peaks are isolated or part of the normal operation of the supply point.'},
    'Revisar cuándo se producen los picos y si responden al funcionamiento habitual del suministro.':{ca:'Revisar quan es produeixen els pics i si responen al funcionament habitual del subministrament.',en:'Review when the peaks occur and whether they reflect the normal operation of the supply point.'},
    'Conviene revisarlo':{ca:'Convé revisar-ho',en:'Worth reviewing'},
    'Ha aparecido un coste adicional por energía reactiva':{ca:'Ha aparegut un cost addicional per energia reactiva',en:'An additional reactive-energy cost has appeared'},
    'La energía reactiva puede generar cargos que no aportan consumo útil. Si se repite, merece revisar la instalación y la compensación existente.':{ca:"L'energia reactiva pot generar càrrecs que no aporten consum útil. Si es repeteix, convé revisar la instal·lació i la compensació existent.",en:'Reactive energy can generate charges without providing useful consumption. If it repeats, the installation and existing compensation are worth reviewing.'},
    'Comprobar el origen de la reactiva y el estado de la compensación antes de proponer equipos o cambios.':{ca:"Comprovar l'origen de la reactiva i l'estat de la compensació abans de proposar equips o canvis.",en:'Check the source of the reactive energy and the condition of the compensation before proposing equipment or changes.'},
    'Podrías tener más potencia contratada de la que necesitas':{ca:'Podries tenir més potència contractada de la que necessites',en:'You may have more contracted power than you need'},
    'Si este patrón se mantiene durante un ciclo completo, conviene revisar si la potencia contratada está ajustada al uso real.':{ca:"Si aquest patró es manté durant un cicle complet, convé revisar si la potència contractada s'ajusta a l'ús real.",en:'If this pattern continues over a full cycle, it is worth reviewing whether contracted power matches actual use.'},
    'Revisar un año completo y la estacionalidad antes de plantear cualquier cambio de potencia.':{ca:"Revisar un any complet i l'estacionalitat abans de plantejar qualsevol canvi de potència.",en:'Review a full year and seasonality before considering any power change.'},
    'Requiere revisión técnica':{ca:'Requereix revisió tècnica',en:'Technical review required'},
    'Este suministro aparece sin consumo pero sigue teniendo costes':{ca:'Aquest subministrament apareix sense consum però continua tenint costos',en:'This supply point shows no consumption but still has costs'},
    'Puede ser un suministro sin uso, estacional o necesario para algún servicio que no vemos en la factura.':{ca:'Pot ser un subministrament sense ús, estacional o necessari per a algun servei que no veim a la factura.',en:'It may be an unused or seasonal supply point, or one needed for a service that is not visible on the invoice.'},
    'Confirmar para qué se utiliza antes de plantear una baja o cualquier cambio de potencia.':{ca:"Confirmar per a què s'utilitza abans de plantejar una baixa o qualsevol canvi de potència.",en:'Confirm what it is used for before considering disconnection or any power change.'},
    'Conviene comprobarlo':{ca:'Convé comprovar-ho',en:'Worth checking'},
    'Sin una lectura fiable podríamos confundir una falta de datos con una bajada real de consumo.':{ca:'Sense una lectura fiable podríem confondre una manca de dades amb una baixada real de consum.',en:'Without a reliable reading, missing data could be confused with a real drop in consumption.'},
    'Revisar las lecturas de distribuidora o comercializadora antes de usar estos periodos para tomar decisiones.':{ca:'Revisar les lectures de distribuïdora o comercialitzadora abans d’utilitzar aquests períodes per prendre decisions.',en:'Review distributor or retailer readings before using these periods to make decisions.'},
    'No sacar conclusiones aún':{ca:'Encara no treure conclusions',en:'Do not draw conclusions yet'},
    'Puede deberse a más actividad, horarios, climatización, nuevos equipos o un cambio de uso. Merece revisar qué ha cambiado.':{ca:'Pot ser degut a més activitat, horaris, climatització, equips nous o un canvi d’ús. Convé revisar què ha canviat.',en:'It may be due to more activity, schedules, climate control, new equipment or a change of use. It is worth reviewing what changed.'},
    'Puede deberse a menos actividad, cambios de horario, cierre parcial o un cambio de uso. Conviene confirmar la causa antes de sacar conclusiones.':{ca:'Pot ser degut a menys activitat, canvis d’horari, tancament parcial o un canvi d’ús. Convé confirmar-ne la causa abans de treure conclusions.',en:'It may be due to less activity, schedule changes, partial closure or a change of use. Confirm the cause before drawing conclusions.'},
    'Comprobar si han cambiado la actividad, los horarios, la climatización, la ocupación o los equipos del suministro.':{ca:"Comprovar si han canviat l'activitat, els horaris, la climatització, l'ocupació o els equips del subministrament.",en:'Check whether activity, schedules, climate control, occupancy or equipment have changed.'},
    'Comprobar si ha cambiado la actividad o el uso del suministro y confirmar que las lecturas sean coherentes.':{ca:"Comprovar si ha canviat l'activitat o l'ús del subministrament i confirmar que les lectures siguin coherents.",en:'Check whether activity or use of the supply point has changed and confirm that the readings are consistent.'},
    'Hay algo que merece revisión':{ca:'Hi ha alguna cosa que convé revisar',en:'There is something worth reviewing'},
    'Hemos detectado un dato que se sale del comportamiento habitual del suministro.':{ca:'Hem detectat una dada que surt del comportament habitual del subministrament.',en:'We detected a value outside the usual behaviour of the supply point.'},
    'Conviene revisarlo antes de tomar decisiones.':{ca:'Convé revisar-ho abans de prendre decisions.',en:'It is worth reviewing before making decisions.'},
    'Revisar el detalle y confirmar el contexto del suministro.':{ca:'Revisar el detall i confirmar el context del subministrament.',en:'Review the detail and confirm the context of the supply point.'},
    'Suministro eléctrico':{ca:'Subministrament elèctric',en:'Electricity supply point'},
    'Cambio sobre consumo diario':{ca:'Canvi sobre consum diari',en:'Change in daily consumption'},
    'últimas 2 vs 3 anteriores':{ca:'darreres 2 vs 3 anteriors',en:'latest 2 vs previous 3'},

    'Potencia contratada claramente por encima de la demanda observada':{ca:'Potència contractada clarament per sobre de la demanda observada',en:'Contracted power clearly above observed demand'},
    'Estudiar un posible ajuste de potencia':{ca:'Estudiar un possible ajust de potència',en:'Study a possible power adjustment'},
    'Revisar un ciclo anual completo, la curva de demanda, la estacionalidad y las necesidades reales de la instalación. Después comparar varios escenarios de potencia y su coste antes de proponer nuevos kW.':{ca:'Revisar un cicle anual complet, la corba de demanda, l’estacionalitat i les necessitats reals de la instal·lació. Després comparar diversos escenaris de potència i el seu cost abans de proposar nous kW.',en:'Review a full annual cycle, the demand curve, seasonality and the actual needs of the installation. Then compare several power scenarios and their cost before proposing new kW.'},
    'Excesos de potencia repetidos':{ca:'Excessos de potència repetits',en:'Repeated excess-power charges'},
    'Revisar los excesos de potencia':{ca:'Revisar els excessos de potència',en:'Review excess power'},
    'Analizar por qué se repiten los picos, en qué periodos aparecen y si conviene actuar sobre las cargas o comparar económicamente una modificación de potencia. No cambiar los kW sin calcular antes ambos escenarios.':{ca:'Analitzar per què es repeteixen els pics, en quins períodes apareixen i si convé actuar sobre les càrregues o comparar econòmicament una modificació de potència. No canviar els kW sense calcular abans ambdós escenaris.',en:'Analyse why the peaks repeat, in which periods they occur, and whether it is better to act on loads or compare a power change economically. Do not change kW without calculating both scenarios first.'},
    'Analizar cuándo se produjo el pico y si fue puntual. Comparar el coste del exceso con el de cualquier posible ajuste de potencia antes de proponer nuevos kW.':{ca:'Analitzar quan es va produir el pic i si va ser puntual. Comparar el cost de l’excés amb el de qualsevol possible ajust de potència abans de proposar nous kW.',en:'Analyse when the peak occurred and whether it was isolated. Compare the excess cost with any possible power adjustment before proposing new kW.'},
    'El coste de excesos registrado no demuestra por sí solo que deba aumentarse la potencia. Puede haber picos puntuales, cambios de uso o alternativas operativas más baratas.':{ca:'El cost d’excessos registrat no demostra per si sol que s’hagi d’augmentar la potència. Pot haver-hi pics puntuals, canvis d’ús o alternatives operatives més barates.',en:'Recorded excess-power cost alone does not prove that contracted power should be increased. There may be isolated peaks, changes of use or cheaper operational alternatives.'},
    'Energía reactiva recurrente':{ca:'Energia reactiva recurrent',en:'Recurring reactive energy'},
    'Revisar la energía reactiva':{ca:'Revisar l’energia reactiva',en:'Review reactive energy'},
    'Comprobar el origen de la reactiva, el estado y regulación de la compensación existente, si la hay, y si los cargos se concentran en periodos concretos. Si se confirma el patrón, estudiar técnicamente la compensación y su coste antes de dimensionar o sustituir equipos.':{ca:'Comprovar l’origen de la reactiva, l’estat i regulació de la compensació existent, si n’hi ha, i si els càrrecs es concentren en períodes concrets. Si es confirma el patró, estudiar tècnicament la compensació i el seu cost abans de dimensionar o substituir equips.',en:'Check the source of reactive energy, the state and regulation of any existing compensation, and whether charges are concentrated in specific periods. If the pattern is confirmed, study the compensation technically and economically before sizing or replacing equipment.'},
    'Comprobar si el cargo corresponde a una situación puntual o a un patrón que empieza a repetirse. Revisar la instalación y la compensación existente, si la hay, antes de plantear una intervención.':{ca:'Comprovar si el càrrec correspon a una situació puntual o a un patró que comença a repetir-se. Revisar la instal·lació i la compensació existent, si n’hi ha, abans de plantejar una intervenció.',en:'Check whether the charge is an isolated event or the start of a recurring pattern. Review the installation and any existing compensation before considering an intervention.'},
    'El coste de reactiva registrado no equivale a ahorro posible ni demuestra por sí solo que sea necesario instalar o sustituir una batería de condensadores. Hay que revisar la instalación y las mediciones antes de dimensionar una solución.':{ca:'El cost de reactiva registrat no equival a un estalvi possible ni demostra per si sol que sigui necessari instal·lar o substituir una bateria de condensadors. Cal revisar la instal·lació i les mesures abans de dimensionar una solució.',en:'Recorded reactive-energy cost is not equivalent to potential savings and does not by itself prove that a capacitor bank must be installed or replaced. The installation and measurements must be reviewed before sizing a solution.'},
    'Comprobar un suministro con lectura real y consumo cero':{ca:'Comprovar un subministrament amb lectura real i consum zero',en:'Check a supply point with an actual reading and zero consumption'},
    'Confirmar si el suministro está en uso, es estacional o debe mantenerse para servicios esenciales. Revisar sus costes fijos y las condiciones del contrato antes de plantear cambios.':{ca:'Confirmar si el subministrament està en ús, és estacional o s’ha de mantenir per a serveis essencials. Revisar-ne els costos fixos i les condicions del contracte abans de plantejar canvis.',en:'Confirm whether the supply point is in use, seasonal or must be kept for essential services. Review fixed costs and contract conditions before considering changes.'},
    'El total facturado no equivale a ahorro posible. No se recomienda dar de baja el suministro ni reducir potencia sin comprobar su función.':{ca:'El total facturat no equival a un estalvi possible. No es recomana donar de baixa el subministrament ni reduir potència sense comprovar-ne la funció.',en:'The total billed amount is not equivalent to potential savings. Disconnecting the supply point or reducing power is not recommended without checking its function.'},
    'Revisar periodos sin lectura de distribuidora':{ca:'Revisar períodes sense lectura de distribuïdora',en:'Review periods without distributor readings'},
    '0 kWh sin lectura real confirmada':{ca:'0 kWh sense lectura real confirmada',en:'0 kWh without a confirmed actual reading'},
    'Verificar las lecturas de distribuidora/comercializadora antes de interpretar estos periodos como consumo cero. No utilizar esta secuencia como base para una baja, una reducción de potencia ni una anomalía de consumo.':{ca:'Verificar les lectures de distribuïdora/comercialitzadora abans d’interpretar aquests períodes com a consum zero. No utilitzar aquesta seqüència com a base per a una baixa, una reducció de potència ni una anomalia de consum.',en:'Verify distributor/retailer readings before interpreting these periods as zero consumption. Do not use this sequence as the basis for disconnection, a power reduction or a consumption anomaly.'},
    '0 kWh facturados no demuestran que el suministro no haya consumido. Puede faltar la lectura, existir una estimación o llegar una regularización posterior.':{ca:'0 kWh facturats no demostren que el subministrament no hagi consumit. Pot faltar la lectura, existir una estimació o arribar una regularització posterior.',en:'0 billed kWh does not prove that the supply point consumed nothing. A reading may be missing, an estimate may exist or a later adjustment may arrive.'},
    'Pendiente de revisión':{ca:'Pendent de revisió',en:'Pending review'},
    'Por qué aparece':{ca:'Per què apareix',en:'Why it appears'},
    'Qué proponemos revisar':{ca:'Què proposam revisar',en:'What we propose reviewing'},
    'Propuestas de revisión · no cambios realizados':{ca:'Propostes de revisió · cap canvi realitzat',en:'Review proposals · no changes made'},
    'Orientaciones automáticas basadas únicamente en los periodos de la selección. No son recomendaciones contractuales ni presupuestos.':{ca:'Orientacions automàtiques basades únicament en els períodes de la selecció. No són recomanacions contractuals ni pressupostos.',en:'Automatic guidance based only on the selected periods. These are not contractual recommendations or quotes.'},

    'Detalle a revisar':{ca:'Detall per revisar',en:'Detail to review'},
    'Completitud histórica: revisar':{ca:'Completitud històrica: revisar',en:'Historical completeness: review'},
    'Validado contra parser principal antes de guardar histórico':{ca:"Validat contra el parser principal abans de desar l'històric",en:'Validated against the main parser before saving to history'},
    'Solo conserva información estructurada extraída y validada. Los PDF se procesan localmente y no se almacenan.':{ca:"Només conserva informació estructurada extreta i validada. Els PDF es processen localment i no s'emmagatzemen.",en:'Only extracted and validated structured information is kept. PDFs are processed locally and are not stored.'},
    'periodos históricos guardados':{ca:'períodes històrics desats',en:'historical periods saved'},
    'Sincronización preparada':{ca:'Sincronització preparada',en:'Synchronisation ready'},
    'No se ha completado el guardado del histórico. Revisa la conexión.':{ca:"No s'ha completat el desament de l'històric. Revisa la connexió.",en:'History save did not complete. Check the connection.'}
  });


  Object.assign(CATALOG,{
    'Base central':{ca:'Base central',en:'Central database'},
    'Administrar clientes':{ca:'Administrar clients',en:'Manage clients'},
    'Archivar conserva todo el histórico. El borrado definitivo solo se ofrece cuando el cliente está vacío.':{ca:"Arxivar conserva tot l'històric. L'eliminació definitiva només s'ofereix quan el client està buit.",en:'Archiving keeps all history. Permanent deletion is only offered when the client is empty.'},
    'Mostrar archivados':{ca:'Mostrar arxivats',en:'Show archived'},
    'Los clientes archivados dejan de ser accesibles para cuentas de cliente, pero el personal interno mantiene el histórico para consulta y auditoría.':{ca:"Els clients arxivats deixen de ser accessibles per als comptes de client, però el personal intern manté l'històric per a consulta i auditoria.",en:'Archived clients are no longer accessible to client accounts, but internal staff keep the history for consultation and audit.'},
    'Administrar titulares':{ca:'Administrar titulars',en:'Manage account holders'},
    'El titular actual puede cambiar sin reescribir las facturas antiguas. Archivar conserva la relación histórica; eliminar solo se permite cuando ya no existe ningún suministro asociado.':{ca:"El titular actual pot canviar sense reescriure les factures antigues. Arxivar conserva la relació històrica; eliminar només es permet quan ja no existeix cap subministrament associat.",en:'The current account holder can change without rewriting old invoices. Archiving keeps the historical relationship; deletion is only allowed when no supply point remains associated.'},
    'Un titular con CUPS activos no puede archivarse. Un titular solo puede eliminarse después de archivarlo y cuando no tenga ningún suministro asociado.':{ca:"Un titular amb CUPS actius no es pot arxivar. Un titular només es pot eliminar després d'arxivar-lo i quan no tingui cap subministrament associat.",en:'An account holder with active CUPS cannot be archived. An account holder can only be deleted after being archived and when no supply point is associated.'},
    'Administrar suministros':{ca:'Administrar subministraments',en:'Manage supply points'},
    'Un CUPS con histórico se archiva; no se destruye. El borrado definitivo queda reservado a registros sin datos dependientes.':{ca:"Un CUPS amb històric s'arxiva; no es destrueix. L'eliminació definitiva queda reservada a registres sense dades dependents.",en:'A CUPS with history is archived, not destroyed. Permanent deletion is reserved for records with no dependent data.'},
    'Restaurar':{ca:'Restaurar',en:'Restore'},
    'Archivar':{ca:'Arxivar',en:'Archive'},
    'Cliente archivado: no se puede restaurar':{ca:'Client arxivat: no es pot restaurar',en:'Client archived: cannot be restored'},
    'Con suministros: no se puede borrar':{ca:'Amb subministraments: no es pot eliminar',en:'Has supply points: cannot be deleted'},
    'Tiene CUPS activos':{ca:'Té CUPS actius',en:'Has active CUPS'},
    'No hay clientes que coincidan con este filtro.':{ca:'No hi ha clients que coincideixin amb aquest filtre.',en:'No clients match this filter.'},
    'No hay titulares que coincidan con este filtro.':{ca:'No hi ha titulars que coincideixin amb aquest filtre.',en:'No account holders match this filter.'},
    'No hay suministros que coincidan con este filtro.':{ca:'No hi ha subministraments que coincideixin amb aquest filtre.',en:'No supply points match this filter.'},
    'titular distinto':{ca:'titular diferent',en:'different account holder'},
    'Editar titular':{ca:'Editar titular',en:'Edit account holder'},
    'Actualizar nombre':{ca:'Actualitzar nom',en:'Update name'},
    '⚠ Titular pendiente de revisión: falta identificación fiscal en el maestro o en la última factura.':{ca:'⚠ Titular pendent de revisió: falta identificació fiscal al mestre o a la darrera factura.',en:'⚠ Account holder pending review: tax identification is missing from master data or the latest invoice.'}
  });


  Object.assign(CATALOG,{
    'Crea tu cuenta. El rol se asigna de forma segura desde Supabase según las reglas de acceso internas.':{ca:"Crea el teu compte. El rol s'assigna de manera segura des de Supabase segons les regles internes d'accés.",en:'Create your account. The role is assigned securely from Supabase according to internal access rules.'},
    "Puedes cargar PDF sueltos o una carpeta, incluidas sus subcarpetas. La lectura se hace en tu navegador. Si se guarda una factura validada en el histórico, su PDF original puede archivarse de forma privada en Supabase.":{ca:"Pots carregar PDF solts o una carpeta, amb les seves subcarpetes. La lectura es fa al navegador. Si es desa una factura validada a l’històric, el PDF original es pot arxivar de manera privada a Supabase.",en:"Upload individual PDFs or a folder, including its subfolders. Reading happens in your browser. If a validated invoice is saved to history, its original PDF can be archived privately in Supabase."},
    'Aquí se conservan únicamente datos estructurados por CUPS y periodo: consumos, precios, potencias, tarifas, maxímetros, excesos, reactiva, recargos, impuestos, cambios y actuaciones. Los PDF no se almacenan.':{ca:"Aquí només es conserven dades estructurades per CUPS i període: consums, preus, potències, tarifes, maxímetres, excessos, reactiva, recàrrecs, impostos, canvis i actuacions. Els PDF no s'emmagatzemen.",en:'Only structured data by CUPS and period is kept here: consumption, prices, power, tariffs, maximum demand, excesses, reactive energy, surcharges, taxes, changes and actions. PDFs are not stored.'},
    'Piloto GRUPO XTRA · histórico estructurado':{ca:'Pilot GRUP XTRA · històric estructurat',en:'XTRA GROUP pilot · structured history'},
    'No hay alertas en este estado. Desde':{ca:'No hi ha alertes en aquest estat. Des de',en:'There are no alerts in this status. From'},
    'puedes añadir un punto que quieras seguir.':{ca:'pots afegir un punt que vulguis seguir.',en:'you can add a point you want to track.'}
  });


  Object.assign(CATALOG,{
    'Administración interna':{ca:'Administració interna',en:'Internal administration'},
    'Uso de base de datos':{ca:'Ús de base de dades',en:'Database usage'},
    'Calculando capacidad y registros almacenados…':{ca:'Calculant capacitat i registres emmagatzemats…',en:'Calculating capacity and stored records…'},
    'Solo admin / staff':{ca:'Només admin / personal',en:'Admin / staff only'},
    'No se pudo consultar el uso actual.':{ca:"No s'ha pogut consultar l'ús actual.",en:'Current usage could not be queried.'},
    'No se pudo cargar la base central:':{ca:"No s'ha pogut carregar la base central:",en:'The central database could not be loaded:'},
    'No se puede eliminar este CUPS porque tiene histórico o registros relacionados. Archívalo en su lugar.':{ca:"No es pot eliminar aquest CUPS perquè té històric o registres relacionats. Arxiva'l en lloc d'eliminar-lo.",en:'This CUPS cannot be deleted because it has history or related records. Archive it instead.'},
    'Antes de eliminar un titular debes archivarlo.':{ca:"Abans d'eliminar un titular l'has d'arxivar.",en:'Before deleting an account holder, archive it first.'},
    'Un NIF/CIF distinto corresponde a otro titular. Usa el cambio de titular, no edites la identidad fiscal existente.':{ca:'Un NIF/CIF diferent correspon a un altre titular. Utilitza el canvi de titular, no editis la identitat fiscal existent.',en:'A different tax ID belongs to another account holder. Use the account-holder change instead of editing the existing tax identity.'},
    'Ese NIF/CIF ya pertenece a otro titular del maestro.':{ca:'Aquest NIF/CIF ja pertany a un altre titular del mestre.',en:'That tax ID already belongs to another account holder in the master data.'},
    'Ya existe otro titular con ese nombre dentro del mismo cliente.':{ca:'Ja existeix un altre titular amb aquest nom dins del mateix client.',en:'Another account holder with that name already exists within the same client.'},
    'El titular actual no tiene NIF/CIF. Debe revisarse antes de aplicar un cambio automático.':{ca:"El titular actual no té NIF/CIF. S'ha de revisar abans d'aplicar un canvi automàtic.",en:'The current account holder has no tax ID. It must be reviewed before applying an automatic change.'},
    'La última factura válida no contiene nombre e identificación fiscal suficientes.':{ca:'La darrera factura vàlida no conté nom i identificació fiscal suficients.',en:'The latest valid invoice does not contain sufficient name and tax identification.'},
    'No hay una factura válida reciente que permita determinar el nuevo titular.':{ca:'No hi ha una factura vàlida recent que permeti determinar el nou titular.',en:'There is no recent valid invoice that can determine the new account holder.'},
    'La identificación fiscal no ha cambiado. Es el mismo titular; actualiza el nombre si procede.':{ca:'La identificació fiscal no ha canviat. És el mateix titular; actualitza el nom si correspon.',en:'The tax identification has not changed. It is the same account holder; update the name if appropriate.'},
    'El nuevo titular fiscal de la factura todavía no existe en el maestro central. Se ha bloqueado el cambio para no inventar relaciones.':{ca:'El nou titular fiscal de la factura encara no existeix al mestre central. El canvi s’ha bloquejat per no inventar relacions.',en:'The new tax account holder from the invoice does not yet exist in the central master data. The change was blocked to avoid inventing relationships.'},
    'Hay más de un titular con esa identificación fiscal. Revisa el maestro antes de continuar.':{ca:'Hi ha més d’un titular amb aquesta identificació fiscal. Revisa el mestre abans de continuar.',en:'More than one account holder has that tax identification. Review the master data before continuing.'},
    'El titular de destino existe, pero está archivado o inactivo.':{ca:'El titular de destinació existeix, però està arxivat o inactiu.',en:'The destination account holder exists but is archived or inactive.'},
    'El cliente de destino está archivado o inactivo.':{ca:'El client de destinació està arxivat o inactiu.',en:'The destination client is archived or inactive.'},
    'No puedes eliminar la cuenta con la que estás conectado.':{ca:'No pots eliminar el compte amb què estàs connectat.',en:'You cannot delete the account you are currently signed in with.'},
    'No se puede eliminar el último administrador activo.':{ca:"No es pot eliminar l'últim administrador actiu.",en:'The last active administrator cannot be deleted.'},
    'Aplicando cambio…':{ca:'Aplicant canvi…',en:'Applying change…'},
    'Cambio guardado correctamente.':{ca:'Canvi desat correctament.',en:'Change saved successfully.'},
    'Precio de potencia':{ca:'Preu de potència',en:'Power price'},
    'Precio de energía':{ca:"Preu d'energia",en:'Energy price'},
    'Maxímetros':{ca:'Maxímetres',en:'Maximum demand'},
    'Detalle de excesos':{ca:"Detall d'excessos",en:'Excess-power detail'},
    'Detalle de reactiva':{ca:'Detall de reactiva',en:'Reactive-energy detail'},
    'Detalle de impuestos':{ca:"Detall d'impostos",en:'Tax detail'},
    'Dirección de suministro':{ca:'Adreça del subministrament',en:'Supply address'},
    'Nº de contrato':{ca:'Núm. de contracte',en:'Contract no.'},
    'Contrato de acceso':{ca:"Contracte d'accés",en:'Access contract'},
    ' No hay desglose por periodos suficiente para localizar el cargo dentro de P1-P6.':{ca:' No hi ha prou desglossament per períodes per localitzar el càrrec dins P1-P6.',en:' There is not enough period detail to locate the charge within P1-P6.'}
  });

  const ATTRIBUTE_CATALOG={
    placeholder:{
      'Buscar cliente, titular, CUPS, localidad, tarifa o contrato…':{ca:'Cercar client, titular, CUPS, localitat, tarifa o contracte…',en:'Search client, account holder, CUPS, town, tariff or contract…'},
      'Nombre del cliente o grupo':{ca:'Nom del client o grup',en:'Client or group name'},
      'Ej. Bar Pepe, Casa madre, Nave 2':{ca:'Ex. Bar Pepe, Casa mare, Nau 2',en:'E.g. Bar Pepe, Main house, Unit 2'},
      'Opcional, recomendado':{ca:'Opcional, recomanat',en:'Optional, recommended'},
      'Si es particular puede ser el mismo nombre':{ca:'Si és particular pot ser el mateix nom',en:'For an individual it can be the same name'},
      'Ej. Tienda centro, Parking, Oficina':{ca:'Ex. Botiga centre, Pàrquing, Oficina',en:'E.g. City shop, Parking, Office'},
      'Vivienda, local, nave...':{ca:'Habitatge, local, nau...',en:'Home, premises, unit...'},
      'Dirección':{ca:'Adreça',en:'Address'},
      '2.0TD / 3.0TD...':{ca:'2.0TD / 3.0TD...',en:'2.0TD / 3.0TD...'},
      'Buscar cliente, titular, CUPS, dirección o tarifa…':{ca:'Cercar client, titular, CUPS, adreça o tarifa…',en:'Search client, account holder, CUPS, address or tariff…'},
      'Buscar cliente para asignar…':{ca:'Cercar client per assignar…',en:'Search client to assign…'},
      'Buscar usuario, correo, tipo de cuenta o cliente asignado…':{ca:'Cercar usuari, correu, tipus de compte o client assignat…',en:'Search user, email, account type or assigned client…'}
    },
    'aria-label':{
      'Idioma':{ca:'Idioma',en:'Language'},
      'Buscar cliente para asignar':{ca:'Cercar client per assignar',en:'Search client to assign'},
      'Buscar usuarios':{ca:'Cercar usuaris',en:'Search users'}
    }
  };

  Object.assign(CATALOG,{
    "Buscar mejor oferta":{"ca": "Cerca la millor oferta", "en": "Find the best offer"},
    "Usar oferta":{"ca": "Fes servir l’oferta", "en": "Use offer"},
    "Comercializadora":{"ca": "Comercialitzadora", "en": "Supplier"},
    "Oferta":{"ca": "Oferta", "en": "Offer"},
    "Potencia/año":{"ca": "Potència/any", "en": "Power/year"},
    "Energía/año":{"ca": "Energia/any", "en": "Energy/year"},
    "Total/año":{"ca": "Total/any", "en": "Total/year"},
    "Ahorro/año":{"ca": "Estalvi/any", "en": "Savings/year"},
    "Selección":{"ca": "Selecció", "en": "Selection"},
    "Compara los fijos vigentes de SEA y Feníe con los consumos anuales por periodo y los precios de referencia de la factura.":{"ca": "Compara les tarifes fixes vigents de SEA i Feníe amb els consums anuals per període i els preus de referència de la factura.", "en": "Compare current SEA and Feníe fixed rates against annual consumption by period and the reference invoice rates."},
    "Buscando fijos vigentes de SEA y Feníe…":{"ca": "Cercant tarifes fixes vigents de SEA i Feníe…", "en": "Finding current SEA and Feníe fixed rates…"},
    "No hay ofertas fijas vigentes que cumplan las condiciones con estos datos.":{"ca": "No hi ha ofertes de preu fix vigents que compleixin les condicions amb aquestes dades.", "en": "No current fixed-rate offers meet the conditions for these inputs."},
    "No se pudieron consultar los catálogos de SEA y Feníe. Vuelve a probar.":{"ca": "No s’han pogut consultar els catàlegs de SEA i Feníe. Torna-ho a provar.", "en": "Neither the SEA nor the Feníe catalogue could be loaded. Try again."},
    "Carga y aplica los datos de la factura antes de buscar.":{"ca": "Carrega i aplica les dades de la factura abans de cercar.", "en": "Load and apply the invoice data before searching."},
    "Indica el consumo anual por periodos. Una factura parcial o un total anual sin reparto no bastan.":{"ca": "Indica el consum anual per períodes. Una factura parcial o un total anual sense repartiment no basten.", "en": "Enter annual consumption by period. A partial invoice or an annual total without a breakdown is not enough."},
    "El total anual no coincide con la suma de los periodos.":{"ca": "El total anual no coincideix amb la suma dels períodes.", "en": "The annual total does not match the sum of the periods."},
    "Indica una fecha de oferta válida.":{"ca": "Indica una data d’oferta vàlida.", "en": "Enter a valid offer date."},
    "Completa la potencia contratada de todos los periodos.":{"ca": "Completa la potència contractada de tots els períodes.", "en": "Enter the contracted power for every period."},
    "Las potencias contratadas no son compatibles con la tarifa de acceso indicada.":{"ca": "Les potències contractades no són compatibles amb la tarifa d’accés indicada.", "en": "The contracted power does not match the selected access tariff."},
    "Esta tarifa de acceso no tiene ofertas fijas comparables.":{"ca": "Aquesta tarifa d’accés no té ofertes fixes comparables.", "en": "This access tariff has no comparable fixed-rate offers."},
    "Sin una versión fija activa y vigente.":{"ca": "Sense una versió fixa activa i vigent.", "en": "No active, applicable fixed-rate version."},
    "Falta el reparto anual acreditado en las dos franjas Feníe.":{"ca": "Falta el repartiment anual acreditat de les dues franges de Feníe.", "en": "A verified yearly breakdown for both Feníe time bands is missing."},
    "Más de 30.000 kWh/año. Pedir oferta a SEA.":{"ca":"Més de 30.000 kWh/any. Demana oferta a SEA.","en":"Above 30,000 kWh/year. Request a quote from SEA."},
    "Leer captura SIPS":{ca:"Llegeix captura SIPS",en:"Read SIPS screenshot"},
    "Arrastra o selecciona":{ca:"Arrossega o selecciona",en:"Drop or select"},
    "Aplicar consumos anuales":{ca:"Aplica els consums anuals",en:"Apply annual consumption"},
    "Leyendo la captura en este navegador…":{ca:"Llegint la captura en aquest navegador…",en:"Reading the screenshot in this browser…"},
    "Consumos anuales aplicados a la simulación. No se ha modificado la factura.":{ca:"Consums anuals aplicats a la simulació. No s’ha modificat la factura.",en:"Annual consumption applied to the simulation. The invoice was not changed."},
    "Selecciona una sola captura PNG, JPG o WebP.":{ca:"Selecciona una sola captura PNG, JPG o WebP.",en:"Select one PNG, JPG or WebP screenshot."},
    "Selecciona la misma tarifa 2.0TD o 3.0TD en el simulador y en consumos anuales.":{ca:"Selecciona la mateixa tarifa 2.0TD o 3.0TD al simulador i a consums anuals.",en:"Select the same 2.0TD or 3.0TD rate in both the simulator and annual consumption."},
    "La captura contiene consumos de seis periodos. Selecciona 3.0TD.":{ca:"La captura conté consums de sis períodes. Selecciona 3.0TD.",en:"This screenshot has consumption across six periods. Select 3.0TD."},
    "No se han leído todos los periodos y el total. Recorta el cuadro de consumo y vuelve a probar.":{ca:"No s’han llegit tots els períodes i el total. Retalla el quadre de consum i torna-ho a provar.",en:"Some periods or the total could not be read. Crop to the consumption table and try again."},
    "La suma de los periodos no coincide con el total de la captura.":{ca:"La suma dels períodes no coincideix amb el total de la captura.",en:"The periods do not add up to the total on the screenshot."},
    "Buscar cliente por nombre o alias":{ca:"Cerca un client per nom o àlies",en:"Search for a client by name or alias"},
    "Selecciona un cliente para ver su histórico.":{ca:"Selecciona un client per veure’n l’històric.",en:"Select a client to view their history."},
    "Escribe un nombre o alias de cliente y selecciona una coincidencia.":{ca:"Escriu un nom o àlies de client i selecciona una coincidència.",en:"Enter a client name or alias and select a match."},
    "Introducir oferta recibida de SEA":{"ca":"Introdueix l’oferta rebuda de SEA","en":"Enter the offer received from SEA"},
    "Oferta manual de SEA: introduce el precio base recibido y tu FEE por separado. El cálculo es interno y no activa una tarifa de catálogo.":{"ca":"Oferta manual de SEA: introdueix el preu base rebut i el teu FEE per separat. El càlcul és intern i no activa una tarifa de catàleg.","en":"Manual SEA offer: enter the quoted base price and your fee separately. This calculation is internal and does not activate a catalogue rate."},
    "Comparación con el año facturado":{ca:"Comparació amb l’any facturat",en:"Comparison with the billed year"},
    "FEE indicado no válido.":{"ca": "El FEE indicat no és vàlid.", "en": "The entered fee is invalid."},
    "Resultado fuera de rango.":{"ca": "Resultat fora de rang.", "en": "Result out of range."}
  });

  const rankingPhrases=[
    ["Feníe fijo 2.0: búsqueda con la comisión mínima de 0,20 €/MWh.", "Feníe fix 2.0: cerca amb la comissió mínima de 0,20 €/MWh.", "Feníe fixed 2.0: search with the minimum commission of €0.20/MWh."],
    ["Para el ahorro, consulta la comparación con el histórico.", "Per veure l’estalvi, consulta la comparació amb l’històric.", "For savings, see the historical comparison."],
    ["Ahorro estimado frente a lo facturado:", "Estalvi estimat respecte del que es va facturar:", "Estimated savings vs billed costs:"],
    ["Sobrecoste estimado frente a lo facturado:", "Sobrecost estimat respecte del que es va facturar:", "Estimated extra cost vs billed costs:"],
    [" Histórico: ", " Històric: ", " Historical bills: "],
    [" facturas, ", " factures, ", " bills, "],
    [" kWh facturados, no consumo SIPS", " kWh facturats, no consum SIPS", " billed kWh, not SIPS consumption"],
    ["Se aplican los precios de cada oferta al mismo consumo por periodo, potencia y días de las facturas. No es un ahorro futuro garantizado; el histórico puede incluir contratos anteriores.", "S’apliquen els preus de cada oferta al mateix consum per període, potència i dies de les factures. No és un estalvi futur garantit; l’històric pot incloure contractes anteriors.", "Offer rates are applied to the same billed period consumption, contracted power and days. Future savings are not guaranteed; historical bills may include previous contracts."],
    [" seleccionada. En el histórico: ", " seleccionada. A l’històric: ", " selected. Using historical bills: "],
    ["Precios de energía de facturas anteriores: ", "Preus d’energia de factures anteriors: ", "Energy prices from earlier bills: "],
    [". Estimación anual con las facturas indicadas, no un precio garantizado.", ". Estimació anual amb les factures indicades, no un preu garantit.", ". Annual estimate using the listed bills, not a guaranteed price."],
    ["No se pudieron consultar los precios de facturas anteriores. Vuelve a intentar la búsqueda.", "No s’han pogut consultar els preus de factures anteriors. Torna a provar la cerca.", "Prices from earlier bills could not be loaded. Try the search again."],
    [
      "Comparativa incompleta: no se pudo consultar ",
      "Comparativa incompleta: no s’ha pogut consultar ",
      "Incomplete comparison: could not load "
    ],
    [
      "No hay ofertas comparables en los catálogos consultados.",
      "No hi ha ofertes comparables als catàlegs consultats.",
      "No comparable offers in the catalogues that loaded."
    ],
    [
      "Menor coste entre las ofertas comparadas:",
      "Cost més baix entre les ofertes comparades:",
      "Lowest cost among the offers compared:"
    ],
    [
      "Ahorro no calculado: faltan precios actuales en algún periodo con consumo o potencia.",
      "Estalvi no calculat: falten preus actuals en qualque període amb consum o potència.",
      "Savings not calculated: current prices are missing in a period with consumption or contracted power."
    ],
    [
      "Ahorro estimado:",
      "Estalvi estimat:",
      "Estimated savings:"
    ],
    [
      " frente a ",
      " davant ",
      " vs "
    ],
    [
      " a los precios de referencia.",
      " als preus de referència.",
      " at the reference rates."
    ],
    [
      "Con los precios actuales proyectados sale ",
      "Amb els preus actuals projectats surt ",
      "At projected current prices this is "
    ],
    [
      " más cara.",
      " més cara.",
      " more expensive."
    ],
    [
      "No hay ofertas comparables de la otra comercializadora con estos datos.",
      "No hi ha ofertes comparables de l’altra comercialitzadora amb aquestes dades.",
      "The other supplier has no comparable offers for these inputs."
    ],
    [
      "Mismos kW y kWh anuales. Solo energía y potencia, sin impuestos, alquiler ni servicios.",
      "Mateixos kW i kWh anuals. Només energia i potència, sense impostos, lloguer ni serveis.",
      "Same kW and annual kWh. Energy and power only, excluding taxes, meter rental and services."
    ],
    [
      "SEA: los FEE no informados se calculan a cero; confirma el precio final antes de contratar.",
      "SEA: els FEE que falten es calculen a zero; confirma el preu final abans de contractar.",
      "SEA: missing fees are treated as zero; confirm the final price before signing."
    ],
    [
      "Se aplican los precios unitarios de referencia al consumo anual; no es el gasto anual histórico.",
      "S’apliquen els preus unitaris de referència al consum anual; no és la despesa anual històrica.",
      "Reference unit prices are applied to annual consumption; this is not historical yearly spend."
    ],
    [
      " seleccionada. Total anual estimado:",
      " seleccionada. Total anual estimat:",
      " selected. Estimated annual total:"
    ],
    [
      "Los FEE que faltaban se han dejado a cero para esta simulación.",
      "Els FEE que faltaven s’han deixat a zero per a aquesta simulació.",
      "Missing fees were set to zero for this simulation."
    ],
    [
      "/año",
      "/any",
      "/year"
    ]
  ];
  const rankText=(s,lang)=>rankingPhrases.reduce((result,[es,ca,en])=>result.replaceAll(es,lang==='ca'?ca:en),s);

  const PATTERNS=[
    {re:/^(?:Comparativa incompleta:|Menor coste entre las ofertas comparadas:|Mismos kW y kWh|Precios de energía de facturas anteriores:|No se pudieron consultar los precios de facturas anteriores\.|(?:SEA|Feníe) · .+ seleccionada\. (?:Total anual estimado:|En el histórico:)).+$/,ca:m=>rankText(m[0],'ca'),en:m=>rankText(m[0],'en')},
    {re:/^Ofertas no comparadas \((\d+)\)$/,ca:m=>'Ofertes no comparades ('+m[1]+')',en:m=>'Offers not compared ('+m[1]+')'},
    {re:/^((?:SEA|Feníe) · .+?): (.+)$/,ca:m=>m[1]+': '+translateString(m[2],'ca'),en:m=>m[1]+': '+translateString(m[2],'en')},
    {re:/^(P1: .+ kWh\.) Confirma que son consumos anuales de este suministro\.$/,ca:m=>m[1]+' Confirma que són consums anuals d’aquest subministrament.',en:m=>m[1]+' Confirm these are annual figures for this supply.'},
    {re:/^SEA: pedir oferta por consumo superior a ([0-9.,\s]+) kWh\/año\.$/,ca:m=>'SEA: demana oferta per consum superior a '+m[1]+' kWh/any.',en:m=>'SEA: request a quote above '+m[1]+' kWh/year.'},
    {re:/^Consumo anual: ([0-9.,\s]+) kWh\.$/,ca:m=>'Consum anual: '+m[1]+' kWh.',en:m=>'Annual consumption: '+m[1]+' kWh.'},
    {re:/^Más de (.+) kWh\/año: consultar autorización a SEA para el consumo o agrupación\.$/,ca:m=>'Més de '+m[1]+' kWh/any: consulta l’autorització de SEA per al consum o l’agrupació.',en:m=>'Above '+m[1]+' kWh/year: confirm SEA authorisation for the consumption or group.'},
    {re:/^(\d+) cliente(?:s)? · (\d+) titular(?:es)? · (\d+) CUPS$/,ca:m=>m[1]+' '+(m[1]==='1'?'client':'clients')+' · '+m[2]+' '+(m[2]==='1'?'titular':'titulars')+' · '+m[3]+' CUPS',en:m=>m[1]+' '+(m[1]==='1'?'client':'clients')+' · '+m[2]+' '+(m[2]==='1'?'account holder':'account holders')+' · '+m[3]+' CUPS'},
    {re:/^(\d+) clientes legales · (\d+) titular(?:es)? · (\d+) suministro(?:s)?$/,ca:m=>m[1]+' clients legals · '+m[2]+' '+(m[2]==='1'?'titular':'titulars')+' · '+m[3]+' '+(m[3]==='1'?'subministrament':'subministraments'),en:m=>m[1]+' legal clients · '+m[2]+' '+(m[2]==='1'?'account holder':'account holders')+' · '+m[3]+' '+(m[3]==='1'?'supply point':'supply points')},
    {re:/^(\d+) titular(?:es)? · (\d+) suministro(?:s)?$/,ca:m=>m[1]+' '+(m[1]==='1'?'titular':'titulars')+' · '+m[2]+' '+(m[2]==='1'?'subministrament':'subministraments'),en:m=>m[1]+' '+(m[1]==='1'?'account holder':'account holders')+' · '+m[2]+' '+(m[2]==='1'?'supply point':'supply points')},
    {re:/^\+ Nuevo suministro para (.+)$/,ca:m=>'+ Nou subministrament per a '+m[1],en:m=>'+ New supply point for '+m[1]},
    {re:/^Editar suministro · (.+)$/,ca:m=>'Editar subministrament · '+m[1],en:m=>'Edit supply point · '+m[1]},
    {re:/^(\d+) CUPS seleccionados$/,ca:m=>m[1]+' CUPS seleccionats',en:m=>m[1]+' CUPS selected'},
    {re:/^(\d+) titulares · (\d+) CUPS$/,ca:m=>m[1]+' titulars · '+m[2]+' CUPS',en:m=>m[1]+' account holders · '+m[2]+' CUPS'},
    {re:/^(\d+) CUPS con registros · (\d+) periodo\(s\)$/,ca:m=>m[1]+' CUPS amb registres · '+m[2]+' període(s)',en:m=>m[1]+' CUPS with records · '+m[2]+' period(s)'},
    {re:/^(\d+) días$/,ca:m=>m[1]+' dies',en:m=>m[1]+' days'},
    {re:/^(\d+) avisos?$/,ca:m=>m[1]+' '+(m[1]==='1'?'avís':'avisos'),en:m=>m[1]+' '+(m[1]==='1'?'notice':'notices')},
    {re:/^(\d+) visibles?$/,ca:m=>m[1]+' '+(m[1]==='1'?'visible':'visibles'),en:m=>m[1]+' visible'},
    {re:/^Detectada (.+)$/,ca:m=>'Detectada '+m[1],en:m=>'Detected '+m[1]},
    {re:/^Información: (.+)$/,ca:m=>'Informació: '+translateString(m[1],'ca'),en:m=>'Information: '+translateString(m[1],'en')},
    {re:/^\+ Selecciona cliente… \((\d+)\)$/,ca:m=>'+ Selecciona client… ('+m[1]+')',en:m=>'+ Select client… ('+m[1]+')'},
    {re:/^\+ Asignar cliente… \((\d+)\)$/,ca:m=>'+ Assignar client… ('+m[1]+')',en:m=>'+ Assign client… ('+m[1]+')'},
    {re:/^Escribe más para filtrar · (\d+) más$/,ca:m=>'Escriu més per filtrar · '+m[1]+' més',en:m=>'Type more to filter · '+m[1]+' more'},
    {re:/^Sin coincidencias$/,ca:()=> 'Sense coincidències',en:()=> 'No matches'},
    {re:/^No se pudo cargar el cliente: (.+)$/,ca:m=>"No s'ha pogut carregar el client: "+m[1],en:m=>'The client could not be loaded: '+m[1]},
    {re:/^No se ha podido cargar el histórico: (.+)$/,ca:m=>"No s'ha pogut carregar l'històric: "+m[1],en:m=>'History could not be loaded: '+m[1]},
    {re:/^No se ha podido iniciar el histórico: (.+)$/,ca:m=>"No s'ha pogut iniciar l'històric: "+m[1],en:m=>'History could not be started: '+m[1]},
    {re:/^No se ha podido cargar el análisis: (.+)$/,ca:m=>"No s'ha pogut carregar l'anàlisi: "+m[1],en:m=>'Analysis could not be loaded: '+m[1]},
    {re:/^No se ha podido iniciar el análisis: (.+)$/,ca:m=>"No s'ha pogut iniciar l'anàlisi: "+m[1],en:m=>'Analysis could not be started: '+m[1]},
    {re:/^No se pudieron cargar las alertas: (.+)$/,ca:m=>"No s'han pogut carregar les alertes: "+m[1],en:m=>'Alerts could not be loaded: '+m[1]},
    {re:/^No se pudo actualizar la alerta: (.+)$/,ca:m=>"No s'ha pogut actualitzar l'alerta: "+m[1],en:m=>'The alert could not be updated: '+m[1]},
    {re:/^No se pudo guardar la alerta: (.+)$/,ca:m=>"No s'ha pogut desar l'alerta: "+m[1],en:m=>'The alert could not be saved: '+m[1]},
    {re:/^Carpeta leída · (\d+) facturas PDF encontradas(?: · (\d+) archivos no PDF ignorados)?$/,ca:m=>'Carpeta llegida · '+m[1]+' factures PDF trobades'+(m[2]?' · '+m[2]+' fitxers no PDF ignorats':''),en:m=>'Folder read · '+m[1]+' PDF invoices found'+(m[2]?' · '+m[2]+' non-PDF files ignored':'')},
    {re:/^Carpeta seleccionada · (\d+) facturas PDF encontradas(?: · (\d+) archivos no PDF ignorados)?$/,ca:m=>'Carpeta seleccionada · '+m[1]+' factures PDF trobades'+(m[2]?' · '+m[2]+' fitxers no PDF ignorats':''),en:m=>'Folder selected · '+m[1]+' PDF invoices found'+(m[2]?' · '+m[2]+' non-PDF files ignored':'')},
    {re:/^Se encontraron (\d+) PDF, pero el navegador no permite entregarlos automáticamente\. Usa Chrome o Edge\.$/,ca:m=>"S'han trobat "+m[1]+" PDF, però el navegador no permet lliurar-los automàticament. Utilitza Chrome o Edge.",en:m=>m[1]+' PDFs were found, but the browser cannot pass them automatically. Use Chrome or Edge.'},
    {re:/^Lote recibido · (\d+) facturas PDF · preparando lectura…$/,ca:m=>'Lot rebut · '+m[1]+' factures PDF · preparant lectura…',en:m=>'Batch received · '+m[1]+' PDF invoices · preparing reading…'},
    {re:/^(\w[^·]*) · (\d+)\/(\d+) PDF$/,ca:m=>translateString(m[1],'ca')+' · '+m[2]+'/'+m[3]+' PDF',en:m=>translateString(m[1],'en')+' · '+m[2]+'/'+m[3]+' PDF'},
    {re:/^No se han encontrado filas con CUPS válidos en (.+)\.$/,ca:m=>"No s'han trobat files amb CUPS vàlids a "+m[1]+'.',en:m=>'No rows with valid CUPS were found in '+m[1]+'.'},
    {re:/^(\d+) CUPS nuevos · (\d+) suministros completados · (\d+) sin cambios · (\d+) conflictos bloqueados\.$/,ca:m=>m[1]+' CUPS nous · '+m[2]+' subministraments completats · '+m[3]+' sense canvis · '+m[4]+' conflictes bloquejats.',en:m=>m[1]+' new CUPS · '+m[2]+' supply points completed · '+m[3]+' unchanged · '+m[4]+' conflicts blocked.'},
    {re:/^(\d+) suministro(?:s)? inactivo(?:s)? se mantiene(?:n)? en el histórico, pero no genera(?:n)? avisos actuales\.$/,ca:m=>m[1]+' '+(m[1]==='1'?'subministrament inactiu es manté':'subministraments inactius es mantenen')+" a l'històric, però no "+(m[1]==='1'?'genera':'generen')+' avisos actuals.',en:m=>m[1]+' inactive '+(m[1]==='1'?'supply point remains':'supply points remain')+' in history but '+(m[1]==='1'?'does':'do')+' not generate current notices.'},
    {re:/^(.+) días, la potencia utilizada se ha mantenido baja en (\d+) periodo(?:s)? y no hemos visto penalizaciones por exceso\.$/,ca:m=>'Durant '+m[1]+' dies, la potència utilitzada s’ha mantingut baixa en '+m[2]+' '+(m[2]==='1'?'període':'períodes')+' i no hem vist penalitzacions per excés.',en:m=>'For '+m[1]+' days, power use remained low in '+m[2]+' '+(m[2]==='1'?'period':'periods')+' and no excess-power charges were observed.'},
    {re:/^No compatible · (.+)$/,ca:m=>'No compatible · '+m[1],en:m=>'Unsupported · '+m[1]},
    {re:/^OCR FENIE requiere revisión: (.+)$/,ca:m=>'OCR FENIE requereix revisió: '+m[1],en:m=>'FENIE OCR requires review: '+m[1]},
    {re:/^Motivo del error: (.+)$/,ca:m=>"Motiu de l'error: "+translateString(m[1],'ca'),en:m=>'Error reason: '+translateString(m[1],'en')},
    {re:/^Refacturación detectada: sustituida por la factura (.+)\. No se suma, no se exporta y no entra en histórico\.$/,ca:m=>"Refacturació detectada: substituïda per la factura "+m[1]+". No se suma, no s'exporta i no entra a l'històric.",en:m=>'Rebilling detected: replaced by invoice '+m[1]+'. It is not added, exported or included in history.'},
    {re:/^Refacturación detectada: sustituida por la factura (.+)\. No se suma ni se exporta\.$/,ca:m=>"Refacturació detectada: substituïda per la factura "+m[1]+". No se suma ni s'exporta.",en:m=>'Rebilling detected: replaced by invoice '+m[1]+'. It is not added or exported.'},
    {re:/^Se han detectado cargos repetidos por exceso\. El saldo registrado es de (.+) € en el periodo analizado\.$/,ca:m=>"S'han detectat càrrecs repetits per excés. El saldo registrat és de "+m[1]+' € en el període analitzat.',en:m=>'Repeated excess-power charges were detected. The recorded balance is '+m[1]+' € for the analysed period.'},
    {re:/^Hemos detectado un cargo de (.+) € por superar la potencia contratada\.$/,ca:m=>'Hem detectat un càrrec de '+m[1]+' € per superar la potència contractada.',en:m=>'We detected a '+m[1]+' € charge for exceeding contracted power.'},
    {re:/^Este coste se repite y suma (.+) € en el periodo analizado\.$/,ca:m=>'Aquest cost es repeteix i suma '+m[1]+' € en el període analitzat.',en:m=>'This cost repeats and totals '+m[1]+' € over the analysed period.'},
    {re:/^Hemos detectado (.+) € de coste por energía reactiva\.$/,ca:m=>'Hem detectat '+m[1]+' € de cost per energia reactiva.',en:m=>'We detected '+m[1]+' € of reactive-energy cost.'},
    {re:/^(.+) € detectados$/,ca:m=>m[1]+' € detectats',en:m=>m[1]+' € detected'},
    {re:/^Hay (\d+) facturas consecutivas con lectura real, 0 kWh y un importe facturado\.$/,ca:m=>'Hi ha '+m[1]+' factures consecutives amb lectura real, 0 kWh i un import facturat.',en:m=>'There are '+m[1]+' consecutive invoices with an actual reading, 0 kWh and a billed amount.'},
    {re:/^Hay (\d+) periodos con 0 kWh, pero no podemos confirmar que el consumo real haya sido cero\.$/,ca:m=>'Hi ha '+m[1]+' períodes amb 0 kWh, però no podem confirmar que el consum real hagi estat zero.',en:m=>'There are '+m[1]+' periods with 0 kWh, but we cannot confirm that actual consumption was zero.'},
    {re:/^El consumo diario reciente está un (.+) % (por encima|por debajo) de la referencia$/,ca:m=>'El consum diari recent està un '+m[1]+' % '+(m[2]==='por encima'?'per sobre':'per sota')+' de la referència',en:m=>'Recent daily consumption is '+m[1]+'% '+(m[2]==='por encima'?'above':'below')+' the reference'},
    {re:/^Referencia: (.+) kWh\/día, calculada como mediana de los 3 periodos anteriores\. Las 2 últimas facturas promedian (.+) kWh\/día\. Diferencia: ([+-].+) %\. Es un cálculo a partir de consumos y días facturados guardados, no un valor estimado por IA\.$/,ca:m=>'Referència: '+m[1]+' kWh/dia, calculada com la mediana dels 3 períodes anteriors. Les 2 darreres factures fan una mitjana de '+m[2]+' kWh/dia. Diferència: '+m[3]+' %. És un càlcul a partir de consums i dies facturats desats, no un valor estimat per IA.',en:m=>'Reference: '+m[1]+' kWh/day, calculated as the median of the previous 3 periods. The latest 2 invoices average '+m[2]+' kWh/day. Difference: '+m[3]+'%. This is calculated from stored consumption and billed days, not an AI estimate.'},
    {re:/^(\d+) suministros?$/,ca:m=>m[1]+' '+(m[1]==='1'?'subministrament':'subministraments'),en:m=>m[1]+' '+(m[1]==='1'?'supply point':'supply points')},
    {re:/^(\d+) guardadas?$/,ca:m=>m[1]+' '+(m[1]==='1'?'desada':'desades'),en:m=>m[1]+' saved'},
    {re:/^(\d+) cambios$/,ca:m=>m[1]+' canvis',en:m=>m[1]+' changes'},
    {re:/^Ver otros (\d+) avisos$/,ca:m=>'Veure altres '+m[1]+' avisos',en:m=>'View '+m[1]+' other notices'},
    {re:/^Los (\d+) registros de la selección tienen lectura real confirmada, 0 kWh y siguen teniendo importe facturado\.$/,ca:m=>'Els '+m[1]+' registres de la selecció tenen lectura real confirmada, 0 kWh i continuen tenint import facturat.',en:m=>'The '+m[1]+' selected records have confirmed actual readings, 0 kWh and still have a billed amount.'},
    {re:/^Hay (\d+) registros consecutivos con 0 kWh facturados, pero la lectura real no está confirmada en todos ellos\. Sin lectura distribuidora: (\d+)\. Estimada: (\d+)\. No determinada: (\d+)\.$/,ca:m=>'Hi ha '+m[1]+' registres consecutius amb 0 kWh facturats, però la lectura real no està confirmada en tots. Sense lectura de distribuïdora: '+m[2]+'. Estimada: '+m[3]+'. No determinada: '+m[4]+'.',en:m=>'There are '+m[1]+' consecutive records with 0 billed kWh, but actual readings are not confirmed for all of them. No distributor reading: '+m[2]+'. Estimated: '+m[3]+'. Undetermined: '+m[4]+'.'},
    {re:/^Ver (\d+) registro\(s\) de origen$/,ca:m=>'Veure '+m[1]+' registre(s) d’origen',en:m=>'View '+m[1]+' source record(s)'},
    {re:/^(\d+) pendiente\(s\) de revisión técnica$/,ca:m=>m[1]+' pendent(s) de revisió tècnica',en:m=>m[1]+' pending technical review'},
    {re:/^Detalle a revisar \((\d+)\)$/,ca:m=>'Detall per revisar ('+m[1]+')',en:m=>'Detail to review ('+m[1]+')'},
    {re:/^Factura (.+) · (.+)$/,ca:m=>'Factura '+m[1]+' · '+translateString(m[2],'ca'),en:m=>'Invoice '+m[1]+' · '+translateString(m[2],'en')},
    {re:/^Histórico: 0\/(\d+) · validando y guardando…$/,ca:m=>"Històric: 0/"+m[1]+' · validant i desant…',en:m=>'History: 0/'+m[1]+' · validating and saving…'},
    {re:/^Histórico: (\d+)\/(\d+) · ✓? ?(\d+) guardadas · (\d+) completas · (\d+) a revisar · (\d+) errores(?: · (\d+) no guardadas.*)?$/,ca:m=>"Històric: "+m[1]+'/'+m[2]+' · '+m[3]+' desades · '+m[4]+' completes · '+m[5]+' per revisar · '+m[6]+' errors'+(m[7]?' · '+m[7]+' no desades':''),en:m=>'History: '+m[1]+'/'+m[2]+' · '+m[3]+' saved · '+m[4]+' complete · '+m[5]+' to review · '+m[6]+' errors'+(m[7]?' · '+m[7]+' not saved':'')},
    {re:/^(\d+) titular(?:es)? · (\d+) activo(?:s)? · (\d+) factura(?:s)?$/,ca:m=>m[1]+' '+(m[1]==='1'?'titular':'titulars')+' · '+m[2]+' '+(m[2]==='1'?'actiu':'actius')+' · '+m[3]+' '+(m[3]==='1'?'factura':'factures'),en:m=>m[1]+' '+(m[1]==='1'?'account holder':'account holders')+' · '+m[2]+' active · '+m[3]+' '+(m[3]==='1'?'invoice':'invoices')},
    {re:/^(\d+) suministro(?:s)? · (\d+) activo(?:s)? · (\d+) factura(?:s)?$/,ca:m=>m[1]+' '+(m[1]==='1'?'subministrament':'subministraments')+' · '+m[2]+' '+(m[2]==='1'?'actiu':'actius')+' · '+m[3]+' '+(m[3]==='1'?'factura':'factures'),en:m=>m[1]+' '+(m[1]==='1'?'supply point':'supply points')+' · '+m[2]+' active · '+m[3]+' '+(m[3]==='1'?'invoice':'invoices')},
    {re:/^(\d+) titular(?:es)? · (\d+) suministro(?:s)? · (\d+) factura(?:s)?$/,ca:m=>m[1]+' '+(m[1]==='1'?'titular':'titulars')+' · '+m[2]+' '+(m[2]==='1'?'subministrament':'subministraments')+' · '+m[3]+' '+(m[3]==='1'?'factura':'factures'),en:m=>m[1]+' '+(m[1]==='1'?'account holder':'account holders')+' · '+m[2]+' '+(m[2]==='1'?'supply point':'supply points')+' · '+m[3]+' '+(m[3]==='1'?'invoice':'invoices')},
    {re:/^(\d+) factura(?:s)?$/,ca:m=>m[1]+' '+(m[1]==='1'?'factura':'factures'),en:m=>m[1]+' '+(m[1]==='1'?'invoice':'invoices')},
    {re:/^⚠ La última factura válida indica otro titular fiscal: (.+)$/,ca:m=>'⚠ La darrera factura vàlida indica un altre titular fiscal: '+m[1],en:m=>'⚠ The latest valid invoice shows a different tax account holder: '+m[1]},
    {re:/^⚠ Misma identidad fiscal con nombre actualizado: (.+)$/,ca:m=>'⚠ Mateixa identitat fiscal amb nom actualitzat: '+m[1],en:m=>'⚠ Same tax identity with updated name: '+m[1]}
  ];

  let current='es';
  let observer=null;
  let reverseText=new Map();
  const reverseAttr={placeholder:new Map(),'aria-label':new Map(),title:new Map()};
  const textSource=new WeakMap();
  const textRendered=new WeakMap();
  const attrSource=new WeakMap();
  const attrRendered=new WeakMap();
  let titleSource='';

  function safeStored(){
    try{
      const v=root.localStorage?.getItem(STORAGE_KEY);
      return SUPPORTED.includes(v)?v:null;
    }catch{return null;}
  }
  function safeStore(v){
    try{root.localStorage?.setItem(STORAGE_KEY,v);}catch{}
  }
  Object.assign(CATALOG, {
  "Ganancia variable Feníe · interna": {
    "ca": "Guany variable Feníe · intern",
    "en": "Feníe variable earnings · internal"
  },
  "Introduce la retribución que quieres probar y la comisión variable que Feníe indica para ese valor. La retribución y la comisión no son lo mismo. No cambia el precio al cliente.": {
    "ca": "Introdueix la retribució que vols provar i la comissió variable que Feníe indica per a aquest valor. La retribució i la comissió no són el mateix. No canvia el preu del client.",
    "en": "Enter the remuneration you want to test and the variable commission Feníe shows for that value. Remuneration and commission are different. This does not change the customer price."
  },
  "Consumo anual para la comisión (kWh)": {
    "ca": "Consum anual per a la comissió (kWh)",
    "en": "Annual consumption for commission (kWh)"
  },
  "Unidad de retribución": {
    "ca": "Unitat de retribució",
    "en": "Remuneration unit"
  },
  "Referencia (opcional)": {
    "ca": "Referència (opcional)",
    "en": "Reference (optional)"
  },
  "A probar": {
    "ca": "Per provar",
    "en": "To test"
  },
  "Retribución": {
    "ca": "Retribució",
    "en": "Remuneration"
  },
  "Retribución de referencia": {
    "ca": "Retribució de referència",
    "en": "Reference remuneration"
  },
  "Retribución a probar": {
    "ca": "Retribució per provar",
    "en": "Remuneration to test"
  },
  "Comisión variable (€/MWh)": {
    "ca": "Comissió variable (€/MWh)",
    "en": "Variable commission (€/MWh)"
  },
  "Comisión variable de referencia (€/MWh)": {
    "ca": "Comissió variable de referència (€/MWh)",
    "en": "Reference variable commission (€/MWh)"
  },
  "Comisión variable a probar (€/MWh)": {
    "ca": "Comissió variable per provar (€/MWh)",
    "en": "Variable commission to test (€/MWh)"
  },
  "Ingreso variable al año:": {
    "ca": "Ingrés variable anual:",
    "en": "Annual variable earnings:"
  },
  "Diferencia anual frente a la referencia:": {
    "ca": "Diferència anual respecte de la referència:",
    "en": "Annual difference from reference:"
  },
  "Se usa el consumo anual escrito aquí.": {
    "ca": "S’utilitza el consum anual introduït aquí.",
    "en": "Uses the annual consumption entered here."
  },
  "Se usa el consumo anual de la simulación.": {
    "ca": "S’utilitza el consum anual de la simulació.",
    "en": "Uses the simulation’s annual consumption."
  },
  "Introduce el consumo de un año. No se extrapola una factura.": {
    "ca": "Introdueix el consum d’un any. No s’extrapola una factura.",
    "en": "Enter a full year of consumption. A bill is not extrapolated."
  },
  "Sin consumo anual": {
    "ca": "Sense consum anual",
    "en": "No annual consumption"
  },
  "Solo comisión variable, sin cuotas ni bonus. Los pares introducidos se recuerdan mientras sigas en esta simulación; no se guardan ni salen en el PDF.": {
    "ca": "Només la comissió variable, sense quotes ni bonificacions. Els parells introduïts es mantenen en aquesta simulació; no es desen ni surten al PDF.",
    "en": "Variable commission only, excluding fixed payments and bonuses. Entered pairs are kept in this simulation only; they are not saved or included in the PDF."
  }
});
  Object.assign(CATALOG, {
  "Cálculo con la comisión introducida.": {
    "ca": "Càlcul amb la comissió introduïda.",
    "en": "Calculated using the entered commission."
  },
  "Estimación: referencia del producto, no de la retribución elegida.": {
    "ca": "Estimació: referència del producte, no de la retribució triada.",
    "en": "Estimate: product reference, not the selected remuneration."
  },
  "Estimación: horquilla de Feníe para este producto.": {
    "ca": "Estimació: interval de Feníe per a aquest producte.",
    "en": "Estimate: Feníe’s range for this product."
  },
  "Estimación: horquilla de fijos del mismo segmento; producto pendiente de confirmar.": {
    "ca": "Estimació: interval de fixos del mateix segment; producte pendent de confirmar.",
    "en": "Estimate: range for fixed offers in the same segment; product not confirmed."
  },
  "Sin una referencia vigente. Introduce la comisión de la oferta.": {
    "ca": "Sense referència vigent. Introdueix la comissió de l’oferta.",
    "en": "No current reference. Enter the commission from the offer."
  },
  "La diferencia se calcula con las dos comisiones confirmadas.": {
    "ca": "La diferència es calcula amb les dues comissions confirmades.",
    "en": "The difference is calculated using both confirmed commissions."
  }
});
  Object.assign(CATALOG,{
    "Introduce la misma comisión variable (€/MWh) que eliges en Feníe. La comisión a probar se suma al precio base de energía. La potencia no cambia.":{ca:"Introdueix la mateixa comissió variable (€/MWh) que tries a Feníe. La comissió de prova se suma al preu base de l’energia. La potència no canvia.",en:"Enter the variable commission (€/MWh) you select in Feníe. The trial commission is added to the base energy price. Power charges stay the same."},
    "Recargo anual al cliente sin impuestos:":{ca:"Recàrrec anual al client sense imposts:",en:"Annual customer surcharge before tax:"},
    "Base + comisión a probar":{ca:"Base + comissió de prova",en:"Base + trial commission"},
    "Sin comisión":{ca:"Sense comissió",en:"No commission"},
    "Estimación: referencia del producto; no sustituye la comisión de tu oferta.":{ca:"Estimació: referència del producte; no substitueix la comissió de la teva oferta.",en:"Estimate: product reference, not a substitute for the commission in your offer."},
    "Coste y ganancia Feníe":{ca:"Cost i guany Feníe",en:"Feníe cost and earnings"},
    "Tarifario Feníe":{ca:"Tarifari Feníe",en:"Feníe tariffs"},
    "Captación":{ca:"Captació",en:"Acquisition"},
    "Renovación":{ca:"Renovació",en:"Renewal"},
    "De 0,20 a 8 €/MWh":{ca:"De 0,20 a 8 €/MWh",en:"€0.20 to €8/MWh"},
    "Introduce una comisión entre 0,20 y 8 €/MWh.":{ca:"Introdueix una comissió entre 0,20 i 8 €/MWh.",en:"Enter a commission between €0.20 and €8/MWh."},
    "Aceptada":{ca:"Acceptada",en:"Accepted"},
    "Sin aceptar":{ca:"Sense acceptar",en:"Not accepted"},
    "Marcar como aceptada":{ca:"Marca com a acceptada",en:"Mark as accepted"},
    "Desmarcar aceptación":{ca:"Desmarca l’acceptació",en:"Undo acceptance"},
    "Oferta marcada como aceptada.":{ca:"Oferta marcada com a acceptada.",en:"Offer marked as accepted."},
    "Aceptación retirada.":{ca:"Acceptació retirada.",en:"Acceptance undone."},
    "Comisión variable Feníe (€/MWh)":{ca:"Comissió variable Feníe (€/MWh)",en:"Feníe variable commission (€/MWh)"},
    "Sin indicar":{ca:"Sense indicar",en:"Not entered"},
    "Se suma solo a la energía. La potencia no cambia.":{ca:"Només se suma a l’energia. La potència no canvia.",en:"Added to energy only. Power costs do not change."},
    "Coste total del cliente":{ca:"Cost total del client",en:"Total customer cost"},
    "Ganancia bruta anual (interna)":{ca:"Guany brut anual (intern)",en:"Gross annual earnings (internal)"},
    "Costes anuales":{ca:"Costs anuals",en:"Annual costs"},
    "Costes · media mensual":{ca:"Costs · mitjana mensual",en:"Costs · monthly average"},
    "kWh · media mensual":{ca:"kWh · mitjana mensual",en:"kWh · monthly average"},
    "Costes de la simulación":{ca:"Costs de la simulació",en:"Simulation costs"},
    "Antes de impuestos.":{ca:"Abans d’imposts.",en:"Before taxes."},
    "Con la comisión indicada.":{ca:"Amb la comissió indicada.",en:"Using the entered commission."},
    "Sin consumo anual: no se extrapola una factura.":{ca:"Sense consum anual: no s’extrapola una factura.",en:"No annual usage: a single invoice is not extrapolated."},
    "Estimación de Feníe. El coste mostrado usa el precio base.":{ca:"Estimació de Feníe. El cost mostrat fa servir el preu base.",en:"Feníe estimate. The displayed cost uses the base price."},
    "Sin comisión ni referencia vigente.":{ca:"Sense comissió ni referència vigent.",en:"No commission or valid reference."},
    "Introduce una comisión válida en €/MWh.":{ca:"Introdueix una comissió vàlida en €/MWh.",en:"Enter a valid commission in €/MWh."},
    "Solo comisión variable, sin cuotas ni bonus. Al guardar, la ganancia queda en la ficha interna, no en el PDF.":{ca:"Només comissió variable, sense quotes ni bonificacions. En desar la simulació, el guany queda a la fitxa interna, no al PDF.",en:"Variable commission only, excluding fixed payments and bonuses. Saving puts the earnings in the internal supply record, not the PDF."},
    "Solo comisión variable, sin cuotas ni bonus. El cálculo es interno: no se guarda ni sale en el PDF.":{ca:"Només comissió variable, sense quotes ni bonificacions. El càlcul és intern: no es desa ni surt al PDF.",en:"Variable commission only, excluding fixed payments and bonuses. This internal calculation is not saved or included in the PDF."}
  });
  function rebuildReverse(){
    reverseText=new Map();
    for(const [source,translations] of Object.entries(CATALOG)){
      const all={es:source,...translations};
      for(const lang of SUPPORTED){
        const value=String(all[lang]??source);
        if(value&&!reverseText.has(value))reverseText.set(value,source);
      }
    }
    for(const attr of Object.keys(reverseAttr)){
      reverseAttr[attr]=new Map();
      const sourceMap=ATTRIBUTE_CATALOG[attr]||{};
      for(const [source,translations] of Object.entries(sourceMap)){
        const all={es:source,...translations};
        for(const lang of SUPPORTED){
          const value=String(all[lang]??source);
          if(value&&!reverseAttr[attr].has(value))reverseAttr[attr].set(value,source);
        }
      }
    }
  }
  rebuildReverse();

  function patternFor(source,lang){
    if(lang==='es')return source;
    for(const item of PATTERNS){
      const match=String(source).match(item.re);
      if(match)return item[lang]?.(match)??source;
    }
    return source;
  }
  function translateString(source,lang=current){
    const raw=String(source??'');
    const key=Object.prototype.hasOwnProperty.call(CATALOG,raw)?raw:reverseText.get(raw);
    if(key){
      if(lang==='es')return key;
      return String(CATALOG[key]?.[lang]??key);
    }
    return patternFor(raw,lang);
  }
  function textFor(source,lang=current){return translateString(source,lang)}
  function attrFor(attr,value,lang=current){
    const sourceMap=ATTRIBUTE_CATALOG[attr]||{};
    const raw=String(value??'');
    const key=Object.prototype.hasOwnProperty.call(sourceMap,raw)?raw:reverseAttr[attr]?.get(raw);
    if(key){
      if(lang==='es')return key;
      return String(sourceMap[key]?.[lang]??key);
    }
    return translateString(raw,lang);
  }
  function translatedCandidate(source,lang=current){
    const exact=Object.prototype.hasOwnProperty.call(CATALOG,source)||reverseText.has(source);
    const translated=translateString(source,lang);
    return {translated,known:exact||translated!==source};
  }
  function translateTextNode(node){
    if(!node||node.nodeType!==3)return;
    const parent=node.parentElement;
    if(!parent||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/i.test(parent.tagName))return;
    const raw=node.nodeValue||'',trimmed=raw.trim();
    if(!trimmed)return;
    let source=textSource.get(node);
    const last=textRendered.get(node);
    if(!source||trimmed!==last){
      const normalized=reverseText.get(trimmed)||trimmed;
      const candidate=translatedCandidate(normalized,current);
      if(!candidate.known){
        textSource.delete(node);textRendered.delete(node);
        return;
      }
      source=normalized;
      textSource.set(node,source);
    }
    const translated=translateString(source,current);
    textRendered.set(node,translated);
    if(translated===trimmed)return;
    const at=raw.indexOf(trimmed);
    node.nodeValue=raw.slice(0,at)+translated+raw.slice(at+trimmed.length);
  }
  function attrMaps(el){
    if(!attrSource.has(el))attrSource.set(el,{});
    if(!attrRendered.has(el))attrRendered.set(el,{});
    return {sources:attrSource.get(el),rendered:attrRendered.get(el)};
  }
  function translateAttributes(el){
    if(!el||el.nodeType!==1)return;
    const maps=attrMaps(el);
    for(const attr of ['placeholder','aria-label','title']){
      if(!el.hasAttribute(attr))continue;
      const raw=el.getAttribute(attr)||'';
      let source=maps.sources[attr];
      const last=maps.rendered[attr];
      if(!source||raw!==last){
        const map=reverseAttr[attr];
        const normalized=map?.get(raw)||reverseText.get(raw)||raw;
        const translated=attrFor(attr,normalized,current);
        const known=translated!==normalized||Object.prototype.hasOwnProperty.call(ATTRIBUTE_CATALOG[attr]||{},normalized)||Object.prototype.hasOwnProperty.call(CATALOG,normalized);
        if(!known){
          delete maps.sources[attr];delete maps.rendered[attr];
          continue;
        }
        source=normalized;
        maps.sources[attr]=source;
      }
      const translated=attrFor(attr,source,current);
      maps.rendered[attr]=translated;
      if(translated!==raw)el.setAttribute(attr,translated);
    }
  }
  function translateTree(rootNode){
    if(!rootNode)return;
    if(rootNode.nodeType===3){translateTextNode(rootNode);return;}
    if(rootNode.nodeType!==1&&rootNode.nodeType!==9&&rootNode.nodeType!==11)return;
    if(rootNode.nodeType===1)translateAttributes(rootNode);
    const doc=root.document;
    if(!doc?.createTreeWalker)return;
    const walker=doc.createTreeWalker(rootNode,root.NodeFilter.SHOW_TEXT);
    let n;
    while((n=walker.nextNode()))translateTextNode(n);
    if(rootNode.querySelectorAll)rootNode.querySelectorAll('[placeholder],[aria-label],[title]').forEach(translateAttributes);
  }
  function sourceTextOf(node){
    if(!node)return'';
    if(node.nodeType===3){
      const raw=node.nodeValue||'',trimmed=raw.trim();
      if(!trimmed)return raw;
      const source=textSource.get(node)||reverseText.get(trimmed)||trimmed;
      const at=raw.indexOf(trimmed);
      return raw.slice(0,at)+source+raw.slice(at+trimmed.length);
    }
    if(node.nodeType!==1&&node.nodeType!==9&&node.nodeType!==11)return'';
    const parts=[];
    node.childNodes?.forEach(child=>{
      if(child.nodeType===3)parts.push(sourceTextOf(child));
      else if(child.nodeType===1)parts.push(sourceTextOf(child));
    });
    return parts.join('').replace(/\s+/g,' ').trim();
  }

  function syncSelectors(){
    root.document?.querySelectorAll('[data-ibt-language-select]').forEach(el=>{
      if(el.value!==current)el.value=current;
    });
  }
  function applyLanguage(lang,{persist=true,emit=true}={}){
    const next=SUPPORTED.includes(lang)?lang:'es';
    current=next;
    if(persist)safeStore(next);
    if(root.document?.documentElement){root.document.documentElement.lang=next;root.document.documentElement.dataset.language=next;}
    syncSelectors();
    translateTree(root.document?.body);
    if(root.document){
      if(!titleSource)titleSource=reverseText.get(root.document.title)||root.document.title||'BT Energía · Asesor Energético Alpha';
      root.document.title=translateString(titleSource,next);
    }
    if(emit&&root.dispatchEvent)root.dispatchEvent(new CustomEvent('ibt:languagechange',{detail:{language:next,locale:LOCALES[next]}}));
    return next;
  }
  function bindSelectors(){
    root.document?.querySelectorAll('[data-ibt-language-select]').forEach(el=>{
      if(el.dataset.ibtLanguageBound==='1')return;
      el.dataset.ibtLanguageBound='1';
      el.addEventListener('change',()=>applyLanguage(el.value));
    });
    syncSelectors();
  }
  function startObserver(){
    if(observer||!root.MutationObserver||!root.document?.body)return;
    observer=new MutationObserver(records=>{
      for(const record of records){
        if(record.type==='childList')record.addedNodes?.forEach(translateTree);
        else if(record.type==='characterData')translateTextNode(record.target);
        else if(record.type==='attributes')translateAttributes(record.target);
      }
      bindSelectors();
    });
    observer.observe(root.document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['placeholder','aria-label','title']});
  }
  function init(){
    current=safeStored()||'es';
    titleSource=root.document?.title||'BT Energía · Asesor Energético Alpha';
    bindSelectors();
    applyLanguage(current,{persist:false,emit:false});
    startObserver();
  }

  root.IBTI18n=Object.freeze({
    supported:SUPPORTED,
    locales:LOCALES,
    get language(){return current;},
    get locale(){return LOCALES[current];},
    setLanguage:applyLanguage,
    t:textFor,
    translateTree,
    sourceText:sourceTextOf,
    register(entries={}){
      Object.assign(CATALOG,entries);
      rebuildReverse();
      translateTree(root.document?.body);
    }
  });

  if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})(typeof globalThis!=='undefined'?globalThis:this);
