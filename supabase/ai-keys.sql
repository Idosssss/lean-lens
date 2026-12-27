-- The readers' own AI keys (encrypted by the server before they are stored): the providers allowed.
-- 2026-12-27: OpenRouter added, for free AI through the reader's own free account.
alter table public.lean_lens_api_keys drop constraint if exists lean_lens_api_keys_provider_check;
alter table public.lean_lens_api_keys add constraint lean_lens_api_keys_provider_check
  check (provider in ('anthropic', 'openai', 'google', 'openrouter'));
