import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { catalogue } from '@accords/maps';
import { NewGame } from '../src/NewGame';

const europe = catalogue.europe!;
const other = { ...europe, id: 'other', name: 'Other' };

describe('New Game Map picker', () => {
  it('is fixed with one Map in the catalogue', () => {
    expect(renderToStaticMarkup(<NewGame />)).toMatch(/<select disabled=""[^>]*>/);
  });

  it('lets the Host choose with two Maps', () => {
    const html = renderToStaticMarkup(<NewGame maps={[europe, other]} />);
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('>Other</option>');
  });
});
