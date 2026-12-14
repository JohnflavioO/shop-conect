import { describe, expect, it } from "vitest";
import {
  mapHeaders,
  parseCsv,
  parseNumber,
  productsToCsv,
  readProductSheet,
  templateCsv,
} from "./productSheet";

describe("planilha de produtos", () => {
  it("lê CSV com ; e aspas, e números no formato brasileiro", () => {
    expect(parseCsv('﻿a;b\r\n"x; y";"linha\nnova"\r\n\r\n')).toEqual([
      ["a", "b"],
      ["x; y", "linha\nnova"],
    ]);
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseNumber("R$ 1.234,56")).toBe(1234.56);
    expect(parseNumber("59.9")).toBe(59.9);
    expect(parseNumber("")).toBeNull();
    expect(Number.isNaN(parseNumber("abc"))).toBe(true);
  });

  it("reconhece a exportação do Bling (Descrição = nome)", () => {
    const map = mapHeaders([
      "Código",
      "Descrição",
      "Preço",
      "Estoque",
      "Marca",
      "Peso bruto (Kg)",
      "Descrição Curta",
      "URL Imagens Externas",
    ]);
    expect(map).toMatchObject({
      sku: 0,
      name: 1,
      price: 2,
      stock: 3,
      brand: 4,
      weight_kg: 5,
      description: 6,
      image_url: 7,
    });
    const sheet = readProductSheet(
      "Código;Descrição;Preço;Estoque;Peso bruto (Kg);Altura do Produto;URL Imagens Externas\n" +
        'cam-1;Camiseta;"59,90";10,00;0,300;0;https://x.test/a.jpg|https://x.test/b.jpg\n',
    );
    expect(sheet).toMatchObject({
      rows: [
        {
          line: 2,
          sku: "CAM-1",
          name: "Camiseta",
          price: 59.9,
          stock: 10,
          weight_kg: 0.3,
          image_url: "https://x.test/a.jpg",
        },
      ],
      issues: [],
    });
  });

  it("aponta erros por linha sem barrar as linhas boas", () => {
    const sheet = readProductSheet(
      "sku;nome;preco;estoque;imagem_url\n" +
        "A1;Boa;10;1;\n" +
        "A2;Ruim;-5;2,5;\n" +
        "a1;Repetida;1;1;\n" +
        ";;;;\n" +
        "A3;Imagem;1;1;http://inseguro\n" +
        ";;3;1;\n",
    );
    if ("error" in sheet) throw new Error(sheet.error);
    expect(sheet.rows.map((r) => r.sku)).toEqual(["A1", "A3"]);
    expect(sheet.issues).toEqual([
      { line: 3, message: 'preço negativo; estoque precisa ser número inteiro ("2,5")' },
      { line: 4, message: "SKU repetido (também na linha 2)" },
      { line: 6, message: "sem nome e sem SKU" },
    ]);
    expect(sheet.warnings).toEqual([
      { line: 5, message: "imagem ignorada: o endereço precisa começar com https://" },
    ]);
  });

  it("recusa planilha sem colunas conhecidas e a exportação volta pela importação", () => {
    expect(readProductSheet("x;y\n1;2")).toHaveProperty("error");
    const csv = productsToCsv([
      {
        sku: "A1",
        name: "Boné",
        price: 39.9,
        stock: 3,
        category: "Acessórios",
        brand: "",
        description: null,
        weight_kg: 0.2,
        height_cm: null,
        width_cm: null,
        length_cm: null,
        image_url: null,
        status: "published",
      },
    ]);
    const back = readProductSheet(csv);
    expect(back).toMatchObject({
      rows: [
        { sku: "A1", name: "Boné", price: 39.9, stock: 3, category: "Acessórios", weight_kg: 0.2 },
      ],
      issues: [],
    });
    expect(readProductSheet(templateCsv())).toMatchObject({ issues: [] });
  });
});
