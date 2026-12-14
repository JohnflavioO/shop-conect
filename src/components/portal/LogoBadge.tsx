import { useEffect, useState } from "react";

/** Brilho médio (0 a 255) dos pixels visíveis de um logo; null se não der para medir. */
export function logoBrightness(data: Uint8ClampedArray): number | null {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255;
    if (alpha < 0.1) continue;
    sum += (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) * alpha;
    weight += alpha;
  }
  return weight ? sum / weight : null;
}

/** Fundo da moldura: logo escuro ganha fundo claro; logo claro ganha fundo escuro. */
export function backdropFor(brightness: number | null): "light" | "dark" {
  return brightness !== null && brightness > 160 ? "dark" : "light";
}

function measure(src: string): Promise<"light" | "dark"> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve("light");
        ctx.drawImage(img, 0, 0, size, size);
        resolve(backdropFor(logoBrightness(ctx.getImageData(0, 0, size, size).data)));
      } catch {
        resolve("light");
      }
    };
    img.onerror = () => resolve("light");
    img.src = src;
  });
}

/**
 * Logo da loja numa moldura com contraste garantido, no modo claro e no escuro:
 * PNG escuro fica sobre fundo claro e PNG claro (branco) sobre fundo escuro.
 */
export function LogoBadge({ src, width, height }: { src: string; width: number; height: number }) {
  const [backdrop, setBackdrop] = useState<"light" | "dark">("light");
  useEffect(() => {
    let alive = true;
    void measure(src).then((b) => alive && setBackdrop(b));
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <span
      data-backdrop={backdrop}
      className={`grid h-7 shrink-0 place-items-center rounded-md px-1 ring-1 ${
        backdrop === "dark" ? "bg-[#0b1220] ring-white/10" : "bg-[#f5f5f5] ring-black/5"
      }`}
    >
      <img src={src} alt="" width={width} height={height} className="h-5 w-auto object-contain" />
    </span>
  );
}
