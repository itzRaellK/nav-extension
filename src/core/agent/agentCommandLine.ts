export interface AgentCommandLine {
  executable: string;
  args: string[];
}

export function commandLinesEqual(left: AgentCommandLine, right: AgentCommandLine): boolean {
  return left.executable === right.executable &&
    left.args.length === right.args.length &&
    left.args.every((arg, index) => arg === right.args[index]);
}

export function parsePlannedCommand(value: string): AgentCommandLine | undefined {
  // Decode literal quoting only. Preserve argument boundaries, case and whitespace;
  // a plan is not a shell expression or a wildcard for unlisted arguments.
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let started = false;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      const next = value[index + 1];
      if (quote === '"' && char === "\\" && (next === '"' || next === "\\")) {
        current += next;
        index += 1;
      } else if (char === quote) {
        quote = undefined;
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = "";
        started = false;
      }
    } else if (/[|&;<>()`]/.test(char)) {
      return undefined;
    } else {
      current += char;
      started = true;
    }
  }

  if (quote) {
    return undefined;
  }
  if (started) {
    tokens.push(current);
  }
  return tokens[0] ? { executable: tokens[0], args: tokens.slice(1) } : undefined;
}
