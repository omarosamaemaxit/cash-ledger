import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { cairoDate } from './contract.mjs';
import { snapshotForToday } from './widget.mjs';
import { readWidgetSnapshot } from './widget-store';
import { buildWidget } from './widget-view';

// Android wakes this whenever the widget is added, resized or refreshed on its own clock, and
// also when it is tapped. Nothing here talks to the server: the app left today's numbers on
// the phone, and a tap with OPEN_APP or OPEN_URI is handled by Android before this runs.
export async function widgetTaskHandler({ widgetAction, renderWidget }) {
  if (widgetAction === 'WIDGET_DELETED') return;
  const stored = await readWidgetSnapshot();
  renderWidget(buildWidget(snapshotForToday(stored, cairoDate())));
}

export function registerTodayWidget() {
  registerWidgetTaskHandler(widgetTaskHandler);
}
