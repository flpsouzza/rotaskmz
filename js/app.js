/*!
 * app.js — Ferramenta de Rotas & Interdições (COR Rio)
 * Usa os módulos testados kmz-generator.js e excel-mapper.js.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // Estado global
  // ---------------------------------------------------------------------

  var map = L.map("map", { zoomControl: true }).setView([-22.9068, -43.1729], 12);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);

  var drawnItems = new L.FeatureGroup();
  map.addLayer(drawnItems);

  var drawControl = new L.Control.Draw({
    position: "topright",
    edit: { featureGroup: drawnItems, poly: { allowIntersection: true } },
    draw: {
      marker: false, // marcadores são adicionados via botão próprio (com ícone customizado)
      circle: false,
      circlemarker: false,
      rectangle: false,
      polyline: {
        shapeOptions: { color: "#193257", weight: 4 },
      },
      polygon: {
        allowIntersection: true,
        shapeOptions: { color: "#f57c00", weight: 3 },
      },
    },
  });
  map.addControl(drawControl);

  var estado = {
    origem: null, // { nome, coordenadas:[lng,lat] }
    destino: null,
    ultimaBusca: null, // último resultado de busca de CEP/endereço
    marcadorTransitorio: null,
    modoAdicionarPontoAtivo: false,
    tipoPontoSelecionado: "bloqueio",
    proximoId: 1,
    editando: null, // layer atualmente em edição no modal
  };

  function novoId(prefixo) {
    return prefixo + "_" + estado.proximoId++ + "_" + Date.now();
  }

  // ---------------------------------------------------------------------
  // Utilidades de UI: toast e modal
  // ---------------------------------------------------------------------

  function toast(msg, tipo) {
    var container = document.getElementById("toast-container");
    var el = document.createElement("div");
    el.className = "toast" + (tipo ? " " + tipo : "");
    el.textContent = msg;
    container.appendChild(el);
    requestAnimationFrame(function () {
      el.classList.add("mostrar");
    });
    setTimeout(function () {
      el.classList.remove("mostrar");
      setTimeout(function () {
        container.removeChild(el);
      }, 250);
    }, 3800);
  }

  var modalFundo = document.getElementById("modal-fundo");
  var modalTitulo = document.getElementById("modal-titulo");
  var modalNome = document.getElementById("modal-nome");
  var modalDescricao = document.getElementById("modal-descricao");
  var modalTipo = document.getElementById("modal-tipo");
  var modalCor = document.getElementById("modal-cor");
  var campoModalTipo = document.getElementById("campo-modal-tipo");
  var campoModalCor = document.getElementById("campo-modal-cor");

  function abrirModal(opts) {
    // opts: { titulo, geometria: 'point'|'line'|'polygon', dadosIniciais, aoSalvar(dados), aoExcluir }
    modalTitulo.textContent = opts.titulo;
    modalNome.value = (opts.dadosIniciais && opts.dadosIniciais.name) || "";
    modalDescricao.value = (opts.dadosIniciais && opts.dadosIniciais.description) || "";

    if (opts.geometria === "point") {
      campoModalTipo.style.display = "";
      campoModalCor.style.display = "none";
      modalTipo.value = (opts.dadosIniciais && opts.dadosIniciais.iconType) || "ponto_generico";
    } else {
      campoModalTipo.style.display = "none";
      campoModalCor.style.display = "";
      modalCor.value = (opts.dadosIniciais && opts.dadosIniciais.color) || "#193257";
    }

    document.getElementById("modal-excluir").style.display = opts.aoExcluir ? "" : "none";
    modalFundo.classList.add("ativo");

    function limpar() {
      modalFundo.classList.remove("ativo");
      btnSalvar.removeEventListener("click", onSalvar);
      btnCancelar.removeEventListener("click", onCancelar);
      btnExcluir.removeEventListener("click", onExcluir);
      btnFechar.removeEventListener("click", onCancelar);
    }
    function onSalvar() {
      var dados = {
        name: modalNome.value.trim() || "Sem nome",
        description: modalDescricao.value.trim(),
      };
      if (opts.geometria === "point") {
        dados.iconType = modalTipo.value;
      } else {
        dados.color = modalCor.value;
      }
      limpar();
      opts.aoSalvar(dados);
    }
    function onCancelar() {
      limpar();
      if (opts.aoCancelar) opts.aoCancelar();
    }
    function onExcluir() {
      limpar();
      opts.aoExcluir();
    }

    var btnSalvar = document.getElementById("modal-salvar");
    var btnCancelar = document.getElementById("modal-cancelar");
    var btnExcluir = document.getElementById("modal-excluir");
    var btnFechar = document.getElementById("modal-fechar");
    btnSalvar.addEventListener("click", onSalvar);
    btnCancelar.addEventListener("click", onCancelar);
    btnExcluir.addEventListener("click", onExcluir);
    btnFechar.addEventListener("click", onCancelar);
  }

  // ---------------------------------------------------------------------
  // Ícones customizados (Leaflet)
  // ---------------------------------------------------------------------

  var CORES_TIPO = {
    bloqueio: "#d32f2f",
    obra: "#f57c00",
    sentido_invertido: "#7b1fa2",
    referencia: "#3889b5",
    bloco_carnaval: "#d81b60",
    ponto_a: "#2e7d32",
    ponto_b: "#193257",
    ponto_generico: "#fbc02d",
  };

  var LABEL_TIPO = {
    bloqueio: "Bloqueio / via interditada",
    obra: "Obra / trecho em obras",
    sentido_invertido: "Sentido invertido",
    referencia: "Ponto de referência",
    bloco_carnaval: "Bloco de carnaval",
    ponto_a: "Ponto A (origem)",
    ponto_b: "Ponto B (destino)",
    ponto_generico: "Genérico",
  };

  function iconePara(tipo) {
    var url = (window.ICONS_BASE64 && window.ICONS_BASE64[tipo]) || window.ICONS_BASE64.ponto_generico;
    return L.icon({
      iconUrl: url,
      iconSize: [34, 34],
      iconAnchor: [17, 32],
      popupAnchor: [0, -28],
      className: "marcador-transitorio-icone",
    });
  }

  // ---------------------------------------------------------------------
  // Popup padrão de um elemento (editar / remover)
  // ---------------------------------------------------------------------

  function popupHtml(layer) {
    var d = layer.customData || {};
    return (
      "<b>" + escapeHtml(d.name || "Sem nome") + "</b><br/>" +
      (d.description ? escapeHtml(d.description) + "<br/>" : "") +
      '<div class="popup-acoes">' +
      '<button data-acao="editar">Editar</button>' +
      '<button data-acao="excluir">Excluir</button>' +
      "</div>"
    );
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function ligarPopup(layer, geometria) {
    layer.bindPopup(popupHtml(layer));
    layer.on("popupopen", function (e) {
      var el = e.popup.getElement();
      el.querySelector('[data-acao="editar"]').onclick = function () {
        layer.closePopup();
        editarElemento(layer, geometria);
      };
      el.querySelector('[data-acao="excluir"]').onclick = function () {
        layer.closePopup();
        drawnItems.removeLayer(layer);
        atualizarListaElementos();
        toast("Elemento removido.");
      };
    });
  }

  function editarElemento(layer, geometria) {
    abrirModal({
      titulo: "Editar elemento",
      geometria: geometria,
      dadosIniciais: layer.customData,
      aoSalvar: function (dados) {
        layer.customData = Object.assign({}, layer.customData, dados);
        if (geometria === "point") {
          layer.setIcon(iconePara(dados.iconType));
        } else {
          layer.setStyle({ color: dados.color });
        }
        layer.setPopupContent(popupHtml(layer));
        atualizarListaElementos();
        toast("Elemento atualizado.");
      },
      aoExcluir: function () {
        drawnItems.removeLayer(layer);
        atualizarListaElementos();
        toast("Elemento removido.");
      },
    });
  }

  // ---------------------------------------------------------------------
  // Criação de elementos via Leaflet.draw
  // ---------------------------------------------------------------------

  map.on(L.Draw.Event.CREATED, function (e) {
    var layer = e.layer;
    var geometria = e.layerType === "polygon" ? "polygon" : "line";
    abrirModal({
      titulo: geometria === "polygon" ? "Nova área de interdição" : "Nova rota",
      geometria: geometria,
      dadosIniciais: { color: geometria === "polygon" ? "#f57c00" : "#193257" },
      aoSalvar: function (dados) {
        layer.customData = Object.assign({ id: novoId(geometria), type: geometria }, dados);
        layer.setStyle({ color: dados.color });
        drawnItems.addLayer(layer);
        ligarPopup(layer, geometria);
        atualizarListaElementos();
        toast(geometria === "polygon" ? "Área adicionada." : "Rota adicionada. Clique nela para arrastar os pontos e ajustar.", "sucesso");
      },
      aoCancelar: function () {
        // layer descartado (não foi adicionado ao mapa)
      },
    });
  });

  map.on(L.Draw.Event.EDITED, function () {
    atualizarListaElementos();
  });
  map.on(L.Draw.Event.DELETED, function () {
    atualizarListaElementos();
  });

  // ---------------------------------------------------------------------
  // Adicionar ponto clicando no mapa
  // ---------------------------------------------------------------------

  var selectTipoPonto = document.getElementById("select-tipo-ponto");
  selectTipoPonto.addEventListener("change", function () {
    estado.tipoPontoSelecionado = selectTipoPonto.value;
  });
  estado.tipoPontoSelecionado = selectTipoPonto.value;

  document.getElementById("btn-add-ponto").addEventListener("click", function () {
    estado.modoAdicionarPontoAtivo = !estado.modoAdicionarPontoAtivo;
    map.getContainer().classList.toggle("modo-desenho", estado.modoAdicionarPontoAtivo);
    this.textContent = estado.modoAdicionarPontoAtivo
      ? "Clique no mapa para posicionar…"
      : "Adicionar ponto clicando no mapa";
  });

  document.getElementById("btn-add-rota").addEventListener("click", function () {
    new L.Draw.Polyline(map, drawControl.options.draw.polyline).enable();
  });
  document.getElementById("btn-add-area").addEventListener("click", function () {
    new L.Draw.Polygon(map, drawControl.options.draw.polygon).enable();
  });

  map.on("click", function (e) {
    if (!estado.modoAdicionarPontoAtivo) return;
    criarPontoNoMapa(e.latlng, estado.tipoPontoSelecionado);
    estado.modoAdicionarPontoAtivo = false;
    map.getContainer().classList.remove("modo-desenho");
    document.getElementById("btn-add-ponto").textContent = "Adicionar ponto clicando no mapa";
  });

  function criarPontoNoMapa(latlng, tipoSugerido, dadosIniciais) {
    var marker = L.marker(latlng, { draggable: true, icon: iconePara(tipoSugerido) });
    abrirModal({
      titulo: "Novo ponto",
      geometria: "point",
      dadosIniciais: Object.assign({ iconType: tipoSugerido }, dadosIniciais || {}),
      aoSalvar: function (dados) {
        marker.customData = Object.assign({ id: novoId("ponto"), type: "point" }, dados);
        marker.setIcon(iconePara(dados.iconType));
        drawnItems.addLayer(marker);
        ligarPopup(marker, "point");
        atualizarListaElementos();
        toast("Ponto adicionado. Arraste-o para ajustar a posição.", "sucesso");
      },
      aoCancelar: function () {
        // não adiciona nada
      },
    });
  }

  // ---------------------------------------------------------------------
  // Busca por CEP / endereço (ViaCEP + Nominatim)
  // ---------------------------------------------------------------------

  var CEP_REGEX = /^\d{5}-?\d{3}$/;
  var resultadoBuscaEl = document.getElementById("resultado-busca");

  async function buscarLocal(consulta) {
    consulta = (consulta || "").trim();
    if (!consulta) {
      toast("Digite um CEP ou endereço para buscar.", "erro");
      return;
    }

    resultadoBuscaEl.classList.add("ativo");
    resultadoBuscaEl.innerHTML = "Buscando…";

    try {
      var enderecoTexto = consulta;
      var infoCep = null;

      if (CEP_REGEX.test(consulta)) {
        var cepLimpo = consulta.replace("-", "");
        var respCep = await fetch("https://viacep.com.br/ws/" + cepLimpo + "/json/");
        var dataCep = await respCep.json();
        if (dataCep.erro) {
          throw new Error("CEP não encontrado.");
        }
        infoCep = dataCep;
        enderecoTexto =
          [dataCep.logradouro, dataCep.bairro, dataCep.localidade, dataCep.uf, "Brasil"]
            .filter(Boolean)
            .join(", ");
      } else {
        // Se não for CEP, ajuda o geocodificador contextualizando no Rio de Janeiro
        if (!/rio de janeiro/i.test(enderecoTexto)) {
          enderecoTexto = enderecoTexto + ", Rio de Janeiro, Brasil";
        }
      }

      var url =
        "https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&q=" +
        encodeURIComponent(enderecoTexto);
      var respGeo = await fetch(url, { headers: { Accept: "application/json" } });
      var dataGeo = await respGeo.json();

      if (!dataGeo || !dataGeo.length) {
        throw new Error("Endereço não localizado no mapa. Tente refinar a busca ou selecione diretamente no mapa.");
      }

      var lat = parseFloat(dataGeo[0].lat);
      var lng = parseFloat(dataGeo[0].lon);

      estado.ultimaBusca = {
        nome: infoCep ? infoCep.logradouro || enderecoTexto : consulta,
        enderecoCompleto: dataGeo[0].display_name,
        cep: infoCep ? infoCep.cep : "",
        coordenadas: [lng, lat],
      };

      mostrarMarcadorTransitorio(lat, lng, estado.ultimaBusca);

      resultadoBuscaEl.innerHTML =
        "<strong>" + escapeHtml(estado.ultimaBusca.nome) + "</strong>" +
        escapeHtml(dataGeo[0].display_name);

      map.setView([lat, lng], 16);
    } catch (err) {
      resultadoBuscaEl.innerHTML = "";
      resultadoBuscaEl.classList.remove("ativo");
      toast(err.message || "Não foi possível localizar o endereço.", "erro");
    }
  }

  function mostrarMarcadorTransitorio(lat, lng, info) {
    if (estado.marcadorTransitorio) {
      map.removeLayer(estado.marcadorTransitorio);
    }
    var marker = L.marker([lat, lng], {
      draggable: true,
      icon: iconePara("referencia"),
    }).addTo(map);

    marker.bindPopup(
      "<b>" + escapeHtml(info.nome) + "</b><br/>" +
      "<div class='popup-acoes'>" +
      "<button data-acao='confirmar'>Adicionar como elemento</button>" +
      "</div>"
    ).openPopup();

    marker.on("popupopen", function (e) {
      var el = e.popup.getElement();
      var btn = el.querySelector("[data-acao='confirmar']");
      if (btn) {
        btn.onclick = function () {
          var pos = marker.getLatLng();
          map.removeLayer(marker);
          estado.marcadorTransitorio = null;
          criarPontoNoMapa(pos, estado.tipoPontoSelecionado, { name: info.nome, description: info.enderecoCompleto });
        };
      }
    });

    marker.on("dragend", function () {
      var pos = marker.getLatLng();
      estado.ultimaBusca.coordenadas = [pos.lng, pos.lat];
    });

    estado.marcadorTransitorio = marker;
  }

  document.getElementById("btn-buscar-local").addEventListener("click", function () {
    buscarLocal(document.getElementById("input-busca").value);
  });
  document.getElementById("input-busca").addEventListener("keydown", function (e) {
    if (e.key === "Enter") buscarLocal(this.value);
  });

  document.getElementById("btn-usar-clique-mapa").addEventListener("click", function () {
    toast("Clique em qualquer ponto do mapa para usá-lo como local selecionado.");
    map.once("click", function (e) {
      estado.ultimaBusca = {
        nome: "Local selecionado no mapa",
        enderecoCompleto: e.latlng.lat.toFixed(6) + ", " + e.latlng.lng.toFixed(6),
        cep: "",
        coordenadas: [e.latlng.lng, e.latlng.lat],
      };
      mostrarMarcadorTransitorio(e.latlng.lat, e.latlng.lng, estado.ultimaBusca);
    });
  });

  // ---------------------------------------------------------------------
  // Rota automática via OSRM
  // ---------------------------------------------------------------------

  function atualizarDisplayOrigemDestino() {
    document.getElementById("display-origem").textContent = estado.origem
      ? estado.origem.nome
      : "Não definida";
    document.getElementById("display-destino").textContent = estado.destino
      ? estado.destino.nome
      : "Não definido";
  }

  document.getElementById("btn-definir-origem").addEventListener("click", function () {
    if (!estado.ultimaBusca) return toast("Faça uma busca de local primeiro.", "erro");
    estado.origem = { nome: estado.ultimaBusca.nome, coordenadas: estado.ultimaBusca.coordenadas };
    atualizarDisplayOrigemDestino();
  });
  document.getElementById("btn-definir-destino").addEventListener("click", function () {
    if (!estado.ultimaBusca) return toast("Faça uma busca de local primeiro.", "erro");
    estado.destino = { nome: estado.ultimaBusca.nome, coordenadas: estado.ultimaBusca.coordenadas };
    atualizarDisplayOrigemDestino();
  });

  var CORES_ALTERNATIVAS = ["#193257", "#55b8e9", "#7b1fa2", "#2e7d32"];

  document.getElementById("btn-calcular-rota").addEventListener("click", async function () {
    if (!estado.origem || !estado.destino) {
      return toast("Defina origem e destino antes de calcular a rota.", "erro");
    }
    var perfilSelect = document.getElementById("select-perfil-rota").value;
    var perfilOsrm = perfilSelect === "bike" ? "cycling" : perfilSelect === "foot" ? "foot" : "driving";

    var coordsUrl =
      estado.origem.coordenadas[0] + "," + estado.origem.coordenadas[1] + ";" +
      estado.destino.coordenadas[0] + "," + estado.destino.coordenadas[1];

    var url =
      "https://router.project-osrm.org/route/v1/" + perfilOsrm + "/" + coordsUrl +
      "?geometries=geojson&alternatives=true&overview=full";

    var listaEl = document.getElementById("lista-rotas-calculadas");
    listaEl.innerHTML = "Calculando…";

    try {
      var resp = await fetch(url);
      var data = await resp.json();
      if (data.code !== "Ok" || !data.routes || !data.routes.length) {
        throw new Error("Não foi possível calcular uma rota entre os pontos informados.");
      }

      listaEl.innerHTML = "";
      data.routes.forEach(function (rota, i) {
        var cor = CORES_ALTERNATIVAS[i % CORES_ALTERNATIVAS.length];
        var km = (rota.distance / 1000).toFixed(1);
        var min = Math.round(rota.duration / 60);

        var card = document.createElement("div");
        card.className = "rota-alternativa-card";
        card.innerHTML =
          '<div class="amostra-cor" style="background:' + cor + '"></div>' +
          '<div class="detalhes"><b>' + (i === 0 ? "Rota principal" : "Alternativa " + i) + "</b>" +
          km + " km · ~" + min + " min</div>" +
          '<button class="btn btn-secundario btn-sm">Adicionar ao mapa</button>';

        card.querySelector("button").addEventListener("click", function () {
          adicionarRotaCalculada(rota, i === 0 ? "Rota principal" : "Alternativa " + i, cor);
        });

        listaEl.appendChild(card);
      });
    } catch (err) {
      listaEl.innerHTML = "";
      toast(err.message || "Erro ao calcular rota.", "erro");
    }
  });

  function adicionarRotaCalculada(rotaOsrm, nomeSugerido, cor) {
    // geometry.coordinates vem como [lng,lat] (GeoJSON); Leaflet espera [lat,lng]
    var latlngs = rotaOsrm.geometry.coordinates.map(function (c) {
      return [c[1], c[0]];
    });
    var layer = L.polyline(latlngs, { color: cor, weight: 5 });

    abrirModal({
      titulo: "Confirmar rota calculada",
      geometria: "line",
      dadosIniciais: {
        name: nomeSugerido + " (" + estado.origem.nome + " → " + estado.destino.nome + ")",
        color: cor,
        description:
          "Distância: " + (rotaOsrm.distance / 1000).toFixed(1) + " km · Duração estimada: " +
          Math.round(rotaOsrm.duration / 60) + " min",
      },
      aoSalvar: function (dados) {
        layer.customData = Object.assign({ id: novoId("rota_auto"), type: "line" }, dados);
        layer.setStyle({ color: dados.color });
        drawnItems.addLayer(layer);
        ligarPopup(layer, "line");
        atualizarListaElementos();
        toast("Rota adicionada ao projeto. Você pode arrastar os pontos dela para ajustar o traçado.", "sucesso");
      },
      aoCancelar: function () {},
    });
  }

  // ---------------------------------------------------------------------
  // Lista de elementos na barra lateral
  // ---------------------------------------------------------------------

  function coletarFeatures() {
    var features = [];
    drawnItems.eachLayer(function (layer) {
      var d = layer.customData || {};
      if (layer instanceof L.Marker) {
        var ll = layer.getLatLng();
        features.push({
          id: d.id,
          type: "point",
          name: d.name,
          description: d.description,
          iconType: d.iconType,
          coordinates: [ll.lng, ll.lat],
          _layer: layer,
        });
      } else if (layer instanceof L.Polygon) {
        var ring = layer.getLatLngs()[0].map(function (p) {
          return [p.lng, p.lat];
        });
        features.push({
          id: d.id,
          type: "polygon",
          name: d.name,
          description: d.description,
          color: d.color,
          coordinates: ring,
          _layer: layer,
        });
      } else if (layer instanceof L.Polyline) {
        var pts = layer.getLatLngs().map(function (p) {
          return [p.lng, p.lat];
        });
        features.push({
          id: d.id,
          type: "line",
          name: d.name,
          description: d.description,
          color: d.color,
          coordinates: pts,
          _layer: layer,
        });
      }
    });
    return features;
  }

  function atualizarListaElementos() {
    var lista = document.getElementById("lista-elementos");
    var features = coletarFeatures();
    document.getElementById("contador-elementos").textContent = features.length;

    if (!features.length) {
      lista.innerHTML = '<div class="vazio">Nenhum elemento adicionado ainda.</div>';
      return;
    }

    lista.innerHTML = "";
    features.forEach(function (f) {
      var cor = f.type === "point" ? CORES_TIPO[f.iconType] || "#193257" : f.color || "#193257";
      var rotulo =
        f.type === "point" ? LABEL_TIPO[f.iconType] || "Genérico" : f.type === "polygon" ? "Área" : "Rota";

      var item = document.createElement("div");
      item.className = "item-elemento";
      item.innerHTML =
        '<div class="icone-tipo" style="background:' + cor + '">' +
        (f.type === "point" ? "●" : f.type === "polygon" ? "▲" : "—") +
        "</div>" +
        '<div class="info"><div class="nome">' + escapeHtml(f.name || "Sem nome") + '</div>' +
        '<div class="tipo">' + escapeHtml(rotulo) + "</div></div>" +
        '<div class="acoes">' +
        '<button title="Ver no mapa" data-acao="zoom">🔍</button>' +
        '<button title="Editar" data-acao="editar">✎</button>' +
        '<button title="Excluir" data-acao="excluir">🗑️</button>' +
        "</div>";

      item.querySelector('[data-acao="zoom"]').addEventListener("click", function () {
        if (f._layer.getBounds) {
          map.fitBounds(f._layer.getBounds(), { maxZoom: 17 });
        } else {
          map.setView(f._layer.getLatLng(), 17);
        }
      });
      item.querySelector('[data-acao="editar"]').addEventListener("click", function () {
        editarElemento(f._layer, f.type);
      });
      item.querySelector('[data-acao="excluir"]').addEventListener("click", function () {
        drawnItems.removeLayer(f._layer);
        atualizarListaElementos();
        toast("Elemento removido.");
      });

      lista.appendChild(item);
    });
  }

  // ---------------------------------------------------------------------
  // Gerar KMZ / KML
  // ---------------------------------------------------------------------

  function baixarBlob(blob, nomeArquivo) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = nomeArquivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 4000);
  }

  function montarProjeto() {
    var features = coletarFeatures().map(function (f) {
      var copia = Object.assign({}, f);
      delete copia._layer;
      return copia;
    });
    return {
      name: "Operação COR Rio - " + new Date().toLocaleDateString("pt-BR"),
      description: "Gerado pela ferramenta de Rotas & Interdições do COR Rio.",
      features: features,
    };
  }

  document.getElementById("btn-gerar-kmz").addEventListener("click", async function () {
    var projeto = montarProjeto();
    if (!projeto.features.length) return toast("Adicione ao menos um elemento antes de gerar o KMZ.", "erro");
    try {
      var blob = await KmzGenerator.buildKMZ(projeto, JSZip, window.ICONS_BASE64);
      baixarBlob(blob, "operacao-cor-rio-" + Date.now() + ".kmz");
      toast("KMZ gerado com sucesso!", "sucesso");
    } catch (err) {
      toast("Erro ao gerar KMZ: " + err.message, "erro");
    }
  });

  document.getElementById("btn-gerar-kml").addEventListener("click", function () {
    var projeto = montarProjeto();
    if (!projeto.features.length) return toast("Adicione ao menos um elemento antes de gerar o KML.", "erro");
    try {
      // No KML avulso (sem zip) referenciamos os ícones como data-URI diretamente.
      var usados = {};
      projeto.features.forEach(function (f) {
        if (f.type === "point") usados[f.iconType || "ponto_generico"] = true;
      });
      var hrefMap = {};
      Object.keys(usados).forEach(function (t) {
        hrefMap[t] = window.ICONS_BASE64[t];
      });
      var kml = KmzGenerator.buildKML(projeto, { iconHrefMap: hrefMap });
      var blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });
      baixarBlob(blob, "operacao-cor-rio-" + Date.now() + ".kml");
      toast("KML gerado com sucesso!", "sucesso");
    } catch (err) {
      toast("Erro ao gerar KML: " + err.message, "erro");
    }
  });

  // ---------------------------------------------------------------------
  // Importar / Exportar Excel
  // ---------------------------------------------------------------------

  document.getElementById("btn-exportar-excel").addEventListener("click", function () {
    var projeto = montarProjeto();
    if (!projeto.features.length) return toast("Nenhum elemento para exportar.", "erro");
    var mapeado = ExcelMapper.featuresToRows(projeto.features);
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapeado.pontos), "Pontos");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapeado.rotas), "Rotas");
    XLSX.writeFile(wb, "elementos-cor-rio-" + Date.now() + ".xlsx");
    toast("Planilha exportada.", "sucesso");
  });

  document.getElementById("btn-baixar-modelo-excel").addEventListener("click", function () {
    var pontosModelo = [
      { Nome: "Exemplo Bloqueio", Tipo: "Bloqueio", Descricao: "Via interditada 6h-18h", CEP: "20040-020", Endereco: "", Latitude: "", Longitude: "" },
    ];
    var rotasModelo = [
      { RotaID: "ROTA1", Nome: "Exemplo Av. Brasil", Descricao: "Trajeto principal", Cor: "#193257", GeoTipo: "Linha", Ordem: 1, CEP: "", Endereco: "", Latitude: -22.8952, Longitude: -43.1815 },
      { RotaID: "ROTA1", Nome: "Exemplo Av. Brasil", Descricao: "Trajeto principal", Cor: "#193257", GeoTipo: "Linha", Ordem: 2, CEP: "", Endereco: "", Latitude: -22.9178, Longitude: -43.6875 },
    ];
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pontosModelo), "Pontos");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rotasModelo), "Rotas");
    XLSX.writeFile(wb, "modelo-importacao-cor-rio.xlsx");
  });

  document.getElementById("btn-importar-excel").addEventListener("click", function () {
    document.getElementById("input-arquivo-excel").click();
  });

  document.getElementById("input-arquivo-excel").addEventListener("change", async function (e) {
    var file = e.target.files[0];
    if (!file) return;
    try {
      var buf = await file.arrayBuffer();
      var wb = XLSX.read(buf, { type: "array" });
      var pontosRows = wb.Sheets["Pontos"] ? XLSX.utils.sheet_to_json(wb.Sheets["Pontos"]) : [];
      var rotasRows = wb.Sheets["Rotas"] ? XLSX.utils.sheet_to_json(wb.Sheets["Rotas"]) : [];

      var resultado = ExcelMapper.rowsToFeatures(pontosRows, rotasRows);

      resultado.features.forEach(function (f) {
        adicionarFeatureAoMapa(f);
      });

      if (resultado.pendentesGeocodificacao.length) {
        toast(
          resultado.pendentesGeocodificacao.length +
            " ponto(s) precisam de geocodificação por CEP/endereço. Buscando automaticamente…"
        );
        await geocodificarPendentes(resultado.pendentesGeocodificacao);
      }

      if (resultado.erros.length) {
        toast(resultado.erros.length + " linha(s) com problema. Veja o console para detalhes.", "erro");
        console.warn("Erros na importação da planilha:", resultado.erros);
      } else {
        toast("Planilha importada com sucesso!", "sucesso");
      }

      atualizarListaElementos();
      e.target.value = "";
    } catch (err) {
      toast("Erro ao importar planilha: " + err.message, "erro");
    }
  });

  async function geocodificarPendentes(pendentes) {
    for (var i = 0; i < pendentes.length; i++) {
      var p = pendentes[i];
      try {
        var consulta = p.cep || p.endereco;
        var coords = await geocodificarTexto(consulta);
        if (coords) {
          adicionarFeatureAoMapa(Object.assign({}, p, { coordinates: coords }));
        } else {
          console.warn("Não foi possível geocodificar:", p);
        }
      } catch (err) {
        console.warn("Erro geocodificando", p, err);
      }
      // respeita o limite de 1 req/s do Nominatim
      await new Promise(function (r) {
        setTimeout(r, 1100);
      });
    }
    atualizarListaElementos();
  }

  async function geocodificarTexto(texto) {
    var enderecoTexto = texto;
    if (CEP_REGEX.test(texto)) {
      var cepLimpo = texto.replace("-", "");
      var respCep = await fetch("https://viacep.com.br/ws/" + cepLimpo + "/json/");
      var dataCep = await respCep.json();
      if (dataCep.erro) return null;
      enderecoTexto = [dataCep.logradouro, dataCep.bairro, dataCep.localidade, dataCep.uf, "Brasil"]
        .filter(Boolean)
        .join(", ");
    } else if (!/rio de janeiro/i.test(enderecoTexto)) {
      enderecoTexto += ", Rio de Janeiro, Brasil";
    }
    var url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(enderecoTexto);
    var resp = await fetch(url);
    var data = await resp.json();
    if (!data || !data.length) return null;
    return [parseFloat(data[0].lon), parseFloat(data[0].lat)];
  }

  function adicionarFeatureAoMapa(f) {
    if (f.type === "point") {
      var marker = L.marker([f.coordinates[1], f.coordinates[0]], {
        draggable: true,
        icon: iconePara(f.iconType || "ponto_generico"),
      });
      marker.customData = { id: f.id || novoId("ponto"), type: "point", name: f.name, description: f.description, iconType: f.iconType };
      drawnItems.addLayer(marker);
      ligarPopup(marker, "point");
    } else if (f.type === "line" || f.type === "polygon") {
      var latlngs = f.coordinates.map(function (c) {
        return [c[1], c[0]];
      });
      var layer =
        f.type === "polygon" ? L.polygon(latlngs, { color: f.color || "#193257" }) : L.polyline(latlngs, { color: f.color || "#193257", weight: 4 });
      layer.customData = { id: f.id || novoId(f.type), type: f.type, name: f.name, description: f.description, color: f.color };
      drawnItems.addLayer(layer);
      ligarPopup(layer, f.type);
    }
  }

  // ---------------------------------------------------------------------
  // Salvar / carregar projeto (.json) e limpar tudo
  // ---------------------------------------------------------------------

  document.getElementById("btn-salvar-projeto").addEventListener("click", function () {
    var projeto = montarProjeto();
    var blob = new Blob([JSON.stringify(projeto, null, 2)], { type: "application/json" });
    baixarBlob(blob, "projeto-cor-rio-" + Date.now() + ".json");
  });

  var inputCarregarProjeto = document.createElement("input");
  inputCarregarProjeto.type = "file";
  inputCarregarProjeto.accept = ".json";
  inputCarregarProjeto.style.display = "none";
  document.body.appendChild(inputCarregarProjeto);

  document.getElementById("btn-carregar-projeto").addEventListener("click", function () {
    inputCarregarProjeto.click();
  });
  inputCarregarProjeto.addEventListener("change", async function (e) {
    var file = e.target.files[0];
    if (!file) return;
    try {
      var texto = await file.text();
      var projeto = JSON.parse(texto);
      (projeto.features || []).forEach(adicionarFeatureAoMapa);
      atualizarListaElementos();
      toast("Projeto carregado.", "sucesso");
    } catch (err) {
      toast("Arquivo de projeto inválido.", "erro");
    }
    e.target.value = "";
  });

  document.getElementById("btn-limpar-tudo").addEventListener("click", function () {
    if (!drawnItems.getLayers().length) return;
    if (confirm("Tem certeza que deseja remover todos os elementos do mapa? Esta ação não pode ser desfeita.")) {
      drawnItems.clearLayers();
      atualizarListaElementos();
      toast("Todos os elementos foram removidos.");
    }
  });

  // ---------------------------------------------------------------------
  // Inicialização
  // ---------------------------------------------------------------------

  atualizarListaElementos();
  atualizarDisplayOrigemDestino();
})();
