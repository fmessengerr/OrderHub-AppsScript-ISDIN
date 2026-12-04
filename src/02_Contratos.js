/**
 * Contratos de cliente (generado desde contratos/*.yaml con herramientas/contratos_a_js.js — no editar a mano).
 * Un cliente nuevo se agrega sin programar desde la app (pestaña «Plantillas»), y queda en la hoja «Contratos».
 */
var CONTRATOS_BASE = {
  "AHUMADA": {
    "cliente": "AHUMADA",
    "alias": "Ahumada",
    "version": 1,
    "solicitante": "11021596",
    "lista_maestro": "AHUM",
    "csv_prefijo": "AHUMADA_Pedidos_",
    "huella": {
      "ext": [
        "pdf"
      ],
      "contiene": [
        "Farmacias Ahumada",
        "TOTAL ITEM",
        "TOTAL CANTIDAD"
      ]
    },
    "lector": "pdf_texto",
    "cabecera": {
      "oc": "\\bNro\\.\\s*(\\d+)",
      "fecha_oc": "\\bFecha:\\s*(\\d{2}/\\d{2}/\\d{4})",
      "fecha_entrega": "Fecha de\\s*:\\s*(\\d{2}/\\d{2}/\\d{4})"
    },
    "fila_regex": "^(?<codigo_cliente>\\d{4,6})\\s+(?:(?<material_impreso>\\d{9}(?:\\d{3})?)\\s+)?(?<descripcion>.+?)\\s+(?<cantidad>\\d{1,3}(?:\\.\\d{3})+|\\d+)\\s+(?<precio>\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:\\s+\\d+(?:[.,]\\d+)?)*\\s*$",
    "totales": {
      "items": "TOTAL ITEM.*\\n\\s*(\\d+)\\s",
      "unidades": "TOTAL ITEM.*\\n\\s*\\d+\\s+(\\d{1,3}(?:\\.\\d{3})+|\\d+)",
      "neto": "TOTAL ITEM.*\\n\\s*\\d+\\s+\\S+\\s+(\\d{1,3}(?:\\.\\d{3})+|\\d+)"
    },
    "llaves": [
      "codigo_cliente",
      "material_impreso"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31124637"
    },
    "reglas": {
      "oai": true
    }
  },
  "CRUZ_VERDE": {
    "cliente": "CRUZ_VERDE",
    "alias": "Cruz Verde",
    "version": 1,
    "solicitante": "11076988",
    "lista_maestro": "CV",
    "csv_prefijo": "SOCOFAR_Pedidos_",
    "huella": {
      "ext": [
        "pdf"
      ],
      "contiene": [
        "SOCOFAR",
        "Nro. OC",
        "Unids."
      ]
    },
    "lector": "pdf_texto",
    "cabecera": {
      "oc": "Nro\\.\\s*OC\\s*:\\s*(\\d+)",
      "fecha_oc": "Fecha de la OC\\s*:\\s*(\\d{2}/\\d{2}/\\d{2,4})"
    },
    "fila_regex": "(?:^|\\s)(?<cantidad>\\d{1,3}(?:\\.\\d{3})+|\\d+)\\s+(?<codigo_cliente>\\d{6})\\b(?:\\s+(?<descripcion>\\S.*))?$",
    "totales": {
      "unidades": "(\\d{1,3}(?:\\.\\d{3})+|\\d+)\\s*\\n\\s*Se requiere"
    },
    "llaves": [
      "codigo_cliente"
    ],
    "pedir_al_usuario": [
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125189"
    },
    "reglas": {
      "oai": true
    }
  },
  "DBS": {
    "cliente": "DBS",
    "alias": "DBS",
    "version": 1,
    "solicitante": "11090279",
    "lista_maestro": null,
    "csv_prefijo": "DBS_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "CodigoArticuloDBS",
        "CodigoArticuloProveedor",
        "NumeroOC"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "NumeroOC",
      "codigo_local": "CodigoLocal",
      "ean": "CodigoArticuloProveedor",
      "descripcion": "DescripcionArticuloProv",
      "cantidad": "CantidadContenida",
      "precio": "PrecioUnitario"
    },
    "llaves": [
      "ean"
    ],
    "pedir_al_usuario": [
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31126743"
    },
    "reglas": {
      "documento_dudoso": "parece un packing list: trae bultos, lote y vencimiento"
    }
  },
  "DERMOTIENDA": {
    "cliente": "DERMOTIENDA",
    "alias": "DermoTienda",
    "version": 1,
    "solicitante": "11084250",
    "lista_maestro": null,
    "csv_prefijo": "DERMOTIENDA_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "Orden de Compra N",
        "DERMOTIENDA",
        "Total Sell In"
      ]
    },
    "lector": "documento_excel",
    "hoja": "OC",
    "cabecera": {
      "oc": "Orden de Compra N\\S*\\s*(\\S+)",
      "fecha_oc": "etiqueta:Fecha:"
    },
    "campos": {
      "ean": "EAN",
      "descripcion": "Descripción",
      "cantidad": "Cant",
      "precio": "C.U. (CLP)"
    },
    "llaves": [
      "ean"
    ],
    "pedir_al_usuario": [
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125350"
    }
  },
  "FALABELLA": {
    "cliente": "FALABELLA",
    "alias": "Falabella",
    "version": 1,
    "solicitante": "11040884",
    "lista_maestro": "FB",
    "csv_prefijo": "FALABELLA_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "Número OC",
        "UPC",
        "Unidades compradas",
        "FAL-CL"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "Número OC",
      "fecha_oc": "Fecha de emisión",
      "fecha_entrega": "Fecha inicio recepción",
      "ean": "UPC",
      "codigo_cliente": "SKU",
      "material_impreso": "Modelo",
      "descripcion": "Descripción",
      "cantidad": "Unidades compradas",
      "precio": "Costo"
    },
    "normalizar": {
      "material_impreso": [
        "quitar:@",
        "regex:-\\d+$",
        "regex:F\\d$"
      ]
    },
    "fecha_formato": "%d-%m-%Y",
    "llaves": [
      "ean",
      "codigo_cliente",
      "material_impreso"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125455"
    }
  },
  "GLOBALPHARMA": {
    "cliente": "GLOBALPHARMA",
    "alias": "GlobalPharma",
    "version": 1,
    "solicitante": "11058157",
    "lista_maestro": null,
    "csv_prefijo": "GLOBALPHARMA_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "# O.C.",
        "Cód. Int.",
        "Ean13"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "# O.C.",
      "fecha_oc": "Fecha OC",
      "material_impreso": "Cód. Int.",
      "ean": "Ean13",
      "descripcion": "Descripción",
      "cantidad": "Cantidad",
      "precio": "Precio"
    },
    "llaves": [
      "ean",
      "material_impreso"
    ],
    "pedir_al_usuario": [
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "11058157"
    }
  },
  "MEDIVEN": {
    "cliente": "MEDIVEN",
    "alias": "Mediven",
    "version": 1,
    "solicitante": "11059182",
    "lista_maestro": null,
    "csv_prefijo": "MEDIVEN_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "Codigo",
        "Descripcion",
        "Cant",
        "CostoPP"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "material_impreso": "Codigo",
      "descripcion": "Descripcion",
      "cantidad": "Cant",
      "precio": "Precio"
    },
    "llaves": [
      "material_impreso"
    ],
    "pedir_al_usuario": [
      "oc",
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125190"
    }
  },
  "MERCADOLIBRE": {
    "cliente": "MERCADOLIBRE",
    "alias": "Mercado Libre",
    "version": 1,
    "solicitante": "11085385",
    "lista_maestro": "MELI",
    "csv_prefijo": "MERCADOLIBRE_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "ID-MATERIAL-SKU",
        "WAREHOUSE",
        "UNITS"
      ]
    },
    "lector": "tabla_excel",
    "hoja": "Confirmar cantidades",
    "campos": {
      "product_id": "SKU",
      "ean": "UPC",
      "descripcion": "PRODUCT",
      "cantidad": "UNITS",
      "destino_texto": "WAREHOUSE"
    },
    "llaves": [
      "ean",
      "product_id"
    ],
    "pedir_al_usuario": [
      "oc",
      "fecha_entrega"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125702"
    },
    "reglas": {
      "documento_dudoso": "es una confirmación de envío a bodega del portal, sin nº de OC"
    }
  },
  "PARIS": {
    "cliente": "PARIS",
    "alias": "Paris",
    "version": 1,
    "solicitante": "11023266",
    "lista_maestro": "PARIS",
    "csv_prefijo": "PARIS_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "N° Orden",
        "SKU Paris",
        "eanproveed1"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "N° Orden",
      "fecha_oc": "Emitida",
      "codigo_local": "Cód. Local Entrega",
      "codigo_cliente": "SKU Paris",
      "ean": "eanproveed1",
      "product_id": "Cód. Prod. Prov.",
      "material_impreso": "Cód. Prod. Prov.",
      "descripcion": "Descripción",
      "cantidad": "Solicitado",
      "precio": "Costo Neto"
    },
    "llaves": [
      "ean",
      "codigo_cliente",
      "product_id",
      "material_impreso"
    ],
    "pedir_al_usuario": [
      "fecha_entrega"
    ],
    "destino": {
      "modo": "MAPA",
      "campo": "codigo_local",
      "mapa": {
        "12": "31125457"
      }
    }
  },
  "PREUNIC": {
    "cliente": "PREUNIC",
    "alias": "Preunic",
    "version": 1,
    "solicitante": "11088056",
    "lista_maestro": "PREUNIC",
    "csv_prefijo": "PREUNIC_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "numero_orden",
        "id_producto",
        "cantidad_ordenada"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "numero_orden",
      "fecha_entrega": "fecha_esperada_recepcion_oc",
      "codigo_cliente": "id_producto",
      "descripcion": "descripcion_producto",
      "cantidad": "cantidad_ordenada"
    },
    "agrupar_por": "oc",
    "llaves": [
      "codigo_cliente"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31126347"
    }
  },
  "RIPLEY": {
    "cliente": "RIPLEY",
    "alias": "Ripley",
    "version": 1,
    "solicitante": "11056263",
    "lista_maestro": "RIPLEY",
    "csv_prefijo": "RIPLEY_Pedidos_",
    "huella": {
      "ext": [
        "xlsx"
      ],
      "contiene": [
        "Numero OC",
        "Cod Art Ripley",
        "Cant Solicitada"
      ]
    },
    "lector": "tabla_excel",
    "campos": {
      "oc": "Numero OC",
      "fecha_oc": "Fecha Generacion",
      "fecha_entrega": "Fecha Entrega",
      "codigo_local": "Cod Suc Entrega",
      "codigo_cliente": "Cod Art Ripley",
      "ean": "UPC",
      "product_id": "Cod Art Proveedor (Case Pack)",
      "material_impreso": "Cod Art Proveedor (Case Pack)",
      "descripcion": "Desc Art Ripley",
      "cantidad": "Cant Solicitada",
      "precio": "Costo Neto Unitario"
    },
    "llaves": [
      "ean",
      "codigo_cliente",
      "product_id",
      "material_impreso"
    ],
    "destino": {
      "modo": "UNICO",
      "id_destino": "31125456"
    }
  },
  "SALCOBRAND": {
    "cliente": "SALCOBRAND",
    "alias": "Salcobrand",
    "version": 1,
    "solicitante": "11019294",
    "lista_maestro": "SB",
    "csv_prefijo": "SALCOBRAND_Pedidos_",
    "huella": {
      "ext": [
        "xls"
      ],
      "contiene": [
        "ORDEN DE COMPRA PROVEEDOR",
        "Codigo de BARRA",
        "Glosa"
      ]
    },
    "lector": "html_xls",
    "cabecera": {
      "oc": "etiqueta:Numero de Orden",
      "fecha_oc": "Fecha Emision\\s*:\\s*\\|?\\s*(\\d{2}/\\d{2}/\\d{4})",
      "fecha_entrega": "Fecha Despacho\\s*:\\s*\\|?\\s*(\\d{2}/\\d{2}/\\d{4})",
      "destino_texto": "etiqueta:Glosa",
      "local_envio": "etiqueta:Local Envio"
    },
    "campos": {
      "codigo_cliente": "Producto",
      "descripcion": "Descripcion",
      "cantidad": "Cantidad",
      "ean": "Codigo de BARRA"
    },
    "llaves": [
      "ean",
      "codigo_cliente"
    ],
    "destino": {
      "modo": "TEXTO",
      "mapa": {
        "IMOLOG": "31125175"
      },
      "por_defecto": "11019294"
    },
    "reglas": {
      "oai": true
    }
  }
};
