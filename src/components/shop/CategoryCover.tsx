/**
 * Foto da categoria dentro do círculo. A foto aparece inteira (nada cortado) e o resto do
 * círculo é preenchido pela própria foto, ampliada e desfocada. A borda da foto é esfumada,
 * então um fundo de outra cor, enviado pelo lojista, não forma um quadrado.
 */
/** Esfuma a borda da foto, para o fundo dela não formar um quadrado sobre o círculo. */
const FADE = "radial-gradient(closest-side, #000 70%, transparent 100%)";

export function CategoryCover({ src, className = "" }: { src: string; className?: string }) {
  return (
    <>
      <img
        src={src}
        alt=""
        aria-hidden
        loading="lazy"
        className="absolute inset-0 size-full scale-150 object-cover blur-xl mix-blend-multiply"
      />
      <img
        src={src}
        alt=""
        loading="lazy"
        className={`relative size-full object-contain p-[8%] mix-blend-multiply ${className}`}
        style={{ maskImage: FADE, WebkitMaskImage: FADE }}
      />
    </>
  );
}
