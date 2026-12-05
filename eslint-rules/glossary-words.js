// Flags identifiers that use a word GLOSSARY.md lists under "Avoid".
// Only words with no other meaning in code are listed; keep in step with GLOSSARY.md.
const AVOID = Object.assign(Object.create(null), {
  power: 'Nation',
  powers: 'Nations',
  country: 'Nation',
  countries: 'Nations',
  faction: 'Nation',
  factions: 'Nations',
  empire: 'Nation',
  slot: 'Seat',
  slots: 'Seats',
  territory: 'Province',
  territories: 'Provinces',
  tile: 'Province',
  tiles: 'Provinces',
  piece: 'Unit',
  pieces: 'Units',
  troop: 'Unit',
  troops: 'Units',
  center: 'Supply Center',
  centers: 'Supply Centers',
  centre: 'Supply Center',
  centres: 'Supply Centers',
  sc: 'Supply Center',
  scs: 'Supply Centers',
  nmr: 'Missed Orders',
  stalemate: 'Draw',
  bot: 'Computer',
  bots: 'Computers',
  cpu: 'Computer',
});

const words = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_$]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

export default {
  rules: {
    'glossary-words': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: { avoid: 'Use the glossary word "{{use}}" instead of "{{word}}" in "{{name}}".' },
      },
      create(context) {
        return {
          Identifier(node) {
            const ws = words(node.name);
            ws.forEach((w, i) => {
              const use = AVOID[w];
              // "supplyCenter" is the glossary word itself.
              if (!use || (w.startsWith('cent') && ws[i - 1] === 'supply')) return;
              context.report({ node, messageId: 'avoid', data: { word: w, use, name: node.name } });
            });
          },
        };
      },
    },
  },
};
