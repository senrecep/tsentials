import { type AppError, Err } from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import type { Result } from '../../src/result/result.js';
import { Result as R } from '../../src/result/result.js';
import type { RuleContext } from '../../src/validation/index.js';
import { Validator } from '../../src/validation/index.js';

interface Address {
  city: string;
}

interface User {
  name: string;
  address: Address;
  items: { sku: string }[];
}

const user: User = { name: '', address: { city: '' }, items: [{ sku: '' }] };

const errorsOf = (result: Result<unknown>): readonly AppError[] => (result.ok ? [] : result.errors);
const fieldOf = (result: Result<unknown>): (string | undefined)[] =>
  errorsOf(result).map((e) => ErrorMetadata.getField(e.metadata));

class AddressValidator extends Validator<Address> {
  protected configure(rules: RuleContext<Address>): void {
    rules.for('city').notEmpty();
  }
}

describe('validation field metadata', () => {
  it('sets field on a default failure, a string message and a forEach item', () => {
    const result = Validator.validate(user, (rules) => {
      rules.for('name').notEmpty();
      rules.for('address.city').notEmpty('Fill in a city.');
      rules.forEach('items', (item) => {
        item.for('sku').notEmpty();
      });
    });
    expect(fieldOf(result)).toEqual(['name', 'address.city', 'items[0].sku']);
    expect(errorsOf(result)[0]).toEqual(
      Err.validation('name.NotEmpty', "'name' must not be empty.", ErrorMetadata.forField('name')),
    );
  });

  it('sets field for must (both overloads) and mustAsync', async () => {
    const result = await Validator.validateAsync(user, async (rules) => {
      rules.for('name').must((n) => n.length > 0, { expression: 'set' });
      rules.for('address.city').must((c) => c.length > 0, 'City.Missing', 'No city.');
      await rules.for('items').mustAsync(async () => false, 'Items.Bad', 'Bad items.');
    });
    expect(fieldOf(result)).toEqual(['name', 'address.city', 'items']);
  });

  it('addError(code, description) sets field; addError(error) is recorded as-is', () => {
    const custom = Err.conflict('Name.Taken', 'Taken.');
    const result = Validator.validate(user, (rules) => {
      rules.for('name').addError('Name.Bad', 'Bad name.');
      rules.for('address.city').addError(custom);
    });
    const errors = errorsOf(result);
    expect(errors[0]).toEqual(
      Err.validation('Name.Bad', 'Bad name.', ErrorMetadata.forField('name')),
    );
    expect(errors[1]).toBe(custom);
  });

  it('does not set field for an AppError message, satisfies or addFailure', () => {
    const result = Validator.validate(user, (rules) => {
      rules.for('name').notEmpty(Err.validation('Name.Required', 'Required.'));
      rules.for('address.city').satisfies(() => R.failure(Err.validation('Rule.X', 'x')));
      rules.satisfies(() => R.failure(Err.validation('Model.X', 'x')));
      rules.addFailure('Model.Y', 'y');
    });
    expect(fieldOf(result)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('setValidator prefixes the nested field, or uses the parent path when it has none', () => {
    const result = Validator.validate(user, (rules) => {
      rules.for('address').setValidator(new AddressValidator());
      rules.for('address').setValidator({
        validate: () =>
          R.failure(
            Err.conflict('Address.Locked', 'Locked.', ErrorMetadata.fromRecord({ owner: 'x' })),
          ),
      });
    });
    const errors = errorsOf(result);
    expect(errors[0]?.metadata).toEqual(ErrorMetadata.forField('address.city'));
    expect(errors[1]?.metadata).toEqual(ErrorMetadata.fromRecord({ owner: 'x', field: 'address' }));
  });

  it('setValidatorAsync prefixes the nested field', async () => {
    const result = await Validator.validateAsync(user, async (rules) => {
      await rules.for('address').setValidatorAsync(new AddressValidator());
    });
    expect(fieldOf(result)).toEqual(['address.city']);
  });

  it('setValidator inside a forEach item qualifies the field with the item path', () => {
    const withAddresses = { items: [{ address: { city: '' } }] };
    const result = Validator.validate(withAddresses, (rules) => {
      rules.forEach('items', (item) => {
        item.for('address').setValidator(new AddressValidator());
        item.for('address').setValidator({
          validate: () => R.failure(Err.validation('Address.Bad', 'Bad.')),
        });
      });
    });
    expect(fieldOf(result)).toEqual(['items[0].address.city', 'items[0].address']);
  });

  it('Err.equals sees the field metadata', () => {
    const result = Validator.validate(user, (rules) => {
      rules.for('name').notEmpty();
    });
    const [error] = errorsOf(result);
    expect(error).toBeDefined();
    if (error === undefined) return;
    expect(Err.equals(error, Err.validation('name.NotEmpty', "'name' must not be empty."))).toBe(
      false,
    );
  });
});
