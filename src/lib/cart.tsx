import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { resolveStoreId } from "@/lib/currentStore";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/** Carrinho local: guarda itens, quantidades e o limite de estoque conhecido. Preços e totais virão da API. */
export type CartItem = {
  slug: string;
  name: string;
  image?: string | null;
  qty: number;
  maxQty?: number | null;
  /** Cor escolhida, quando o produto tem escolha de cor. */
  color?: string | null;
};

/** Identifica a linha do carrinho: o mesmo produto em cores diferentes ocupa linhas separadas. */
export const cartKey = (item: { slug: string; color?: string | null }) =>
  `${item.slug}|${item.color ?? ""}`;

/** Limita a quantidade entre 1 e o estoque conhecido (null = sem limite informado). */
/** Só vende com estoque conhecido e positivo (estoque "não informado" não é vendável). */
export const canSell = (p: { stock?: number | null; inStock?: boolean | null }) =>
  p.inStock !== false && typeof p.stock === "number" && p.stock > 0;

export function clampQty(qty: number, maxQty?: number | null): number {
  const n = Number.isFinite(qty) ? Math.floor(qty) : 1;
  const min = Math.max(1, n);
  return maxQty != null ? Math.min(min, Math.max(0, maxQty)) : min;
}

/** O aviso de carrinho esquecido aparece quando a última mudança tem mais de 1 hora. */
const CART_REMINDER_AFTER_MS = 60 * 60_000;

export const cartReminderDue = (count: number, changedAt: number | null, now = Date.now()) =>
  count > 0 && changedAt !== null && now - changedAt >= CART_REMINDER_AFTER_MS;

/** Telas da compra em andamento: lá o aviso só atrapalha. */
const NO_REMINDER_PATHS = /^\/(carrinho|checkout|pix|pagamento-retorno)/;

type Cart = {
  items: CartItem[];
  /** Retorna false quando o estoque disponível já está todo no carrinho. */
  add: (item: Omit<CartItem, "qty"> & { qty?: number }) => boolean;
  /** `key` vem de cartKey(item). */
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  /** Esvazia o carrinho (compra paga). */
  clear: () => void;
  count: number;
  drawerOpen: boolean;
  closeDrawer: () => void;
  openDrawer: () => void;
};

const Ctx = createContext<Cart | null>(null);
const KEY = "bewe-cart";
/** Quando o carrinho mudou pela última vez neste navegador. */
const AT_KEY = "bewe-cart-at";
/** O aviso aparece uma vez por visita. */
const REMINDED_KEY = "bewe-cart-reminded";

function readLocal(): { items: CartItem[]; at: number | null } {
  try {
    const raw = localStorage.getItem(KEY);
    const items = raw ? (JSON.parse(raw) as CartItem[]) : [];
    const at = Number(localStorage.getItem(AT_KEY));
    return { items: Array.isArray(items) ? items : [], at: at > 0 ? at : null };
  } catch {
    return { items: [], at: null };
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  /** O carrinho salvo na conta já foi conferido: daqui em diante, mudanças são gravadas. */
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    setItems(readLocal().items);
    setLoaded(true);
    if (!isSupabaseConfigured()) return;
    const sb = getSupabase();
    void sb.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = sb.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  const persist = (next: CartItem[], at = Date.now()) => {
    setItems(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      localStorage.setItem(AT_KEY, String(at));
    } catch {
      /* ignora */
    }
  };
  const save = (next: CartItem[]) => persist(next);

  // Cliente logado com o carrinho vazio neste aparelho: traz o que ficou salvo na conta.
  // Depois, avisa uma vez por visita quem deixou itens há mais de 1 hora.
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    setSynced(false);
    void (async () => {
      let { items: list, at } = readLocal();
      if (userId && list.length === 0 && isSupabaseConfigured()) {
        try {
          const store = await resolveStoreId();
          const { data } = store
            ? await getSupabase()
                .from("saved_carts")
                .select("items,updated_at")
                .eq("store_id", store)
                .eq("user_id", userId)
                .maybeSingle()
            : { data: null };
          const saved = Array.isArray(data?.items) ? (data.items as CartItem[]) : [];
          if (alive && saved.length > 0) {
            list = saved.map((item) => ({ ...item, maxQty: null }));
            at = new Date(String(data?.updated_at)).getTime() || Date.now();
            persist(list, at);
          }
        } catch {
          /* sem o carrinho da conta, segue o do navegador */
        }
      }
      if (!alive) return;
      setSynced(true);
      const count = list.reduce((n, i) => n + i.qty, 0);
      if (
        cartReminderDue(count, at) &&
        !NO_REMINDER_PATHS.test(window.location.pathname) &&
        !sessionStorage.getItem(REMINDED_KEY)
      ) {
        sessionStorage.setItem(REMINDED_KEY, "1");
        toast(`Você deixou ${count} ${count === 1 ? "item" : "itens"} no carrinho`, {
          description: "Seus produtos continuam esperando por você.",
          action: { label: "Ver carrinho", onClick: () => setDrawerOpen(true) },
          duration: 12_000,
        });
      }
    })();
    return () => {
      alive = false;
    };
  }, [loaded, userId]);

  // Cliente logado: grava o carrinho na conta (vazio apaga), para o lojista lembrar quem não finalizou.
  useEffect(() => {
    if (!synced || !userId) return;
    const timer = window.setTimeout(() => {
      void resolveStoreId()
        .then((store) =>
          store
            ? getSupabase().rpc("save_my_cart", {
                p_store: store,
                p_items: items.map(({ slug, name, image, qty, color }) => ({
                  slug,
                  name,
                  image: image ?? null,
                  qty,
                  color: color ?? null,
                })),
              })
            : null,
        )
        .catch(() => {
          /* tenta de novo na próxima mudança */
        });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [items, synced, userId]);
  const value: Cart = {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    drawerOpen,
    closeDrawer: () => setDrawerOpen(false),
    openDrawer: () => setDrawerOpen(true),
    add: (item) => {
      const max = item.maxQty ?? null;
      const requestedQty = clampQty(item.qty ?? 1, max);
      if (max !== null && (max <= 0 || requestedQty <= 0)) return false;
      const key = cartKey(item);
      const found = items.find((i) => cartKey(i) === key);
      const nextQty = (found?.qty ?? 0) + requestedQty;
      // O estoque é do produto: soma todas as cores dele já no carrinho.
      const sameProduct = items
        .filter((i) => i.slug === item.slug && cartKey(i) !== key)
        .reduce((n, i) => n + i.qty, 0);
      if (max !== null && nextQty + sameProduct > max) return false;
      save(
        found
          ? items.map((i) =>
              cartKey(i) === key
                ? { ...i, image: item.image ?? i.image ?? null, maxQty: max, qty: nextQty }
                : i,
            )
          : [
              ...items,
              {
                slug: item.slug,
                name: item.name,
                image: item.image ?? null,
                maxQty: max,
                qty: requestedQty,
                color: item.color ?? null,
              },
            ],
      );
      setDrawerOpen(true);
      return true;
    },
    setQty: (key, qty) =>
      save(
        items.map((i) => {
          if (cartKey(i) !== key) return i;
          const others = items
            .filter((o) => o.slug === i.slug && cartKey(o) !== key)
            .reduce((n, o) => n + o.qty, 0);
          const limit = i.maxQty != null ? Math.max(1, i.maxQty - others) : null;
          return { ...i, qty: clampQty(qty, limit) };
        }),
      ),
    remove: (key) => save(items.filter((i) => cartKey(i) !== key)),
    clear: () => save([]),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart fora do CartProvider");
  return c;
}
