import { Err } from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import { groupErrorsByField } from '../../src/errors/index.js';
import { toCamelCase } from '../../src/string/index.js';

const at = (field: string, description: string) =>
  Err.validation(`${field}.Rule`, description, ErrorMetadata.forField(field));

describe('groupErrorsByField', () => {
  it('groups descriptions by field, in order, and falls back to the code', () => {
    expect(
      groupErrorsByField([
        at('name', 'a'),
        Err.conflict('Order.Closed', 'closed'),
        at('email', 'b'),
        at('name', 'c'),
        Err.validation('Order.Closed', 'again'),
      ]),
    ).toEqual({ name: ['a', 'c'], 'Order.Closed': ['closed', 'again'], email: ['b'] });
    expect(Object.keys(groupErrorsByField([at('b', 'x'), at('a', 'y')]))).toEqual(['b', 'a']);
  });

  it('renames each segment of a field path and keeps indexes; a code is not renamed', () => {
    const out = groupErrorsByField(
      [
        at('Items[0].Sku', 'a'),
        at('Address.PostCode', 'b'),
        at('[1].Name', 'c'),
        Err.validation('Order.Bad', 'd'),
      ],
      { naming: toCamelCase },
    );
    expect(out).toEqual({
      'items[0].sku': ['a'],
      'address.postCode': ['b'],
      '[1].name': ['c'],
      'Order.Bad': ['d'],
    });
  });

  it('makes __proto__ an own key and ignores a field that is not a string', () => {
    const out = groupErrorsByField([
      at('__proto__', 'x'),
      Err.validation('Code', 'y', ErrorMetadata.fromRecord({ field: 7 })),
    ]);
    expect(Object.hasOwn(out, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(out['Code']).toEqual(['y']);
    expect(groupErrorsByField([])).toEqual({});
  });
});
