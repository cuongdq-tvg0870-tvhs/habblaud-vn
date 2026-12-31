// Arquivos e pastas que uma chamada de ferramenta toca: serve para descobrir em qual repositório a sessão está
// trabalhando (model/office.ts noteTouch). Só caminhos absolutos; quem decide se estão num repositório é o Office.

export interface Touch {
  path: string;
  /** Edit/Write (vale mais) ou só leitura/consulta. */
  write: boolean;
  /** Pode ser o próprio diretório (cd, grep -r...), não só um arquivo dentro dele. */
  dir: boolean;
}

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS']);
const MAX_TOUCHES = 8;

const s = (v: unknown): string | undefined => (typeof v === 'string' && v.startsWith('/') ? v : undefined);

/** Caminhos absolutos de um comando de shell (`cd /x/repo && ...`). */
export function commandPaths(command: string): string[] {
  const out: string[] = [];
  for (const m of command.matchAll(/(?:^|[\s"'=:(])(\/[^\s"'`;|&)<>]+)/g)) out.push(m[1]);
  return out;
}

export function touchesOfTool(name: string, input: Record<string, unknown>): Touch[] {
  if (WRITE_TOOLS.has(name)) {
    const p = s(input.file_path) ?? s(input.notebook_path);
    return p ? [{ path: p, write: true, dir: false }] : [];
  }
  if (READ_TOOLS.has(name)) {
    const p = s(input.file_path) ?? s(input.path);
    return p ? [{ path: p, write: false, dir: name !== 'Read' }] : [];
  }
  if (name === 'Bash' && typeof input.command === 'string') {
    return commandPaths(input.command)
      .slice(0, MAX_TOUCHES)
      .map((path) => ({ path, write: false, dir: true }));
  }
  return [];
}
