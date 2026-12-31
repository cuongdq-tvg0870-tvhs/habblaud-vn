// Trava de segredos e dados de pessoas ANTES de qualquer texto sair para o Codex (serviço de fora).
// Porta, em TypeScript, o modo "código permitido" de ~/.claude/bin/brief-screen.sh: código comum passa; valores que
// parecem segredo de verdade (chaves, tokens, JWT, chave privada, URL de banco com senha, senha literal longa) e
// dados de pessoas (>= 3 e-mails ou >= 3 telefones VN diferentes) são recusados. Nunca devolve nem registra o trecho
// achado: só o código do motivo.
import { tr } from '../../shared/i18n';
import { ASSISTANT_TEXT_MAX, type ScreenCode } from '../../shared/assistants';

export type ScreenResult = { ok: true } | { ok: false; code: ScreenCode; reason: string };

// Cada grupo vale para qualquer maiúscula/minúscula (o grep -i do script). O "(?<![A-Za-z])" antes de sk-/pk-/rk- evita
// pegar o fim de palavras comuns ("task-…", "ask-…"), que o script do shell pegava por engano. Mais estrito que o script:
// as chaves conhecidas valem com só 8 caracteres depois do prefixo.
// Cabeçalho PEM ou o corpo base64 de uma chave ("MII…") entre aspas, sem cabeçalho (revisão externa 06/12).
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----|["']MII[A-Za-z0-9+/]{40,}={0,2}["']/i;
const DB_URL = /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/[^\s:/@]*:[^\s@]{3,}@/i;
const TOKEN = new RegExp(
  [
    // Prefixos de chave conhecidos + 8 ou mais caracteres de chave logo em seguida: já basta (a chave pode vir quebrada/misturada).
    '(?<![A-Za-z])(?:sk|pk|rk)[-_][A-Za-z0-9_-]{8,}', // sk-…, sk-proj-…, sk-ant-…, sk_live_…, pk_test_…
    'm2a_[A-Za-z0-9_-]{8,}',
    'AKIA[A-Za-z0-9]{8,}',
    'gh[pousr]_[A-Za-z0-9_-]{8,}',
    'github_pat_[A-Za-z0-9_-]{8,}',
    'xox[abeprs]-[A-Za-z0-9-]{8,}',
    '(?<![A-Za-z])hf_[A-Za-z0-9]{16,}',
    '(?<![A-Za-z])npm_[A-Za-z0-9]{16,}',
    '(?<![A-Za-z])glpat-[A-Za-z0-9_-]{16,}',
    '\\bbearer\\s+[A-Za-z0-9._~+/-]{20,}',
    'EAA[A-Za-z0-9]{20,}',
    'eyJ[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}',
  ].join('|'),
  'i',
);
// Literal longo (>= 12 caracteres, sem espaço/$/{/<) ligado a um nome sensível: password = "…", apiKey: '…'.
const PASSWORD = /(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'\s${<]{12,}["']/i;
// Sem aspas (API_KEY=…, password: …): só valores com cara de aleatório — letras E dígitos, sem ponto/parênteses — para
// não pegar código como `api_key = process.env.API_KEY` ou `token = getToken()`.
const PASSWORD_BARE =
  /\b(?:password|passwd|pwd|secret(?:[_-]?key)?|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{12,}(?![.(\w])/i;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi;
const EMAIL_IGNORED = /@(?:example|test|localhost|users\.noreply\.github)\./i;
const PHONE_VN = /(?:\+84|\b0)[35789][0-9]{8}\b/g;
const PEOPLE_MIN = 3;

function distinct(text: string, re: RegExp, skip?: RegExp, norm: (s: string) => string = (x) => x): number {
  const set = new Set<string>();
  for (const m of text.matchAll(re)) if (!skip?.test(m[0])) set.add(norm(m[0].toLowerCase()));
  return set.size;
}

function blocked(code: ScreenCode): ScreenResult {
  switch (code) {
    case 'private-key':
      return { ok: false, code, reason: tr('a mensagem tem uma chave privada') };
    case 'db-url':
      return { ok: false, code, reason: tr('a mensagem tem uma URL de banco com senha') };
    case 'token':
      return { ok: false, code, reason: tr('a mensagem tem uma chave ou token de acesso') };
    case 'password':
      return { ok: false, code, reason: tr('a mensagem tem uma senha ou segredo escrito no texto') };
    case 'people':
      return { ok: false, code, reason: tr('a mensagem parece ter dados de pessoas (e-mails ou telefones)') };
    case 'too-long':
      return { ok: false, code, reason: tr('mensagem longa demais (máximo {0} caracteres)', [ASSISTANT_TEXT_MAX]) };
    case 'empty':
      return { ok: false, code, reason: tr('mensagem vazia') };
  }
}

/** Confere uma mensagem antes de ela sair do computador. */
export function screenMessage(text: string): ScreenResult {
  if (!text.trim()) return blocked('empty');
  if (text.length > ASSISTANT_TEXT_MAX) return blocked('too-long');
  if (PRIVATE_KEY.test(text)) return blocked('private-key');
  if (DB_URL.test(text)) return blocked('db-url');
  if (TOKEN.test(text)) return blocked('token');
  if (PASSWORD.test(text) || PASSWORD_BARE.test(text)) return blocked('password');
  // E-mails e telefones juntos (2 + 2 já são dados de pessoas); +84 e 0 do mesmo número contam uma vez.
  if (distinct(text, EMAIL, EMAIL_IGNORED) + distinct(text, PHONE_VN, undefined, (n) => n.replace(/^\+84/, '0')) >= PEOPLE_MIN) return blocked('people');
  return { ok: true };
}
