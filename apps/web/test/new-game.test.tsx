import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { artCatalogue, catalogue } from '@accords/maps';
import { NewGame } from '../src/NewGame';

const europe = catalogue.europe!;
const other = { ...europe, id: 'other', name: 'Other' };

describe('New Game Map picker', () => {
  it('offers Europe, chosen, and Orrenmark', () => {
    const html = renderToStaticMarkup(<NewGame />);
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('<option value="europe" selected="">Europe</option>');
    expect(html).toContain('<option value="orrenmark">Orrenmark</option>');
  });

  it('is fixed with only one Map', () => {
    expect(renderToStaticMarkup(<NewGame maps={[europe]} />)).toMatch(/<select disabled=""[^>]*>/);
  });

  it('lets the Host choose with two Maps', () => {
    const html = renderToStaticMarkup(<NewGame maps={[europe, other]} />);
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('>Other</option>');
  });
});

// The first Map passed in is the chosen one, as after the Host picks it.
describe('New Game Map picture', () => {
  const small = {
    ...europe,
    id: 'small',
    name: 'Small',
    nations: [{ id: 'reds', name: 'Reds', color: '#ff0000' }],
    provinces: [{ id: 'aaa', name: 'A', kind: 'land' as const, supplyCenter: true, home: 'reds' }],
  };
  const arts = {
    ...artCatalogue,
    small: { width: 10, height: 20, shapes: { aaa: 'M0 0H10V20Z' }, labels: {}, units: {} },
  };

  it('shows Europe and its Nation count by default', () => {
    const html = renderToStaticMarkup(<NewGame />);
    expect(html).toContain('role="img" aria-label="Map of Europe"');
    expect(html).toContain('7 Nations');
  });

  it('shows Orrenmark with its drawing and Nations', () => {
    const html = renderToStaticMarkup(<NewGame maps={[catalogue.orrenmark!]} />);
    expect(html).toContain('role="img" aria-label="Map of Orrenmark"');
    expect(html).toContain('viewBox="0 0 800 1000"');
    expect(html).toContain('7 Nations');
    expect(html).toContain('>Harrowmoor</label>');
  });

  it('follows the chosen Map, with home Supply Centers in their Nation colour', () => {
    const html = renderToStaticMarkup(<NewGame maps={[small, europe]} arts={arts} />);
    expect(html).toContain('aria-label="Map of Small"');
    expect(html).toContain('viewBox="0 0 10 20"');
    expect(html).toMatch(/d="M0 0H10V20Z" fill="[^"]*#ff0000/);
    expect(html).toContain('1 Nation<');
    expect(html).toContain('>Reds</label>');
    expect(html).not.toContain('England');
  });

  it('copes with a Map that has no drawing', () => {
    const html = renderToStaticMarkup(<NewGame maps={[other]} />);
    expect(html).not.toContain('role="img"');
    expect(html).toContain('7 Nations');
  });
});
