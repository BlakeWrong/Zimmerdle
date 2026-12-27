import { db, today, untilTomorrow } from '#lib/server/app.ts';
import { archiveRange } from '#lib/server/archive.ts';

export const load = () => ({ ...archiveRange(db, today()), nextIn: untilTomorrow() });
