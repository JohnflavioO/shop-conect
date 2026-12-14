import { useEffect, useMemo, type ReactNode } from "react";
import { Check, ImageOff, Plus, Trash2 } from "lucide-react";
import { COLOR_PRESETS, newImageRef } from "@/lib/productColors";
import type { ProductColor } from "@/services/catalog";
import { Input } from "@/components/ui/input";

const MAX_COLORS = 20;
const key = (name: string) => name.trim().toLocaleLowerCase("pt-BR");

/**
 * Cores de um produto, em dois passos: marcar as cores que existem e ajustar cada uma
 * (nome, tom, foto opcional e se está esgotada). A foto pode ser uma recém-adicionada, ainda não salva.
 */
export function ProductColorsEditor({
  enabled,
  colors,
  galleryImages,
  newImageFiles = [],
  onChange,
}: {
  enabled: boolean;
  colors: ProductColor[];
  /** Fotos já salvas do produto. */
  galleryImages: string[];
  /** Fotos adicionadas no formulário e ainda não enviadas. */
  newImageFiles?: File[];
  onChange: (next: { enabled: boolean; colors: ProductColor[] }) => void;
}) {
  const setColors = (next: ProductColor[]) => onChange({ enabled, colors: next });
  const set = (index: number, patch: Partial<ProductColor>) =>
    setColors(colors.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  // Miniaturas: fotos salvas + novas (prévia local), cada uma com o valor que a cor guarda.
  const newPreviews = useMemo(
    () =>
      newImageFiles.map((file) => ({ value: newImageRef(file), src: URL.createObjectURL(file) })),
    [newImageFiles],
  );
  useEffect(() => () => newPreviews.forEach((p) => URL.revokeObjectURL(p.src)), [newPreviews]);
  const photos = [...galleryImages.map((url) => ({ value: url, src: url })), ...newPreviews];

  const selected = new Set(colors.map((c) => key(c.name)));
  const togglePreset = (preset: { name: string; hex: string }) => {
    if (selected.has(key(preset.name)))
      setColors(colors.filter((c) => key(c.name) !== key(preset.name)));
    else if (colors.length < MAX_COLORS)
      setColors([...colors, { ...preset, available: true, image: null }]);
  };

  return (
    <fieldset className="space-y-4 rounded-lg border p-4 md:col-span-2">
      <legend className="px-1 text-sm font-semibold">Cores do produto</legend>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={enabled}
          onChange={(e) => onChange({ enabled: e.target.checked, colors })}
        />
        <span>
          <span className="font-medium">Este produto é vendido em mais de uma cor</span>
          <span className="block text-xs text-muted-foreground">
            O cliente escolhe a cor na página do produto, e a cor escolhida aparece no pedido.
            Produto de uma cor só? Deixe desmarcado.
          </span>
        </span>
      </label>

      {enabled && (
        <>
          <section className="space-y-2">
            <p className="text-sm font-semibold">1. Quais cores você tem?</p>
            <p className="text-xs text-muted-foreground">
              Clique para marcar ou desmarcar. Não achou a cor? Use “Outra cor”.
            </p>
            <div className="flex flex-wrap gap-2">
              {COLOR_PRESETS.map((preset) => {
                const on = selected.has(key(preset.name));
                return (
                  <button
                    key={preset.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => togglePreset(preset)}
                    disabled={!on && colors.length >= MAX_COLORS}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition disabled:opacity-50 ${on ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-muted"}`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-4 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.hex }}
                    />
                    {preset.name}
                    {on && <Check className="size-3.5" aria-hidden="true" />}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={colors.length >= MAX_COLORS}
                onClick={() =>
                  setColors([...colors, { name: "", hex: "#1e4e8c", available: true, image: null }])
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-dashed px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                <Plus className="size-4" /> Outra cor
              </button>
            </div>
          </section>

          {colors.length > 0 && (
            <section className="space-y-2">
              <p className="text-sm font-semibold">2. Ajuste cada cor</p>
              <p className="text-xs text-muted-foreground">
                A foto é opcional: quando o cliente escolhe a cor, a página mostra essa foto.
                {photos.length === 0 && " Adicione fotos na galeria acima para poder escolher."}
              </p>
              <ul className="grid gap-3 lg:grid-cols-2">
                {colors.map((color, index) => {
                  const label = color.name || `cor ${index + 1}`;
                  return (
                    <li key={index} className="space-y-3 rounded-lg border bg-background p-3">
                      <div className="flex items-center gap-2">
                        <label
                          className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-full border-2 border-white shadow ring-1 ring-black/15"
                          style={{ backgroundColor: color.hex }}
                          title="Clique para trocar o tom"
                        >
                          <span className="sr-only">Tom da {label}</span>
                          <input
                            type="color"
                            value={color.hex}
                            onChange={(e) => set(index, { hex: e.target.value })}
                            className="absolute inset-0 cursor-pointer opacity-0"
                          />
                        </label>
                        <Input
                          aria-label="Nome da cor"
                          placeholder="Só o nome da cor, ex.: Azul espelhado"
                          maxLength={40}
                          value={color.name}
                          onChange={(e) => set(index, { name: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label={`Remover a ${label}`}
                          onClick={() => setColors(colors.filter((_, i) => i !== index))}
                          className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>

                      {photos.length > 0 && (
                        <div
                          className="flex flex-wrap gap-2"
                          role="radiogroup"
                          aria-label={`Foto da ${label}`}
                        >
                          <PhotoTile
                            active={!color.image}
                            onClick={() => set(index, { image: null })}
                            label="Sem foto"
                          >
                            <ImageOff className="size-4 text-muted-foreground" />
                          </PhotoTile>
                          {photos.map((photo, i) => (
                            <PhotoTile
                              key={photo.value}
                              active={color.image === photo.value}
                              onClick={() => set(index, { image: photo.value })}
                              label={`Foto ${i + 1}`}
                            >
                              <img src={photo.src} alt="" className="size-full object-cover" />
                            </PhotoTile>
                          ))}
                        </div>
                      )}

                      <div className="inline-flex rounded-md border p-0.5 text-xs font-semibold">
                        {[
                          { value: true, text: "Disponível" },
                          { value: false, text: "Esgotada" },
                        ].map((option) => {
                          const on = color.available === option.value;
                          return (
                            <button
                              key={option.text}
                              type="button"
                              aria-pressed={on}
                              onClick={() => set(index, { available: option.value })}
                              className={`rounded px-3 py-1 transition ${on ? (option.value ? "bg-emerald-600 text-white" : "bg-[#374151] text-white") : "text-muted-foreground hover:bg-muted"}`}
                            >
                              {option.text}
                            </button>
                          );
                        })}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-muted-foreground">
                O estoque é o total do produto. Quando uma cor acabar, marque “Esgotada”: ela
                continua aparecendo, mas não pode ser comprada.
              </p>
            </section>
          )}
        </>
      )}
    </fieldset>
  );
}

function PhotoTile({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`relative grid size-14 place-items-center overflow-hidden rounded-md border bg-muted/40 transition ${active ? "ring-2 ring-foreground ring-offset-1" : "opacity-80 hover:opacity-100"}`}
    >
      {children}
      {active && (
        <span className="absolute right-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-foreground text-background">
          <Check className="size-3" />
        </span>
      )}
    </button>
  );
}
