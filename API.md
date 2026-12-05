# MiraFriends API — referência

Prefixo REST: `/api`. Todas as rotas, exceto cadastro/login/recuperação/bootstrap e health, exigem sessão autenticada. A sessão é revogável e é transportada em cookie `HttpOnly`.

## Saúde e autenticação

| Método | Rota | Uso |
|---|---|---|
| GET | `/health` | Estado da API e teste de conexão PostgreSQL. Retorna HTTP 503 se o banco estiver indisponível. |
| POST | `/auth/register` | Cria conta e sessão. |
| POST | `/auth/login` | Login por username, e-mail ou MiraCode. |
| POST | `/auth/logout` | Revoga a sessão atual. |
| GET | `/auth/me` | Conta autenticada. |
| POST | `/auth/request-reset` | Solicita e-mail de recuperação, se SMTP estiver configurado. |
| POST | `/auth/reset-password` | Usa token de recuperação e nova senha. |
| POST | `/admin/bootstrap` | Inicialização única da primeira conta admin via header secreto. |

## Usuários e perfil

| Método | Rota | Uso |
|---|---|---|
| GET | `/users/search?q=` | Busca por MiraCode, username ou nome. |
| GET | `/users/:id` | Perfil público ou de amigo, respeitando privacidade. |
| GET | `/users/friends` | Lista de amigos aceitos. |
| POST | `/users/friend-requests` | Envia solicitação. Body: `{ "userId": "uuid" }`. |
| GET | `/users/friend-requests/incoming` | Solicitações recebidas. |
| POST | `/users/friend-requests/:id/accept` | Aceita solicitação. |
| POST | `/users/blocks` | Bloqueia usuário. |
| POST | `/users/reports` | Cria denúncia. |
| GET/PATCH | `/profile` | Consulta ou atualiza o próprio perfil, privacidade e tema. |

## Feed, comentários e Stories

| Método | Rota | Uso |
|---|---|---|
| GET/POST | `/posts` | Feed paginado e criação de publicação. |
| POST | `/posts/:id/like` | Alterna curtida. |
| GET/POST | `/posts/:id/comments` | Consulta/adiciona comentário. |
| POST | `/posts/:id/comments/:commentId/replies` | Responde a comentário. |
| GET/POST | `/stories` | Consulta Stories ativos e publica Story. |
| POST | `/stories/:id/view` | Registra visualização. |
| POST | `/stories/:id/like` | Alterna reação específica de Story. |
| POST | `/stories/:id/reply` | Responde ao Story por mensagem direta. |
| GET | `/stories/:id/views` | Lista visualizações; somente o autor. |

Marcações em textos de publicação, comentários, respostas e legendas de Stories usam `@username` e geram notificações.

## Mensagens, grupos e chamadas

| Método | Rota | Uso |
|---|---|---|
| GET | `/messages` | Conversas do usuário. |
| POST | `/messages/direct` | Abre/cria conversa direta. Body: `{ "userId": "uuid" }`. |
| POST | `/messages/groups` | Cria grupo. Body: `{ "title": "...", "memberIds": ["uuid"] }`. |
| GET | `/messages/:id/messages` | Histórico e atualização de leitura. |
| POST | `/messages/:id/messages` | Envia texto e/ou mídia. |
| GET | `/messages/:id/members` | Membros do grupo. |
| POST | `/messages/:id/members` | Admin adiciona membro. |
| PATCH | `/messages/:id` | Admin altera título do grupo. |
| PATCH | `/messages/:id/members/:userId/role` | Admin altera cargo. |
| DELETE | `/messages/:id/members/:userId` | Admin remove membro. |
| DELETE | `/messages/:id/members/me` | Usuário sai do grupo. |
| POST | `/calls` | Inicia chamada individual de áudio/vídeo. |
| POST | `/calls/:id/respond` | Aceita ou recusa chamada. |
| POST | `/calls/:id/end` | Encerra chamada. |

## Notificações e uploads

| Método | Rota | Uso |
|---|---|---|
| GET | `/notifications` | Lista notificações persistidas. |
| POST | `/notifications/:id/read` | Marca uma como lida. |
| POST | `/notifications/read-all` | Marca todas como lidas. |
| POST | `/uploads` | Upload autenticado no campo multipart `file`. |
| GET | `/uploads/:id/content` | Entrega mídia após autorização do usuário. |

## Sistemas especiais

O parâmetro `:module` aceita `universes`, `theatre`, `clans`, `museum` e `legacy`.

| Método | Rota | Uso |
|---|---|---|
| GET/POST | `/modules/:module` | Lista ou cria registros da área. |
| GET | `/modules/:module/:id` | Consulta registro com controle de visibilidade. |
| POST | `/modules/:module/:id/join` | Participa de espaço público/não listado. |
| GET | `/modules/:module/:id/members` | Lista participantes autorizados. |
| POST | `/modules/:module/:id/invite` | Convida participante; requer owner/admin. |
| PATCH | `/modules/:module/:id` | Altera título, descrição, visibilidade ou JSON de dados; requer owner/admin. |
| DELETE | `/modules/:module/:id` | Exclui registro próprio. |
| POST | `/modules/legacy/:id/confirm-transfer` | Destinatário confirma sucessão pendente. |

## IA, jogos e administração

| Método | Rota | Uso |
|---|---|---|
| POST | `/ai/kwami/chat` | Conversa com Kwami individual. |
| POST | `/ai/mirax/chat` | Conversa com Mirax. |
| GET | `/ai/kwami/bonds` | Pontos e interações por Kwami. |
| GET | `/ai/history?type=kwami\|mirax` | Lista conversas. |
| GET | `/ai/history/:id` | Histórico de conversa própria. |
| POST | `/games/scores` | Salva pontuação. |
| GET | `/games/leaderboard?gameKey=` | Classificação. |
| GET | `/admin/stats` | Indicadores administrativos. |
| GET | `/admin/users` | Lista contas para moderação. |
| PATCH | `/admin/users/:id/role` | Admin promove/rebaixa permissões. |
| GET | `/admin/reports` | Lista denúncias. |
| PATCH | `/admin/reports/:id` | Atualiza status da denúncia. |
| DELETE | `/admin/posts/:id` | Moderação de publicação. |
| GET | `/admin/audit` | Histórico administrativo. |

## Eventos Socket.IO

O socket usa a mesma sessão autenticada. Eventos enviados pelo cliente:

- `conversation:join` — `{ conversationId }`; o servidor só adiciona à sala se o usuário for membro.
- `typing` — `{ conversationId, active }`; validado pela associação à conversa.
- `call:signal` — `{ callId, signal }`; somente participante de chamada aceita pode sinalizar.

Eventos emitidos pelo servidor:

- `message:new` — mensagem persistida da conversa.
- `message:read` — `{ conversationId, userId }`.
- `notification:new` — notificação recém-persistida.
- `presence:online` / `presence:offline` — `{ userId }`.
- `typing` — `{ conversationId, userId, active }`.
- `call:incoming` — dados da chamada e identificação do chamador.
- `call:response` — `{ callId, action }`.
- `call:signal` — `{ callId, from, signal }`.
- `call:ended` — `{ callId }`.

As notificações são gravadas no PostgreSQL antes da emissão Socket.IO. O histórico REST permanece como fonte persistente.


## Inteligência artificial

- `GET /api/ai/status` — retorna `assistants.kwami` e `assistants.mirax` com estado de configuração, provedor e modelo; nunca retorna token ou endpoint.
- `POST /api/ai/kwami/chat` — body `{ "kwamiName": "Tikki", "message": "...", "conversationId": "UUID opcional" }`. Usa o prompt e histórico específicos do Kwami escolhido.
- `POST /api/ai/mirax/chat` — body `{ "message": "...", "conversationId": "UUID opcional" }`. Usa a identidade independente da Mirax.
- `GET /api/ai/history?type=kwami|mirax` e `GET /api/ai/history/:id` — histórico autenticado do próprio usuário.

Os dois chats usam `MF_AI_*` por padrão. Overrides `KWAMI_AI_*` e `MIRAX_AI_*` permitem separar provedores sem alterar o frontend. A integração atual requer endpoint compatível com OpenAI Chat Completions.
