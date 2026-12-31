// Rotas dos contatos de IA de fora (Codex) no Chat. A trava (login, Host local ou HABBLAUD_REMOTE_ALLOW=messages,
// como /api/messages) já foi conferida em http/app.ts; o guard (http/guard.ts) já exigiu JSON e Origin local nos POST.
//
//   GET  /api/assistants                 200 {assistants: AssistantInfo[]} (só os configurados; vazio = nada a mostrar)
//   Várias conversas por contato:
//   GET    /api/assistants/:id/conversations                 200 {conversations: ConversationInfo[]} (a mais recente primeiro)
//   POST   /api/assistants/:id/conversations                 201 {id} conversa NOVA e vazia (nunca apaga as outras)
//   GET    /api/assistants/:id/conversations/:conv/messages  200 {messages, busy, conv} | 404
//   POST   /api/assistants/:id/conversations/:conv/messages  {text}: 200 {messages, failed, conv} (falha do serviço = 200 com
//                                                            failed:true) | 409 já respondendo | 422 {error, code} bloqueada | 404
//   PATCH  /api/assistants/:id/conversations/:conv           {title}: 200 {ok:true} | 422 vazio | 404
//   DELETE /api/assistants/:id/conversations/:conv           200 {ok:true} (apaga a conversa) | 409 respondendo | 404
//   Rotas antigas (apontam para a conversa MAIS RECENTE; sem nenhuma, /messages cria uma):
//   GET  /api/assistants/:id/messages    200 {messages, busy} | 404
//   POST /api/assistants/:id/messages    {text}: igual à de cima
//   POST /api/assistants/:id/reset       200 {ok: true, conv} abre uma conversa NOVA (não apaga mais nada) | 404
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, readJson, sendJson } from '../http/app';
import type { AssistantService } from './service';
import { tr } from '../../shared/i18n';

const ITEM = /^\/api\/assistants\/([^/]+)\/(messages|reset)$/;
const CONVS = /^\/api\/assistants\/([^/]+)\/conversations$/;
const CONV = /^\/api\/assistants\/([^/]+)\/conversations\/([^/]+)(?:\/(messages))?$/;

function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('Allow', allow);
  sendJson(res, 405, { error: tr('método não permitido') });
}

function fail(res: ServerResponse, err: unknown): void {
  if (res.headersSent) return void res.destroy();
  if (err instanceof HttpError) sendJson(res, err.status, { error: err.message });
  else sendJson(res, 500, { error: tr('erro interno') });
}

export function createAssistantRoutes(service: AssistantService | undefined): (req: IncomingMessage, res: ServerResponse, path: string) => void {
  const unknown = (res: ServerResponse) => sendJson(res, 404, { error: tr('contato desconhecido ou não configurado') });

  const send = async (req: IncomingMessage, res: ServerResponse, id: string, conv?: string) => {
    const body = await readJson(req);
    const o = typeof body === 'object' && body !== null ? (body as { text?: unknown }) : {};
    const out = await service!.send(id, o.text, conv);
    switch (out.kind) {
      case 'not-found':
        return unknown(res);
      case 'blocked':
        return sendJson(res, 422, { error: out.reason, code: out.code });
      case 'busy':
        return sendJson(res, 409, { error: tr('já está respondendo: espere a resposta chegar') });
      case 'ok':
        return sendJson(res, 200, { messages: out.messages, failed: out.failed, conv: out.conv });
    }
  };

  return (req, res, path) => {
    const method = req.method ?? 'GET';
    const isRead = method === 'GET' || method === 'HEAD';
    if (path === '/api/assistants') {
      if (!isRead) return methodNotAllowed(res, 'GET');
      return sendJson(res, 200, { assistants: service?.list() ?? [] });
    }
    const dec = (v: string): string | null => {
      try {
        return decodeURIComponent(v);
      } catch {
        return null;
      }
    };
    const convs = CONVS.exec(path);
    const one = CONV.exec(path);
    if ((convs || one) && service) {
      const id = dec((convs ?? one)![1]);
      const conv = one ? dec(one[2]) : undefined;
      if (id === null || conv === null) return sendJson(res, 400, { error: tr('id inválido') });
      if (convs) {
        if (isRead) {
          const list = service.conversations(id);
          return list ? sendJson(res, 200, { conversations: list }) : unknown(res);
        }
        if (method !== 'POST') return methodNotAllowed(res, 'GET, POST');
        req.resume();
        const made = service.createConversation(id);
        return made ? sendJson(res, 201, made) : unknown(res);
      }
      const what = one![3];
      // conv nunca é caminho: só vale o que está no índice (uuid gerado pelo servidor); o resto é 404.
      if (what === 'messages') {
        if (isRead) {
          const messages = service.history(id, conv);
          return messages ? sendJson(res, 200, { messages, busy: service.isBusy(id, conv), conv }) : unknown(res);
        }
        if (method !== 'POST') return methodNotAllowed(res, 'GET, POST');
        return void send(req, res, id, conv).catch((err) => fail(res, err));
      }
      if (method === 'PATCH') {
        return void readJson(req)
          .then((body) => {
            const r = service.rename(id, conv!, typeof body === 'object' && body !== null ? (body as { title?: unknown }).title : undefined);
            if (r === 'not-found') return unknown(res);
            if (r === 'empty') return sendJson(res, 422, { error: tr('o nome não pode ficar vazio') });
            sendJson(res, 200, { ok: true });
          })
          .catch((err) => fail(res, err));
      }
      if (method === 'DELETE') {
        req.resume();
        const r = service.remove(id, conv!);
        if (r === 'not-found') return unknown(res);
        if (r === 'busy') return sendJson(res, 409, { error: tr('já está respondendo: espere a resposta chegar') });
        return sendJson(res, 200, { ok: true });
      }
      return methodNotAllowed(res, 'PATCH, DELETE');
    }
    const m = ITEM.exec(path);
    if (!m || !service) return unknown(res);
    const id = dec(m[1]);
    if (id === null) return sendJson(res, 400, { error: tr('id inválido') });
    if (m[2] === 'reset') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST');
      req.resume();
      const conv = service.reset(id);
      return conv ? sendJson(res, 200, { ok: true, conv }) : unknown(res);
    }
    if (isRead) {
      const messages = service.history(id);
      return messages ? sendJson(res, 200, { messages, busy: service.isBusy(id) }) : unknown(res);
    }
    if (method !== 'POST') return methodNotAllowed(res, 'GET, POST');
    send(req, res, id).catch((err) => fail(res, err));
  };
}
