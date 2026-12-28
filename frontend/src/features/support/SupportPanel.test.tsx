import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SupportPanel from './SupportPanel';

describe('SupportPanel', () => {
  it('offers the phone line and WhatsApp on the same number', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SupportPanel context="test" />
      </QueryClientProvider>,
    );
    expect(screen.getByText('0850 303 38 77').closest('a')).toHaveAttribute('href', 'tel:+908503033877');
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toMatch(
      /^https:\/\/wa\.me\/908503033877\?text=/,
    );
  });
});
