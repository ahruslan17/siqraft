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

  describe('GFM tables', () => {
    it('renders a header, body rows and alignment from the delimiter row', () => {
      render(
        <Markdown
          text={
            '| Цена | Тип | Вопрос → ответ |\n' +
            '|---|:---:|---:|\n' +
            '| 100 | Обычный | Сколько линий? |\n' +
            '| 200 | Ставка | **Три** |'
          }
        />,
      );

      expect(screen.getByRole('table')).toBeTruthy();
      const headers = screen.getAllByRole('columnheader');
      expect(headers.map((header) => header.textContent)).toEqual([
        'Цена',
        'Тип',
        'Вопрос → ответ',
      ]);
      expect((headers[0] as HTMLElement).style.textAlign).toBe('left');
      expect((headers[1] as HTMLElement).style.textAlign).toBe('center');
      expect((headers[2] as HTMLElement).style.textAlign).toBe('right');

      const cells = screen.getAllByRole('cell');
      expect(cells).toHaveLength(6);
      expect(cells[2]?.textContent).toBe('Сколько линий?');
      expect(screen.getByText('Три').tagName).toBe('STRONG');
    });

    it('keeps a paragraph when the delimiter row is missing', () => {
      render(<Markdown text={'| Цена | Тип |\n| 100 | Обычный |'} />);

      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByText(/Цена \| Тип/)).toBeTruthy();
    });

    it('treats an escaped pipe inside a cell as a literal', () => {
      render(<Markdown text={'| a | b |\n|---|---|\n| x \\| y | z |'} />);

      const cells = screen.getAllByRole('cell');
      expect(cells).toHaveLength(2);
      expect(cells[0]?.textContent).toBe('x | y');
      expect(cells[1]?.textContent).toBe('z');
    });

    it('parses a table surrounded by text', () => {
      render(
        <Markdown text={'До таблицы.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nПосле таблицы.'} />,
      );

      expect(screen.getByText('До таблицы.')).toBeTruthy();
      expect(screen.getByRole('table')).toBeTruthy();
      expect(screen.getByText('После таблицы.')).toBeTruthy();
    });

    it('pads and truncates body rows to the header width', () => {
      render(<Markdown text={'| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |'} />);

      const cells = screen.getAllByRole('cell');
      expect(cells.map((cell) => cell.textContent)).toEqual(['1', '', '1', '2']);
    });

    it('still never renders raw HTML inside cells', () => {
      render(<Markdown text={'| a |\n|---|\n| <b>x</b> |'} />);

      expect(screen.getByText('<b>x</b>')).toBeTruthy();
      expect(document.querySelector('b')).toBeNull();
    });
  });
});
