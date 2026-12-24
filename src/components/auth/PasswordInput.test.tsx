// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PasswordInput } from "./PasswordInput";

afterEach(cleanup);

it("mostra e oculta a senha sem enviar o formulário", () => {
  const submit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
  render(
    <form onSubmit={submit}>
      <PasswordInput aria-label="Senha" defaultValue="exemplo" />
    </form>,
  );
  const input = screen.getByLabelText("Senha");
  expect(input.getAttribute("type")).toBe("password");
  fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
  expect(input.getAttribute("type")).toBe("text");
  fireEvent.click(screen.getByRole("button", { name: "Ocultar senha" }));
  expect(input.getAttribute("type")).toBe("password");
  expect(submit).not.toHaveBeenCalled();
});
