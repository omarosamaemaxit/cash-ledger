import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { cairoDate } from './contract.mjs';
import { snapshotFor } from './widget.mjs';
import { writeWidgetSnapshot } from './widget-store';
import { buildWidget, WIDGET_NAME } from './widget-view';

// Called whenever the ledger on screen changes: leaves today's numbers on the phone and asks
// Android to redraw the widget. Silent on any failure — a widget must never get in the way of
// recording an entry.
export async function publishWidget({ rows, lang, accent }) {
  if (Platform.OS !== 'android') return;
  try {
    const snapshot = snapshotFor({ rows, today: cairoDate(), lang, accent });
    await writeWidgetSnapshot(snapshot);
    await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: () => buildWidget(snapshot) });
  } catch {}
}
