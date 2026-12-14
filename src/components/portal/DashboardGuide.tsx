import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";

/**
 * Guia do Dashboard: balões de primeiros passos que apontam para o essencial do painel.
 * Abre sozinho na primeira visita de cada conta; depois só pelo item "Guia do Dashboard".
 * Cada balão aponta para um elemento marcado com data-guide="<alvo>".
 */
export type GuideStep = {
  /** Valor de data-guide do elemento destacado. Sem alvo, o balão fica no centro. */
  target?: string;
  title: string;
  text: string;
};

export const DASHBOARD_GUIDE_STEPS: GuideStep[] = [
  {
    title: "Boas-vindas ao seu painel",
    text: "Em poucos passos sua loja fica pronta para vender. Vamos mostrar o essencial: é rápido, e você pode pular quando quiser.",
  },
  {
    target: "aparencia",
    title: "1. Deixe a loja com a sua cara",
    text: "Em Aparência você escolhe as cores e o modelo da vitrine.",
  },
  {
    target: "categorias",
    title: "2. Organize por categorias",
    text: "Crie as categorias antes dos produtos (ex.: Brincos, Colares). Elas viram o menu da sua loja.",
  },
  {
    target: "produtos",
    title: "3. Cadastre seus produtos",
    text: "Adicione fotos, preço, estoque e descrição. Produto publicado aparece na loja na hora.",
  },
  {
    target: "banners",
    title: "4. Destaque na página inicial",
    text: "Os banners são a primeira coisa que o cliente vê. Use para lançamentos e promoções.",
  },
  {
    target: "entregas",
    title: "5. Defina como entregar",
    text: "Em Entregas você ativa a retirada na loja, a entrega própria por CEP e os prazos. O cliente vê as opções no carrinho.",
  },
  {
    target: "meios-de-pagamento",
    title: "6. Receba os pagamentos",
    text: "Conecte a forma de pagamento para o cliente conseguir finalizar a compra no site.",
  },
  {
    target: "redes-e-whatsapp",
    title: "7. Fale com seus clientes",
    text: "Coloque o seu WhatsApp e as redes sociais. O botão de WhatsApp aparece em toda a loja.",
  },
  {
    target: "cupons",
    title: "8. Atraia a primeira venda",
    text: "Crie um cupom de desconto (ex.: BEMVINDO10) e divulgue nas suas redes.",
  },
  {
    target: "dominio",
    title: "9. Use o seu endereço (opcional)",
    text: "Em Domínio próprio você liga a loja a um endereço seu, como minhaloja.com.br.",
  },
  {
    target: "pedidos",
    title: "10. Acompanhe os pedidos",
    text: "Cada venda chega aqui. Confira o pagamento, separe e atualize o envio.",
  },
  {
    target: "plano",
    title: "11. Seu plano Shopconect",
    text: "Em Planos e assinatura você vê o seu plano, assina com cartão e compara com os outros planos.",
  },
  {
    target: "ver-loja",
    title: "12. Veja como ficou",
    text: "Abra a sua loja como o cliente vê, sempre que fizer uma mudança.",
  },
  {
    target: "guia",
    title: "Pronto! O guia fica aqui",
    text: "Quando quiser rever estes passos, é só clicar em Guia do Dashboard.",
  },
];

/** v2: guia atualizado (entregas, cupons, domínio, plano). Abre uma vez de novo para quem já viu. */
const storageKey = (userId: string) => `shopconect:guia-dashboard:v2:${userId}`;

/** Guarda se a conta já viu o guia (neste navegador). */
export function useDashboardGuide(userId: string | undefined) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!userId) return;
    try {
      if (!window.localStorage.getItem(storageKey(userId))) setOpen(true);
    } catch {
      // Sem localStorage (modo privado restrito): não abre sozinho.
    }
  }, [userId]);
  const close = useCallback(() => {
    setOpen(false);
    if (!userId) return;
    try {
      window.localStorage.setItem(storageKey(userId), new Date().toISOString());
    } catch {
      // Ignora: só não lembra que já viu.
    }
  }, [userId]);
  return { open, start: () => setOpen(true), close };
}

type Box = { top: number; left: number; width: number; height: number };
const BUBBLE_W = 320;
const GAP = 14;

function findTarget(target?: string): HTMLElement | null {
  if (!target) return null;
  // O mesmo alvo pode existir mais de uma vez; usa o que está visível.
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-guide="${target}"]`));
  return all.find((el) => el.offsetParent !== null && el.getClientRects().length > 0) ?? null;
}

export function DashboardGuide({
  open,
  onClose,
  steps = DASHBOARD_GUIDE_STEPS,
}: {
  open: boolean;
  onClose: () => void;
  steps?: GuideStep[];
}) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState(() =>
    typeof window === "undefined"
      ? { w: 1280, h: 800 }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  // Passos cujo alvo não existe nesta loja (ex.: item escondido) são pulados.
  const [available, setAvailable] = useState<GuideStep[]>(steps);

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setAvailable(steps.filter((s) => !s.target || findTarget(s.target)));
  }, [open, steps]);

  const step = available[index];

  const measure = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    const el = findTarget(step?.target);
    if (!el) return setBox(null);
    const r = el.getBoundingClientRect();
    setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = findTarget(step.target);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    measure();
    // Mede de novo quando a rolagem suave termina.
    const later = window.setTimeout(measure, 400);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(later);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setIndex((i) => Math.min(i + 1, available.length - 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, available.length]);

  if (!open || !step) return null;

  const last = index === available.length - 1;
  const pad = 6;
  const hole = box && {
    top: box.top - pad,
    left: box.left - pad,
    width: box.width + pad * 2,
    height: box.height + pad * 2,
  };

  // Balão: à direita do alvo se couber (menu lateral), senão embaixo ou em cima; sem alvo, no centro.
  const width = Math.min(BUBBLE_W, viewport.w - 24);
  let bubble: React.CSSProperties;
  let arrow: "left" | "top" | "bottom" | null = null;
  let arrowTop = 64;
  if (viewport.w < 640) {
    // Celular: cartão fixo embaixo, largura toda; o destaque continua no item.
    bubble = { left: 12, right: 12, bottom: 16 };
  } else if (!hole) {
    bubble = { top: "50%", left: "50%", transform: "translate(-50%, -50%)", width };
  } else if (hole.left + hole.width + GAP + width < viewport.w - 12) {
    const top = Math.min(Math.max(12, hole.top + hole.height / 2 - 70), viewport.h - 220);
    bubble = { top, left: hole.left + hole.width + GAP, width };
    arrowTop = Math.min(Math.max(16, hole.top + hole.height / 2 - top - 6), 150);
    arrow = "left";
  } else {
    const left = Math.min(
      Math.max(12, hole.left + hole.width / 2 - width / 2),
      viewport.w - width - 12,
    );
    const below = hole.top + hole.height + GAP;
    if (below + 200 < viewport.h) {
      bubble = { top: below, left, width };
      arrow = "top";
    } else {
      bubble = { bottom: viewport.h - hole.top + GAP, left, width };
      arrow = "bottom";
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100]"
      role="dialog"
      aria-modal="true"
      aria-label="Guia do Dashboard"
    >
      {/* Fundo escurecido com um recorte em volta do item destacado. */}
      {hole ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-2 ring-[#1fcf96] transition-all duration-300"
          style={{ ...hole, boxShadow: "0 0 0 9999px rgba(11, 18, 32, 0.62)" }}
        />
      ) : (
        <div className="fixed inset-0 bg-[#0b1220]/60" />
      )}
      <button
        type="button"
        aria-label="Fechar guia"
        className="fixed inset-0 cursor-default"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        className="fixed rounded-2xl bg-white p-5 text-slate-800 shadow-2xl shadow-black/30 transition-all duration-300"
        style={bubble}
      >
        {arrow && (
          <span
            aria-hidden
            className="absolute size-3 rotate-45 bg-white"
            style={
              arrow === "left"
                ? { left: -6, top: arrowTop }
                : arrow === "top"
                  ? { top: -6, left: "50%", marginLeft: -6 }
                  : { bottom: -6, left: "50%", marginLeft: -6 }
            }
          />
        )}
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            <Sparkles className="size-3.5" /> Primeiros passos
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar guia"
            className="-m-1 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2 className="mt-3 text-base font-bold text-slate-900">{step.title}</h2>
        <p className="mt-1.5 text-sm leading-6 text-slate-600">{step.text}</p>
        {/* Barra de progresso na largura toda: cabe qualquer número de passos. */}
        <div
          className="mt-4 h-1 overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={available.length}
          aria-valuenow={index + 1}
          aria-label="Progresso do guia"
        >
          <div
            className="h-full rounded-full bg-[#1fcf96] transition-all"
            style={{ width: `${((index + 1) / available.length) * 100}%` }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs font-medium tabular-nums text-slate-500">
            {index + 1} de {available.length}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {index > 0 ? (
              <button
                type="button"
                onClick={() => setIndex(index - 1)}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                <ArrowLeft className="size-3.5" /> Voltar
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="h-8 rounded-lg px-2.5 text-sm font-semibold text-slate-500 hover:bg-slate-100"
              >
                Pular
              </button>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => (last ? onClose() : setIndex(index + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1fcf96] px-3 text-sm font-bold text-[#0b1220] outline-none hover:bg-[#19b884] focus-visible:ring-2 focus-visible:ring-[#1fcf96] focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {last ? (
                <>
                  <Check className="size-3.5" /> Concluir
                </>
              ) : index === 0 ? (
                <>
                  Começar <ArrowRight className="size-3.5" />
                </>
              ) : (
                <>
                  Próximo <ArrowRight className="size-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
