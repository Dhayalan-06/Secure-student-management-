import { fireEvent, screen, within } from '@testing-library/react';

const optionsOf = () => within(screen.getByRole('listbox')).getAllByRole('option');

export function choose(trigger, value) {
  fireEvent.click(trigger);
  const option = optionsOf().find((item) => item.dataset.value === String(value));
  if (!option) throw new Error(`No dropdown option with value "${value}"`);
  fireEvent.click(option);
}

export function optionValues(trigger) {
  fireEvent.click(trigger);
  const values = optionsOf().map((item) => item.dataset.value);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  return values;
}

export function optionLabels(trigger) {
  fireEvent.click(trigger);
  const labels = optionsOf().map((item) => item.textContent);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  return labels;
}
