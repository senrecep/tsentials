import { Validator } from 'tsentials/validation';
import { test } from 'vitest';

interface Order {
  id: string;
  customer: { name: string; email: string; address: { city: string; zip: string } };
  items: { sku: string; quantity: number }[];
}

const order: Order = {
  id: 'o-1',
  customer: {
    name: 'Ada',
    email: 'ada@example.com',
    address: { city: 'London', zip: 'N1 9GU' },
  },
  items: Array.from({ length: 10 }, (_, i) => ({ sku: `sku-${i}`, quantity: i + 1 })),
};

test('Validator.validate on a nested object', async ({ bench }) => {
  await bench('nested object, 10 items', () => {
    Validator.validate(order, (rules) => {
      rules.for('id').notEmpty();
      rules.for('customer.name').notEmpty().maxLength(50);
      rules
        .for('customer.email')
        .notEmpty()
        .matches(/^[^@\s]+@[^@\s]+$/);
      rules.for('customer.address.city').notEmpty();
      rules.for('customer.address.zip').notEmpty().maxLength(10);
      rules.forEach('items', (item) => {
        item.for('sku').notEmpty();
        item.for('quantity').greaterThan(0);
      });
    });
  }).run();
});
