import { X } from "lucide-react";
import type { PublicCampaign } from "@/server/campaigns/campaigns";

/**
 * Banner de campanha como o lojista vê. Mesmo desenho no painel e na prévia da Central.
 * `compact` força o layout de celular (prévia em 390px); no painel, o layout segue a largura.
 */
export function PanelCampaignBanner({
  campaign,
  compact = false,
  onClick,
  onDismiss,
}: {
  campaign: PublicCampaign;
  compact?: boolean;
  onClick?: () => void;
  onDismiss?: () => void;
}) {
  const row = compact ? "" : "sm:flex-row sm:items-center";
  const image = compact ? "aspect-[4/1] w-full" : "aspect-[4/1] w-full sm:w-56 sm:shrink-0";
  const action = compact ? "w-full" : "w-full sm:w-auto";
  const external = /^https:\/\//.test(campaign.link);
  return (
    <aside
      aria-label="Campanha da Shopconect"
      className={`relative flex flex-col gap-3 overflow-hidden rounded-xl border border-border bg-card p-3 ${row}`}
    >
      {campaign.image_url && (
        <img
          src={campaign.image_url}
          alt={campaign.image_alt}
          width={1200}
          height={300}
          loading="lazy"
          className={`${image} rounded-lg bg-slate-100 object-cover`}
        />
      )}
      <div className="min-w-0 flex-1 pr-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          Shopconect
        </p>
        <h3 className="mt-0.5 text-sm font-bold text-slate-900">{campaign.title}</h3>
        <p className="mt-0.5 text-sm text-slate-600">{campaign.body}</p>
      </div>
      <a
        href={campaign.link}
        onClick={onClick}
        target={external ? "_blank" : undefined}
        rel={external ? "noreferrer" : undefined}
        className={`${action} inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#0b1220] px-4 text-sm font-semibold text-white hover:bg-[#0b1220]/90`}
      >
        {campaign.cta_label}
      </a>
      {campaign.dismissible && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar campanha"
          className="absolute right-1.5 top-1.5 inline-flex size-11 items-center justify-center rounded-full text-slate-500 hover:bg-secondary hover:text-slate-900"
        >
          <X className="size-4" />
        </button>
      )}
    </aside>
  );
}
