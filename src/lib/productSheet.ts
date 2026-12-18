/**
 * Planilha de produtos (Integrações > Planilha). Lê o CSV da Shopconect ou o exportado por ERPs
 * (Bling, Tiny/Olist e outros), reconhecendo os nomes de coluna mais comuns, e confere cada linha
 * com as mesmas regras do cadastro antes de enviar ao banco.
 */
import { toCsv } from "@/lib/csv";

export type SheetField =
  | "sku"
  | "name"
  | "price"
  | "stock"
  | "category"
  | "brand"
  | "description"
  | "weight_kg"
  | "height_cm"
  | "width_cm"
  | "length_cm"
  | "image_url";

export type ImportRow = { line: number } & Partial<Record<SheetField, string | number>>;
export type RowIssue = { line: number; message: string };
export type ExportedProduct = {
  sku: string | null;
  name: string;
  price: number | null;
  stock: number | null;
  category: string | null;
  brand: string | null;
  description: string | null;
  weight_kg: number | null;
  height_cm: number | null;
  width_cm: number | null;
  length_cm: number | null;
  image_url: string | null;
  status: string;
};

/** Colunas da planilha da Shopconect, na ordem da exportação. */
export const SHEET_COLUMNS: { field: SheetField; header: string; hint: string }[] = [
  {
    field: "sku",
    header: "sku",
    hint: "Código do produto. Igual ao da loja: atualiza. Novo ou vazio: cria.",
  },
  { field: "name", header: "nome", hint: "Obrigatório para produto novo (até 200 letras)." },
  { field: "price", header: "preco", hint: "Preço de venda, ex.: 59,90." },
  { field: "stock", header: "estoque", hint: "Quantidade inteira, 0 ou mais." },
  { field: "category", header: "categoria", hint: "Categoria nova é criada na loja." },
  { field: "brand", header: "marca", hint: "Opcional." },
  { field: "description", header: "descricao", hint: "Texto da página do produto." },
  { field: "weight_kg", header: "peso_kg", hint: "Peso em kg, para o frete." },
  { field: "height_cm", header: "altura_cm", hint: "Em centímetros." },
  { field: "width_cm", header: "largura_cm", hint: "Em centímetros." },
  { field: "length_cm", header: "comprimento_cm", hint: "Em centímetros." },
  {
    field: "image_url",
    header: "imagem_url",
    hint: "Endereço da foto principal, começando com https://.",
  },
];

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Nomes de coluna aceitos (já normalizados), do mais para o menos específico. */
const ALIASES: Record<SheetField, string[]> = {
  sku: ["sku", "codigo sku", "codigo", "cod", "referencia", "ref", "codigo do produto"],
  name: ["nome", "nome do produto", "produto", "titulo", "titulo do produto"],
  description: [
    "descricao complementar",
    "descricao curta",
    "descricao detalhada",
    "descricao do produto",
  ],
  price: ["preco", "preco de venda", "preco venda", "valor", "valor de venda", "preco unitario"],
  stock: [
    "estoque",
    "quantidade",
    "saldo",
    "estoque atual",
    "estoque disponivel",
    "saldo em estoque",
  ],
  category: ["categoria", "categoria do produto", "departamento", "grupo"],
  brand: ["marca", "fabricante"],
  weight_kg: ["peso kg", "peso", "peso bruto kg", "peso bruto", "peso liquido kg", "peso liquido"],
  height_cm: ["altura cm", "altura", "altura do produto", "altura embalagem"],
  width_cm: ["largura cm", "largura", "largura do produto", "largura embalagem"],
  length_cm: [
    "comprimento cm",
    "comprimento",
    "profundidade",
    "profundidade do produto",
    "comprimento embalagem",
  ],
  image_url: [
    "imagem url",
    "imagem",
    "url imagem",
    "url imagens externas",
    "imagens",
    "foto",
    "url da imagem",
  ],
};

/** Lê CSV com ; ou , e aspas (com quebra de linha dentro), como Excel, Bling e Tiny exportam. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/** Liga cada coluna da planilha a um campo da loja. Colunas desconhecidas são ignoradas. */
export function mapHeaders(header: string[]): Partial<Record<SheetField, number>> {
  const names = header.map(norm);
  const map: Partial<Record<SheetField, number>> = {};
  for (const field of Object.keys(ALIASES) as SheetField[]) {
    for (const alias of ALIASES[field]) {
      const idx = names.indexOf(alias);
      if (idx >= 0 && !Object.values(map).includes(idx)) {
        map[field] = idx;
        break;
      }
    }
  }
  // Bling e Tiny chamam o nome do produto de "Descrição"; a Shopconect chama de "nome".
  const plain = names.indexOf("descricao");
  if (plain >= 0) {
    if (map.name === undefined) map.name = plain;
    else if (map.description === undefined) map.description = plain;
  }
  return map;
}

/** "R$ 1.234,56", "1234.56", "10,00" → número. Vazio → null. Inválido → NaN. */
export function parseNumber(raw: string): number | null {
  const s = raw.replace(/R\$|\s/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : NaN;
}

const LABEL: Record<SheetField, string> = {
  sku: "SKU",
  name: "nome",
  price: "preço",
  stock: "estoque",
  category: "categoria",
  brand: "marca",
  description: "descrição",
  weight_kg: "peso",
  height_cm: "altura",
  width_cm: "largura",
  length_cm: "comprimento",
  image_url: "imagem",
};

export type SheetResult = {
  rows: ImportRow[];
  issues: RowIssue[];
  warnings: RowIssue[];
  columns: SheetField[];
};

/** Converte a planilha em linhas prontas para o banco, apontando erros por linha. */
export function readProductSheet(text: string): SheetResult | { error: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { error: "A planilha está vazia ou só tem o cabeçalho." };
  const map = mapHeaders(table[0]!);
  const columns = Object.keys(map) as SheetField[];
  if (map.sku === undefined && map.name === undefined)
    return {
      error:
        "Não achamos as colunas de código (sku) nem de nome. Use o modelo da Shopconect ou a exportação de produtos do seu ERP.",
    };
  if (table.length - 1 > 2000) return { error: "Importe no máximo 2.000 produtos por vez." };

  const rows: ImportRow[] = [];
  const issues: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const seen = new Map<string, number>();
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    // A exportação protege células que começam com = + - @ com um apóstrofo; aqui ele sai.
    const get = (f: SheetField) =>
      map[f] === undefined ? "" : (cells[map[f]!] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    const row: ImportRow = { line };
    const errors: string[] = [];

    const sku = get("sku").toUpperCase();
    if (sku) {
      if (sku.length > 60) errors.push("SKU com mais de 60 caracteres");
      const dup = seen.get(sku);
      if (dup) errors.push(`SKU repetido (também na linha ${dup})`);
      seen.set(sku, line);
      row.sku = sku;
    }
    const name = get("name");
    if (name) {
      if (name.length > 200) errors.push("nome com mais de 200 letras");
      row.name = name;
    } else if (!sku) errors.push("sem nome e sem SKU");

    for (const f of ["category", "brand", "description"] as const) {
      const v = get(f);
      if (v) row[f] = f === "brand" ? v.slice(0, 100) : v;
    }

    const price = parseNumber(get("price"));
    if (Number.isNaN(price)) errors.push(`preço inválido ("${get("price")}")`);
    else if (price !== null) {
      if (price < 0) errors.push("preço negativo");
      else row.price = Math.round(price * 100) / 100;
    }

    const stock = parseNumber(get("stock"));
    if (Number.isNaN(stock) || (stock !== null && !Number.isInteger(stock)))
      errors.push(`estoque precisa ser número inteiro ("${get("stock")}")`);
    else if (stock !== null) {
      if (stock < 0) errors.push("estoque negativo");
      else row.stock = stock;
    }

    for (const f of ["weight_kg", "height_cm", "width_cm", "length_cm"] as const) {
      const n = parseNumber(get(f));
      if (Number.isNaN(n)) errors.push(`${LABEL[f]} inválido ("${get(f)}")`);
      else if (n !== null && n < 0) errors.push(`${LABEL[f]} negativo`);
      // ERPs exportam 0 quando a medida não foi preenchida: tratamos como vazio.
      else if (n !== null && n > 0) row[f] = n;
    }

    const image = get("image_url").split(/[|,\s]+/)[0] ?? "";
    if (image) {
      if (/^https:\/\//i.test(image) && image.length <= 2048) row.image_url = image;
      else
        warnings.push({
          line,
          message: "imagem ignorada: o endereço precisa começar com https://",
        });
    }

    if (errors.length) issues.push({ line, message: errors.join("; ") });
    else rows.push(row);
  });
  return { rows, issues, warnings, columns };
}

const num = (v: number | null) => (v === null ? "" : v);

/** CSV da loja no modelo da Shopconect (abre no Excel e volta pela importação). */
export function productsToCsv(products: ExportedProduct[]) {
  return toCsv(
    [...SHEET_COLUMNS.map((c) => c.header), "situacao"],
    products.map((p) => [
      p.sku ?? "",
      p.name,
      num(p.price),
      p.stock === null ? "" : String(p.stock),
      p.category ?? "",
      p.brand ?? "",
      p.description ?? "",
      num(p.weight_kg),
      num(p.height_cm),
      num(p.width_cm),
      num(p.length_cm),
      p.image_url ?? "",
      p.status === "published" ? "publicado" : "rascunho",
    ]),
  );
}

/** Modelo em branco com uma linha de exemplo. */
export const templateCsv = () =>
  toCsv(
    SHEET_COLUMNS.map((c) => c.header),
    [
      [
        "CAM-001",
        "Camiseta básica preta",
        59.9,
        "10",
        "Camisetas",
        "Minha Marca",
        "Camiseta 100% algodão.",
        0.3,
        4,
        25,
        30,
        "https://exemplo.com/foto.jpg",
      ],
    ],
  );
