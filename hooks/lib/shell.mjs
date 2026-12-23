// A small shell reader. It finds the commands that would run, so that text inside quotes is not
// mistaken for a command. It covers common agent usage, not the full shell grammar.

const WRAPPERS = new Set(['command', 'builtin', 'exec', 'nohup', 'time', 'env', 'nice', 'stdbuf', 'timeout', 'xargs', 'rtk', 'then', 'do', 'else', 'if', 'while', '!', '{']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'eval']);
const HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)(?:\n[ \t]*\2(?=\s|\)|$)|$)/g;
const MAX_DEPTH = 6;

export const baseName = (word = '') => word.split(/[\\/]/).pop();

// Index just after the parenthesis that closes a "$(" whose content starts at `from`.
function closeParen(text, from) {
  let depth = 1;
  let quote = null;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\' && quote !== "'") i += 1;
    else if (quote) quote = c === quote ? null : quote;
    else if (c === "'" || c === '"') quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')' && (depth -= 1) === 0) return i + 1;
  }
  return text.length + 1;
}

// Splits a command line into { words, stdin, nested, pipedFrom }.
function split(text) {
  const bodies = [];
  const source = text.replace(HEREDOC, (_, _quote, _tag, rest, body) => ` \u0001${bodies.push(body) - 1}\u0001 ${rest}\n`);
  const commands = [];
  let current;
  let word = null;
  let pipedFrom = null;
  const begin = () => { current = { words: [], stdin: '', nested: [], pipedFrom }; };
  const endWord = () => {
    if (word === null) return;
    const heredoc = /^\u0001(\d+)\u0001$/.exec(word);
    if (heredoc) current.stdin += bodies[heredoc[1]];
    else current.words.push(word);
    word = null;
  };
  const endCommand = (pipe = false) => {
    endWord();
    const done = current.words.length || current.nested.length || current.stdin ? current : null;
    if (done) commands.push(done);
    pipedFrom = pipe ? done : null;
    begin();
  };
  const substitution = (from) => {
    const end = closeParen(source, from);
    const inner = source.slice(from, end - 1).replace(/\u0001(\d+)\u0001/g, (_, n) => `<<'GW_EOF'\n${bodies[n]}\nGW_EOF\n`);
    current.nested.push(inner);
    word = `${word ?? ''}$(${inner})`;
    return end - 1;
  };
  begin();

  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "'") {
      const end = source.indexOf("'", i + 1);
      const stop = end === -1 ? source.length : end;
      word = (word ?? '') + source.slice(i + 1, stop);
      i = stop;
    } else if (c === '"') {
      word ??= '';
      for (i += 1; i < source.length && source[i] !== '"'; i += 1) {
        if (source[i] === '\\') word += source[i += 1] ?? '';
        else if (source[i] === '$' && source[i + 1] === '(') i = substitution(i + 2);
        else if (source[i] === '`') i = backtick(i);
        else word += source[i];
      }
    } else if (c === '\\') {
      i += 1;
      if (next !== '\n') word = (word ?? '') + (next ?? '');
    } else if ((c === '$' || c === '<' || c === '>') && next === '(') i = substitution(i + 2);
    else if (c === '`') i = backtick(i);
    else if (c === '#' && word === null) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i += 1;
    } else if (c === '&' && (next === '>' || source[i - 1] === '>')) endWord();
    else if (c === '|') {
      const or = next === '|';
      if (or || next === '&') i += 1;
      endCommand(!or);
    } else if (c === ';' || c === '&' || c === '\n' || c === '(' || c === ')') endCommand();
    else if (c === '<' || c === '>') {
      if (word !== null && /^\d$/.test(word)) word = null;
      endWord();
    } else if (/\s/.test(c)) endWord();
    else word = (word ?? '') + c;
  }
  endCommand();
  return commands;

  function backtick(from) {
    const end = source.indexOf('`', from + 1);
    const stop = end === -1 ? source.length : end;
    current.nested.push(source.slice(from + 1, stop));
    word = `${word ?? ''}$()`;
    return stop;
  }
}

// Removes "NAME=value" prefixes and wrappers such as "env" or "timeout 5".
function unwrap(words) {
  const assignments = [];
  let rest = words;
  for (;;) {
    const name = baseName(rest[0]);
    if (/^[A-Za-z_]\w*=/.test(rest[0] ?? '')) assignments.push(rest[0]);
    else if (WRAPPERS.has(name)) {
      let skip = 1;
      while (rest[skip]?.startsWith('-') || (skip > 0 && /^\d+[smhd]?$/.test(rest[skip] ?? ''))) skip += 1;
      rest = rest.slice(skip);
      continue;
    } else return { assignments, name, args: rest.slice(1) };
    rest = rest.slice(1);
  }
}

// Returns every command that would run, including those inside "$(...)", "bash -c", and heredocs.
export function readCommands(text, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  const result = [];
  const known = new Map();
  for (const raw of split(text)) {
    const command = { ...unwrap(raw.words), stdin: raw.stdin, nested: raw.nested, pipedFrom: known.get(raw.pipedFrom) ?? null };
    known.set(raw, command);
    for (const inner of raw.nested) result.push(...readCommands(inner, depth + 1));
    if (SHELLS.has(command.name)) {
      const flag = command.args.findIndex((arg) => /^-\w*c\w*$/.test(arg));
      if (command.name === 'eval') result.push(...readCommands(command.args.join(' '), depth + 1));
      else if (flag !== -1) result.push(...readCommands(command.args[flag + 1] ?? '', depth + 1));
      if (command.stdin) result.push(...readCommands(command.stdin, depth + 1));
    }
    result.push(command);
  }
  return result;
}
