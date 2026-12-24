import { getSupabase } from "@/lib/supabase";

/** Foto do parceiro ou, sem foto, as iniciais. */
export function PartnerAvatar({
  name,
  path,
  className = "size-10 text-sm",
}: {
  name: string;
  path: string | null | undefined;
  className?: string;
}) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ""]
    .map((w) => w?.[0] ?? "")
    .join("")
    .toUpperCase();
  if (path)
    return (
      <img
        src={getSupabase().storage.from("partner-avatars").getPublicUrl(path).data.publicUrl}
        alt={`Foto de ${name}`}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-[#e8faf3] font-bold text-[#0a7d57] ${className}`}
    >
      {initials}
    </span>
  );
}
