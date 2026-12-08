// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Markdown } from './markdown.js';

afterEach(() => {
  cleanup();
});

describe('Markdown', () => {
  it('renders headings, lists, code and links without raw HTML', () => {
    render(
      <Markdown
        text={
          '## План\n\n- первый\n- второй\n\n```\nconst a = 1;\n```\n\n[сайт](https://example.com) <b>нет</b>'
        }
      />,
    );

    expect(screen.getByRole('heading', { name: 'План' })).toBeTruthy();
    expect(screen.getByText('первый')).toBeTruthy();
    expect(screen.getByText('const a = 1;')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'сайт' });
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(screen.getByText(/<b>нет<\/b>/)).toBeTruthy();
  });

  it('does not turn a non-http link into an anchor', () => {
    render(<Markdown text="[опасно](javascript:alert(1))" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/опасно/)).toBeTruthy();
  });
});
