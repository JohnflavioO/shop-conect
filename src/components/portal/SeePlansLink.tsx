import { Link } from "@tanstack/react-router";

/** Leva do recurso bloqueado à comparação de planos do painel. */
export function SeePlansLink() {
  return (
    <Link
      to="/admin/$secao"
      params={{ secao: "plano" }}
      className="font-semibold underline underline-offset-4"
    >
      Ver planos
    </Link>
  );
}
