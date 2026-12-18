import React from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from './theme';
export const T = ({children,style,...props}) => {const {s}=useTheme();return <Text {...props} style={[s.copy,s.rtl,style]}>{children}</Text>;};
export const Heading = ({children}) => {const {s}=useTheme();return <T accessibilityRole="header" style={s.sectionTitle}>{children}</T>;};
export function Button({ title, onPress, variant='primary', disabled, style, selected }) {
  const {s}=useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{disabled:!!disabled, selected:!!selected}}
    onPress={onPress} disabled={disabled} style={({pressed})=>[s.button, variant==='secondary'&&s.secondary,variant==='danger'&&s.danger, selected&&s.selected, style, disabled&&s.disabled,pressed&&s.pressed]}>
    <Text style={[s.buttonText,variant==='secondary'&&s.inverse, variant==='danger'&&s.dangerText]}>{title}</Text>
  </Pressable>;
}
export function Field({label,style,...props}) {
  const {c,s}=useTheme();
  return <View style={s.field}><T style={s.label}>{label}</T><TextInput accessibilityLabel={label} placeholderTextColor={c.muted} style={[s.input,style]} {...props}/></View>;
}
export function Picks({title, options, value, onSelect}) {
  const {s}=useTheme();
  return <View style={s.field}><T style={s.label}>{title}</T><View style={[s.horizontal,s.wrap]}>
    {options.map(o=><Button key={o.id} title={o.name} variant="secondary" selected={value===o.id} onPress={()=>onSelect(o.id)}/>)}
  </View></View>;
}
export function Notice({text,warning,onRetry}) {
  const {s}=useTheme();
  return text ? <View accessibilityLiveRegion="polite" style={warning?s.warning:s.error}>
    <T style={warning?s.warnText:s.alertText}>{text}</T>
    {onRetry && <Button variant="secondary" title="جرّب تاني" onPress={onRetry}/>}</View> : null;
}
export const Spinner = ({color}) => {const {c}=useTheme();return <ActivityIndicator accessibilityLabel="جارٍ التحميل" color={color||c.mint}/>;};
export const cash = n => n == null ? '—' : new Intl.NumberFormat('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100) + ' ج.م';
