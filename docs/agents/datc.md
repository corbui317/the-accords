# DATC test cases: where to read them

Read this before writing or changing any test named with a DATC number.

The official DATC page (Lucas Kruijswijk's, and the webdiplomacy.net copy) is blocked from cloud sessions. These copies on GitHub can be fetched with plain `curl`:

- `https://raw.githubusercontent.com/diplomacy/diplomacy/master/diplomacy/tests/test_datc.py`: each case's DATC title, description and Orders in the docstring of `test_6_<section>_<n>`. Most complete.
- `https://raw.githubusercontent.com/zond/godip/master/variants/classical/datc/datc_v2.4_06.txt`: every section 6 case as a position, Orders and expected result, in a compact text format.

The DATC is copyright Lucas B. Kruijswijk, and both copies sit in projects with their own licences. Read them as a reference only:

- Restate each case in our own words with our own Province ids. Copy no text or code.
- A test named with a DATC number reproduces that case's position, Orders and expected result exactly. A test of our own design gets a descriptive name and no DATC number.
- Where a source case and RULEBOOK.md disagree, the rule book wins, and the test says so in a comment.
