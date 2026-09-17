const assert = require("assert");
const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");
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

const features = [
  { id: "pA", type: "point", name: "Ponto A - Centro", description: "Praça Mauá", iconType: "ponto_a", coordinates: [-43.1815, -22.8952] },
  { id: "pB", type: "point", name: "Ponto B - Santa Cruz", description: "Chegada", iconType: "ponto_b", coordinates: [-43.6875, -22.9178] },
  { id: "bloqueio1", type: "point", name: "Bloqueio Av. Brasil", description: "Interditada 6h-18h", iconType: "bloqueio", coordinates: [-43.35, -22.86] },
  { id: "rota1", type: "line", name: "Rota principal", description: "Via Av. Brasil", color: "#193257",
    coordinates: [[-43.1815, -22.8952], [-43.35, -22.86], [-43.6875, -22.9178]] },
];

test("gera arquivo .xlsx real com 2 abas (Pontos e Rotas) a partir das features", () => {
  const { pontos, rotas } = ExcelMapper.featuresToRows(features);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pontos), "Pontos");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rotas), "Rotas");

  const outPath = path.join(__dirname, "saida-teste.xlsx");
  XLSX.writeFile(wb, outPath);
  assert.ok(fs.existsSync(outPath));
  assert.ok(fs.statSync(outPath).size > 0);
});

test("reabre o .xlsx gerado do zero (simulando upload do usuário) e reconstrói as features corretamente", () => {
  const outPath = path.join(__dirname, "saida-teste.xlsx");
  const wb2 = XLSX.readFile(outPath);
  assert.ok(wb2.SheetNames.includes("Pontos"));
  assert.ok(wb2.SheetNames.includes("Rotas"));

  const pontosRows = XLSX.utils.sheet_to_json(wb2.Sheets["Pontos"]);
  const rotasRows = XLSX.utils.sheet_to_json(wb2.Sheets["Rotas"]);

  const { features: reimported, erros } = ExcelMapper.rowsToFeatures(pontosRows, rotasRows);
  assert.strictEqual(erros.length, 0, "erros inesperados: " + erros.join("; "));
  assert.strictEqual(reimported.length, 4);

  const pontoA = reimported.find((f) => f.name.includes("Ponto A"));
  assert.ok(pontoA);
  assert.strictEqual(pontoA.iconType, "ponto_a");
  assert.ok(Math.abs(pontoA.coordinates[0] - (-43.1815)) < 1e-9);
  assert.ok(Math.abs(pontoA.coordinates[1] - (-22.8952)) < 1e-9);

  const rota = reimported.find((f) => f.type === "line");
  assert.ok(rota);
  assert.strictEqual(rota.coordinates.length, 3);
});

test("KML gerado a partir das features reimportadas do .xlsx é válido", () => {
  const KmzGenerator = require("../js/kmz-generator.js");
  const { XMLValidator } = require("fast-xml-parser");
  const outPath = path.join(__dirname, "saida-teste.xlsx");
  const wb2 = XLSX.readFile(outPath);
  const pontosRows = XLSX.utils.sheet_to_json(wb2.Sheets["Pontos"]);
  const rotasRows = XLSX.utils.sheet_to_json(wb2.Sheets["Rotas"]);
  const { features: reimported } = ExcelMapper.rowsToFeatures(pontosRows, rotasRows);

  const kml = KmzGenerator.buildKML({ name: "Teste round-trip Excel -> KML", features: reimported });
  assert.strictEqual(XMLValidator.validate(kml), true);
  assert.ok(kml.includes("Ponto A - Centro"));
});

console.log("\n=========================================");
console.log(`Resultado: ${passed} passaram, ${failed} falharam`);
console.log("=========================================");
if (failed > 0) process.exit(1);
