import { describe, expect, it } from 'vitest';
import { calendarFile } from './calendarFile';

describe('calendarFile', () => {
  it('writes the restaurant time as is and escapes the text', () => {
    const ics = calendarFile({
      id: 'r1',
      title: 'Lokanta, Karaköy',
      date: '2026-12-31T00:00:00.000Z',
      startTime: '20:30',
      endTime: '22:00',
      location: null,
      description: 'a\nb',
    });
    expect(ics).toContain('DTSTART:20261231T203000\r\n');
    expect(ics).toContain('DTEND:20261231T220000\r\n');
    expect(ics).toContain('SUMMARY:Lokanta\\, Karaköy');
    expect(ics).toContain('DESCRIPTION:a\\nb');
    expect(ics).not.toContain('LOCATION');
  });
});
