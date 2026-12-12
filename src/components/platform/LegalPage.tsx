import type { ReactNode } from "react";
import { PLATFORM_NAME } from "@/lib/platformHost";
import { PlatformFooter } from "@/components/platform/PlatformFooter";

/** Página institucional da plataforma: cabeçalho simples, texto em coluna de leitura e rodapé. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <div className="platform-ui min-h-screen bg-white text-[#0b1220]">
      <header className="sticky top-0 z-30 bg-[#0b1220] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <a href="/" aria-label={`${PLATFORM_NAME}, início`}>
            <img
              src="/shopconect/logo-shopconect.png"
              alt={PLATFORM_NAME}
              width={1058}
              height={236}
              className="h-7 w-auto"
            />
          </a>
          <div className="flex items-center gap-3">
            <a href="/painel" className="text-sm font-medium hover:underline">
              Entrar
            </a>
            <a
              href="/criar-loja"
              className="inline-flex h-9 items-center rounded-md bg-[#1fcf96] px-4 text-sm font-semibold text-[#0b1220]"
            >
              Criar minha loja
            </a>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 md:py-16">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">Última atualização: {updated}</p>
        <div className="legal mt-10 space-y-5 text-[16px] leading-relaxed text-slate-700 [&_h2]:mt-10 [&_h2]:border-t [&_h2]:border-slate-200 [&_h2]:pt-6 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-[#0b1220] [&_li]:ml-5 [&_li]:list-disc [&_a]:text-[#0a7d57] [&_a]:underline">
          {children}
        </div>
      </main>
      <PlatformFooter />
    </div>
  );
}
