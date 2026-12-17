import { useEffect, useState, type ReactNode } from "react";

/** Resultado por endereço de foto: tem fundo branco ou não. Vale para a página toda. */
const whiteCache = new Map<string, Promise<boolean>>();

/** Confere os quatro cantos da foto: todos quase brancos = fundo branco. */
export function hasWhiteBackground(src: string): Promise<boolean> {
  let pending = whiteCache.get(src);
  if (!pending) {
    pending = new Promise<boolean>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => resolve(false);
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(false);
          ctx.drawImage(img, 0, 0);
          const w = canvas.width - 3;
          const h = canvas.height - 3;
          const corners = [
            [2, 2],
            [w, 2],
            [2, h],
            [w, h],
          ] as const;
          resolve(
            corners.every(([x, y]) => {
              const [r = 0, g = 0, b = 0] = ctx.getImageData(x, y, 1, 1).data;
              return r >= 240 && g >= 240 && b >= 240;
            }),
          );
        } catch {
          resolve(false);
        }
      };
      img.src = src;
    });
    whiteCache.set(src, pending);
  }
  return pending;
}

/**
 * Foto da categoria dentro do círculo branco. Usa só foto de produto com fundo branco, para
 * combinar com o círculo; se nenhuma da categoria tiver, mostra o `fallback`.
 */
export function CategoryCover({
  chosen,
  sources,
  fallback,
  className = "",
}: {
  /** Foto escolhida pelo lojista em Categorias: vale sempre, sem conferir o fundo. */
  chosen?: string | undefined;
  sources: string[];
  fallback: ReactNode;
  className?: string;
}) {
  const key = sources.join("|");
  const [picked, setPicked] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setPicked(undefined);
    if (chosen) return;
    void (async () => {
      for (const src of sources) {
        if (await hasWhiteBackground(src)) {
          if (alive) setPicked(src);
          return;
        }
      }
      if (alive) setPicked(null);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, chosen]);

  if (chosen)
    return (
      <img
        src={chosen}
        alt=""
        loading="lazy"
        className={`size-full object-contain p-[10%] ${className}`}
      />
    );
  if (picked === undefined) return null;
  if (picked === null) return <>{fallback}</>;
  return (
    <img
      src={picked}
      alt=""
      loading="lazy"
      className={`size-full object-contain p-[10%] ${className}`}
    />
  );
}

/** Classes do círculo: branco, com contorno fino e sombra suave para destacar. */
export const CATEGORY_CIRCLE =
  "bg-white ring-1 ring-graphite/10 shadow-[0_6px_18px_-6px_rgba(0,0,0,0.25)]";
