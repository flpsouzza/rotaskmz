# Rotas & Interdições — COR Rio

Ferramenta web (100% estática, sem servidor/backend) para criar rotas, bloqueios,
áreas de interdição e pontos de interesse no mapa e exportar para **KMZ/KML**
(Google Earth, Google My Maps) ou planilha **Excel**.

## O que ela faz

- Busca de local por **CEP** (ViaCEP) ou endereço/ponto de referência (Nominatim/OpenStreetMap).
- Adição de pontos com ícones por tipo: Bloqueio, Obra, Sentido Invertido, Ponto de
  Referência, Bloco de Carnaval, Ponto A/B, Genérico.
- Desenho de **rotas (linhas)** e **áreas de interdição (polígonos)**, com edição
  visual: clique no elemento e arraste os vértices para ajustar o traçado.
- **Cálculo automático de rota** entre Origem (A) e Destino (B) via OSRM, com
  rotas alternativas (ex: Av. Brasil vs. Linha Amarela vs. Zona Sul) — cada uma
  pode ser adicionada ao projeto e depois ajustada manualmente.
- **Importação e exportação via Excel (.xlsx)** — planilha modelo incluída no
  botão "Baixar modelo".
- Geração de **KMZ** (com ícones embutidos, recomendado) e **KML** avulso.
- Salvar/abrir o projeto em progresso como arquivo `.json` local.
- Identidade visual da Prefeitura do Rio / Centro de Operações e Resiliência.

## Como publicar (sem custo)

A ferramenta é só HTML/CSS/JS estático. Publique de qualquer uma destas formas:

### Opção 1 — GitHub Pages (recomendado)
1. Crie um repositório no GitHub e envie todo o conteúdo desta pasta.
2. Vá em **Settings → Pages** → Source: `main` branch, pasta `/root`.
3. Em alguns minutos o site estará em `https://SEU-USUARIO.github.io/SEU-REPO/`.
4. Se quiser usar seu próprio domínio, configure um registro CNAME apontando
   para `SEU-USUARIO.github.io` e adicione um arquivo `CNAME` com seu domínio
   na raiz do repositório (o GitHub Pages tem essa opção pronta em Settings).

### Opção 2 — Netlify / Vercel (grátis)
Arraste a pasta do projeto direto no painel deles (drag-and-drop deploy) ou
conecte o repositório do GitHub. Ambos têm planos gratuitos suficientes para
este uso interno.

### Opção 3 — Seu próprio domínio/servidor
Como não há backend, basta copiar todos os arquivos desta pasta (via FTP,
painel de hospedagem, etc.) para a pasta pública (`public_html`, `www`, etc.)
do seu domínio. Não é necessário Node.js, Python, PHP nem banco de dados.

## Estrutura do projeto

```
index.html              Página principal
css/styles.css           Estilos (identidade visual)
js/kmz-generator.js       Geração de KML/KMZ (testado — ver test/)
js/excel-mapper.js        Conversão de dados <-> planilha Excel (testado — ver test/)
js/icons.js               Ícones dos tipos de elemento (embutidos em base64)
js/app.js                 Lógica da interface (mapa, formulários, eventos)
assets/                   Logos oficiais da Prefeitura/COR
test/                     Testes automatizados (Node.js) dos módulos principais
```

## Rodando os testes automatizados

Os módulos `kmz-generator.js` e `excel-mapper.js` (as partes mais críticas —
geração do arquivo final e importação/exportação) têm testes automatizados
que **já foram executados com sucesso** (32/32) antes da entrega. Para
rodar novamente, se fizer alguma alteração no código:

```bash
npm install
node test/test-kmz.js
node test/test-excel-mapper.js
node test/test-xlsx-integration.js
```

## Serviços externos usados (gratuitos)

| Serviço | Uso | Observação |
|---|---|---|
| OpenStreetMap (tiles) | Mapa de fundo | Gratuito, sem chave de API |
| ViaCEP | Busca por CEP | Gratuito, sem limite documentado, só CEPs do Brasil |
| Nominatim (OSM) | Geocodificação de endereço | Gratuito, respeitar ~1 req/seg |
| OSRM demo (`router.project-osrm.org`) | Cálculo de rota | Gratuito, servidor de demonstração — **uso não-comercial e moderado**; se o volume de uso da equipe crescer muito, considere hospedar seu próprio OSRM (também gratuito/open-source) |

Como esses serviços são gratuitos e compartilhados, evite bater muitas buscas
seguidas em pouquíssimo tempo (a ferramenta já espaça as chamadas ao importar
uma planilha grande).

## O que foi testado automaticamente vs. o que testar manualmente após publicar

**Testado e validado automaticamente (32 testes):**
- Geração do KML/KMZ (estrutura XML, cores, ícones embutidos, pontos/linhas/polígonos, validação binária do .kmz).
- Conversão de/para Excel, incluindo leitura e escrita de um arquivo `.xlsx` real.
- Round-trip completo: planilha → mapa → KMZ.

**Precisa de um teste rápido seu, no navegador, após publicar** (o ambiente
onde a ferramenta foi construída não tem acesso de rede a esses serviços
externos para testar automaticamente):
- Busca por CEP e endereço (ViaCEP/Nominatim) — depende de internet real.
- Cálculo de rota automática (OSRM).
- Abrir o `.kmz` gerado no Google Earth e no Google My Maps, para confirmar
  que os ícones e cores aparecem como esperado no seu ambiente.

Qualquer ajuste necessário depois desse teste real é rápido de fazer — me avise o que encontrar.
