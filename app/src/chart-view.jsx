import React from 'react';
import { View } from 'react-native';
import { cairoDate } from './contract.mjs';
import { barHeight, monthlySeries, seriesMax, seriesTotals } from './chart.mjs';
import { Heading, T } from './ui';
import { useTheme } from './theme';

// A month's short name in the app's language, read in UTC so the month never slips by a timezone.
const monthName = (lang, key) => {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'short', timeZone: 'UTC' })
      .format(new Date(`${key}-01T00:00:00Z`));
  } catch { return key.slice(5); }
};

// Bars for the last twelve months: money in beside money out, in the colour the app is painted
// with. Each column carries its own numbers for a screen reader.
export function MonthlyChart({ rows }) {
  const { s, c, t, lang, rtl, money } = useTheme();
  const series = monthlySeries(rows, cairoDate(), 12);
  const max = seriesMax(series);
  const totals = seriesTotals(series);
  const empty = totals.inCents === 0 && totals.outCents === 0;
  return <View style={s.card}>
    <View style={[s.horizontal, s.spread]}>
      <Heading>{t('chart.title')}</Heading>
      <T style={s.small}>{t('chart.span')}</T>
    </View>
    <View style={[s.horizontal, s.wrap]}>
      <T style={[s.small, { color: c.mint }]}>{t('chart.legendIn', { amount: money(totals.inCents) })}</T>
      <T style={[s.small, { color: c.red }]}>{t('chart.legendOut', { amount: money(totals.outCents) })}</T>
    </View>
    {empty ? <T style={s.muted}>{t('chart.empty')}</T> : null}
    <View style={[s.chartRow, rtl && s.chartRowRtl]} accessibilityLabel={t('chart.alt', { inC: money(totals.inCents), outC: money(totals.outCents) })}>
      {series.map((month, index) => {
        // Twelve names cannot fit over twelve columns on a phone: every fourth month is named, and
        // the current month always is. Every column still carries its own numbers for a reader.
        const named = index % 4 === 0 || index === series.length - 1;
        return (
          <View key={month.key} style={s.chartCol} accessible accessibilityRole="text"
            accessibilityLabel={`${monthName(lang, month.key)} ${month.key.slice(0, 4)}: ${t('row.in')} ${money(month.inCents)}, ${t('row.out')} ${money(month.outCents)}`}>
            <View style={s.chartBars}>
              <View style={[s.chartBar, { height: `${barHeight(month.inCents, max)}%`, backgroundColor: c.mint }]} />
              <View style={[s.chartBar, { height: `${barHeight(month.outCents, max)}%`, backgroundColor: c.red }]} />
            </View>
            <View style={s.chartLabelBox}>
              <T style={s.chartLabel} numberOfLines={1}>{named ? monthName(lang, month.key) : ' '}</T>
              <T style={s.chartYear} numberOfLines={1}>{named ? month.key.slice(2, 4) : ' '}</T>
            </View>
          </View>
        );
      })}
    </View>
  </View>;
}
