import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useCategoryOrder } from "@/lib/useCategoryOrder";
import { homeShelfOrderService, orderShelves, PROMO_SHELF } from "@/services/homeShelfOrder";
import {
  DEFAULT_PROMOTION_MENU_LABEL,
  promotionMenuLabelService,
} from "@/services/promotionMenuLabel";

/** Em Aparência: a ordem das vitrines da página inicial (promoções e categorias). */
export function HomeShelfOrderCard() {
  const queryClient = useQueryClient();
  const categories = useCategoryOrder();
  const saved = useQuery({
    queryKey: ["home-shelf-order", "admin"],
    queryFn: homeShelfOrderService.getAdmin,
  });
  const promoLabel = useQuery({
    queryKey: ["promotion-menu-label", "admin"],
    queryFn: promotionMenuLabelService.getAdmin,
  }).data;
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => {
    if (saved.data) setOrder(orderShelves([PROMO_SHELF, ...categories], saved.data));
    // categories muda de referência a cada render; o conteúdo é o que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.data, categories.join("\n")]);
  const save = useMutation({
    mutationFn: () => homeShelfOrderService.save(order),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["home-shelf-order"] }),
  });

  const move = (i: number, dir: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
    setOrder(next);
    save.reset();
  };
  const labelOf = (key: string) =>
    key === PROMO_SHELF
      ? `${promoLabel ?? DEFAULT_PROMOTION_MENU_LABEL} (produtos em promoção, em carrossel)`
      : key;

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h3 className="font-semibold">Ordem da vitrine da página inicial</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Use as setas para escolher a ordem das seções de produtos. A de promoções só aparece
        enquanto houver promoção ativa; uma categoria sem produtos não aparece.
      </p>
      {saved.isPending ? (
        <p className="mt-4 text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <ol className="mt-4 space-y-2">
          {order.map((key, i) => (
            <li
              key={key}
              className="flex items-center gap-3 rounded-md border bg-background px-3 py-2 text-sm"
            >
              <span className="w-5 text-muted-foreground">{i + 1}.</span>
              <span className="flex-1">{labelOf(key)}</span>
              <button
                type="button"
                aria-label={`Subir ${labelOf(key)}`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
                className="grid size-8 place-items-center rounded-md border hover:bg-muted disabled:opacity-30"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                aria-label={`Descer ${labelOf(key)}`}
                disabled={i === order.length - 1}
                onClick={() => move(i, 1)}
                className="grid size-8 place-items-center rounded-md border hover:bg-muted disabled:opacity-30"
              >
                <ArrowDown className="size-4" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending || saved.isPending || order.length === 0}
          className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          {save.isPending ? "Salvando…" : "Salvar ordem"}
        </button>
        {save.isSuccess && (
          <p role="status" className="text-sm text-emerald-700">
            Ordem salva.
          </p>
        )}
        {save.isError && (
          <p role="alert" className="text-sm text-destructive">
            {save.error.message}
          </p>
        )}
      </div>
    </section>
  );
}
