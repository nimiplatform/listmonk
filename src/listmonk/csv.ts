import {
  createId,
  type Subscriber,
  type SubscriberList,
  type SubscriberStatus,
} from './types';

export interface ParsedSubscriberCsvRow {
  readonly lineNumber: number;
  readonly email: string;
  readonly name: string;
  readonly status: SubscriberStatus;
  readonly attribs: Record<string, unknown>;
}

export interface CsvParseError {
  readonly lineNumber: number;
  readonly raw: string;
  readonly reason: string;
}

export interface ParseSubscribersCsvResult {
  readonly rows: readonly ParsedSubscriberCsvRow[];
  readonly errors: readonly CsvParseError[];
}

export interface ImportSubscribersOptions {
  readonly targetListIds: readonly string[];
  readonly duplicateMode: 'skip' | 'update';
  readonly nowIso?: string;
}

export interface ImportSubscribersResult {
  readonly nextSubscribers: readonly Subscriber[];
  readonly addedCount: number;
  readonly updatedCount: number;
  readonly skippedCount: number;
  readonly invalidCount: number;
  readonly errors: readonly CsvParseError[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes (""),
 * embedded commas, and CRLF/LF line breaks.
 */
export function parseCsvRows(csvText: string): string[][] {
  const input = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function normalizeStatus(raw: string | undefined): SubscriberStatus {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === 'unsubscribed' || value === 'disabled' || value === 'blocklisted') {
    return 'unsubscribed';
  }
  if (value === 'bounced' || value === 'bounce') {
    return 'bounced';
  }
  return 'subscribed';
}

export function parseSubscribersCsv(csvText: string): ParseSubscribersCsvResult {
  const matrix = parseCsvRows(csvText);
  if (matrix.length === 0) {
    return { rows: [], errors: [] };
  }

  const firstRow = matrix[0]!.map((cell) => cell.trim().toLowerCase());
  const hasHeader =
    firstRow.includes('email') ||
    firstRow.includes('e-mail') ||
    firstRow.includes('name') ||
    firstRow.includes('status') ||
    firstRow.includes('attribs') ||
    firstRow.includes('attributes');

  const headers = hasHeader
    ? firstRow
    : ['email', 'name', 'status', 'attribs'];
  const startIdx = hasHeader ? 1 : 0;

  const emailIdx = headers.findIndex((h) => h === 'email' || h === 'e-mail');
  const nameIdx = headers.findIndex((h) => h === 'name' || h === 'full_name' || h === 'fullname');
  const statusIdx = headers.findIndex((h) => h === 'status');
  const attribsIdx = headers.findIndex(
    (h) => h === 'attribs' || h === 'attributes' || h === 'metadata',
  );

  const resolvedEmailIdx = emailIdx >= 0 ? emailIdx : 0;
  const rows: ParsedSubscriberCsvRow[] = [];
  const errors: CsvParseError[] = [];

  for (let i = startIdx; i < matrix.length; i += 1) {
    const lineNumber = i + 1;
    const cells = matrix[i]!;
    const rawEmail = (cells[resolvedEmailIdx] ?? '').trim().toLowerCase();

    if (!isValidEmail(rawEmail)) {
      errors.push({
        lineNumber,
        raw: cells.join(','),
        reason: rawEmail ? `Invalid email address "${rawEmail}"` : 'Missing email address',
      });
      continue;
    }

    const name =
      (nameIdx >= 0 ? cells[nameIdx] : !hasHeader ? cells[1] : '')?.trim() ||
      rawEmail.split('@')[0] ||
      'Subscriber';
    const status = normalizeStatus(
      statusIdx >= 0 ? cells[statusIdx] : !hasHeader ? cells[2] : undefined,
    );

    const attribs: Record<string, unknown> = {};
    const rawAttribs = (
      attribsIdx >= 0 ? cells[attribsIdx] : !hasHeader ? cells[3] : ''
    )?.trim();

    if (rawAttribs) {
      try {
        const parsed = JSON.parse(rawAttribs) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(attribs, parsed as Record<string, unknown>);
        } else {
          errors.push({
            lineNumber,
            raw: cells.join(','),
            reason: 'Attributes column must be a JSON object',
          });
          continue;
        }
      } catch {
        errors.push({
          lineNumber,
          raw: cells.join(','),
          reason: 'Malformed JSON in attributes column',
        });
        continue;
      }
    }

    // Fold any extra named CSV columns into custom attributes
    if (hasHeader) {
      for (let col = 0; col < headers.length; col += 1) {
        if (
          col === resolvedEmailIdx ||
          col === nameIdx ||
          col === statusIdx ||
          col === attribsIdx ||
          headers[col] === 'lists' ||
          headers[col] === 'created_at'
        ) {
          continue;
        }
        const key = headers[col]!;
        const val = (cells[col] ?? '').trim();
        if (key && val) {
          attribs[key] = val;
        }
      }
    }

    rows.push({
      lineNumber,
      email: rawEmail,
      name,
      status,
      attribs,
    });
  }

  return { rows, errors };
}

export function importSubscribersFromCsv(
  existing: readonly Subscriber[],
  csvText: string,
  options: ImportSubscribersOptions,
): ImportSubscribersResult {
  const { rows, errors } = parseSubscribersCsv(csvText);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const byEmail = new Map<string, number>();
  const next: Subscriber[] = existing.map((sub, index) => {
    byEmail.set(sub.email.trim().toLowerCase(), index);
    return sub;
  });

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    const key = row.email.toLowerCase();
    const existingIdx = byEmail.get(key);

    if (existingIdx !== undefined) {
      if (options.duplicateMode === 'skip') {
        skippedCount += 1;
        continue;
      }
      const prev = next[existingIdx]!;
      const mergedLists = Array.from(new Set([...prev.listIds, ...options.targetListIds]));
      next[existingIdx] = {
        ...prev,
        name: row.name || prev.name,
        status: row.status,
        listIds: mergedLists,
        attribs: { ...prev.attribs, ...row.attribs },
        updatedAt: nowIso,
      };
      updatedCount += 1;
    } else {
      const created: Subscriber = {
        id: createId('sub'),
        email: row.email,
        name: row.name,
        status: row.status,
        listIds: [...options.targetListIds],
        attribs: row.attribs,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      byEmail.set(key, next.length);
      next.push(created);
      addedCount += 1;
    }
  }

  return {
    nextSubscribers: next,
    addedCount,
    updatedCount,
    skippedCount,
    invalidCount: errors.length,
    errors,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportSubscribersToCsv(
  subscribers: readonly Subscriber[],
  lists: readonly SubscriberList[],
): string {
  const listNameById = new Map(lists.map((list) => [list.id, list.name]));
  const header = ['email', 'name', 'status', 'lists', 'attribs', 'created_at'];
  const lines = [header.join(',')];

  for (const sub of subscribers) {
    const listNames = sub.listIds
      .map((id) => listNameById.get(id) ?? id)
      .join('; ');
    const attribsJson = JSON.stringify(sub.attribs ?? {});
    const row = [
      escapeCsvCell(sub.email),
      escapeCsvCell(sub.name),
      escapeCsvCell(sub.status),
      escapeCsvCell(listNames),
      escapeCsvCell(attribsJson),
      escapeCsvCell(sub.createdAt),
    ];
    lines.push(row.join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}
