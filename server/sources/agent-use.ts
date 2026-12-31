// Modo per-agent: lần dùng cuối của từng loại subagent, lấy từ các file subagents/agent-*.jsonl (+ .meta.json) của các
// phiên cũ lúc boot (một lần). Chỉ đọc mtime và agentType trong meta; không đọc transcript. Dữ liệu này giữ cho nhân vật
// của loại agent ít dùng vẫn tồn tại (và vào Khu nghỉ/Layoff đúng lúc) dù mọi phiên cũ đã ra khỏi bộ nhớ.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseSubagentMeta } from './subagents';

export interface AgentUseOptions {
  accounts: readonly { dir: string }[];
  now: number;
  maxAgeMs: number;
  /** Tối đa file đọc (chặn thư mục khổng lồ). */
  maxFiles?: number;
}

/** subagent_type -> mtime (epoch ms) mais recente dos arquivos <conta>/projects/<projeto>/<sessão>/subagents/. */
export async function scanSubagentUse(o: AgentUseOptions): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  let budget = o.maxFiles ?? 5000;
  const ls = async (dir: string): Promise<string[]> => readdir(dir).catch(() => []);
  const visit = async (dir: string): Promise<void> => {
    for (const name of await ls(dir)) {
      if (budget <= 0) return;
      const m = /^agent-([\w-]+)\.jsonl$/.exec(name);
      if (!m) continue;
      budget--;
      try {
        const st = await stat(join(dir, name));
        if (o.now - st.mtimeMs > o.maxAgeMs) continue;
        const meta = parseSubagentMeta(await readFile(join(dir, `agent-${m[1]}.meta.json`), 'utf8'));
        const type = meta?.agentType;
        if (type && st.mtimeMs > (out.get(type) ?? 0)) out.set(type, st.mtimeMs);
      } catch {
        // sem meta/apagado no meio: ignora
      }
    }
  };
  for (const acc of o.accounts) {
    const projects = join(acc.dir, 'projects');
    for (const proj of await ls(projects)) {
      for (const session of await ls(join(projects, proj))) {
        const base = join(projects, proj, session, 'subagents');
        await visit(base);
        for (const run of await ls(join(base, 'workflows'))) await visit(join(base, 'workflows', run));
      }
    }
  }
  return out;
}
