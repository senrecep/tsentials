import { Err } from '../../src/errors/app-error.js';
import { type Discriminated, defineDiscriminated } from '../../src/json/discriminated.js';
import type { JsonObject } from '../../src/json/json-types.js';
import { Result } from '../../src/result/result.js';

type Shapes = { circle: { radius: number }; rect: { w: number; h: number } };
type Shape = Discriminated<Shapes>;

const num = (fields: JsonObject, key: string): Result<number> => {
  const v = fields[key];
  return typeof v === 'number'
    ? Result.success(v)
    : Result.failure(Err.validation(`Shape.${key}`, `${key} must be a number.`));
};

const Shape = defineDiscriminated<Shapes>({
  name: 'Shape',
  variants: {
    circle: {
      aliases: ['round'],
      decode: (f) => Result.map(num(f, 'radius'), (radius) => ({ radius })),
    },
    rect: {
      wire: 'rectangle',
      decode: (f) => Result.map(Result.combine(num(f, 'w'), num(f, 'h')), ([w, h]) => ({ w, h })),
      encode: (r) => ({ w: r.w, h: r.h, area: r.w * r.h }),
    },
  },
});

const area = (s: Shape): number => {
  switch (s.type) {
    case 'circle':
      return Math.PI * s.radius ** 2;
    case 'rect':
      return s.w * s.h;
    default: {
      const never: never = s;
      return never;
    }
  }
};

describe('defineDiscriminated', () => {
  it('exposes the property and wire names', () => {
    expect(Shape.name).toBe('Shape');
    expect(Shape.property).toBe('$type');
    expect(Shape.wireNames).toEqual(['circle', 'rectangle']);
    expect(Object.isFrozen(Shape)).toBe(true);
  });

  it('decodes each variant by wire name and alias', () => {
    expect(Shape.decode({ $type: 'circle', radius: 2 })).toEqual(
      Result.success({ radius: 2, type: 'circle' }),
    );
    expect(Shape.decode({ $type: 'round', radius: 1 })).toEqual(
      Result.success({ radius: 1, type: 'circle' }),
    );
    const rect = Shape.decode({ $type: 'rectangle', w: 2, h: 3 });
    expect(rect.ok && area(rect.value)).toBe(6);
  });

  it('passes the fields without the discriminator to the variant decoder', () => {
    let seen: JsonObject | undefined;
    const D = defineDiscriminated<{ a: { x: number } }>({
      name: 'D',
      variants: {
        a: {
          decode: (f) => {
            seen = f;
            return Result.success({ x: 1 });
          },
        },
      },
    });
    D.decode({ $type: 'a', x: 1 });
    expect(seen).toEqual({ x: 1 });
  });

  it('fails on a non-object', () => {
    for (const input of [null, 1, 'x', [], new Date()]) {
      const r = Shape.decode(input);
      expect(Result.firstError(r).code).toBe('Json.NotAnObject');
    }
  });

  it('fails on a missing or non-string discriminator', () => {
    expect(Result.firstError(Shape.decode({ radius: 1 })).code).toBe('Json.MissingDiscriminator');
    expect(Result.firstError(Shape.decode({ $type: 3 })).code).toBe('Json.MissingDiscriminator');
  });

  it('fails on an unknown discriminator, case-sensitive, listing allowed values', () => {
    const r = Shape.decode({ $type: 'Circle' });
    expect(Result.firstError(r).code).toBe('Json.UnknownDiscriminator');
    expect(Result.firstError(r).description).toBe(
      "Unknown Shape '$type' value 'Circle'. Allowed: circle, rectangle.",
    );
    expect(Result.firstError(Shape.decode({ $type: 'constructor' })).code).toBe(
      'Json.UnknownDiscriminator',
    );
    expect(Result.firstError(Shape.decode({ $type: 'rect' })).code).toBe(
      'Json.UnknownDiscriminator',
    );
  });

  it('returns the variant decoder errors', () => {
    const r = Shape.decode({ $type: 'rectangle', w: 'x', h: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.code)).toEqual(['Shape.w', 'Shape.h']);
  });

  it('parses text', () => {
    expect(Shape.parse('{"$type":"circle","radius":3}')).toEqual(
      Result.success({ radius: 3, type: 'circle' }),
    );
    expect(Result.firstError(Shape.parse('{bad')).code).toBe('Json.SyntaxError');
    expect(Result.firstError(Shape.parse('[1]')).code).toBe('Json.NotAnObject');
  });

  it('encodes with the default and a custom encoder', () => {
    expect(Shape.encode({ type: 'circle', radius: 2 })).toEqual({ $type: 'circle', radius: 2 });
    expect(Shape.encode({ type: 'rect', w: 2, h: 3 })).toEqual({
      $type: 'rectangle',
      w: 2,
      h: 3,
      area: 6,
    });
    expect(Object.keys(Shape.encode({ type: 'circle', radius: 2 }))[0]).toBe('$type');
  });

  it('round-trips', () => {
    const s: Shape = { type: 'rect', w: 1, h: 4 };
    const back = Shape.decode(Shape.encode(s));
    expect(back.ok && back.value).toMatchObject(s);
  });

  it('uses a custom property and keeps it out of the encoded fields', () => {
    const Event = defineDiscriminated<{ created: { id: string } }>({
      name: 'Event',
      property: 'kind',
      variants: {
        created: {
          decode: (f) => Result.success({ id: String(f['id']) }),
          encode: (v) => ({ id: v.id, kind: 'x' }),
        },
      },
    });
    const decoded = Event.decode({ kind: 'created', id: 'a' });
    expect(decoded).toEqual(Result.success({ id: 'a', type: 'created' }));
    expect(decoded.ok && decoded.value.type).toBe('created');
    expect(Event.encode({ type: 'created', id: 'a' })).toEqual({ kind: 'created', id: 'a' });
  });

  it('keeps a __proto__ field as data', () => {
    const D = defineDiscriminated<{ a: JsonObject }>({
      name: 'D',
      variants: { a: { decode: (f) => Result.success(f) } },
    });
    const r = D.decode(JSON.parse('{"$type":"a","__proto__":{"polluted":true}}'));
    expect(r.ok && Object.hasOwn(r.value, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('throws a TypeError when encoding an unknown variant', () => {
    for (const type of ['nope', 'toString', 'constructor']) {
      expect(() => Shape.encode({ type, radius: 1 } as unknown as Shape)).toThrow(
        `Discriminated 'Shape' has no variant '${type}'.`,
      );
    }
  });

  it('copies the decoded value into a plain object', () => {
    class Point {
      constructor(readonly x: number) {}
      get double() {
        return this.x * 2;
      }
    }
    const P = defineDiscriminated<{ point: Point }>({
      name: 'P',
      variants: { point: { decode: (f) => Result.success(new Point(Number(f['x']))) } },
    });
    const r = P.decode({ $type: 'point', x: 2 });
    expect(r.ok && r.value).toEqual({ x: 2, type: 'point' });
    expect(r.ok && r.value instanceof Point).toBe(false);
  });

  it('types a numeric variant key as its string form', () => {
    const N = defineDiscriminated<{ 1: { x: number } }>({
      name: 'N',
      variants: { 1: { decode: (f) => Result.success({ x: Number(f['x']) }) } },
    });
    const r = N.decode({ $type: '1', x: 5 });
    const type: '1' | undefined = r.ok ? r.value.type : undefined;
    expect(type).toBe('1');
    expect(N.encode({ type: '1', x: 5 })).toEqual({ $type: '1', x: 5 });
  });

  it('rejects variant fields that include type', () => {
    // @ts-expect-error — `type` is set by the codec, so a variant cannot declare it
    defineDiscriminated<{ a: { type: number } }>({
      name: 'T',
      variants: { a: { decode: () => Result.success({ type: 1 }) } },
    });
  });

  it('throws on a repeated wire name or alias, or no variants', () => {
    const decode = () => Result.success({});
    expect(() =>
      defineDiscriminated({ name: 'X', variants: { a: { decode }, b: { wire: 'a', decode } } }),
    ).toThrow("Discriminated 'X' uses the discriminator value 'a' twice.");
    expect(() =>
      defineDiscriminated({
        name: 'X',
        variants: { a: { aliases: ['b'], decode }, b: { decode } },
      }),
    ).toThrow(TypeError);
    expect(() => defineDiscriminated({ name: 'X', variants: {} })).toThrow(
      'must define at least one variant',
    );
  });
});
