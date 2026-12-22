import { useState } from 'react';
import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import GuestInfoFields, { EMPTY_GUEST_INFO, type GuestInfo } from './GuestInfoFields';

let last: GuestInfo;
function Host() {
  const [value, setValue] = useState(EMPTY_GUEST_INFO);
  last = value;
  return <GuestInfoFields value={value} onChange={setValue} />;
}
const chip = (name: string) => screen.getByRole('checkbox', { name });

it('counts allergens as answered only after an answer', () => {
  render(<Host />);
  expect(last.allergensReviewed).toBe(false);
  fireEvent.click(chip('Milk'));
  expect(last).toMatchObject({ allergens: ['MILK'], allergensReviewed: true });
  // Taking the last one back is not "contains none".
  fireEvent.click(chip('Milk'));
  expect(last).toMatchObject({ allergens: [], allergensReviewed: false });
  fireEvent.click(chip('guestInfo.noAllergens'));
  expect(last).toMatchObject({ allergens: [], allergensReviewed: true });
  fireEvent.click(chip('Milk'));
  expect(chip('guestInfo.noAllergens')).not.toBeChecked();
});

it('takes calories as a whole number and empty as unknown', () => {
  render(<Host />);
  const kcal = screen.getByLabelText('guestInfo.calories');
  fireEvent.change(kcal, { target: { value: '350 kcal' } });
  expect(last.calories).toBe(350);
  fireEvent.change(kcal, { target: { value: '' } });
  expect(last.calories).toBeNull();
});
