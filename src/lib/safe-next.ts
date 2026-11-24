/** Only same-site paths may follow sign-in, so the login link cannot send people elsewhere. */
export function safeNext(v: string | null | undefined): string {
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return "/account";
  return v;
}
