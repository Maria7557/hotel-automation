export type GuestTermsRun = { text: string; bold?: boolean; italic?: boolean };
export type GuestTermsSelection = { start: number; end: number };
export type GuestTermsFormat = "bold" | "italic" | "bullet" | "number";

type Line = { runs: GuestTermsRun[]; number?: number };
type Block = { kind: "text" | "bullet" | "number"; lines: Line[] };

function listMarker(line: string) {
  const match = /^[ \t]*(?:[-*•]|(\d{1,9})\.)(?:[ \t]+|$)/.exec(line);
  if (!match) return null;
  return { prefix: match[0], number: match[1] === undefined ? null : Number(match[1]) };
}

function inlineRuns(line: string): GuestTermsRun[] {
  const runs: GuestTermsRun[] = [];
  let end = 0;
  for (const match of line.matchAll(/(^|[^*])(\*{1,3})([^*\s](?:[^*]*[^*\s])?)\2(?!\*)/g)) {
    const start = match.index + match[1]!.length;
    if (start > end) runs.push({ text: line.slice(end, start) });
    const stars = match[2]!.length;
    runs.push({ text: match[3]!, bold: stars >= 2, italic: stars % 2 === 1 });
    end = match.index + match[0].length;
  }
  if (end < line.length) runs.push({ text: line.slice(end) });
  return runs;
}

export function parseGuestTerms(value: string): Block[] {
  const blocks: Block[] = [];
  for (const line of value.split(/\r\n?|\n/)) {
    const marker = listMarker(line);
    const item = marker ? line.slice(marker.prefix.length).trimEnd() : "";
    const number = item ? marker?.number ?? null : null;
    const kind = !item ? "text" : number === null ? "bullet" : "number";
    const parsed: Line = { runs: inlineRuns(item || line) };
    if (number !== null) parsed.number = number;
    const previous = blocks.at(-1);
    if (previous?.kind === kind) previous.lines.push(parsed);
    else blocks.push({ kind, lines: [parsed] });
  }
  return blocks;
}

export function editGuestTerms(value: string, selection: GuestTermsSelection, format: GuestTermsFormat) {
  const start = Math.min(selection.start, value.length);
  const end = Math.min(selection.end, value.length);
  if (format === "bold" || format === "italic") {
    const stars = format === "bold" ? 2 : 1;
    if (start === end) {
      const cursor = start + stars;
      return { value: value.slice(0, start) + "*".repeat(stars * 2) + value.slice(end), selection: { start: cursor, end: cursor } };
    }
    const text = value.slice(start, end).replace(/[^\r\n]+/g, (line, offset: number) => {
      const position = start + offset;
      const marker = position === 0 || /[\r\n]/.test(value[position - 1]!) ? listMarker(line) : null;
      const body = line.slice(marker?.prefix.length ?? 0);
      const content = body.trim();
      if (!content) return line;
      const runs = inlineRuns(content);
      const run = runs.length === 1 ? runs[0]! : undefined;
      const currentStars = (run?.bold ? 2 : 0) + (run?.italic ? 1 : 0);
      const delimiter = "*".repeat(currentStars ^ stars);
      const contentStart = line.length - body.trimStart().length;
      return line.slice(0, contentStart) + delimiter + (currentStars ? run!.text : content) + delimiter + line.slice(contentStart + content.length);
    });
    return { value: value.slice(0, start) + text + value.slice(end), selection: { start, end: start + text.length } };
  }

  const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
  const lastSelected = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const nextBreak = value.indexOf("\n", lastSelected);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const markers = lines.map(listMarker);
  const numbered = format === "number";
  const remove = markers.some(Boolean) && markers.every((marker, index) =>
    !lines[index]!.trim() || (marker && (marker.number !== null) === numbered));
  const previousLine = value.slice(0, Math.max(0, lineStart - 1)).split("\n").at(-1)!;
  let number = (listMarker(previousLine)?.number ?? 0) + 1;
  let cursorShift = 0;
  const text = lines.map((line, index) => {
    if (!line.trim() && lines.length > 1) {
      number = 1;
      return line;
    }
    const markerLength = markers[index]?.prefix.length ?? 0;
    const prefix = remove ? "" : numbered ? `${number++}. ` : "- ";
    cursorShift = prefix.length - Math.min(start - lineStart, markerLength);
    return prefix + line.slice(markerLength);
  }).join("\n");
  const cursor = start + cursorShift;
  return {
    value: value.slice(0, lineStart) + text + value.slice(lineEnd),
    selection: start === end ? { start: cursor, end: cursor } : { start: lineStart, end: lineStart + text.length },
  };
}
