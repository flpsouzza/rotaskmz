const assert = require("assert");
const ExcelMapper = require("../js/excel-mapper.js");

let passed = 0, failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log("  OK  -", name);
    passed++;
  } catch (err) {
    console.log("FALHOU -", name);
    console.log("        ", err.message);
    failed++;
  }
}

console.log("== featuresToRows ==");
test("converte ponto para linha de planilha Pontos", () => {
  const { pontos } = ExcelMapper.featuresToRows([
    { id: "p1", type: "point", name: "Bloqueio Central", description: "Via fechada", iconType: "bloqueio", coordinates: [-43.2, -22.9] },
  ]);
  assert.strictEqual(pontos.length, 1);
  assert.strictEqual(pontos[0].Tipo, "Bloqueio");
  assert.strictEqual(pontos[0].Latitude, -22.9);
  assert.strictEqual(pontos[0].Longitude, -43.2);
});

test("converte rota (line) em múltiplas linhas ordenadas da planilha Rotas", () => {
  const { rotas } = ExcelMapper.featuresToRows([
    {
      id: "r1", type: "line", name: "Av. Brasil", description: "desc", color: "#193257",
      coordinates: [[-43.1, -22.8], [-43.2, -22.85], [-43.3, -22.9]],
    },
  ]);
  assert.strictEqual(rotas.length, 3);
  assert.strictEqual(rotas[0].Ordem, 1);
  assert.strictEqual(rotas[2].Ordem, 3);
  assert.strictEqual(rotas[0].RotaID, "r1");
});

console.log("\n== rowsToFeatures ==");
test("converte linha de Pontos com lat/long preenchidos em feature completa", () => {
  const { features, pendentesGeocodificacao, erros } = ExcelMapper.rowsToFeatures(
    [{ Nome: "Obra Norte", Tipo: "Obra", Descricao: "x", Latitude: -22.9, Longitude: -43.2 }],
    []
  );
  assert.strictEqual(features.length, 1);
  assert.strictEqual(features[0].iconType, "obra");
  assert.deepStrictEqual(features[0].coordinates, [-43.2, -22.9]);
  assert.strictEqual(pendentesGeocodificacao.length, 0);
  assert.strictEqual(erros.length, 0);
});

test("linha de Pontos sem lat/long mas com CEP vai para pendentesGeocodificacao", () => {
  const { features, pendentesGeocodificacao, erros } = ExcelMapper.rowsToFeatures(
    [{ Nome: "Bloco X", Tipo: "Bloco de Carnaval", CEP: "20040-020" }],
    []
  );
  assert.strictEqual(features.length, 0);
  assert.strictEqual(pendentesGeocodificacao.length, 1);
  assert.strictEqual(pendentesGeocodificacao[0].cep, "20040-020");
  assert.strictEqual(erros.length, 0);
});

test("linha de Pontos sem lat/long, sem CEP e sem endereço gera erro", () => {
  const { features, pendentesGeocodificacao, erros } = ExcelMapper.rowsToFeatures(
    [{ Nome: "Ponto Incompleto" }],
    []
  );
  assert.strictEqual(features.length, 0);
  assert.strictEqual(pendentesGeocodificacao.length, 0);
  assert.strictEqual(erros.length, 1);
});

test("agrupa linhas de Rotas pelo mesmo RotaID e ordena pela coluna Ordem mesmo fora de ordem", () => {
  const rotasRows = [
    { RotaID: "R1", Nome: "Rota Teste", Ordem: 2, Latitude: -22.85, Longitude: -43.2, Cor: "#193257" },
    { RotaID: "R1", Nome: "Rota Teste", Ordem: 1, Latitude: -22.80, Longitude: -43.1, Cor: "#193257" },
    { RotaID: "R1", Nome: "Rota Teste", Ordem: 3, Latitude: -22.90, Longitude: -43.3, Cor: "#193257" },
  ];
  const { features, erros } = ExcelMapper.rowsToFeatures([], rotasRows);
  assert.strictEqual(erros.length, 0);
  assert.strictEqual(features.length, 1);
  assert.strictEqual(features[0].type, "line");
  assert.deepStrictEqual(features[0].coordinates, [
    [-43.1, -22.8],
    [-43.2, -22.85],
    [-43.3, -22.9],
  ]);
});

test("duas rotas com RotaID diferentes geram duas features separadas", () => {
  const rotasRows = [
    { RotaID: "R1", Nome: "Rota A", Ordem: 1, Latitude: -22.8, Longitude: -43.1 },
    { RotaID: "R1", Nome: "Rota A", Ordem: 2, Latitude: -22.85, Longitude: -43.2 },
    { RotaID: "R2", Nome: "Rota B", Ordem: 1, Latitude: -22.9, Longitude: -43.3 },
    { RotaID: "R2", Nome: "Rota B", Ordem: 2, Latitude: -22.95, Longitude: -43.4 },
  ];
  const { features } = ExcelMapper.rowsToFeatures([], rotasRows);
  assert.strictEqual(features.length, 2);
});

test("rota com GeoTipo=Poligono vira feature do tipo polygon", () => {
  const rotasRows = [
    { RotaID: "A1", Nome: "Área", GeoTipo: "Poligono", Ordem: 1, Latitude: -22.8, Longitude: -43.1 },
    { RotaID: "A1", Nome: "Área", GeoTipo: "Poligono", Ordem: 2, Latitude: -22.81, Longitude: -43.11 },
    { RotaID: "A1", Nome: "Área", GeoTipo: "Poligono", Ordem: 3, Latitude: -22.82, Longitude: -43.12 },
  ];
  const { features } = ExcelMapper.rowsToFeatures([], rotasRows);
  assert.strictEqual(features[0].type, "polygon");
});

test("rota com pontos faltando lat/long gera erro e não vira feature", () => {
  const rotasRows = [
    { RotaID: "R9", Nome: "Rota incompleta", Ordem: 1, Latitude: -22.8, Longitude: -43.1 },
    { RotaID: "R9", Nome: "Rota incompleta", Ordem: 2, CEP: "20000-000" },
  ];
  const { features, erros } = ExcelMapper.rowsToFeatures([], rotasRows);
  assert.strictEqual(features.length, 0);
  assert.strictEqual(erros.length, 1);
});

test("round-trip: featuresToRows -> rowsToFeatures preserva dados essenciais", () => {
  const original = [
    { id: "p1", type: "point", name: "Bloqueio A", description: "d1", iconType: "bloqueio", coordinates: [-43.2, -22.9] },
    { id: "r1", type: "line", name: "Rota 1", description: "d2", color: "#55b8e9", coordinates: [[-43.1, -22.8], [-43.3, -22.9]] },
  ];
  const { pontos, rotas } = ExcelMapper.featuresToRows(original);
  const { features, erros } = ExcelMapper.rowsToFeatures(pontos, rotas);
  assert.strictEqual(erros.length, 0);
  assert.strictEqual(features.length, 2);
  const ponto = features.find((f) => f.type === "point");
  const rota = features.find((f) => f.type === "line");
  assert.strictEqual(ponto.name, "Bloqueio A");
  assert.strictEqual(ponto.iconType, "bloqueio");
  assert.deepStrictEqual(ponto.coordinates, [-43.2, -22.9]);
  assert.strictEqual(rota.name, "Rota 1");
  assert.strictEqual(rota.color, "#55b8e9");
  assert.deepStrictEqual(rota.coordinates, [[-43.1, -22.8], [-43.3, -22.9]]);
});

console.log("\n=========================================");
console.log(`Resultado: ${passed} passaram, ${failed} falharam`);
console.log("=========================================");
if (failed > 0) process.exit(1);
