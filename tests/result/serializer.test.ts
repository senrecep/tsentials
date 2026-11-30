import { describe, expect, it } from 'vitest';
import { Err } from '../../src/errors/index.js';
import * as mediator from '../../src/mediator/index.js';
import { jsonResultSerializer, Result } from '../../src/result/index.js';

describe('jsonResultSerializer (tsentials/result)', () => {
  it('round-trips a failure', () => {
    const r = Result.failure(Err.notFound('User.NotFound', 'No user'));
    expect(jsonResultSerializer.deserialize(jsonResultSerializer.serialize(r))).toEqual(r);
  });

  it('is the same object the mediator re-exports', () => {
    expect(mediator.jsonResultSerializer).toBe(jsonResultSerializer);
  });
});
