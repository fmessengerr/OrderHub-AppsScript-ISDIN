/**
 * Gmail (adjuntos de OC → bandeja de Drive) y menú «Order Hub» de la planilla.
 *
 * Gmail: los correos con la etiqueta «OC» que aún no tienen «OC/leída». Cada adjunto admitido queda en la bandeja;
 * el correo queda con «OC/leída». La lectura y revisión se hacen en la app (ahí se ve cada excepción).
 * Opcional: un disparador cada 15 minutos deja la bandeja al día sola.
 */

var ETIQUETA_OC = 'OC';
var ETIQUETA_LEIDA = 'OC/leída';

/** Lee los correos pendientes. Devuelve {archivos, correos, omitidos}. También la usa el disparador por tiempo. */
function leerCorreosOC() {
  var leida = GmailApp.getUserLabelByName(ETIQUETA_LEIDA) || GmailApp.createLabel(ETIQUETA_LEIDA);
  if (!GmailApp.getUserLabelByName(ETIQUETA_OC)) GmailApp.createLabel(ETIQUETA_OC);
  var hilos = GmailApp.search('label:"' + ETIQUETA_OC + '" -label:"' + ETIQUETA_LEIDA + '" has:attachment', 0, 30);
  var resumen = { archivos: 0, correos: 0, omitidos: [] };
  var cargas = [];
  var ahora = ahora_().iso;
  hilos.forEach(function (hilo) {
    hilo.getMessages().forEach(function (msg) {
      msg.getAttachments({ includeInlineImages: false }).forEach(function (adj) {
        var nombre = adj.getName();
        if (EXTENSIONES.indexOf(extension(nombre)) < 0) { resumen.omitidos.push(nombre); return; }
        try {
          guardarEnBandeja_(nombre, adj.copyBlob());
          resumen.archivos++;
          cargas.push([ahora, '', nombre, 'Gmail: ' + msg.getFrom(), 'En bandeja', '', msg.getSubject()]);
        } catch (e) {
          resumen.omitidos.push(nombre + ' (' + e.message + ')');
        }
      });
    });
    hilo.addLabel(leida);
    resumen.correos++;
  });
  if (cargas.length) registrarCargas_(cargas);
  return resumen;
}

function activarGmailAutomatico_() {
  desactivarGmailAutomatico_();
  ScriptApp.newTrigger('leerCorreosOC').timeBased().everyMinutes(15).create();
}

function desactivarGmailAutomatico_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'leerCorreosOC') ScriptApp.deleteTrigger(t);
  });
}

// --------------------------------------------------------------------------- menú de la planilla

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Order Hub')
    .addItem('Abrir Order Hub', 'menuAbrirApp')
    .addSeparator()
    .addItem('Leer correos con etiqueta «OC» ahora', 'menuLeerCorreos')
    .addItem('Leer correos automáticamente (cada 15 min)', 'menuActivarGmail')
    .addItem('Dejar de leer correos automáticamente', 'menuDesactivarGmail')
    .addSeparator()
    .addItem('Importar maestro desde un Excel de Drive…', 'menuImportarMaestro')
    .addItem('Importar Datos logísticos desde un Excel de Drive…', 'menuImportarLogisticos')
    .addItem('Configurar por primera vez', 'menuConfigurar')
    .addToUi();
}

function menuConfigurar() {
  var r = configurarOrderHub_(SpreadsheetApp.getActive());
  SpreadsheetApp.getUi().alert('Order Hub quedó configurado.\n\nCarpeta en Drive: ' + r.raiz + '\n\nSiguiente paso: ' +
    '«Importar maestro desde un Excel de Drive…» y luego publicar la app web (ver la guía).');
}

function menuAbrirApp() {
  var url = ScriptApp.getService().getUrl();
  var ui = SpreadsheetApp.getUi();
  if (!url) {
    ui.alert('La app web aún no está publicada. En el editor de Apps Script: Implementar → Nueva implementación → ' +
      'Aplicación web. Luego vuelva a este menú.');
    return;
  }
  var html = HtmlService.createHtmlOutput('<p style="font-family:Arial">Abra Order Hub en una pestaña nueva:</p>' +
    '<p style="font-family:Arial"><a href="' + url + '" target="_blank" rel="noopener">' + url + '</a></p>')
    .setWidth(520).setHeight(130);
  ui.showModalDialog(html, 'Order Hub');
}

function menuLeerCorreos() {
  var r = leerCorreosOC();
  SpreadsheetApp.getUi().alert(r.archivos + ' archivo(s) de ' + r.correos + ' correo(s) quedaron en la bandeja.' +
    (r.omitidos.length ? '\n\nNo se guardaron: ' + r.omitidos.join(', ') : ''));
}

function menuActivarGmail() {
  activarGmailAutomatico_();
  SpreadsheetApp.getUi().alert('Listo: cada 15 minutos se leen los correos con la etiqueta «OC».');
}

function menuDesactivarGmail() {
  desactivarGmailAutomatico_();
  SpreadsheetApp.getUi().alert('Se dejó de leer correos automáticamente.');
}

function pedirIdDrive_(titulo) {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt(titulo, 'Pegue el enlace o el ID del archivo Excel en Drive:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  var id = (r.getResponseText().match(/[-\w]{25,}/) || [])[0];
  if (!id) { ui.alert('No se reconoce un ID de Drive en el texto.'); return null; }
  return id;
}

function menuImportarMaestro() {
  var id = pedirIdDrive_('Importar maestro (Order_Hub_Maestros_Base.xlsx)');
  if (!id) return;
  var r = importarMaestroDesdeDrive_(id, false);
  SpreadsheetApp.getUi().alert('Maestro importado: ' + r.productos + ' filas de productos y ' + r.destinatarios +
    ' destinatarios.');
}

function menuImportarLogisticos() {
  var id = pedirIdDrive_('Importar Datos logísticos de ISDIN (opcional)');
  if (!id) return;
  var r = importarMaestroDesdeDrive_(id, true);
  SpreadsheetApp.getUi().alert('Datos logísticos importados: ' + r.logisticos + ' filas.');
}
