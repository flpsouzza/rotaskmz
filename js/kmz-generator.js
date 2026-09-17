/*!
 * kmz-generator.js
 * Módulo central de geração de KML/KMZ para o COR Rio - Ferramenta de Rotas e Interdições.
 * Isomórfico: roda no navegador (window.KmzGenerator) e no Node.js (module.exports),
 * para permitir testes automatizados fora do navegador.
 *
 * Modelo de dados esperado (project):
 * {
 *   name: "Nome do projeto/operação",
 *   description: "Descrição livre",
 *   features: [
 *     {
 *       id: "f1",
 *       type: "point" | "line" | "polygon",
 *       name: "Nome do elemento",
 *       description: "Descrição/observações",
 *       iconType: "bloqueio" | "obra" | "sentido_invertido" | "referencia" |
 *                  "bloco_carnaval" | "ponto_a" | "ponto_b" | "ponto_generico", // usado só em type=point
 *       color: "#RRGGBB",       // usado em line/polygon
 *       coordinates: [lng, lat] // se type=point
 *                  | [[lng,lat], [lng,lat], ...] // se type=line ou polygon (anel externo)
 *     }, ...
 *   ]
 * }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KmzGenerator = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------- Utilitários ----------

  function escapeXml(str) {
    if (str === undefined || str === null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  // Converte #RRGGBB (+ opacidade 0-1) para o formato de cor do KML: aabbggrr
  function hexToKmlColor(hex, opacity) {
    if (opacity === undefined) opacity = 1;
    var h = (hex || "#193257").replace("#", "");
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    var r = h.substring(0, 2);
    var g = h.substring(2, 4);
    var b = h.substring(4, 6);
    var a = Math.round(Math.max(0, Math.min(1, opacity)) * 255)
      .toString(16)
      .padStart(2, "0");
    return (a + b + g + r).toLowerCase();
  }

  function validateLngLat(pair, context) {
    if (!Array.isArray(pair) || pair.length < 2) {
      throw new Error("Coordenada inválida em " + context + ": " + JSON.stringify(pair));
    }
    var lng = Number(pair[0]);
    var lat = Number(pair[1]);
    if (isNaN(lng) || isNaN(lat)) {
      throw new Error("Coordenada não-numérica em " + context + ": " + JSON.stringify(pair));
    }
    if (lat < -90 || lat > 90) {
      throw new Error("Latitude fora do intervalo (-90,90) em " + context + ": " + lat);
    }
    if (lng < -180 || lng > 180) {
      throw new Error("Longitude fora do intervalo (-180,180) em " + context + ": " + lng);
    }
    return [lng, lat];
  }

  function coordsToKml(coordArray) {
    // coordArray: [[lng,lat], ...] -> "lng,lat,0 lng,lat,0 ..."
    return coordArray
      .map(function (c) {
        return c[0] + "," + c[1] + ",0";
      })
      .join(" ");
  }

  // ---------- Construção do KML ----------

  var DEFAULT_LINE_COLOR = "#193257"; // azul marinho da identidade visual
  var DEFAULT_ICON_TYPE = "ponto_generico";

  function buildStylesXml(iconHrefMap) {
    var styles = "";
    Object.keys(iconHrefMap).forEach(function (key) {
      styles +=
        '<Style id="icon-' +
        escapeXml(key) +
        '">' +
        "<IconStyle><scale>1.1</scale><Icon><href>" +
        escapeXml(iconHrefMap[key]) +
        "</href></Icon><hotSpot x=\"0.5\" y=\"0\" xunits=\"fraction\" yunits=\"fraction\"/></IconStyle>" +
        "<LabelStyle><scale>0.9</scale></LabelStyle>" +
        "</Style>\n";
    });
    return styles;
  }

  function featureToPlacemark(feature, opts) {
    if (!feature || !feature.type) {
      throw new Error("Feature sem 'type' definido: " + JSON.stringify(feature));
    }
    var name = escapeXml(feature.name || "");
    var desc = escapeXml(feature.description || "");
    var extended =
      feature.description || feature.tipoLabel
        ? "<ExtendedData>" +
          (feature.tipoLabel
            ? '<Data name="tipo"><value>' + escapeXml(feature.tipoLabel) + "</value></Data>"
            : "") +
          "</ExtendedData>"
        : "";

    if (feature.type === "point") {
      var coord = validateLngLat(feature.coordinates, "feature '" + (feature.name || feature.id) + "'");
      var iconType = feature.iconType || DEFAULT_ICON_TYPE;
      return (
        "<Placemark>" +
        "<name>" + name + "</name>" +
        "<description><![CDATA[" + (feature.description || "") + "]]></description>" +
        extended +
        "<styleUrl>#icon-" + escapeXml(iconType) + "</styleUrl>" +
        "<Point><coordinates>" + coord[0] + "," + coord[1] + ",0</coordinates></Point>" +
        "</Placemark>\n"
      );
    }

    if (feature.type === "line") {
      if (!Array.isArray(feature.coordinates) || feature.coordinates.length < 2) {
        throw new Error("Rota '" + (feature.name || feature.id) + "' precisa de ao menos 2 pontos.");
      }
      var lineCoords = feature.coordinates.map(function (c, i) {
        return validateLngLat(c, "rota '" + (feature.name || feature.id) + "' ponto " + i);
      });
      var lineColor = hexToKmlColor(feature.color || DEFAULT_LINE_COLOR, 1);
      var styleId = "line-" + (feature.id || Math.random().toString(36).slice(2));
      return {
        style:
          '<Style id="' +
          styleId +
          '"><LineStyle><color>' +
          lineColor +
          "</color><width>4</width></LineStyle></Style>\n",
        placemark:
          "<Placemark>" +
          "<name>" + name + "</name>" +
          "<description><![CDATA[" + (feature.description || "") + "]]></description>" +
          extended +
          "<styleUrl>#" + styleId + "</styleUrl>" +
          "<LineString><tessellate>1</tessellate><coordinates>" +
          coordsToKml(lineCoords) +
          "</coordinates></LineString>" +
          "</Placemark>\n",
      };
    }

    if (feature.type === "polygon") {
      if (!Array.isArray(feature.coordinates) || feature.coordinates.length < 3) {
        throw new Error("Polígono '" + (feature.name || feature.id) + "' precisa de ao menos 3 pontos.");
      }
      var ring = feature.coordinates.map(function (c, i) {
        return validateLngLat(c, "polígono '" + (feature.name || feature.id) + "' ponto " + i);
      });
      // fecha o anel se necessário
      var first = ring[0];
      var last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring = ring.concat([first]);
      }
      var fillColor = hexToKmlColor(feature.color || DEFAULT_LINE_COLOR, 0.35);
      var lineColor2 = hexToKmlColor(feature.color || DEFAULT_LINE_COLOR, 1);
      var styleId2 = "poly-" + (feature.id || Math.random().toString(36).slice(2));
      return {
        style:
          '<Style id="' +
          styleId2 +
          '"><LineStyle><color>' +
          lineColor2 +
          "</color><width>3</width></LineStyle>" +
          "<PolyStyle><color>" +
          fillColor +
          "</color></PolyStyle></Style>\n",
        placemark:
          "<Placemark>" +
          "<name>" + name + "</name>" +
          "<description><![CDATA[" + (feature.description || "") + "]]></description>" +
          extended +
          "<styleUrl>#" + styleId2 + "</styleUrl>" +
          "<Polygon><outerBoundaryIs><LinearRing><coordinates>" +
          coordsToKml(ring) +
          "</coordinates></LinearRing></outerBoundaryIs></Polygon>" +
          "</Placemark>\n",
      };
    }

    throw new Error("Tipo de feature desconhecido: " + feature.type);
  }

  /**
   * Gera a string KML completa.
   * @param {Object} project - { name, description, features: [...] }
   * @param {Object} [opts] - { iconHrefMap: { iconType: "files/icon.png" } }
   * @returns {string} KML XML
   */
  function buildKML(project, opts) {
    opts = opts || {};
    if (!project || !Array.isArray(project.features)) {
      throw new Error("Projeto inválido: 'features' deve ser um array.");
    }

    var iconHrefMap = opts.iconHrefMap || {};
    var stylesXml = buildStylesXml(iconHrefMap);
    var placemarksXml = "";
    var extraStyles = "";

    project.features.forEach(function (feature) {
      var result = featureToPlacemark(feature, opts);
      if (typeof result === "string") {
        placemarksXml += result;
      } else {
        extraStyles += result.style;
        placemarksXml += result.placemark;
      }
    });

    var kml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<kml xmlns="http://www.opengis.net/kml/2.2">\n' +
      "<Document>\n" +
      "<name>" + escapeXml(project.name || "Projeto COR Rio") + "</name>\n" +
      "<description>" + escapeXml(project.description || "") + "</description>\n" +
      stylesXml +
      extraStyles +
      placemarksXml +
      "</Document>\n" +
      "</kml>\n";

    return kml;
  }

  /**
   * Gera um objeto KMZ (zip) a partir do projeto, incluindo os ícones usados.
   * Precisa de uma implementação de JSZip injetada (window.JSZip no navegador,
   * ou require("jszip") no Node) para não acoplar este módulo a nenhum ambiente.
   *
   * @param {Object} project
   * @param {Function} JSZipImpl - construtor do JSZip
   * @param {Object} iconsBase64 - { iconType: "data:image/png;base64,...." }
   * @returns {Promise<Blob|Buffer>} conteúdo do KMZ
   */
  function buildKMZ(project, JSZipImpl, iconsBase64) {
    iconsBase64 = iconsBase64 || {};
    // Descobre quais ícones são realmente usados pelas features do tipo "point"
    var usedIcons = {};
    project.features.forEach(function (f) {
      if (f.type === "point") {
        var t = f.iconType || DEFAULT_ICON_TYPE;
        usedIcons[t] = true;
      }
    });

    var iconHrefMap = {};
    Object.keys(usedIcons).forEach(function (iconType) {
      iconHrefMap[iconType] = "files/" + iconType + ".png";
    });

    var kml = buildKML(project, { iconHrefMap: iconHrefMap });

    var zip = new JSZipImpl();
    zip.file("doc.kml", kml);
    var filesFolder = zip.folder("files");
    Object.keys(usedIcons).forEach(function (iconType) {
      var dataUri = iconsBase64[iconType];
      if (dataUri) {
        var base64Data = dataUri.split(",")[1] || dataUri;
        filesFolder.file(iconType + ".png", base64Data, { base64: true });
      }
    });

    return zip.generateAsync({ type: typeof window !== "undefined" ? "blob" : "nodebuffer" });
  }

  return {
    escapeXml: escapeXml,
    hexToKmlColor: hexToKmlColor,
    validateLngLat: validateLngLat,
    coordsToKml: coordsToKml,
    buildKML: buildKML,
    buildKMZ: buildKMZ,
  };
});
