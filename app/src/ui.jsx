import React, { useRef } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useRevealField } from './keyboard';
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
// A label and its input. Taking focus scrolls the input into the part of the screen the
// keyboard has left, which on Android it has to be told about: the window no longer shrinks.
export function Field({label,style,onFocus,...props}) {
  const {c,s}=useTheme();
  const reveal=useRevealField();
  const input=useRef(null);
  return <View style={s.field}><T style={s.label}>{label}</T><TextInput ref={input} accessibilityLabel={label} placeholderTextColor={c.muted} style={[s.input,style]} {...props}
    onFocus={event=>{onFocus?.(event);reveal?.(input.current);}}/></View>;
}
export function Picks({title, options, value, onSelect}) {
  const {s}=useTheme();
  return <View style={s.field}><T style={s.label}>{title}</T><View style={[s.horizontal,s.wrap]}>
    {options.map(o=><Button key={o.id} title={o.name} variant="secondary" selected={value===o.id} onPress={()=>onSelect(o.id)}/>)}
  </View></View>;
}
// Preset colours, shown as the accent they paint the app with, so the choice is visible before it is made.
export function Palette({title, hint, value, onSelect}) {
  const {c,s,t,resolved,accents}=useTheme();
  return <View style={s.field}>
    <T style={s.label}>{title}</T>
    {hint ? <T style={s.small}>{hint}</T> : null}
    <View style={[s.horizontal,s.wrap]} accessibilityRole="radiogroup">
      {accents.map(a=>{const tone=a[resolved==='dark'?'dark':'light'];const on=value===a.id;return (
        <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{selected:on}} accessibilityLabel={t(a.name)}
          onPress={()=>onSelect(a.id)} style={[s.swatchWrap,on&&s.swatchOn]}>
          <View style={[s.swatch,{backgroundColor:tone.mint},on&&{borderColor:c.mint}]}>
            {on?<Text style={[s.swatchTick,{color:tone.dark}]}>✓</Text>:null}
          </View>
          <T style={[s.swatchName,on&&s.swatchNameOn]}>{t(a.name)}</T>
        </Pressable>);})}
    </View>
  </View>;
}

export function Notice({text,warning,onRetry,onAddress}) {
  const {s,t}=useTheme();
  return text ? <View accessibilityLiveRegion="polite" style={warning?s.warning:s.error}>
    <T style={warning?s.warnText:s.alertText}>{text}</T>
    {onRetry && <Button variant="secondary" title={t('common.retry')} onPress={onRetry}/>}
    {onAddress && <Button variant="secondary" title={t('app.changeServer')} onPress={onAddress}/>}</View> : null;
}
export const Spinner = ({color}) => {const {c,t}=useTheme();return <ActivityIndicator accessibilityLabel={t('common.loading')} color={color||c.mint}/>;};
