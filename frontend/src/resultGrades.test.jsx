import { conductFor, gradeFor } from './resultGrades';

test.each([[90, 'Passed With Distinction'], [80, 'Excellent'], [70, 'Great'],
  [60, 'Good'], [40, 'Satisfactory'], [39.99, 'FAIL']])
('conduct at %s percent is %s', (percentage, expected) => {
  expect(conductFor(percentage)).toBe(expected);
});

test('conduct stays separate from the existing letter grade', () => {
  expect(gradeFor(90)).toBe('O');
  expect(conductFor(90)).toBe('Passed With Distinction');
});
