const LANGUAGES: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  py: 'python', rb: 'ruby', go: 'go', php: 'php', java: 'java', kt: 'kotlin', rs: 'rust',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', swift: 'swift', scala: 'scala',
  sh: 'shell', bash: 'shell', sql: 'sql', lua: 'lua', dart: 'dart', ex: 'elixir', exs: 'elixir',
  vue: 'vue', svelte: 'svelte',
}

export const languageOf = (ext: string): string | undefined => LANGUAGES[ext]
