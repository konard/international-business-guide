/** Require a real summary before either fallback can turn failures green. */
export function validateLycheeReport(
  content,
  failureEvidence,
  checkerFailed = false
) {
  const heading = /^# (?:Link Checker Report|Summary)[ \t]*\r?$/m.test(content);
  const counts = new Map();
  for (const [, kind, count] of content.matchAll(
    /^\|[^|\r\n]*\b(Errors|Timeouts|Unknown)[ \t]*\|[ \t]*(\d+)[ \t]*\|[ \t]*\r?$/gm
  )) {
    if (counts.has(kind)) {
      throw new Error(`Duplicate Lychee count for ${kind}`);
    }
    counts.set(kind, Number(count));
  }
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  // Summary-only callers can check presence. Both recovery paths pass the
  // number of parsed details, before grouping repeated links.
  if (
    !heading ||
    !counts.has('Errors') ||
    (typeof failureEvidence === 'number'
      ? failureEvidence !== total
      : failureEvidence !== total > 0) ||
    (checkerFailed && !failureEvidence)
  ) {
    throw new Error(
      'Lychee report is empty, malformed, or contains no evidence for the failed checker'
    );
  }
}

export function extractErrorsSection(content, kind = 'Errors') {
  const lines = content.split('\n');
  const start = lines.findIndex(
    (line) => /^#+\s+(Errors|Timeouts) per input\s*$/.exec(line)?.[1] === kind
  );
  if (start === -1) {
    return kind === 'Errors' && !/^#+\s+[^\r\n]+ per input\s*$/m.test(content)
      ? content
      : '';
  }
  const heading = /^(#+)\s/.exec(lines[start])[1].length;
  const section = [];
  for (const line of lines.slice(start + 1)) {
    const next = /^(#+)\s/.exec(line);
    if (next && next[1].length <= heading) {
      break; // a sibling or parent heading ends the errors section
    }
    section.push(line);
  }
  return section.join('\n');
}

// Angle brackets delimit Lychee autolinks. Bare URLs are supported for old reports.
export const REPORT_LINK = String.raw`(?:<([^>\r\n]+)>|([^\s<>|)]+))`;

export function reportLink(autolink, bare) {
  return autolink ?? bare.replace(/[.,;!?]+$/, '');
}
