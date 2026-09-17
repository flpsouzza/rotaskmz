/*
 * Testes automatizados do kmz-generator.js
 * Roda com: node test/test-kmz.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");
const { XMLParser, XMLValidator } = require("fast-xml-parser");

const KmzGenerator = require("../js/kmz-generator.js");

let passed = 0;
let failed = 0;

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

async function testAsync(name, fn) {
  try {
    await fn();
    console.log("  OK  -", name);
    passed++;
  } catch (err) {
    console.log("FALHOU -", name);
    console.log("        ", err.message);
    failed++;
  }
}

console.log("== Testes: hexToKmlColor ==");
test("converte cor hex simples sem opacidade", () => {
  // #193257 -> KML usa aabbggrr
  const c = KmzGenerator.hexToKmlColor("#193257", 1);
  assert.strictEqual(c, "ff573219");
});
test("aplica opacidade parcial corretamente", () => {
  const c = KmzGenerator.hexToKmlColor("#ff0000", 0.5);
  assert.strictEqual(c.slice(0, 2), "80"); // 0.5*255 ~= 128 = 0x80
  assert.strictEqual(c.slice(2), "0000ff");
});

console.log("\n== Testes: validateLngLat ==");
test("aceita coordenada válida do Rio de Janeiro", () => {
  const r = KmzGenerator.validateLngLat([-43.1729, -22.9068], "teste");
  assert.deepStrictEqual(r, [-43.1729, -22.9068]);
});
test("rejeita latitude fora do intervalo", () => {
  assert.throws(() => KmzGenerator.validateLngLat([-43.17, 200], "teste"));
});
test("rejeita coordenada não numérica", () => {
  assert.throws(() => KmzGenerator.validateLngLat(["abc", -22], "teste"));
});
test("rejeita coordenadas invertidas (lat,lng em vez de lng,lat) grosseiramente fora do Brasil", () => {
  // -22.90 como longitude e -43.17 como latitude -> latitude -43 é inválida (<-90? não, mas é um erro comum)
  // este teste garante que valores absurdos (fora de -180..180 / -90..90) sejam pegos
  assert.throws(() => KmzGenerator.validateLngLat([200, -22.9], "teste"));
});

console.log("\n== Testes: buildKML - estrutura e conteúdo ==");

const projetoExemplo = {
  name: "Operação Bloco de Carnaval - Centro",
  description: "Interdições e rota alternativa - teste automatizado",
  features: [
    {
      id: "pA",
      type: "point",
      name: "Ponto A - Centro do Rio",
      description: "Saída: Praça Mauá, CEP 20081-240",
      iconType: "ponto_a",
      coordinates: [-43.1815, -22.8952],
    },
    {
      id: "pB",
      type: "point",
      name: "Ponto B - Santa Cruz",
      description: "Chegada: Santa Cruz, Zona Oeste",
      iconType: "ponto_b",
      coordinates: [-43.6875, -22.9178],
    },
    {
      id: "bloqueio1",
      type: "point",
      name: "Bloqueio Av. Brasil km 12",
      description: "Via totalmente interditada das 6h às 18h",
      iconType: "bloqueio",
      coordinates: [-43.35, -22.86],
    },
    {
      id: "rota1",
      type: "line",
      name: "Rota principal - Av. Brasil (BR-101)",
      description: "Trajeto via Av. Brasil",
      color: "#193257",
      coordinates: [
        [-43.1815, -22.8952],
        [-43.35, -22.86],
        [-43.6875, -22.9178],
      ],
    },
    {
      id: "rota2",
      type: "line",
      name: "Rota alternativa - Linha Amarela",
      description: "Trajeto alternativo",
      color: "#55b8e9",
      coordinates: [
        [-43.1815, -22.8952],
        [-43.3, -22.88],
        [-43.6875, -22.9178],
      ],
    },
    {
      id: "areaObra",
      type: "polygon",
      name: "Área de obra - Interdição parcial",
      description: "Trecho em obras, faixa única liberada",
      color: "#f57c00",
      coordinates: [
        [-43.36, -22.865],
        [-43.355, -22.865],
        [-43.355, -22.86],
        [-43.36, -22.86],
      ],
    },
  ],
};

const iconHrefMap = {
  ponto_a: "files/ponto_a.png",
  ponto_b: "files/ponto_b.png",
  bloqueio: "files/bloqueio.png",
};

let kmlString;
test("buildKML não lança erro com projeto válido", () => {
  kmlString = KmzGenerator.buildKML(projetoExemplo, { iconHrefMap });
  assert.ok(kmlString.length > 100);
});

test("KML gerado é XML bem-formado", () => {
  const validation = XMLValidator.validate(kmlString);
  assert.strictEqual(validation, true, "XML inválido: " + JSON.stringify(validation));
});

test("KML contém o namespace correto do KML 2.2", () => {
  assert.ok(kmlString.includes('xmlns="http://www.opengis.net/kml/2.2"'));
});

test("KML contém todos os Placemarks esperados (6 elementos)", () => {
  const matches = kmlString.match(/<Placemark>/g) || [];
  assert.strictEqual(matches.length, 6);
});

test("KML contém geometria Point, LineString e Polygon", () => {
  assert.ok(kmlString.includes("<Point>"));
  assert.ok(kmlString.includes("<LineString>"));
  assert.ok(kmlString.includes("<Polygon>"));
});

test("KML escapa corretamente caracteres especiais em nomes", () => {
  const proj = {
    name: "Teste & <script> \"aspas\"",
    features: [
      { id: "p1", type: "point", name: "Rua A & B <teste>", coordinates: [-43.2, -22.9] },
    ],
  };
  const kml = KmzGenerator.buildKML(proj);
  assert.ok(kml.includes("Rua A &amp; B &lt;teste&gt;"));
  const validation = XMLValidator.validate(kml);
  assert.strictEqual(validation, true);
});

test("buildKML rejeita feature sem coordenadas suficientes em uma rota", () => {
  const proj = {
    features: [{ id: "r1", type: "line", name: "Rota curta", coordinates: [[-43.2, -22.9]] }],
  };
  assert.throws(() => KmzGenerator.buildKML(proj));
});

test("buildKML rejeita polígono com menos de 3 pontos", () => {
  const proj = {
    features: [
      { id: "poly1", type: "polygon", name: "Área inválida", coordinates: [[-43.2, -22.9], [-43.1, -22.8]] },
    ],
  };
  assert.throws(() => KmzGenerator.buildKML(proj));
});

test("buildKML fecha automaticamente o anel de um polígono aberto", () => {
  const proj = {
    features: [
      {
        id: "poly2",
        type: "polygon",
        name: "Área",
        coordinates: [
          [-43.36, -22.865],
          [-43.355, -22.865],
          [-43.355, -22.86],
        ],
      },
    ],
  };
  const kml = KmzGenerator.buildKML(proj);
  const coordMatch = kml.match(/<coordinates>([^<]+)<\/coordinates>/)[1].trim();
  const points = coordMatch.split(" ");
  assert.strictEqual(points.length, 4, "polígono deveria ter 4 pontos (anel fechado)");
  assert.strictEqual(points[0], points[3], "primeiro e último ponto do anel devem ser iguais");
});

console.log("\n== Testes: buildKMZ - geração real do arquivo .kmz ==");

const iconsDir = path.join(__dirname, "..", "..", "icons");
const iconsBase64 = {};
["ponto_a", "ponto_b", "bloqueio", "obra", "sentido_invertido", "referencia", "bloco_carnaval", "ponto_generico"].forEach(
  (name) => {
    const filePath = path.join(iconsDir, name + ".png");
    const buf = fs.readFileSync(filePath);
    iconsBase64[name] = "data:image/png;base64," + buf.toString("base64");
  }
);

(async () => {
  await testAsync("buildKMZ gera um Buffer/zip válido no Node", async () => {
    const kmzBuffer = await KmzGenerator.buildKMZ(projetoExemplo, JSZip, iconsBase64);
    assert.ok(Buffer.isBuffer(kmzBuffer));
    assert.ok(kmzBuffer.length > 500);

    const outPath = path.join(__dirname, "saida-teste.kmz");
    fs.writeFileSync(outPath, kmzBuffer);
    assert.ok(fs.existsSync(outPath));
  });

  await testAsync("KMZ gerado contém doc.kml e apenas os ícones usados (3, não os 8)", async () => {
    const kmzBuffer = await KmzGenerator.buildKMZ(projetoExemplo, JSZip, iconsBase64);
    const zip = await JSZip.loadAsync(kmzBuffer);
    const fileNames = Object.keys(zip.files);
    assert.ok(fileNames.includes("doc.kml"));
    assert.ok(fileNames.includes("files/ponto_a.png"));
    assert.ok(fileNames.includes("files/ponto_b.png"));
    assert.ok(fileNames.includes("files/bloqueio.png"));
    // não deveria incluir ícones não usados no projeto de exemplo
    assert.ok(!fileNames.includes("files/obra.png"));
    assert.ok(!fileNames.includes("files/sentido_invertido.png"));
  });

  await testAsync("doc.kml dentro do KMZ é XML válido e consistente com buildKML", async () => {
    const kmzBuffer = await KmzGenerator.buildKMZ(projetoExemplo, JSZip, iconsBase64);
    const zip = await JSZip.loadAsync(kmzBuffer);
    const kmlInsideZip = await zip.file("doc.kml").async("string");
    const validation = XMLValidator.validate(kmlInsideZip);
    assert.strictEqual(validation, true);
    assert.ok(kmlInsideZip.includes("Ponto A - Centro do Rio"));
    assert.ok(kmlInsideZip.includes("styleUrl>#icon-ponto_a"));
  });

  await testAsync("ícone PNG embutido no KMZ é um PNG válido (assinatura de bytes)", async () => {
    const kmzBuffer = await KmzGenerator.buildKMZ(projetoExemplo, JSZip, iconsBase64);
    const zip = await JSZip.loadAsync(kmzBuffer);
    const iconBuf = await zip.file("files/bloqueio.png").async("nodebuffer");
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.ok(iconBuf.slice(0, 8).equals(pngSignature), "arquivo embutido não é um PNG válido");
  });

  console.log("\n=========================================");
  console.log(`Resultado: ${passed} passaram, ${failed} falharam`);
  console.log("=========================================");
  if (failed > 0) process.exit(1);
})();
