# Publicação na Cloudflare Workers (OpenNext)

Este projeto está configurado para rodar em **Cloudflare Workers** utilizando `@opennextjs/cloudflare` e `wrangler`.

## Arquivos de configuração

- `wrangler.jsonc`: definição do Worker (`gsi`), `nodejs_compat`, assets em `.open-next/assets`, binding `IMAGES` e variáveis públicas padrão.
- `open-next.config.ts`: configuração do adaptador OpenNext Cloudflare.
- `next.config.ts`: inicializa `initOpenNextCloudflareForDev()` para desenvolvimento local.
- `public/_headers`: cache imutável para `/_next/static/*`.

## Variáveis e segredos obrigatórios em produção

Configure no painel da Cloudflare (**Workers & Pages → gsi → Settings → Variables and Secrets**) ou via CLI:

### Variáveis públicas (`NEXT_PUBLIC_*`)
> **Importante:** variáveis `NEXT_PUBLIC_*` também precisam estar disponíveis no momento do build (`opennextjs-cloudflare build`), pois o Next.js as incorpora no bundle do navegador.

- `NEXT_PUBLIC_APP_NAME` (`GSI — Gestão Inteligente`)
- `NEXT_PUBLIC_APP_TIMEZONE` (`America/Sao_Paulo`)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

### Segredos privados (somente servidor / Secrets)
```bash
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put WHATSAPP_AGENT_WEBHOOK_URL
```

## Comandos

```bash
# Gerar tipos CloudflareEnv (cloudflare-env.d.ts)
npm run cf-typegen

# Build do bundle Cloudflare (.open-next/)
npm run build:cf

# Pré-visualizar localmente no runtime workerd
npm run preview

# Build e deploy direto para a Cloudflare
npx wrangler login
npm run deploy
```

## Deploy contínuo via Git (Cloudflare Workers Builds)

Se conectar o repositório GitHub diretamente no painel **Cloudflare Workers & Pages → Create → Workers**:

- **Build command:** `npm run build:cf`
- **Deploy command:** `npx wrangler deploy`
- **Build variables:** definir `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` como variáveis de build (além dos Secrets de runtime).

## Checklist pós-deploy (Supabase Auth)

No painel do Supabase (**Authentication → URL Configuration**), adicione a URL publicada do Worker (ex.: `https://gsi-gestao-inteligente.<subdominio>.workers.dev` ou domínio próprio) em:
- **Site URL**
- **Redirect URLs** (`/auth/callback`, `/auth/accept-invite`)

