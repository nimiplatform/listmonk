import { describe, expect, it } from 'vitest';
import {
  exportSubscribersToCsv,
  importSubscribersFromCsv,
  parseCsvRows,
  parseSubscribersCsv,
} from '../csv';
import { STARTER_LISTS, STARTER_SUBSCRIBERS } from '../starterData';

describe('Subscriber CSV import & export', () => {
  it('parses RFC-4180 CSV rows with quoted commas and escaped double quotes', () => {
    const csv = [
      'email,name,status,attribs',
      'jane@example.com,"Doe, Jane",subscribed,"{""role"":""Staff Engineer"",""plan"":""pro""}"',
      'bob@example.org,Bob Smith,bounced,"{""smtp_code"":550}"',
    ].join('\r\n');

    const rows = parseCsvRows(csv);
    expect(rows).toHaveLength(3);
    expect(rows[1]?.[1]).toBe('Doe, Jane');
    expect(rows[1]?.[3]).toBe('{"role":"Staff Engineer","plan":"pro"}');
  });

  it('validates emails and JSON attributes, reporting line-specific errors', () => {
    const csv = [
      'email,name,status,attribs,team',
      'valid@studio.dev,Valid Reader,subscribed,"{""tier"":""pro""}",core',
      'not-an-email,Bad Address,subscribed,{}',
      'broken-json@studio.dev,Broken Attribs,subscribed,"{bad json}"',
    ].join('\n');

    const parsed = parseSubscribersCsv(csv);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.email).toBe('valid@studio.dev');
    expect(parsed.rows[0]?.attribs).toEqual({ tier: 'pro', team: 'core' });
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors[0]?.lineNumber).toBe(3);
    expect(parsed.errors[1]?.lineNumber).toBe(4);
  });

  it('supports skip and update duplicate modes during CSV import', () => {
    const existing = STARTER_SUBSCRIBERS.slice(0, 2);
    const csv = [
      'email,name,status,attribs',
      `${existing[0]!.email},Elena Updated,unsubscribed,"{""vip"":true}"`,
      'new.reader@company.io,New Reader,subscribed,"{""region"":""EU-West""}"',
    ].join('\n');

    const skipped = importSubscribersFromCsv(existing, csv, {
      targetListIds: ['list_changelog'],
      duplicateMode: 'skip',
      nowIso: '2026-12-18T10:00:00.000Z',
    });
    expect(skipped.addedCount).toBe(1);
    expect(skipped.skippedCount).toBe(1);
    expect(skipped.updatedCount).toBe(0);
    expect(skipped.nextSubscribers).toHaveLength(3);
    expect(skipped.nextSubscribers[0]?.name).toBe(existing[0]!.name);

    const updated = importSubscribersFromCsv(existing, csv, {
      targetListIds: ['list_founding_beta'],
      duplicateMode: 'update',
      nowIso: '2026-12-18T10:00:00.000Z',
    });
    expect(updated.addedCount).toBe(1);
    expect(updated.updatedCount).toBe(1);
    expect(updated.skippedCount).toBe(0);
    expect(updated.nextSubscribers[0]?.name).toBe('Elena Updated');
    expect(updated.nextSubscribers[0]?.status).toBe('unsubscribed');
    expect(updated.nextSubscribers[0]?.attribs).toMatchObject({
      role: 'Staff Engineer',
      vip: true,
    });
  });

  it('exports subscribers to valid RFC-4180 CSV that round-trips cleanly', () => {
    const subset = STARTER_SUBSCRIBERS.slice(0, 3);
    const csv = exportSubscribersToCsv(subset, STARTER_LISTS);
    expect(csv.startsWith('email,name,status,lists,attribs,created_at')).toBe(true);

    const reparsed = parseSubscribersCsv(csv);
    expect(reparsed.errors).toHaveLength(0);
    expect(reparsed.rows).toHaveLength(3);
    expect(reparsed.rows[0]?.email).toBe(subset[0]!.email);
    expect(reparsed.rows[0]?.attribs).toEqual(subset[0]!.attribs);
  });
});
