import { hasArrived, receive } from '#lib/move.ts';

// Runs before anything on the page reads what's saved.
if (hasArrived(location.hash)) {
	try { receive(location.hash, localStorage); } catch { /* storage is blocked or full */ }
	history.replaceState(history.state, '', location.pathname + location.search);
}
