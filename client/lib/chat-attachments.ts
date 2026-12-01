export interface TextAttachment {
  id: string;
  name: string;
  size: number;
  content: string;
}

export const ATTACHMENT_ACCEPT = ".txt,.md,.mdx,.json,.js,.jsx,.ts,.tsx,.py,.java,.css,.html,.xml,.yaml,.yml,.sql,.sh,.go,.rs,.c,.cpp,.h,.cs,.rb,.php,.toml,.csv,.log";
export const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_ATTACHMENT_CHARACTERS = 20_000;

export async function readTextAttachments(files: File[], current: TextAttachment[]): Promise<TextAttachment[]> {
  const additions = files.filter(file => !current.some(item => item.id === `${file.name}-${file.size}-${file.lastModified}`));
  if (current.length + additions.length > MAX_ATTACHMENTS) throw new Error("Attach up to 3 text or code files per message.");
  const result = [...current];
  for (const file of additions) {
    const extension = `.${file.name.split(".").pop()?.toLowerCase()}`;
    if (!ATTACHMENT_ACCEPT.split(",").includes(extension)) throw new Error(`${file.name}: choose a supported text or code file.`);
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name}: files must be 64 KB or smaller.`);
    let content: string;
    try { content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error(`${file.name}: the file must contain UTF-8 text.`); }
    if (content.includes("\0")) throw new Error(`${file.name}: binary files are not supported.`);
    result.push({ id: `${file.name}-${file.size}-${file.lastModified}`, name: file.name, size: file.size, content });
  }
  if (result.reduce((total, file) => total + file.content.length, 0) > MAX_ATTACHMENT_CHARACTERS) {
    throw new Error("Attachments can contain up to 20,000 characters in total. Choose smaller files.");
  }
  return result;
}

// The current API accepts text. Include the actual file contents in the saved
// message instead of presenting a successful upload that the AI cannot read.
export function composeChatContent(message: string, attachments: TextAttachment[]) {
  return [message.trim(), ...attachments.map(file => {
    const runs = file.content.match(/`+/g) ?? [];
    const fence = "`".repeat(Math.max(3, ...runs.map(run => run.length + 1)));
    const name = file.name.replace(/[\r\n`]/g, " ");
    return `Attached file: ${name}\n${fence}\n${file.content}\n${fence}`;
  })].filter(Boolean).join("\n\n");
}
