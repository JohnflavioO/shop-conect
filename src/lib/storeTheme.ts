/**
 * Tema da loja: o lojista escolhe 4 cores no painel e o resto da paleta é derivado daqui.
 * As variáveis geradas substituem as de styles.css só na vitrine (o admin continua neutro).
 */
export type StoreTheme = {
  /** Botões de destaque, links, preços e detalhes. */
  brand: string;
  /** Fundo do topo, do rodapé e de faixas (precisa ser claro). */
  header: string;
  /** Texto, botões escuros e faixa de avisos (precisa ser escuro). */
  ink: string;
  /** Fundo das páginas (precisa ser claro). */
  background: string;
};

/** Cores da Bewê: com elas a vitrine usa a paleta ajustada à mão de styles.css. */
export const DEFAULT_THEME: StoreTheme = {
  brand: "#8b5e45",
  header: "#e9d9cb",
  ink: "#3b2a20",
  background: "#fbf8f5",
};

/** Cores de uma loja nova (neutras, esperando o lojista personalizar). */
export const NEUTRAL_THEME: StoreTheme = {
  brand: "#1f2937",
  header: "#f3f4f6",
  ink: "#111827",
  background: "#ffffff",
};

export const THEME_PRESETS: { name: string; theme: StoreTheme }[] = [
  { name: "Areia", theme: DEFAULT_THEME },
  {
    name: "Neutro",
    theme: NEUTRAL_THEME,
  },
  {
    name: "Azul-marinho",
    theme: { brand: "#1e3a8a", header: "#e6edf8", ink: "#0f172a", background: "#f8fafc" },
  },
  {
    name: "Verde-oliva",
    theme: { brand: "#4d6127", header: "#e8ecdb", ink: "#1f2a14", background: "#fafaf5" },
  },
  {
    name: "Rosé",
    theme: { brand: "#a24d67", header: "#f6e3e9", ink: "#3a1f28", background: "#fdf8f9" },
  },
  {
    name: "Grafite e dourado",
    theme: { brand: "#8a6a1f", header: "#efe9dc", ink: "#1c1c1c", background: "#fbfaf7" },
  },
];

export const THEME_FIELDS: { key: keyof StoreTheme; label: string; help: string }[] = [
  {
    key: "brand",
    label: "Cor de destaque",
    help: "Botões de comprar, links, preços e selos.",
  },
  {
    key: "ink",
    label: "Cor do texto",
    help: "Textos, botões escuros e a faixa de avisos no topo. Use uma cor escura.",
  },
  {
    key: "header",
    label: "Cor do topo e rodapé",
    help: "Fundo do cabeçalho, do rodapé e de destaques. Use uma cor clara.",
  },
  {
    key: "background",
    label: "Fundo das páginas",
    help: "Fundo geral da loja. Use uma cor bem clara.",
  },
];

const HEX = /^#[0-9a-f]{6}$/i;

const toRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const toHex = (rgb: number[]) =>
  "#" +
  rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

/** Mistura `a` com `b`; `amount` é a parte de `b` (0 = só a, 1 = só b). */
export function mix(a: string, b: string, amount: number): string {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex(x.map((v, i) => v + (y[i]! - v) * amount));
}

/** Luminância relativa (WCAG). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Contraste entre duas cores (1 a 21). Texto comum pede 4.5 ou mais. */
export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

/** Texto legível sobre um fundo: branco ou a cor do texto da loja. */
const readableOn = (bg: string, dark: string) =>
  contrast(bg, "#ffffff") >= contrast(bg, dark) ? "#ffffff" : dark;

/** Lê um tema gravado; qualquer valor ausente ou inválido volta ao padrão. */
export function parseTheme(value: unknown): StoreTheme {
  const v = (value ?? {}) as Record<string, unknown>;
  const pick = (key: keyof StoreTheme) => {
    const raw = v[key];
    return typeof raw === "string" && HEX.test(raw) ? raw.toLowerCase() : DEFAULT_THEME[key];
  };
  return {
    brand: pick("brand"),
    header: pick("header"),
    ink: pick("ink"),
    background: pick("background"),
  };
}

export const sameTheme = (a: StoreTheme, b: StoreTheme) =>
  (Object.keys(a) as (keyof StoreTheme)[]).every((k) => a[k].toLowerCase() === b[k].toLowerCase());

/**
 * Problemas de leitura do tema. Lista vazia = pode salvar.
 * As regras garantem texto legível em todas as telas da vitrine.
 */
export function themeProblems(t: StoreTheme): string[] {
  const problems: string[] = [];
  for (const field of THEME_FIELDS)
    if (!HEX.test(t[field.key])) problems.push(`${field.label}: escolha uma cor válida.`);
  if (problems.length) return problems;
  if (contrast(t.ink, t.background) < 7)
    problems.push(
      "O texto fica pouco legível sobre o fundo das páginas. Escureça a cor do texto ou clareie o fundo.",
    );
  if (contrast(t.ink, t.header) < 4.5)
    problems.push(
      "O texto fica pouco legível no topo e no rodapé. Use uma cor de topo mais clara.",
    );
  if (contrast(t.brand, readableOn(t.brand, t.ink)) < 4.5)
    problems.push(
      "O texto dos botões de destaque fica pouco legível. Escolha uma cor de destaque mais forte ou mais clara.",
    );
  if (contrast(t.brand, "#ffffff") < 3)
    problems.push(
      "A cor de destaque some sobre fundo branco (preços e links). Use um tom mais escuro.",
    );
  return problems;
}

/** Todas as variáveis de cor da vitrine, derivadas das 4 cores escolhidas. */
export function themeVariables(t: StoreTheme): Record<string, string> {
  const { brand, header, ink, background: bg } = t;
  const white = "#ffffff";
  const black = "#000000";
  const brandScale: [string, number][] = [
    ["50", 0.95],
    ["100", 0.9],
    ["200", 0.78],
    ["300", 0.6],
    ["400", 0.4],
    ["500", 0.18],
  ];
  const darkScale: [string, number][] = [
    ["700", 0.2],
    ["800", 0.38],
    ["900", 0.52],
    ["950", 0.68],
  ];
  const inkScale: [string, number][] = [
    ["50", 0.02],
    ["100", 0.05],
    ["200", 0.1],
    ["300", 0.18],
    ["400", 0.38],
    ["500", 0.55],
    ["600", 0.7],
    ["700", 0.8],
    ["800", 0.88],
    ["900", 0.94],
  ];
  const vars: Record<string, string> = {
    "--background": bg,
    "--foreground": ink,
    "--card": white,
    "--card-foreground": ink,
    "--popover": white,
    "--popover-foreground": ink,
    "--primary": ink,
    "--primary-foreground": readableOn(ink, ink === white ? black : bg),
    "--secondary": mix(bg, ink, 0.04),
    "--secondary-foreground": ink,
    "--muted": mix(bg, header, 0.5),
    "--muted-foreground": mix(bg, ink, 0.68),
    "--accent": header,
    "--accent-foreground": ink,
    "--border": mix(bg, ink, 0.1),
    "--input": mix(bg, ink, 0.16),
    "--ring": brand,
    "--chart-1": brand,
    "--chart-2": mix(brand, white, 0.4),
    "--chart-3": ink,
    "--chart-4": mix(brand, white, 0.6),
    "--chart-5": mix(brand, black, 0.2),
    "--graphite": ink,
    "--graphite-soft": mix(ink, white, 0.12),
    "--graphite-foreground": readableOn(ink, bg),
    "--graphite-muted": mix(ink, white, 0.7),
    "--brand": brand,
    "--brand-strong": mix(brand, black, 0.21),
    "--brand-light": mix(brand, white, 0.4),
    "--brand-soft": mix(brand, white, 0.9),
    "--brand-foreground": readableOn(brand, ink),
    "--sand": header,
  };
  for (const [step, amount] of brandScale)
    vars[`--color-orange-${step}`] = mix(brand, white, amount);
  vars["--color-orange-600"] = brand;
  for (const [step, amount] of darkScale)
    vars[`--color-orange-${step}`] = mix(brand, black, amount);
  for (const [step, amount] of inkScale) vars[`--color-slate-${step}`] = mix(bg, ink, amount);
  vars["--color-slate-950"] = mix(ink, black, 0.3);
  return vars;
}

/**
 * CSS do tema para a vitrine. Vazio com as cores padrão (vale o styles.css).
 * O seletor deixa o painel admin de fora (.admin-neutral).
 */
export function themeCss(t: StoreTheme): string {
  if (sameTheme(t, DEFAULT_THEME)) return "";
  const body = Object.entries(themeVariables(t))
    .map(([name, value]) => `${name}:${value};`)
    .join("");
  return `:root:not(.admin-neutral){${body}}`;
}
