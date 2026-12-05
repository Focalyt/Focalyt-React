export const BUDGET_CATEGORIES = [
  'Venue & facilities',
  'Refreshments',
  'Materials & supplies',
  'Guest / speaker',
  'Marketing & print',
  'Transport',
  'Prizes & awards',
  'Contingency',
  'Other',
];

export const emptyBudgetLine = () => ({
  category: 'Materials & supplies',
  description: '',
  amount: '',
});

export const formatInr = (value) => {
  const amount = Number(value) || 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `₹${amount}`;
  }
};
