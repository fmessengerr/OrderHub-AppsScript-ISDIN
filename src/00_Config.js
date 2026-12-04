/**
 * Order Hub Contratos · versión 100 % Google Apps Script.
 *
 * Configura, no programes. Revisa excepciones, no documentos.
 *
 * Orden de los archivos (Apps Script los carga en orden alfabético, todos comparten el mismo ámbito global):
 *   00–11  motor puro (sin servicios de Google): se prueba en Node con pruebas/golden.js
 *   20–29  capa Google: Sheets (maestro y registros), Drive (bandeja, CSV, OCR), Gmail
 *   30     app web (doGet) y funciones que llama la interfaz con google.script.run
 *
 * Constantes SAP: réplica de CONFIG.SAP de Order Hub (orderhub/config.py en la versión Python).
 */

var SAP = Object.freeze({
  clase_pedido: 'ZDIC',
  org_ventas: 'Z005',
  canal: '10',
  sector: '00',             // siempre texto
  max_lineas_pedido: 13,
  posicion_inicial: 10,
  incremento_posicion: 10,
  separador: ';',
  fin_de_linea: '\r\n',     // los CSV históricos usan CRLF, sin salto final y sin BOM
});

/** Estados de una línea (mismo flujo que modelo.py). */
var ESTADO = Object.freeze({
  PENDIENTE: 'PENDIENTE',
  OK_AUTO: 'OK_AUTO',                   // cruzó por una llave sin conflicto y pasó validaciones
  OK_APRENDIDO: 'OK_APRENDIDO',         // cruzó por una equivalencia confirmada antes por un usuario
  OK_MANUAL: 'OK_MANUAL',               // el usuario asignó/corrigió (material validado contra el maestro)
  REVISAR_CONFLICTO: 'REVISAR_CONFLICTO',
  REVISAR_CANTIDAD: 'REVISAR_CANTIDAD',
  SIN_CRUCE: 'SIN_CRUCE',
  OMITIDA: 'OMITIDA',
});

var ESTADOS_OK = [ESTADO.OK_AUTO, ESTADO.OK_APRENDIDO, ESTADO.OK_MANUAL];
var ESTADOS_DEL_USUARIO = [ESTADO.OK_MANUAL, ESTADO.OMITIDA];
var ESTADOS_PENDIENTES = [ESTADO.PENDIENTE, ESTADO.SIN_CRUCE, ESTADO.REVISAR_CONFLICTO, ESTADO.REVISAR_CANTIDAD];

var SEVERIDAD = Object.freeze({ BLOQUEA: 'BLOQUEA', REVISAR: 'REVISAR', INFO: 'INFO' });

/** Pestañas de la planilla de Order Hub. Las de registro tienen las MISMAS cabeceras que el Order Hub original. */
var HOJA = Object.freeze({
  PRODUCTOS: 'Product_Codigos',
  DESTINATARIOS: 'Destinatarios',
  LOGISTICOS: 'Datos_Logisticos',        // opcional: catálogo logístico completo de ISDIN
  PEDIDOS: 'Pedidos',
  DETALLE: 'Pedidos_detalle',
  LOG: 'Log_Auditoria',
  REVISION: 'Lineas_Revision',
  EQUIVALENCIAS: 'Equivalencias_Aprendidas',
  ANULACIONES: 'Anulaciones',
  CARGAS: 'Cargas',
  DESTINOS_AGREGADOS: 'Destinos_Agregados',
  CONTRATOS: 'Contratos',
});

var CABECERAS = Object.freeze({
  Pedidos_detalle: ['N_mes', 'Mes', 'Fecha_procesamiento', 'SAP_ID', 'Cliente', 'Id_destino', 'Destino',
    'Fecha_pedido', 'Orden_compra', 'Material_ID', 'Sku_cliente', 'Codigo_Ean', 'Descriptor', 'PVL',
    'Solicitado', 'Net Sales', 'Backorder', '# Pendientes', 'Fecha despacho', 'OAI', 'Cosact', 'Stock',
    'Peligrosidad', '# Pedido'],
  Pedidos: ['N_mes', 'Mes', 'Fecha_procesamiento', 'Fecha_pedido', 'SAP_ID', 'Cliente', 'Id_destino', 'Destino',
    'Orden_compra', 'Unidades', 'Valor', '# Pedido', 'OAI', 'Usuario', 'OC_Cliente', 'CSV'],
  Log_Auditoria: ['id_proceso', 'fecha', 'usuario', 'cliente', 'oc', 'archivo', 'hash', 'n_lineas', 'n_auto',
    'n_manual', 'n_omitidas', 'pedidos_sap', 'csv', 'duracion_s'],
  Lineas_Revision: ['id_proceso', 'fecha', 'cliente', 'oc', 'n_linea', 'estado', 'motivos', 'valor_original',
    'valor_final'],
  Equivalencias_Aprendidas: ['cliente', 'llave', 'valor', 'material', 'usuario', 'fecha'],
  Anulaciones: ['cliente', 'oc', 'motivo', 'usuario', 'fecha'],
  Cargas: ['fecha', 'cliente', 'archivo', 'via', 'resultado', 'ocs', 'detalle'],
  Destinos_Agregados: ['id_origen', 'nombre_origen', 'id_destino', 'nombre_destino', 'usuario', 'fecha'],
  Contratos: ['cliente', 'json', 'usuario', 'fecha'],
});

/** Columnas que guardan identificadores: se escriben como TEXTO (sin «.0», sin notación científica, con ceros). */
var COLUMNAS_TEXTO = ['SAP_ID', 'Id_destino', 'Orden_compra', 'Material_ID', 'Sku_cliente', 'Codigo_Ean', 'oc',
  'hash', 'valor', 'material', 'id_origen', 'id_destino', 'id_proceso', 'pedidos_sap', 'ocs', 'n_linea', 'fecha', 'json'];

var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre',
  'Noviembre', 'Diciembre'];

var ZONA_HORARIA = 'America/Santiago';

/** Archivos admitidos en la bandeja (cualquier forma en que llegue una OC). */
var EXTENSIONES = ['xlsx', 'xlsm', 'xls', 'csv', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff', 'bmp',
  'txt', 'htm', 'html'];
var MAX_MB = 25;
