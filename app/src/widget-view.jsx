import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { paletteFor } from './theme';
import { translate } from './strings';
import { widgetAmount, widgetEmpty } from './widget.mjs';

// The home-screen widget: today's money in and money out, and a + that goes straight to the
// entry screen. Built for a four-cell-wide row, so every element has to read at arm's length
// and the numbers shrink rather than clip when a day runs long.
export const WIDGET_NAME = 'TodayWidget';

function Stat({ lang, label, cents, color, align, muted }) {
  return (
    <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
      <TextWidget text={label} maxLines={1} style={{ fontSize: 11, fontWeight: '700', color: muted, textAlign: align }} />
      <TextWidget text={widgetAmount(cents, lang)} maxLines={1} adjustsFontSizeToFit style={{ fontSize: 20, fontWeight: '800', color, textAlign: align }} />
    </FlexWidget>
  );
}

function Card({ snapshot, mode }) {
  const c = paletteFor(mode, snapshot.accent);
  const ar = snapshot.lang !== 'en';
  const align = ar ? 'right' : 'left';
  const blocks = widgetEmpty(snapshot)
    ? [
      <FlexWidget key="empty" style={{ flex: 1 }}>
        <TextWidget text={translate(snapshot.lang, 'widget.empty')} maxLines={2} style={{ fontSize: 13, color: c.muted, textAlign: align }} />
      </FlexWidget>,
    ]
    : [
      <Stat key="in" lang={snapshot.lang} label={translate(snapshot.lang, 'widget.in')} cents={snapshot.inCents} color={c.mint} align={align} muted={c.muted} />,
      <Stat key="out" lang={snapshot.lang} label={translate(snapshot.lang, 'widget.out')} cents={snapshot.outCents} color={c.red} align={align} muted={c.muted} />,
    ];
  const plus = (
    <FlexWidget
      key="add"
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'cashledger://add' }}
      accessibilityLabel={translate(snapshot.lang, 'widget.add')}
      style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: c.mint, alignItems: 'center', justifyContent: 'center' }}
    >
      <TextWidget text="+" style={{ fontSize: 32, fontWeight: '700', color: c.dark }} />
    </FlexWidget>
  );
  // Arabic reads right to left, so the entry screen's button sits at the trailing edge and the
  // totals keep the order they are read in.
  const children = ar ? [plus, ...blocks.slice().reverse()] : [...blocks, plus];
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={translate(snapshot.lang, 'app.title')}
      style={{
        height: 'match_parent', width: 'match_parent', flexDirection: 'row', alignItems: 'center',
        padding: 12, flexGap: 10, backgroundColor: c.panel, borderWidth: 1, borderColor: c.line, borderRadius: 20,
      }}
    >
      {children}
    </FlexWidget>
  );
}

export function buildWidget(snapshot) {
  return { light: <Card snapshot={snapshot} mode="light" />, dark: <Card snapshot={snapshot} mode="dark" /> };
}
