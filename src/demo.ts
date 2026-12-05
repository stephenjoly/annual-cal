import type { Entry } from '../shared/calendar';

// Entirely synthetic examples. Never copied into the personal calendar.
export function getDemoEntries(year: number): Record<string, Entry> {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error('Choose a four-digit calendar year.');
  }
  return {
    [`${year}-01-01`]: { label: 'A fresh start', notes: 'Make room for what matters this year.', category: 'Personal' },
    [`${year}-01-14`]: { label: 'Project kickoff', notes: 'An example work milestone.', category: 'Work' },
    [`${year}-02-06`]: { label: 'Winter weekend', notes: 'A fictional trip to the mountains.', category: 'Travel' },
    [`${year}-02-07`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-02-08`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-02-14`]: { label: 'Dinner together', notes: '', category: 'Celebrations' },
    [`${year}-03-12`]: { label: 'Spring planning', notes: '', category: 'Work' },
    [`${year}-03-21`]: { label: 'Family lunch', notes: 'A fictional family get-together.', category: 'Family' },
    [`${year}-04-10`]: { label: 'Garden day', notes: '', category: 'Personal' },
    [`${year}-04-23`]: { label: 'Coastal escape', notes: '', category: 'Travel' },
    [`${year}-04-24`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-04-25`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-04-26`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-05-08`]: { label: 'Birthday picnic', notes: 'A made-up celebration in the park.', category: 'Celebrations' },
    [`${year}-05-20`]: { label: 'Launch day', notes: '', category: 'Work' },
    [`${year}-06-12`]: { label: 'Camping weekend', notes: '', category: 'Family' },
    [`${year}-06-26`]: { label: 'Summer holiday', notes: '', category: 'Travel' },
    [`${year}-06-27`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-06-28`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-06-29`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-06-30`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-07-10`]: { label: 'Lake days', notes: '', category: 'Travel' },
    [`${year}-07-11`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-07-12`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-07-24`]: { label: 'Friends over', notes: '', category: 'Personal' },
    [`${year}-08-07`]: { label: 'Family reunion', notes: '', category: 'Family' },
    [`${year}-08-21`]: { label: 'Anniversary', notes: 'A synthetic milestone.', category: 'Celebrations' },
    [`${year}-09-09`]: { label: 'Team workshop', notes: '', category: 'Work' },
    [`${year}-09-25`]: { label: 'Trail day', notes: '', category: 'Personal' },
    [`${year}-10-09`]: { label: 'Autumn getaway', notes: '', category: 'Travel' },
    [`${year}-10-10`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-10-11`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-10-12`]: { label: '', notes: '', category: 'Travel' },
    [`${year}-10-24`]: { label: 'Sunday supper', notes: '', category: 'Family' },
    [`${year}-11-13`]: { label: 'Birthday dinner', notes: '', category: 'Celebrations' },
    [`${year}-11-19`]: { label: 'Year-end review', notes: '', category: 'Work' },
    [`${year}-12-18`]: { label: 'Holiday baking', notes: '', category: 'Family' },
    [`${year}-12-31`]: { label: `See you, ${year}`, notes: '', category: 'Celebrations' },
  };
}

export const demoEntries = getDemoEntries(new Date().getFullYear());
