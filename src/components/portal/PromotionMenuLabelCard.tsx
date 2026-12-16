import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DEFAULT_PROMOTION_MENU_LABEL,
  PROMOTION_MENU_LABEL_MAX,
  promotionMenuLabelService,
} from "@/services/promotionMenuLabel";

/** Na Central: o nome do item de promoções no menu da loja. */
export function PromotionMenuLabelCard() {
  const queryClient = useQueryClient();
  const saved = useQuery({
    queryKey: ["promotion-menu-label", "admin"],
    queryFn: promotionMenuLabelService.getAdmin,
  });
  const [label, setLabel] = useState("");
  useEffect(() => {
    if (saved.data) setLabel(saved.data);
  }, [saved.data]);
  const save = useMutation({
    mutationFn: () => promotionMenuLabelService.save(label),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["promotion-menu-label"] }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <section className="rounded-xl border bg-card p-5 sm:p-7">
      <h3 className="font-semibold">Nome no menu da loja</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        O item aparece no menu depois das categorias, enquanto houver promoção ativa. Padrão: &quot;
        {DEFAULT_PROMOTION_MENU_LABEL}&quot;.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-sm font-medium">
          Nome do item
          <input
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              save.reset();
            }}
            maxLength={PROMOTION_MENU_LABEL_MAX}
            placeholder={DEFAULT_PROMOTION_MENU_LABEL}
            disabled={saved.isPending}
            className="mt-1.5 h-10 w-full rounded-md border bg-background px-3 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={save.isPending || saved.isPending || !label.trim()}
          className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          {save.isPending ? "Salvando…" : "Salvar nome"}
        </button>
      </form>
      {save.isSuccess && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          Nome salvo.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {save.error.message}
        </p>
      )}
    </section>
  );
}
