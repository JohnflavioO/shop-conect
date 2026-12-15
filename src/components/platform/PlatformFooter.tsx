import { PLATFORM_NAME } from "@/lib/platformHost";

/** Dados da empresa. Só o que foi informado; campo vazio não aparece. */
export const COMPANY = {
  legalName: "",
  cnpj: "59.251.387/0001-00",
  city: "Fortaleza/CE",
  email: "suporte@shopconect.com.br",
  whatsapp: "",
  hours: "",
  dpoEmail: "suporte@shopconect.com.br",
  group: { name: "Studio On Design", url: "https://studioondesign.com.br" },
};

const COLS: { title: string; links: { href: string; label: string; external?: boolean }[] }[] = [
  {
    title: "Plataforma",
    links: [
      { href: "/#recursos", label: "Recursos" },
      { href: "/#planos", label: "Planos" },
      { href: "/#implantacao", label: "Implantação" },
      { href: "/criar-loja", label: "Criar minha loja" },
      { href: "/painel", label: "Entrar" },
      { href: "/seja-parceiro", label: "Seja um parceiro" },
    ],
  },
  {
    title: "Empresa e suporte",
    links: [
      { href: "/sobre", label: "Sobre" },
      { href: COMPANY.group.url, label: COMPANY.group.name, external: true },
      { href: `mailto:${COMPANY.email}`, label: COMPANY.email },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/termos", label: "Termos de uso" },
      { href: "/privacidade", label: "Política de privacidade" },
      { href: "/lgpd-cookies", label: "LGPD e cookies" },
    ],
  },
];

/** Crédito de fotos de terceiros usadas na página (a licença CC BY exige). */
export type PhotoCredit = { href: string; label: string };

export function PlatformFooter({ credits }: { credits?: PhotoCredit[] } = {}) {
  const year = new Date().getFullYear();
  return (
    <footer className="bg-[#0b1220] text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-10 border-t border-white/10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <img
            src="/shopconect/logo-shopconect.png"
            alt={PLATFORM_NAME}
            width={1058}
            height={236}
            className="h-7 w-auto"
          />
          <p className="mt-4 max-w-xs text-sm leading-relaxed">
            Plataforma de lojas online para quem quer vender com loja própria.
          </p>
        </div>
        {COLS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-semibold text-white">{c.title}</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              {c.links.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    {...(l.external ? { target: "_blank", rel: "noreferrer" } : {})}
                    className="hover:text-white hover:underline"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
              {c.title === "Empresa e suporte" && COMPANY.whatsapp && (
                <li>
                  WhatsApp {COMPANY.whatsapp}
                  {COMPANY.hours ? ` · ${COMPANY.hours}` : ""}
                </li>
              )}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-slate-300">
          {[
            COMPANY.legalName,
            `CNPJ ${COMPANY.cnpj}`,
            COMPANY.city,
            `${PLATFORM_NAME} faz parte do grupo ${COMPANY.group.name}`,
            `© ${year} ${PLATFORM_NAME}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {credits && credits.length > 0 && (
          <p data-credits className="mx-auto max-w-6xl px-5 pb-5 text-xs text-slate-300">
            Fotos:{" "}
            {credits.map((c, i) => (
              <span key={c.href}>
                {i > 0 && ", "}
                <a href={c.href} target="_blank" rel="noreferrer" className="hover:text-white">
                  {c.label}
                </a>
              </span>
            ))}
            , Wikimedia Commons.
          </p>
        )}
      </div>
    </footer>
  );
}
