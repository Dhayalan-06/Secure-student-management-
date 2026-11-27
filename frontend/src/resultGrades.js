export function gradeFor(percentage) {
  if (percentage >= 90) return 'O';
  if (percentage >= 80) return 'A+';
  if (percentage >= 70) return 'A';
  if (percentage >= 60) return 'B+';
  if (percentage >= 50) return 'B';
  return percentage >= 40 ? 'C' : 'Fail';
}

export function conductFor(percentage) {
  if (percentage >= 90) return 'Passed With Distinction';
  if (percentage >= 80) return 'Excellent';
  if (percentage >= 70) return 'Great';
  if (percentage >= 60) return 'Good';
  if (percentage >= 40) return 'Satisfactory';
  return 'FAIL';
}
