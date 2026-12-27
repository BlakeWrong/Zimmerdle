// Dates are YYYY-MM-DD; noon UTC keeps them clear of time zone and daylight saving shifts.
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
export const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
	noon(date).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
export function addDays(date: string, days: number): string {
	const d = noon(date);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}
/** 0 for Sunday */
export const weekday = (date: string) => noon(date).getUTCDay();
/** Whether text is a day that exists, so not 2027-02-30. */
export const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(noon(text).getTime()) && addDays(text, 0) === text;
/** Every day from one to another, both included. */
export function daysBetween(first: string, last: string): string[] {
	const days: string[] = [];
	for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
	return days;
}
