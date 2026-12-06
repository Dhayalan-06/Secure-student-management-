import { conductFor, gradeFor, sgpaOf } from './resultGrades';

test.each([[90, 'Passed With Distinction'], [80, 'Excellent'], [70, 'Great'],
  [60, 'Good'], [50, 'Satisfactory'], [49.99, 'FAIL']])
('conduct at %s percent is %s', (percentage, expected) => {
  expect(conductFor(percentage)).toBe(expected);
});

test('conduct stays separate from the existing letter grade', () => {
  expect(gradeFor(91)).toBe('O');
  expect(gradeFor(90)).toBe('A+');
  expect(gradeFor(49.9)).toBe('U');
  expect(conductFor(90)).toBe('Passed With Distinction');
});

test('SGPA is credit-weighted and leaves arrears and absences out until cleared', () => {
  expect(sgpaOf([
    { credits: 4, gradePoint: 10, grade: 'O' },
    { credits: 3, gradePoint: 8, grade: 'A' },
    { credits: 3, gradePoint: 0, grade: 'U' },
    { credits: 2, gradePoint: 0, grade: 'UA' },
  ])).toBe(9.14);
  expect(sgpaOf([{ credits: 3, gradePoint: 0, grade: 'U' }])).toBeNull();
});
