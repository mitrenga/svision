"""Klíče úseků v datových souborech – sdílené nástroji `dump*` všech verzí.

Datové soubory `data/<verze>/*.json` nenesou adresy paměti originálu, jen
**klíče** (operátor 2026-12-24): úsek je `{"key": "roomScripts", "bytes":
…}`, jeden bajt stavu `{"key": "charsetLow", "value": 227}`. Kde klíč
v paměti leží, ví jen tabulka aplikace – objekt `Třída.MEMORY = { klíč:
0xADRESA, … };` v souboru třídy, která data do paměti klade
(`RoomRenderer`, `ScreenComposer`, `TitleTune`).

Nástroj, který data píše, drží každý klíč proti té tabulce (`Table.check`):
když v ní klíč chybí nebo má jinou adresu, vypíše řádky, které do ní
patří, a skončí. Poznámky v datech nejsou – co úsek je, říká klíč
a komentář u něj v nástroji.
"""
import base64, json, os, re


class Table:
    """Tabulka klíč → adresa v souboru aplikace."""

    def __init__(self, root, path, name):
        self.file, self.path, self.name, self._map = os.path.join(root, path), path, name, None

    def map(self):
        if self._map is None:
            text = open(self.file).read()
            head = self.name + ' = {'
            if head not in text:
                raise SystemExit('%s: tabulka %s tam není' % (self.path, self.name))
            body = text[text.index(head):]
            body = body[:body.index('\n};')]
            pairs = re.findall(r'^\s*(\w+): 0x([0-9A-Fa-f]{4}),?', body, re.M)
            self._map = {key: int(address, 16) for key, address in pairs}
            if len(self._map) != len(pairs):
                keys = [key for key, _ in pairs]
                raise SystemExit('%s: klíč dvakrát v %s: %s'
                                 % (self.path, self.name, sorted({k for k in keys if keys.count(k) > 1})))
        return self._map

    def check(self, pairs):
        """`pairs` = [(klíč, adresa)]: každý klíč je v tabulce na téže adrese."""
        known, bad, seen = self.map(), [], {}
        for key, address in pairs:
            if seen.setdefault(key, address) != address:
                raise SystemExit('klíč %s je dvakrát: $%04X a $%04X' % (key, seen[key], address))
            if known.get(key) != address:
                bad.append('  %s: 0x%04X,' % (key, address))
        if bad:
            raise SystemExit('%s (%s) nesedí, patří tam:\n%s' % (self.name, self.path, '\n'.join(bad)))

    def range(self, segment):
        """Úsek datového souboru → (začátek, konec) v paměti originálu."""
        start = self.map()[segment['key']]
        return start, start + len(base64.b64decode(segment['bytes']))

    def values(self, pairs, memory):
        """[(klíč, adresa)] → `[{key, value}]` s bajty z `memory`."""
        self.check(pairs)
        return [{'key': key, 'value': memory[address]} for key, address in pairs]

    def value_addresses(self, data):
        """Adresy bajtů `operands` a `state` datového souboru."""
        known = self.map()
        return [known[item['key']] for item in data.get('operands', []) + data.get('state', [])]

    def segments(self, parts, image):
        """`parts` = [(začátek, konec, klíč)] → `[{key, bytes}]` podle adres."""
        parts = numbered(parts)
        self.check([(key, start) for start, end, key in parts])
        return [{'key': key, 'bytes': base64.b64encode(bytes(image[start:end])).decode('ascii')}
                for start, end, key in parts]


def numbered(parts):
    """Úseky podle adres; klíč, který má víc úseků, dostane pořadí
    (`gameVariables1`, `gameVariables2` …)."""
    parts = sorted(parts)
    count, order, out = {}, {}, []
    for _, _, key in parts:
        count[key] = count.get(key, 0) + 1
    for start, end, key in parts:
        if count[key] > 1:
            order[key] = order.get(key, 0) + 1
            key += str(order[key])
        out.append((start, end, key))
    return out


def write(path, table, image, code, parts, extra=None):
    """Zapíše datový soubor z úseků paměti: `parts` = [(začátek, konec, klíč)].
    Úsek nesmí zasahovat do instrukcí (`code` = adresy bajtů instrukcí)."""
    for start, end, key in parts:
        bad = [a for a in range(start, end) if a in code]
        if bad:
            raise SystemExit('úsek $%04X-$%04X (%s) zasahuje do kódu na $%04X'
                             % (start, end - 1, key, bad[0]))
    result = dict(extra or {})
    result['segments'] = table.segments(parts, image)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    return result
