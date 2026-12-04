import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Select from './Select.jsx';
import { choose, optionLabels } from './testSelect.js';

function Harness({ onChange = () => {}, ...props }) {
  const [value, setValue] = useState(props.initial ?? '');
  return (
    <form data-testid="form">
      <label>Department
        <Select name="dept" value={value} onChange={(e) => { setValue(e.target.value); onChange(e.target.value); }} {...props}>
          <option value="">Select department</option>
          {['CSE', 'IT'].map((d) => <option key={d} value={d}>{d}</option>)}
          <option value="X" disabled>Closed</option>
        </Select>
      </label>
    </form>
  );
}

test('shows the placeholder, opens a listbox and selects with the mouse', () => {
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);
  const trigger = screen.getByRole('combobox', { name: 'Department' });
  expect(trigger).toHaveTextContent('Select department');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('option', { name: 'IT' }));
  expect(onChange).toHaveBeenCalledWith('IT');
  expect(trigger).toHaveTextContent('IT');
  expect(trigger).toHaveValue('IT');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('supports arrow keys, Enter, Escape and skips disabled options', () => {
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);
  const trigger = screen.getByRole('combobox');
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(trigger.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'Select department' }).id);
  fireEvent.keyDown(trigger, { key: 'ArrowUp' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('IT');
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('typeahead jumps to a matching option', () => {
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);
  const trigger = screen.getByRole('combobox');
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyDown(trigger, { key: 'i' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('IT');
});

test('closes on outside click and ignores disabled options', () => {
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);
  const trigger = screen.getByRole('combobox');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: 'Closed' }));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('disabled select never opens', () => {
  render(<Harness disabled />);
  const trigger = screen.getByRole('combobox');
  expect(trigger).toBeDisabled();
  fireEvent.click(trigger);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('required blocks form validation until a value is chosen and submits by name', () => {
  render(<Harness required />);
  const form = screen.getByTestId('form');
  expect(form.checkValidity()).toBe(false);
  expect(screen.getByRole('combobox')).toHaveAttribute('aria-required', 'true');
  choose(screen.getByRole('combobox'), 'CSE');
  expect(form.checkValidity()).toBe(true);
  expect(new FormData(form).get('dept')).toBe('CSE');
});

test('lists every option label, including conditional and fragment children', () => {
  render(
    <Select value="" onChange={() => {}} aria-label="Mixed">
      {null}
      <>
        <option value="a">A {1}</option>
        <option>Plain</option>
      </>
    </Select>,
  );
  expect(optionLabels(screen.getByRole('combobox', { name: 'Mixed' }))).toEqual(['A 1', 'Plain']);
});
