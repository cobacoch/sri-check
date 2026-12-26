import * as core from '@actions/core';
import { Parser } from 'htmlparser2';

export interface ExternalResource {
  tagName: 'script' | 'link';
  src: string;
  integrity: string | null;
  crossorigin: string | null;
  line: number;
  column: number;
  disabled: boolean;
}

export interface ParseResult {
  resources: ExternalResource[];
  errors: string[];
}

function calculateLineAndColumn(
  content: string,
  startIndex: number,
): { line: number; column: number } {
  const beforeElement = content.substring(0, startIndex);
  const lines = beforeElement.split('\n');
  const line = lines.length;
  const column = (lines[lines.length - 1]?.length ?? 0) + 1;
  return { line, column };
}

function findDisabledLines(content: string): Set<number> {
  const disabledLines = new Set<number>();
  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line && /<!--\s*sri-check-disable-next-line\s*-->/.test(line)) {
      disabledLines.add(i + 2);
    }
  }

  return disabledLines;
}

function isStylesheet(rel: string | undefined): boolean {
  return rel?.toLowerCase().split(/\s+/).includes('stylesheet') ?? false;
}

export function parseHtml(content: string, filename: string): ParseResult {
  const scripts: ExternalResource[] = [];
  const stylesheets: ExternalResource[] = [];
  const disabledLines = findDisabledLines(content);

  const toResource = (
    tagName: ExternalResource['tagName'],
    src: string,
    attributes: Record<string, string>,
    startIndex: number,
  ): ExternalResource => {
    const { line, column } = calculateLineAndColumn(content, startIndex);
    return {
      tagName,
      src,
      integrity: attributes.integrity ?? null,
      crossorigin: attributes.crossorigin ?? null,
      line,
      column,
      disabled: disabledLines.has(line),
    };
  };

  try {
    // Parse as HTML, not XML: names are case-insensitive and script bodies are plain text.
    const parser = new Parser({
      onopentag(name, attributes) {
        if (name === 'script' && attributes.src !== undefined) {
          scripts.push(toResource('script', attributes.src, attributes, parser.startIndex));
        } else if (
          name === 'link' &&
          attributes.href !== undefined &&
          isStylesheet(attributes.rel)
        ) {
          stylesheets.push(toResource('link', attributes.href, attributes, parser.startIndex));
        }
      },
      onerror(error) {
        throw error;
      },
    });
    parser.end(content);
  } catch (error) {
    const message = `Failed to parse ${filename}: ${(error as Error).message}`;
    core.warning(message);
    return { resources: [], errors: [message] };
  }

  return { resources: [...scripts, ...stylesheets], errors: [] };
}
