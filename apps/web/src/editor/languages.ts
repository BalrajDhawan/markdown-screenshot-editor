import { common, createLowlight } from 'lowlight';

/** Same highlighter and grammar set as the server's print pipeline. */
export const lowlight = createLowlight(common);

export const CODE_LANGUAGES: { id: string; label: string }[] = [
  ['bash', 'Bash'],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['css', 'CSS'],
  ['diff', 'Diff'],
  ['go', 'Go'],
  ['graphql', 'GraphQL'],
  ['ini', 'INI / TOML'],
  ['java', 'Java'],
  ['javascript', 'JavaScript'],
  ['json', 'JSON'],
  ['kotlin', 'Kotlin'],
  ['lua', 'Lua'],
  ['makefile', 'Makefile'],
  ['markdown', 'Markdown'],
  ['php', 'PHP'],
  ['python', 'Python'],
  ['ruby', 'Ruby'],
  ['rust', 'Rust'],
  ['scss', 'SCSS'],
  ['shell', 'Shell session'],
  ['sql', 'SQL'],
  ['swift', 'Swift'],
  ['typescript', 'TypeScript'],
  ['xml', 'HTML / XML'],
  ['yaml', 'YAML'],
].map(([id, label]) => ({ id: id!, label: label! }));

/** Common fence aliases shown with their canonical label (the fence text itself is preserved). */
const ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  sh: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  html: 'xml',
  py: 'python',
  rb: 'ruby',
  golang: 'go',
  md: 'markdown',
  jsonc: 'json',
  toml: 'ini',
};

export function languageLabel(id: string): string {
  const canonical = ALIASES[id] ?? id;
  return CODE_LANGUAGES.find((l) => l.id === canonical)?.label ?? id;
}
