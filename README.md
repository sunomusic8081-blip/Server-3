# MiraFriends Server 5.0 — arquivo totalmente plano

Este repositório foi preparado sem subpastas: **todos os arquivos ficam diretamente na raiz**. Todos os módulos possuem nomes de arquivo planos e ficam diretamente na raiz, sem subpastas ou prefixos que imitam diretórios. Os imports internos foram atualizados para esses nomes. As quatro migrações SQL ficam na raiz com seus nomes numerados.

## Requisitos

- Node.js 20 ou superior.
- PostgreSQL existente no Neon.
- Uma `DATABASE_URL` real copiada do painel Neon.

**Nenhum arquivo deste ZIP está dentro de uma pasta.** Os arquivos SQL de migração, documentação, configuração e código ficam lado a lado na raiz.

## Configuração local

```bash
cp .env.example .env
# Preencha DATABASE_URL, JWT_SECRET e as demais variáveis necessárias.
npm install
npm run check
npm run migrate
npm start
```

## Render

Crie um **Web Service** apontando para este repositório:
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/health`

Configure no painel do Render as variáveis listadas em `.env.example`. `DATABASE_URL` deve receber a connection string real do Neon; `JWT_SECRET` deve ser um segredo aleatório forte com pelo menos 32 caracteres. Configure `CORS_ORIGINS` e `FRONTEND_URL` com a origem HTTPS real do Static Site do MiraFriends. Não coloque segredos no frontend.

## Migrações e preservação do Neon

O servidor não cria um banco alternativo. As migrações numeradas são executadas a partir da raiz e usam nomes de tabela `mf_`. Elas são aditivas, verificam a tabela de controle `mf_migrations` e não contêm `DROP DATABASE`, `DROP SCHEMA` ou `DROP TABLE`. Faça backup do Neon antes de qualquer atualização importante.

## Arquivos e mídia

Uploads privados são gravados no diretório definido por `UPLOAD_DIR` (padrão `./uploads`, criado em tempo de execução). No Render, configure um Persistent Disk e aponte `UPLOAD_DIR` para o caminho montado, por exemplo `/var/data/mirafriends-uploads`, para que mídias sobrevivam a novos deploys.

## Configuração de IA: Kwamis e Mirax

Kwamis e Mirax usam o mesmo provedor por padrão, mas mantêm prompts, histórico e identidades separados. Quando você contratar/escolher um provedor, configure no Render: `MF_AI_ENDPOINT` (URL completa do endpoint Chat Completions), `MF_AI_MODEL` (ID exato do modelo) e `MF_AI_ACCESS_TOKEN` (chave privada). O backend envia a credencial e as mensagens diretamente ao provedor; nenhuma chave é enviada ao frontend.

A integração inicial aceita endpoints compatíveis com **OpenAI Chat Completions**. Não invente os valores: copie endpoint, modelo e chave da documentação/painel do provedor escolhido. O endpoint precisa ser HTTPS em produção. `MF_AI_PROVIDER` deve ficar como `openai-compatible`.

Para usar configurações diferentes, preencha os overrides `KWAMI_AI_ENDPOINT`, `KWAMI_AI_MODEL`, `KWAMI_AI_ACCESS_TOKEN` e/ou `MIRAX_AI_ENDPOINT`, `MIRAX_AI_MODEL`, `MIRAX_AI_ACCESS_TOKEN`. Quando os overrides ficam vazios, os dois assistentes usam o conjunto `MF_AI_*`. Ajustes de resposta: `MF_AI_TEMPERATURE`, `MF_AI_MAX_TOKENS` e `MF_AI_TIMEOUT_MS`.

A rota autenticada `GET /api/ai/status` informa se cada assistente está configurado e o nome do modelo, sem revelar chaves nem URLs privadas. Se a IA não estiver configurada, as conversas mostram um erro explícito em vez de respostas inventadas.

Recuperação por e-mail exige configuração SMTP (`MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS` e `MAIL_FROM`).

## Documentação

A documentação das rotas está no arquivo `API.md`. O código JavaScript do servidor pode ser verificado com `npm run check`.
