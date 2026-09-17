/*!
 * excel-mapper.js
 * Converte entre o modelo interno de "features" (usado pelo mapa e pelo kmz-generator)
 * e um formato tabular (linhas de planilha), para permitir importar/exportar via Excel.
 * Isomórfico: não depende da biblioteca XLSX diretamente - trabalha só com arrays de
 * objetos JS simples, que depois são escritos/lidos por SheetJS na camada de UI.
 *
 * Planilha "Pontos": Nome | Tipo | Descricao | CEP | Endereco | Latitude | Longitude
 *   Tipo aceito: Bloqueio | Obra | Sentido Invertido | Referencia | Bloco de Carnaval |
 *                Ponto A | Ponto B | Generico
 *
 * Planilha "Rotas": RotaID | Nome | Descricao | Cor | Ordem | CEP | Endereco | Latitude | Longitude
 *   Todas as linhas com o mesmo RotaID formam uma única rota (LineString),
 *   ordenadas pelo campo Ordem (1, 2, 3, ...).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ExcelMapper = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var TIPO_LABEL_TO_ICON = {
    "bloqueio": "bloqueio",
    "obra": "obra",
    "sentido invertido": "sentido_invertido",
    "referencia": "referencia",
    "referência": "referencia",
    "bloco de carnaval": "bloco_carnaval",
    "ponto a": "ponto_a",
    "ponto b": "ponto_b",
    "generico": "ponto_generico",
    "genérico": "ponto_generico",
  };

  var ICON_TO_TIPO_LABEL = {
    bloqueio: "Bloqueio",
    obra: "Obra",
    sentido_invertido: "Sentido Invertido",
    referencia: "Referência",
    bloco_carnaval: "Bloco de Carnaval",
    ponto_a: "Ponto A",
    ponto_b: "Ponto B",
    ponto_generico: "Genérico",
  };

  function normalizeKey(str) {
    return String(str || "")
      .trim()
      .toLowerCase();
  }

  function iconTypeFromLabel(label) {
    var key = normalizeKey(label);
    return TIPO_LABEL_TO_ICON[key] || "ponto_generico";
  }

  function tipoLabelFromIconType(iconType) {
    return ICON_TO_TIPO_LABEL[iconType] || "Genérico";
  }

  function toNumberOrNull(v) {
    if (v === undefined || v === null || v === "") return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  /**
   * Converte o array de features (modelo interno) em duas listas de linhas
   * (pontos e rotas), prontas para virar planilhas Excel.
   */
  function featuresToRows(features) {
    features = features || [];
    var pontos = [];
    var rotas = [];

    features.forEach(function (f) {
      if (f.type === "point") {
        var coord = f.coordinates || [];
        pontos.push({
          Nome: f.name || "",
          Tipo: tipoLabelFromIconType(f.iconType),
          Descricao: f.description || "",
          CEP: f.cep || "",
          Endereco: f.endereco || "",
          Latitude: coord[1] !== undefined ? coord[1] : "",
          Longitude: coord[0] !== undefined ? coord[0] : "",
        });
      } else if (f.type === "line" || f.type === "polygon") {
        var coords = f.coordinates || [];
        coords.forEach(function (c, idx) {
          rotas.push({
            RotaID: f.id || f.name || "rota",
            Nome: f.name || "",
            Descricao: f.description || "",
            Cor: f.color || "",
            GeoTipo: f.type === "polygon" ? "Poligono" : "Linha",
            Ordem: idx + 1,
            CEP: "",
            Endereco: "",
            Latitude: c[1],
            Longitude: c[0],
          });
        });
      }
    });

    return { pontos: pontos, rotas: rotas };
  }

  /**
   * Converte linhas de planilha (pontos e rotas) de volta para o modelo interno
   * de features. Linhas sem Latitude/Longitude preenchidas são retornadas
   * separadamente em "pendentesGeocodificacao" para que a camada de UI possa
   * buscar as coordenadas via CEP/endereço antes de virarem features completas.
   */
  function rowsToFeatures(pontosRows, rotasRows) {
    pontosRows = pontosRows || [];
    rotasRows = rotasRows || [];

    var features = [];
    var pendentesGeocodificacao = [];
    var erros = [];

    pontosRows.forEach(function (row, i) {
      var lat = toNumberOrNull(row.Latitude);
      var lng = toNumberOrNull(row.Longitude);
      var base = {
        id: "ponto_import_" + i + "_" + Date.now(),
        type: "point",
        name: row.Nome || ("Ponto " + (i + 1)),
        description: row.Descricao || "",
        iconType: iconTypeFromLabel(row.Tipo),
        cep: row.CEP || "",
        endereco: row.Endereco || "",
      };
      if (lat !== null && lng !== null) {
        base.coordinates = [lng, lat];
        features.push(base);
      } else if (row.CEP || row.Endereco) {
        pendentesGeocodificacao.push(
          Object.assign({}, base, { origemPlanilha: "Pontos", linha: i + 2 })
        );
      } else {
        erros.push(
          "Linha " + (i + 2) + " da planilha Pontos ('" + base.name + "') não tem Latitude/Longitude nem CEP/Endereço."
        );
      }
    });

    // Agrupa linhas de rota por RotaID, preservando a ordem de "Ordem"
    var grupos = {};
    var ordemGrupos = [];
    rotasRows.forEach(function (row) {
      var rid = row.RotaID || row.Nome || "rota_sem_id";
      if (!grupos[rid]) {
        grupos[rid] = [];
        ordemGrupos.push(rid);
      }
      grupos[rid].push(row);
    });

    ordemGrupos.forEach(function (rid) {
      var rows = grupos[rid].slice();
      rows.sort(function (a, b) {
        return (toNumberOrNull(a.Ordem) || 0) - (toNumberOrNull(b.Ordem) || 0);
      });

      var coords = [];
      var algumPendente = false;
      rows.forEach(function (row) {
        var lat = toNumberOrNull(row.Latitude);
        var lng = toNumberOrNull(row.Longitude);
        if (lat !== null && lng !== null) {
          coords.push([lng, lat]);
        } else {
          algumPendente = true;
        }
      });

      var first = rows[0] || {};
      var geoTipo = normalizeKey(first.GeoTipo) === "poligono" ? "polygon" : "line";

      if (algumPendente) {
        erros.push(
          "Rota '" + (first.Nome || rid) + "' tem pontos sem Latitude/Longitude preenchidas (geocodificação de rota por CEP ainda não suportada automaticamente; preencha lat/long para rotas)."
        );
        return;
      }

      if (coords.length < 2) {
        erros.push("Rota '" + (first.Nome || rid) + "' tem menos de 2 pontos válidos e foi ignorada.");
        return;
      }

      features.push({
        id: "rota_import_" + rid + "_" + Date.now(),
        type: geoTipo,
        name: first.Nome || String(rid),
        description: first.Descricao || "",
        color: first.Cor || "#193257",
        coordinates: coords,
      });
    });

    return { features: features, pendentesGeocodificacao: pendentesGeocodificacao, erros: erros };
  }

  return {
    iconTypeFromLabel: iconTypeFromLabel,
    tipoLabelFromIconType: tipoLabelFromIconType,
    featuresToRows: featuresToRows,
    rowsToFeatures: rowsToFeatures,
  };
});
